<script lang="ts">
import { onMount } from "svelte";
import Icon from "@iconify/svelte";
import { url } from "@utils/url-utils.ts";

interface SearchResult {
	url: string;
	meta: {
		title: string;
	};
	excerpt: string;
	urlPath?: string;
}

let keywordDesktop = "";
let keywordMobile = "";
let result: SearchResult[] = [];
let isSearching = false;
let noResults = false;
let pagefind: any = null;
let pagefindFailed = false;
let desktopInput: HTMLInputElement;
let mobileInput: HTMLInputElement;

const closePanel = () => {
	const panel = document.getElementById("search-panel");
	panel?.classList.add("float-panel-closed");
};

const togglePanel = () => {
	const panel = document.getElementById("search-panel");
	if (!panel) return;
	const willOpen = panel.classList.contains("float-panel-closed");
	panel.classList.toggle("float-panel-closed");
	if (willOpen) {
		setTimeout(() => mobileInput?.focus(), 50);
	}
};

const setPanelVisibility = (show: boolean, isDesktop: boolean): void => {
	const panel = document.getElementById("search-panel");
	if (!panel || !isDesktop) return;

	if (show) {
		panel.classList.remove("float-panel-closed");
	} else {
		panel.classList.add("float-panel-closed");
	}
};

const escapeHtml = (text: string): string =>
	text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");

const highlightText = (text: string, keyword: string): string => {
	if (!keyword) return text;
	const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const regex = new RegExp(`(${escaped})`, "gi");
	return text.replace(regex, "<mark>$1</mark>");
};

const loadPagefind = async () => {
	if (pagefind) return pagefind;
	if (pagefindFailed) return null;

	const win = window as any;
	if (win.__pagefindInstance) {
		pagefind = win.__pagefindInstance;
		return pagefind;
	}

	try {
		// Pagefind v1.x 输出标准 ES Module，需通过动态 import 加载
		const pagefindUrl = url("/pagefind/pagefind.js");
		const mod = await import(/* @vite-ignore */ pagefindUrl);
		if (mod?.init) {
			await mod.init();
		}
		if (typeof mod?.search === "function") {
			win.__pagefindInstance = mod;
			pagefind = mod;
			return pagefind;
		}
		throw new Error("Invalid Pagefind module");
	} catch (e) {
		console.warn("Pagefind not available, falling back to RSS search", e);
		pagefindFailed = true;
		pagefind = null;
		return null;
	}
};

const search = async (keyword: string, isDesktop: boolean): Promise<void> => {
	const trimmed = keyword.trim();
	const hasCjk = /[\u4e00-\u9fff]/.test(trimmed);
	// 中文支持单字搜索，纯英文/数字至少 2 个字符避免结果过噪
	if (!trimmed || (!hasCjk && trimmed.length < 2)) {
		setPanelVisibility(false, isDesktop);
		result = [];
		noResults = false;
		return;
	}

	isSearching = true;

	try {
		const pf = await loadPagefind();

		if (pf) {
			// 使用 Pagefind 搜索
			const searchResult = await pf.search(trimmed);

			const results = await Promise.all(
				searchResult.results.slice(0, 10).map(async (r: any) => {
					const data = await r.data();
					const rawExcerpt = data.excerpt || escapeHtml(data.content?.substring(0, 150) || "");
					// Pagefind 自身的 excerpt 已包含 <mark> 高亮，避免重复包裹
					const excerpt = rawExcerpt.includes("<mark>")
						? rawExcerpt
						: highlightText(rawExcerpt, trimmed);
					return {
						url: url(data.url),
						meta: {
							title: data.meta?.title || data.url,
						},
						excerpt,
						urlPath: data.url,
					};
				})
			);

			result = results;
		} else {
			// Fallback: RSS 搜索（dev 模式无 pagefind 索引时使用）
			const response = await fetch("/rss.xml");
			const text = await response.text();
			const parser = new DOMParser();
			const xml = parser.parseFromString(text, "text/xml");
			const items = xml.querySelectorAll("item");

			const posts = Array.from(items).map((item) => {
				let content = "";
				const contentEncoded =
					item.getElementsByTagNameNS("*", "encoded")[0]?.textContent ||
					item.querySelector("*|encoded")?.textContent ||
					"";

				if (contentEncoded) {
					content = contentEncoded.replace(/<[^>]*>/g, "");
				}

				return {
					title: item.querySelector("title")?.textContent || "",
					description: item.querySelector("description")?.textContent || "",
					content: content,
					link:
						item
							.querySelector("link")
							?.textContent?.replace(/.*\/posts\/(.*?)\//, "$1") || "",
				};
			});

			const keywordLower = trimmed.toLowerCase();
			result = posts
				.filter((post) => {
					const searchText =
						`${post.title} ${post.description} ${post.content}`.toLowerCase();
					return searchText.includes(keywordLower);
				})
				.slice(0, 10)
				.map((post) => {
					const contentLower = post.content.toLowerCase();
					const contentIndex = contentLower.indexOf(keywordLower);

					let excerpt = "";
					if (contentIndex !== -1) {
						const start = Math.max(0, contentIndex - 50);
						const end = Math.min(post.content.length, contentIndex + 100);
						excerpt = post.content.substring(start, end);
						if (start > 0) excerpt = "..." + excerpt;
						if (end < post.content.length) excerpt = excerpt + "...";
					} else {
						excerpt = post.description || post.content.substring(0, 150) + "...";
					}

					return {
						url: url(`/posts/${post.link}/`),
						meta: {
							title: post.title,
						},
						excerpt: highlightText(escapeHtml(excerpt), trimmed),
						urlPath: `/posts/${post.link}/`,
					};
				});
		}

		noResults = trimmed.length > 0 && result.length === 0;
		setPanelVisibility(result.length > 0 || noResults, isDesktop);
	} catch (error) {
		console.error("Search error:", error);
		result = [];
		noResults = false;
		setPanelVisibility(false, isDesktop);
	} finally {
		isSearching = false;
	}
};

// 防抖搜索
let searchTimeout: ReturnType<typeof setTimeout>;
const debouncedSearch = (keyword: string, isDesktop: boolean) => {
	clearTimeout(searchTimeout);
	searchTimeout = setTimeout(() => search(keyword, isDesktop), 300);
};

$: debouncedSearch(keywordDesktop, true);
$: debouncedSearch(keywordMobile, false);

onMount(() => {
	const handleKeydown = (e: KeyboardEvent) => {
		// FOC 学习站有独立的 Ctrl+K / `/` 转发逻辑，不抢占
		if (document.getElementById("foc-frame")) return;

		if (e.key === "Escape") {
			closePanel();
			return;
		}

		const isCtrlK = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k";
		const t = e.target as HTMLElement | null;
		const isTyping =
			t?.tagName === "INPUT" ||
			t?.tagName === "TEXTAREA" ||
			t?.tagName === "SELECT" ||
			t?.isContentEditable;
		const isSlash = e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping;

		if (!isCtrlK && !isSlash) return;

		e.preventDefault();
		if (window.innerWidth >= 1024 && desktopInput) {
			desktopInput.focus();
			desktopInput.select();
		} else {
			const panel = document.getElementById("search-panel");
			panel?.classList.remove("float-panel-closed");
			setTimeout(() => mobileInput?.focus(), 50);
		}
	};

	document.addEventListener("keydown", handleKeydown);
	return () => {
		document.removeEventListener("keydown", handleKeydown);
		clearTimeout(searchTimeout);
	};
});
</script>

<!-- search bar for desktop view -->
<div id="search-bar" class="hidden lg:flex transition-all items-center h-11 mr-2 rounded-lg
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
">
    <!--
        对比度修正：原来图标是 text-black/30、placeholder 走 Tailwind 预置的 gray-400，
        压在 bg-black/[0.04] 的浅底上对比度只有 2.1 / 2.3（WCAG 小字要求 4.5），
        浅色模式下基本看不清。这里显式给 placeholder 定色并整体提高对比度。
    -->
    <Icon icon="material-symbols:search" class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/45 dark:text-white/50"></Icon>
    <input bind:this={desktopInput} placeholder="搜索文章... (Ctrl+K)" bind:value={keywordDesktop} on:focus={() => search(keywordDesktop, true)}
           class="transition-all pl-10 pr-3 text-sm bg-transparent outline-0
         h-full w-44 focus:w-56 text-black/75 dark:text-white/75
         placeholder:text-black/55 dark:placeholder:text-white/65"
    >
</div>

<!-- toggle btn for phone/tablet view -->
<button on:click={togglePanel} aria-label="Search Panel" id="search-switch"
        class="btn-plain scale-animation lg:!hidden rounded-lg w-11 h-11 active:scale-90">
    <Icon icon="material-symbols:search" class="text-[1.25rem]"></Icon>
</button>

<!-- search panel -->
<div id="search-panel" class="float-panel float-panel-closed search-panel absolute md:w-[30rem]
top-20 left-4 md:left-[unset] right-4 shadow-2xl rounded-2xl p-2">

    <!-- search bar inside panel for phone/tablet -->
    <div id="search-bar-inside" class="flex relative lg:hidden transition-all items-center h-11 rounded-xl
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
  ">
        <Icon icon="material-symbols:search" class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/45 dark:text-white/50"></Icon>
        <input bind:this={mobileInput} placeholder="搜索文章..." bind:value={keywordMobile}
               class="pl-10 absolute inset-0 text-sm bg-transparent outline-0
               focus:w-60 text-black/75 dark:text-white/75
               placeholder:text-black/55 dark:placeholder:text-white/65"
        >
    </div>

    <!-- loading indicator -->
    {#if isSearching}
        <div class="px-3 py-4 text-center text-sm text-50 flex items-center justify-center gap-2">
            <div class="w-4 h-4 border-2 border-[var(--primary)] border-t-transparent rounded-full animate-spin"></div>
            搜索中...
        </div>
    {/if}

    <!-- search results -->
    {#if !isSearching}
        {#each result as item}
            <a href={item.url}
               on:click={closePanel}
               class="transition first-of-type:mt-2 lg:first-of-type:mt-0 group block
           rounded-xl text-lg px-3 py-2 hover:bg-[var(--btn-plain-bg-hover)] active:bg-[var(--btn-plain-bg-active)]">
                <div class="transition text-90 inline-flex font-bold group-hover:text-[var(--primary)]">
                    {item.meta.title}<Icon icon="fa6-solid:chevron-right" class="transition text-[0.75rem] translate-x-1 my-auto text-[var(--primary)]"></Icon>
                </div>
                <div class="transition text-xs text-black/45 dark:text-white/45 mb-1 font-mono">
                    {item.urlPath}
                </div>
                <div class="transition text-sm text-50">
                    {@html item.excerpt}
                </div>
            </a>
        {/each}
        {#if noResults}
            <div class="px-3 py-6 text-center text-sm text-50">没有找到相关结果</div>
        {/if}
    {/if}
</div>

<style>
  input:focus {
    outline: 0;
  }
  .search-panel {
    max-height: calc(100vh - 100px);
    overflow-y: auto;
  }
</style>

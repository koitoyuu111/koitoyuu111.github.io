import {formulaLens,archiveStamp} from '../lib/readingLens'
import '../styles/readingLens.css'
import { Fancybox } from "@fancyapps/ui";
import "@fancyapps/ui/dist/fancybox/fancybox.css";

function loadViews(button: HTMLButtonElement, signal: AbortSignal) {
  const value = document.getElementById("busuanzi_value_page_pv")!;
  const script = document.createElement("script");
  const changes = new MutationObserver(() => {
    if (value.textContent?.trim()) {
      button.hidden = true;
      clean();
    }
  });
  const clean = () => {
    changes.disconnect();
    window.clearTimeout(timer);
    script.remove();
  };
  const failed = () => {
    clean();
    button.disabled = false;
    button.textContent = "查询失败，点击重试";
  };
  const timer = window.setTimeout(failed, 9000);
  signal.addEventListener("abort", clean, { once: true });
  changes.observe(value, { childList: true, characterData: true, subtree: true });
  button.disabled = true;
  button.textContent = "查询中…";
  script.onerror = failed;
  script.src = "https://busuanzi.ibruce.info/busuanzi/2.3/busuanzi.pure.mini.js";
  document.head.append(script);
}

function mountComments(target: HTMLElement) {
  const script = document.createElement("script");
  script.src = "https://giscus.app/client.js";
  script.crossOrigin = "anonymous";
  Object.assign(script.dataset, {
    repo: "koitoyuu111/koitoyuu111.github.io", repoId: "R_kgDOSmRw9w",
    category: "Announcements", categoryId: target.dataset.giscus,
    mapping: "pathname", reactionsEnabled: "1", inputPosition: "top",
    theme: dark() ? "dark" : "light", lang: "zh-CN", loading: "lazy",
  });
  target.classList.add("giscus");
  target.append(script);
}

const dark = () => document.documentElement.dataset.theme === "glass";

function mountLikes(article: HTMLElement, signal: AbortSignal) {
  const heart = article.querySelector<HTMLButtonElement>("[data-like]")!;
  const list = article.querySelector<HTMLElement>("[data-liked-posts]")!;
  const posts = list.querySelectorAll<HTMLElement>("[data-post]");
  const prefix = "rhine-like:";
  const key = prefix + heart.dataset.like;
  function refresh() {
    try {
      const liked = localStorage.getItem(key) === "1";
      heart.setAttribute("aria-pressed", String(liked));
      heart.title = liked ? "取消喜欢" : "喜欢这篇文章 · 保存在本机";
      let count = 0;
      for (const post of posts) {
        post.hidden = localStorage.getItem(prefix + post.dataset.post) !== "1";
        if (!post.hidden) count++;
      }
      list.hidden = !count;
    } catch {
      heart.disabled = true;
      heart.title = "浏览器未启用本地存储";
    }
  }
  heart.onclick = () => {
    try {
      if (heart.getAttribute("aria-pressed") === "true") localStorage.removeItem(key);
      else localStorage.setItem(key, "1");
      refresh();
      if(heart.ariaPressed==="true")archiveStamp(heart,signal);
      else document.querySelector(".archive-receipt")?.remove();
    } catch {
      heart.title = "本地保存失败";
    }
  };
  window.addEventListener("storage", refresh, {signal});
  refresh();
}

function diagrams(article: HTMLElement, signal: AbortSignal) {
  const blocks = Array.from(article.querySelectorAll<HTMLElement>(".lab-diagram"),
    (element, index) => ({ element, source: element.textContent!, index }));
  const visible = new Set<HTMLElement>();
  let epoch = 0;
  async function render() {
    const pending = blocks.filter(({element}) => visible.has(element)
      && element.dataset.palette !== (dark() ? "glass" : "paper"));
    if (!pending.length) return;
    const run = ++epoch;
    const palette = dark() ? "glass" : "paper";
    const mermaid = (await import("mermaid")).default;
    if (signal.aborted || run !== epoch) return;
    const ink = dark() ? "#ecf1f8" : "#222a25";
    const line = dark() ? "#6eb4ff" : "#805600";
    const panel = dark() ? "#202e46" : "#f8f7ee";
    mermaid.initialize({
      startOnLoad: false, securityLevel: "strict", theme: "base",
      themeVariables: {
        darkMode: dark(), primaryColor: panel, primaryTextColor: ink, textColor: ink,
        primaryBorderColor: line, lineColor: line, edgeLabelBackground: panel, fontSize: "15px",
      },
      flowchart: { htmlLabels: false },
    });
    for (const {element, source, index} of pending) {
      if (signal.aborted || run !== epoch) return;
      try {
        const result = await mermaid.render("archiveDiagram" + run + "x" + index, source);
        if (signal.aborted || run !== epoch) return;
        element.innerHTML = result.svg;
        element.dataset.palette = palette;
      } catch {
        element.textContent = source;
      }
    }
  }
  const refresh = () => { void render().catch(() => { /* Source remains readable offline. */ }); };
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        visible.add(entry.target as HTMLElement);
        observer.unobserve(entry.target);
      }
    }
    refresh();
  }, { rootMargin: "450px" });
  for (const {element} of blocks) observer.observe(element);
  signal.addEventListener("abort", () => observer.disconnect(), {once:true});
  return refresh;
}

function mount() {
  const article = document.querySelector<HTMLElement>("article.article-record");
  const reader = document.querySelector<HTMLElement>(".reader");
  const toc = document.querySelector<HTMLElement>(".article-toc");
  if (!article || !reader || !toc || article.dataset.ready) return;
  article.dataset.ready = "true";
  const controller = new AbortController();
  const {signal} = controller;
  mountLikes(article, signal);
  formulaLens(article,signal);
  const first = article.querySelector<HTMLButtonElement>("[data-record-mode]")!;
  const mobile = window.matchMedia("(max-width:767px), (orientation:portrait)");
  const syncMode = () => {
    first.textContent = mobile.matches ? "文章目录" :
      document.body.classList.contains("wide") ? "检视光盘" : "全宽阅读";
  };
  const modeObserver = new MutationObserver(syncMode);
  modeObserver.observe(document.body, {attributes:true, attributeFilter:["class"]});
  mobile.addEventListener("change", syncMode, {signal});
  syncMode();
  first.onclick = () => {
    document.getElementById(mobile.matches ? "toc-btn" : "wide-btn")?.click();

  };
  toc.onclick = (event) => {
    if ((event.target as HTMLElement).closest("a,button")) document.body.classList.remove("toc-open");
  };

  const share = article.querySelector<HTMLButtonElement>("[data-share]")!;
  share.onclick = async () => {
    const hash=reader.scrollTop>100?toc.querySelector<HTMLAnchorElement>('a[data-current]')?.hash:''
    const address = location.origin + location.pathname+(hash||'');
    try {
      await navigator.clipboard.writeText(address);
      share.textContent = "链接已复制 ✓";
      window.setTimeout(() => { share.textContent = "复制档案链接"; }, 2000);
    } catch {
      window.prompt("复制档案链接", address);
    }
  };
  const views = article.querySelector<HTMLButtonElement>("[data-views]")!;
  views.onclick = () => loadViews(views, signal);
  const comments = article.querySelector<HTMLElement>("[data-giscus]");
  if (comments) mountComments(comments);

  for (const img of article.querySelectorAll<HTMLImageElement>(".record-prose img")) {
    if (img.closest("a")) continue;
    const anchor = document.createElement("a");
    anchor.dataset.fancybox = "article";
    anchor.href = img.src;
    img.replaceWith(anchor);
    anchor.append(img);
  }
  const selector = '[data-fancybox="article"]';
  Fancybox.bind(selector, { Hash: false });
  const refresh = diagrams(article, signal);
  const themeObserver = new MutationObserver(() => {
    refresh();
    comments?.querySelector("iframe")?.contentWindow?.postMessage(
      { giscus: { setConfig: { theme: dark() ? "dark" : "light" } } }, "https://giscus.app",
    );
  });
  themeObserver.observe(document.documentElement, {attributes:true, attributeFilter:["data-theme"]});

  const links = Array.from(toc.querySelectorAll<HTMLAnchorElement>("nav a"));
  const tabs = Array.from(article.querySelectorAll<HTMLAnchorElement>(".record-tabs a"));
  const headings = links.map(link => document.getElementById(decodeURIComponent(link.hash.slice(1))));
  const project = article.querySelector<HTMLElement>("#project")!;
  const ruler=document.querySelector<HTMLElement>('.margin-scale')
  ruler?.removeAttribute('aria-hidden')
  const ticks=new Map<number,HTMLAnchorElement>()
  headings.forEach((h,i)=>{
    if(!ruler||!h||h.tagName==='H3')return
    const tick=document.createElement('a')
    tick.href=links[i].hash
    tick.className='chapter-tick'
    tick.ariaLabel=h.textContent?.trim()||'章节 '+(i+1)
    ticks.set(i,tick)
    ruler.append(tick)
  })
  let positions:{top:number,index:number}[]=[]
  let last=-1
  function measure(){
    const offset=reader!.scrollTop-reader!.getBoundingClientRect().top
    positions=headings.flatMap((heading,index)=>heading?[{index,top:heading.getBoundingClientRect().top+offset}]:[])
      .sort((a,b)=>a.top-b.top)
    const max=reader!.scrollHeight||1,height=ruler?.clientHeight||0
    let lastTick=-12
    for(const {index,top} of positions){
      const tick=ticks.get(index)
      if(!tick)continue
      const ratio=Math.min(1,Math.max(0,top/max))
      tick.hidden=ratio*height-lastTick<11
      if(!tick.hidden){
        lastTick=ratio*height
        tick.style.top=ratio*100+'%'
      }
    }
    highlight()
  }
  function highlight(){
    const top=reader!.scrollTop+96
    let low=0,high=positions.length
    while(low<high){
      const mid=(low+high)>>>1
      if(positions[mid].top<=top)low=mid+1
      else high=mid
    }
    let active=positions[low-1]?.index??0
    const foot = reader!.scrollHeight - reader!.clientHeight - reader!.scrollTop < 3;
    // Both footer anchors can share the same final scroll position.
    if (foot) {
      const onProject = location.hash === "#project" && project.getBoundingClientRect().top >= reader!.getBoundingClientRect().top;
      active = links.length - (onProject ? 2 : 1);
    }
    if(last===active||!links[active])return
    last=active
    for(const [i,tick] of ticks)if(i===active)tick.ariaCurrent="location";else tick.removeAttribute("aria-current")
    const current = links[active];
    const section=headings[active]?.textContent?.trim()||''
    article!.dataset.chapter=section
    window.dispatchEvent(new CustomEvent('rhine:chapter',{detail:section}))
    for (const a of links) a.toggleAttribute("data-current", a === current);
    const tab = current.hash === "#project" ? 1 : current.hash === "#license" ? 2 : 0;
    tabs.forEach((a, i) => {
      if (i === tab) a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    });
  }
  reader.addEventListener("scroll", highlight, {signal, passive:true});
  window.addEventListener("hashchange", highlight, {signal});
  const layout=new ResizeObserver(measure)
  layout.observe(article)
  layout.observe(reader)
  for(const section of article.querySelectorAll<HTMLElement>('.lab-diagram,img,details'))layout.observe(section)
  window.addEventListener('resize',measure,{signal})
  measure()
  document.addEventListener("astro:before-swap", () => {
    layout.disconnect()
    controller.abort();
    Fancybox.unbind(selector);
    modeObserver.disconnect();
    themeObserver.disconnect();
    delete article.dataset.ready;
  }, {once:true});
}
mount();
document.addEventListener("astro:page-load", mount);

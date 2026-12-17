import expressiveCode from "astro-expressive-code";
import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import { h } from "hastscript";
import rehypeComponents from "rehype-components";
import rehypeExternalLinks from "rehype-external-links";
import rehypeKatex from "rehype-katex";
import rehypeSlug from "rehype-slug";
import remarkDirective from "remark-directive";
import githubAdmonitions from "remark-github-admonitions-to-directives";
import remarkMath from "remark-math";
import { visit } from "unist-util-visit";

const noticeTypes = ["note", "tip", "warning", "important", "caution"];
const cards = {
  github({ repo = "" }) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return h("span", repo);
    return h("a.lab-card", { href: "https://github.com/" + repo }, [
      h("small", "GITHUB ↗"), h("strong", repo),
    ]);
  },
  link({ url = "", title, description, image }) {
    if (!/^(https?:\/\/|\/)/i.test(url)) return h("span", title || url);
    return h("a.lab-card", { href: url }, [
      image && h("img", { src: image, alt: "", loading: "lazy" }),
      h("small", "LINK ↗"), h("strong", title || url), description && h("span", description),
    ].filter(Boolean));
  },
  bilibili({ id, bvid = id, page = 1 }) {
    if (!/^BV[\w]+$/.test(bvid)) return h("span", "Bilibili");
    const query = new URLSearchParams({ bvid, page: String(Number(page) || 1), autoplay: "0" });
    return h("iframe.lab-video", {
      src: "https://player.bilibili.com/player.html?" + query,
      loading: "lazy", allowFullScreen: true, title: "Bilibili 视频",
    });
  },
};
for (const type of noticeTypes) {
  cards[type] = ({ labelled }, children) => {
    const title = labelled ? children.shift()?.children : type.toUpperCase();
    return h("blockquote.lab-notice", { "data-kind": type }, [
      h("strong.lab-notice-title", title), ...children,
    ]);
  };
}

function structureArticle() {
  return (tree) => {
    // Keep ordinary ## headings intact. Only shift a document that has its own #.
    let hasTitle = false;
    visit(tree, "heading", (node) => { if (node.depth === 1) hasTitle = true; });
    visit(tree, (node) => {
      if (hasTitle && node.type === "heading") node.depth = Math.min(6, node.depth + 1);
      if (node.type === "code" && node.lang === "mermaid") {
        // Leave a readable preformatted fallback outside the syntax highlighter.
        node.type = "paragraph";
        node.children = [{ type: "text", value: node.value }];
        node.data = { hName: "pre", hProperties: { className: ["lab-diagram"] } };
        delete node.value;
      }
      if (node.type?.endsWith("Directive") && Object.hasOwn(cards, node.name)) {
        node.data = {
          hName: "lab-" + node.name,
          hProperties: { ...node.attributes, labelled: !!node.children[0]?.data?.directiveLabel },
        };
      }
    });
  };
}

export const markdown = {
  remarkPlugins: [remarkMath, githubAdmonitions, remarkDirective, structureArticle],
  rehypePlugins: [
    rehypeKatex, rehypeSlug,
    [rehypeComponents, { components: Object.fromEntries(
      Object.entries(cards).map(([name, fn]) => ["lab-" + name, fn]),
    ) }],
    [rehypeExternalLinks, { target: "_blank", rel: ["noopener", "noreferrer"] }],
  ],
};

export const codeIntegration = expressiveCode({
  themes: ["github-dark"],
  plugins: [pluginCollapsibleSections(), pluginLineNumbers()],
  defaultProps: { wrap: true },
  styleOverrides: {
    codeBackground: "var(--article-code, #1d2520)",
    codeFontFamily: "var(--mono, monospace)",
    codeFontSize: "0.83rem",
    codeLineHeight: "1.7",
    borderRadius: "0",
    borderColor: "transparent",
    frames: {
      editorBackground: "var(--article-code, #1d2520)",
      terminalBackground: "var(--article-code, #1d2520)",
    },
  },
});

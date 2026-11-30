import { defaultSchema, type Options } from 'rehype-sanitize';

/**
 * What raw HTML an article body may contain.
 *
 * Article bodies are Markdown written by outside writers, and the renderer allows raw HTML inside Markdown
 * (rehype-raw). Without a filter, a body could carry live <script>, <iframe>, <form>, <style> or <meta refresh>
 * elements that run in every reader's browser. This list is deliberately short: ordinary writing (headings,
 * paragraphs, lists, quotes, tables, links, images, code, footnotes, <cite>) and nothing that can run code, load
 * another page, collect input or restyle the site. Links may only use http, https, mailto and tel.
 */
type HastNode = { type: string; tagName?: string; properties?: Record<string, unknown>; children?: HastNode[] };

/**
 * Footnotes. The renderer asks remark for footnote ids with no prefix, and the sanitizer then adds the single
 * "user-content-" prefix to every id (which also stops hostile raw HTML from using ids to override page
 * variables). The sanitizer leaves "#..." link targets alone, so this step gives the footnote links the same
 * prefix. Together they produce exactly the markup footnotes had before the sanitizer was added.
 */
export function rehypePrefixFootnoteLinks() {
  return (tree: HastNode) => {
    const walk = (node: HastNode) => {
      const href = node.properties?.href;
      if (node.type === 'element' && node.tagName === 'a' && typeof href === 'string' && /^#(fn|fnref)-/.test(href)) {
        node.properties!.href = '#user-content-' + href.slice(1);
      }
      node.children?.forEach(walk);
    };
    walk(tree);
  };
}

export const articleSanitizeSchema: Options = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames || []).filter(
      (t) => !['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'meta', 'link', 'base', 'svg', 'math', 'video', 'audio', 'source'].includes(t)
    ),
    'cite',
  ],
  protocols: {
    ...(defaultSchema.protocols || {}),
    href: ['http', 'https', 'mailto', 'tel'],
    src: ['http', 'https'],
    cite: ['http', 'https'],
  },
};

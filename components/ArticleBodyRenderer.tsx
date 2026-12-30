'use client';

import { useMemo } from 'react';
import type { ReactNode } from 'react';
import Image from 'next/image';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import { articleSanitizeSchema, rehypePrefixFootnoteLinks } from '@/lib/article-sanitize-schema';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import type { Components } from 'react-markdown';
import type { ArticleBody, ArticleImage } from '@/lib/supabase';
import { storedBodyToEditorMarkdown } from '@/lib/article-markdown';
import { parseArticleEmbed } from '@/lib/article-embeds';
import AdSlot from '@/components/ads/AdSlot';
import NewsletterSignup from '@/components/NewsletterSignup';
import VentureSpotlightCard from '@/components/VentureSpotlightCard';

type Props = {
  body: ArticleBody;
  /** Insert in-article ad slot after the third paragraph when true. */
  injectMidAd?: boolean;
  /** Images to insert through the body. The hero image is rendered by the page. */
  inlineImages?: ArticleImage[];
  /**
   * Show the working sign-up form for a [[newsletter]] marker. Off by default because the editor previews sit
   * inside a <form> of their own, and forms cannot be nested; previews show a placeholder instead.
   */
  liveNewsletter?: boolean;
};

const GEORGIA = { fontFamily: "Georgia, 'Times New Roman', serif" };
const PLAYFAIR = { fontFamily: "'Playfair Display', Georgia, serif" };

function replaceEmDashes(content: string): string {
  return content.replace(/—/g, ' - ');
}

function buildMarkdownComponents(
  paragraphStartLines: number[],
  injectMidAd?: boolean,
  imagePlacements: Array<{ afterParagraph: number; image: ArticleImage }> = [],
  liveNewsletter?: boolean
): Components {
  return {
    // The page already has its own h1 (the article title). A "# Heading" inside the body
    // is rendered as a section heading, so the page never ends up with two h1 elements.
    h1: ({ children, ...props }) => (
      <h2
        {...props}
        style={{
          ...PLAYFAIR,
          fontSize: '32px',
          fontWeight: 700,
          color: '#0a0a0a',
          marginTop: '2.5rem',
          marginBottom: '1rem',
        }}
      >
        {children}
      </h2>
    ),
    h2: ({ children, ...props }) => (
      <h2
        {...props}
        style={{
          ...PLAYFAIR,
          fontSize: '26px',
          fontWeight: 700,
          color: '#0a0a0a',
          borderBottom: '2px solid #D4AF37',
          paddingBottom: '0.5rem',
          marginTop: '2.5rem',
          marginBottom: '1rem',
        }}
      >
        {children}
      </h2>
    ),
    h3: ({ children, ...props }) => (
      <h3
        {...props}
        style={{
          ...PLAYFAIR,
          fontSize: '21px',
          fontWeight: 600,
          color: '#0a0a0a',
          marginTop: '2rem',
          marginBottom: '0.75rem',
        }}
      >
        {children}
      </h3>
    ),
    h4: ({ children, ...props }) => (
      <h4
        {...props}
        style={{
          ...PLAYFAIR,
          fontSize: '18px',
          fontWeight: 600,
          color: '#0a0a0a',
          marginTop: '1.5rem',
          marginBottom: '0.5rem',
        }}
      >
        {children}
      </h4>
    ),
    p: ({ node, children, ...props }) => {
      // A paragraph that is nothing but an embed marker becomes the component it names.
      const only = node?.children.length === 1 ? node.children[0] : null;
      const embed = only?.type === 'text' ? parseArticleEmbed(only.value) : null;
      if (embed?.type === 'venture') {
        return <VentureSpotlightCard variant={embed.venture} className="my-10" />;
      }
      if (embed?.type === 'newsletter') {
        return (
          <div className="my-10 font-sans">
            {liveNewsletter ? (
              <NewsletterSignup variant="inline" />
            ) : (
              <div className="rounded-sm border border-dashed border-gray-300 bg-gray-50 p-6 text-sm text-gray-600">
                The newsletter sign-up box appears here.
              </div>
            )}
          </div>
        );
      }

      // Pure lookup — no state mutated during render, so server and client
      // (and React Strict Mode's double-render) always agree. -1 means this
      // <p> is nested inside a blockquote/list, not a top-level paragraph;
      // it gets no drop-cap and never anchors an inline image.
      const line = node?.position?.start?.line;
      const idx = line != null ? paragraphStartLines.indexOf(line) : -1;
      const paragraph = (
        <p
          {...props}
          style={{
            ...GEORGIA,
            fontSize: '18px',
            lineHeight: 1.8,
            color: '#1a1a1a',
            marginBottom: '1.5rem',
          }}
        >
          {children}
        </p>
      );
      const imagesAfterParagraph = imagePlacements.filter(
        (placement) => placement.afterParagraph === idx + 1
      );
      const showAd = injectMidAd && idx === 2;

      if (showAd || imagesAfterParagraph.length > 0) {
        return (
          <>
            {paragraph}
            {showAd && (
              <div className="my-10">
                <AdSlot zone="article_in_content" variant="inline" />
              </div>
            )}
            {imagesAfterParagraph.map((placement) => (
              <figure key={placement.image.url} className="my-10">
                <div className="relative mx-auto aspect-video max-h-[640px] w-full max-w-full">
                  <Image
                    src={placement.image.url}
                    alt={placement.image.alt || placement.image.caption || 'Article image'}
                    fill
                    sizes="(min-width: 1024px) 700px, 100vw"
                    style={{ objectFit: 'contain' }}
                    className="rounded-sm"
                  />
                </div>
                {placement.image.caption && (
                  <figcaption className="mt-2 text-center text-sm italic text-gray-500">
                    {placement.image.caption}
                  </figcaption>
                )}
              </figure>
            ))}
          </>
        );
      }
      return paragraph;
    },
    blockquote: ({ children, ...props }) => (
      <blockquote
        {...props}
        style={{
          borderLeft: '4px solid #D4AF37',
          paddingLeft: '1.5rem',
          fontStyle: 'italic',
          fontSize: '20px',
          color: '#444',
          margin: '2rem 0',
          ...GEORGIA,
        }}
      >
        {children}
      </blockquote>
    ),
    ul: ({ children, ...props }) => (
      <ul
        {...props}
        style={{
          listStyle: 'disc',
          paddingLeft: '1.5rem',
          marginBottom: '1.5rem',
          fontSize: '18px',
          lineHeight: 1.8,
          ...GEORGIA,
          color: '#1a1a1a',
        }}
      >
        {children}
      </ul>
    ),
    ol: ({ children, ...props }) => (
      <ol
        {...props}
        style={{
          listStyle: 'decimal',
          paddingLeft: '1.5rem',
          marginBottom: '1.5rem',
          fontSize: '18px',
          lineHeight: 1.8,
          ...GEORGIA,
          color: '#1a1a1a',
        }}
      >
        {children}
      </ol>
    ),
    li: ({ children, ...props }) => (
      <li {...props} style={{ marginBottom: '0.5rem' }}>
        {children}
      </li>
    ),
    strong: ({ children, ...props }) => (
      <strong {...props} style={{ fontWeight: 700, color: '#0a0a0a' }}>
        {children}
      </strong>
    ),
    em: ({ children, ...props }) => (
      <em {...props} style={{ fontStyle: 'italic' }}>
        {children}
      </em>
    ),
    a: ({ children, href, ...props }) => {
      const external = typeof href === 'string' && /^https?:\/\//i.test(href);
      return (
        <a
          {...props}
          href={href ?? '#'}
          {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          style={{ color: '#D4AF37' }}
          className="underline-offset-2 hover:underline"
        >
          {children}
        </a>
      );
    },
    hr: (props) => (
      <hr
        {...props}
        style={{ borderTop: '1px solid #D4AF37', margin: '2rem 0', borderLeft: 'none', borderRight: 'none', borderBottom: 'none' }}
      />
    ),
    img: (props) => {
      const { alt, src } = props as { alt?: string; src?: string };
      if (!src) return null;
      // Inline markdown images can reference any URL a writer pastes in, not
      // just our own storage bucket — next/image throws at runtime for a
      // domain outside next.config.js's remotePatterns, so only optimize the
      // ones we know are safe and fall back to a plain <img> for the rest.
      if (src.startsWith('https://vnpwmgfxxfmjdebqrdhi.supabase.co/storage/')) {
        return (
          <span className="relative my-8 block aspect-video w-full max-w-full">
            <Image
              src={src}
              alt={alt ?? ''}
              fill
              sizes="(min-width: 1024px) 700px, 100vw"
              style={{ objectFit: 'contain', borderRadius: 8 }}
            />
          </span>
        );
      }
      return (
        <img
          src={src}
          alt={alt ?? ''}
          style={{ maxWidth: '100%', borderRadius: 8, margin: '2rem 0', height: 'auto' }}
          loading="lazy"
        />
      );
    },
    code: (props) => {
      const { inline, children, ...rest } = props as {
        inline?: boolean;
        children?: ReactNode;
        className?: string;
      };
      if (inline) {
        return (
          <code
            {...rest}
            style={{
              background: '#f4f4f4',
              padding: '2px 6px',
              borderRadius: 4,
              fontFamily: 'ui-monospace, monospace',
              fontSize: '14px',
            }}
          >
            {children}
          </code>
        );
      }
      return (
        <code
          {...rest}
          style={{
            display: 'block',
            background: 'transparent',
            color: 'inherit',
            fontFamily: 'ui-monospace, monospace',
            fontSize: '14px',
            whiteSpace: 'pre-wrap',
          }}
        >
          {children}
        </code>
      );
    },
    pre: ({ children, ...props }) => (
      <pre
        {...props}
        style={{
          background: '#1a1a1a',
          color: '#f4f4f4',
          padding: '1.5rem',
          borderRadius: 8,
          overflowX: 'auto',
          margin: '2rem 0',
        }}
      >
        {children}
      </pre>
    ),
    table: ({ children, ...props }) => (
      <div style={{ overflowX: 'auto', marginBottom: '1.5rem' }}>
        <table {...props} style={{ width: '100%', borderCollapse: 'collapse', ...GEORGIA }}>
          {children}
        </table>
      </div>
    ),
    th: ({ children, ...props }) => (
      <th
        {...props}
        style={{ borderBottom: '1px solid #ccc', padding: '0.5rem', textAlign: 'left', fontWeight: 600 }}
      >
        {children}
      </th>
    ),
    td: ({ children, ...props }) => (
      <td {...props} style={{ borderBottom: '1px solid #eee', padding: '0.5rem' }}>
        {children}
      </td>
    ),
  };
}

type MarkdownInnerProps = {
  markdown: string;
  wrapperClassName?: string;
  injectMidAd?: boolean;
  inlineImages?: ArticleImage[];
  liveNewsletter?: boolean;
};

/**
 * Source line (1-indexed) of each top-level paragraph, in document order.
 * Parsed with the same remark pipeline react-markdown uses internally, so
 * a <p> node's `position.start.line` is guaranteed to match one of these —
 * a pure, single computation per markdown string rather than a counter
 * mutated during render (which is what caused the hydration mismatch this
 * replaced: React explicitly disallows reading/writing refs during render).
 *
 * Embed markers are left out: they are not prose, so they must not shift where the ad and the images land.
 */
function getTopLevelParagraphLines(markdown: string): number[] {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(markdown) as {
    children?: Array<{ type?: string; position?: { start?: { line?: number } } }>;
  };
  const source = markdown.split('\n');
  const lines: number[] = [];
  for (const child of tree.children || []) {
    const line = child.position?.start?.line;
    if (child.type === 'paragraph' && typeof line === 'number' && !parseArticleEmbed(source[line - 1] ?? '')) {
      lines.push(line);
    }
  }
  return lines;
}

function countMarkdownParagraphs(markdown: string): number {
  let inFence = false;
  return markdown
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => {
      if (block.startsWith('```') || block.startsWith('~~~')) {
        inFence = !inFence;
        return false;
      }
      if (inFence || !block || parseArticleEmbed(block)) return false;
      return !/^(#{1,6}\s|>|[-*+]\s|\d+\.\s|---+$|!\[|<)/.test(block);
    }).length;
}

function buildImagePlacements(markdown: string, inlineImages: ArticleImage[]) {
  const images = inlineImages
    .filter((image) => image.url)
    .map((image) => ({
      ...image,
      caption: replaceEmDashes(image.caption),
    }))
    .slice(0, 2);
  if (images.length === 0) return [];

  const paragraphCount = Math.max(1, countMarkdownParagraphs(markdown));
  if (images.length === 1) {
    return [{ afterParagraph: Math.ceil(paragraphCount / 2), image: images[0] }];
  }

  return [
    { afterParagraph: Math.ceil(paragraphCount / 3), image: images[0] },
    { afterParagraph: Math.ceil((paragraphCount * 2) / 3), image: images[1] },
  ];
}

export function MarkdownBodyContent({
  markdown,
  wrapperClassName,
  injectMidAd,
  inlineImages = [],
  liveNewsletter,
}: MarkdownInnerProps) {
  const displayMarkdown = replaceEmDashes(markdown);
  const paragraphStartLines = useMemo(
    () => getTopLevelParagraphLines(displayMarkdown),
    [displayMarkdown]
  );
  const imagePlacements = useMemo(
    () => buildImagePlacements(displayMarkdown, inlineImages),
    [displayMarkdown, inlineImages]
  );

  const components = useMemo(
    () => buildMarkdownComponents(paragraphStartLines, injectMidAd, imagePlacements, liveNewsletter),
    [paragraphStartLines, injectMidAd, imagePlacements, liveNewsletter],
  );

  return (
    <div className={`article-markdown-body w-full max-w-full ${wrapperClassName || ''}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        // Footnote ids are generated unprefixed here because the sanitizer adds the single "user-content-" prefix
        // itself; without this the prefix would be applied twice and the footnote links would break.
        remarkRehypeOptions={{ clobberPrefix: '' }}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, articleSanitizeSchema], rehypePrefixFootnoteLinks]}
        components={components}
      >
        {displayMarkdown}
      </ReactMarkdown>
    </div>
  );
}

export default function ArticleBodyRenderer({ body, injectMidAd, inlineImages = [], liveNewsletter }: Props) {
  const markdown = storedBodyToEditorMarkdown(body as unknown).trim();

  if (!markdown) {
    return <p className="text-gray-400 italic w-full max-w-full">No content available.</p>;
  }

  return (
    <MarkdownBodyContent
      markdown={markdown}
      injectMidAd={injectMidAd}
      inlineImages={inlineImages}
      liveNewsletter={liveNewsletter}
    />
  );
}

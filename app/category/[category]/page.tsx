// No cookies()/auth dependency on this page — safe to cache and revalidate
// periodically instead of fully re-rendering on every request.
export const revalidate = 60;

import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import CategoryBadge from '@/components/CategoryBadge';
import CategoryFilter from '@/components/CategoryFilter';
import NewsletterSignup from '@/components/NewsletterSignup';
import { getPublishedArticles, getCategoryMeta, CATEGORIES } from '@/lib/supabase';
import { formatDate } from '@/lib/utils';
import { Eye, Share2 } from 'lucide-react';
import { formatStatCount } from '@/lib/format-stats';
import { parseArticleShares } from '@/lib/article-shares';
import { getPublicSiteOrigin } from '@/lib/article-public-url';

type Props = {
  params: Promise<{ category: string }>;
};

export async function generateStaticParams() {
  return CATEGORIES.map((c) => ({ category: c.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category } = await params;
  const meta = getCategoryMeta(category);
  // A section with no articles yet stays out of search results until it has some.
  const hasArticles = (await getPublishedArticles({ category, limit: 1 })).length > 0;
  return {
    robots: hasArticles ? undefined : { index: false, follow: true },
    title: `${meta.label} | Ground View News`,
    description: `Read the latest ${meta.label} articles from Ground View News, independent global commentary.`,
    alternates: {
      canonical: `${getPublicSiteOrigin()}/category/${category}`,
    },
  };
}

export default async function CategoryPage({ params }: Props) {
  const { category } = await params;
  const meta = getCategoryMeta(category);
  const articles = await getPublishedArticles({ category });

  const featured = articles[0] || null;
  const secondary = articles.slice(1);

  return (
    <>
      <Navbar />

      <main className="bg-white">
        {/* Page header */}
        <div style={{ backgroundColor: '#0f1f3d' }} className="py-12">
          <div className="max-w-4xl mx-auto px-4 md:px-8">
            <span
              className={`inline-flex items-center text-xs font-semibold uppercase tracking-widest rounded-sm px-2.5 py-1 mb-4 ${meta.bg} ${meta.text}`}
            >
              {meta.label}
            </span>
            <h1
              className="text-3xl md:text-4xl font-bold text-white"
              style={{ fontFamily: 'Playfair Display, Georgia, serif' }}
            >
              {meta.label}
            </h1>
            <p className="mt-2 text-gray-400 text-sm">
              {articles.length} {articles.length === 1 ? 'article' : 'articles'} published
            </p>
          </div>
        </div>

        {/* Category filter tabs */}
        <div className="border-b border-gray-100 bg-white">
          <div className="max-w-4xl mx-auto px-4 md:px-8 py-4">
            <CategoryFilter active={category} />
          </div>
        </div>

        <div className="max-w-4xl mx-auto px-4 md:px-8 py-12">
          {!featured && (
            <div className="text-center py-10">
              <p
                className="text-xl text-gray-900 font-semibold"
                style={{ fontFamily: 'Playfair Display, Georgia, serif' }}
              >
                No articles in {meta.label} yet
              </p>
              <p className="mt-2 text-sm text-gray-600">
                We have not published anything in this section yet. Try one of the other sections above, or{' '}
                <Link href="/" className="underline hover:text-amber-700">
                  go to the homepage
                </Link>
                .
              </p>
            </div>
          )}
          {featured && (
            <>
              {/* Featured article */}
              <article className="mb-12 pb-12 border-b border-gray-200">
                {featured.featured_image_url && (
                  <div className="relative w-full aspect-video rounded-sm bg-gray-100 mb-7 overflow-hidden">
                    <Image
                      src={featured.featured_image_url}
                      alt={featured.title}
                      fill
                      sizes="(min-width: 1024px) 896px, 100vw"
                      style={{ objectFit: 'contain' }}
                      className="rounded-sm"
                    />
                  </div>
                )}

                <CategoryBadge category={featured.category} label={featured.label} size="md" />

                <h2
                  className="mt-3 text-3xl sm:text-4xl font-bold text-gray-900 leading-tight"
                  style={{ fontFamily: 'Playfair Display, Georgia, serif' }}
                >
                  {featured.title}
                </h2>

                {featured.subtitle && (
                  <p className="mt-4 text-lg text-gray-600 leading-relaxed font-light">
                    {featured.subtitle}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500">
                  {featured.author_name && (
                    <>
                      <span className="font-medium text-gray-700">{featured.author_name}</span>
                      <span className="text-gray-300">·</span>
                    </>
                  )}
                  <span>{formatDate(featured.published_at)}</span>
                  <span className="text-gray-300">·</span>
                  <span className="inline-flex items-center gap-1 text-xs text-gray-400">
                    <Eye size={14} aria-hidden />
                    {formatStatCount(featured.views ?? 0)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-gray-400">
                    <Share2 size={14} aria-hidden />
                    {formatStatCount(parseArticleShares(featured.shares).total)}
                  </span>
                </div>

                {featured.excerpt && (
                  <p className="mt-5 text-base text-gray-700 leading-relaxed border-t border-gray-100 pt-5">
                    {featured.excerpt}
                  </p>
                )}

                <div className="mt-7">
                  <Link
                    href={`/articles/${featured.slug}`}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold rounded-sm transition-colors"
                    style={{ backgroundColor: '#B8860B', color: '#fff' }}
                  >
                    Read Full Article →
                  </Link>
                </div>
              </article>

              {/* Secondary articles list */}
              {secondary.length > 0 && (
                <div className="divide-y divide-gray-100">
                  {secondary.map((article) => (
                    <article key={article.id} className="py-6">
                      <CategoryBadge category={article.category} label={article.label} />
                      <h3
                        className="mt-2 text-xl sm:text-2xl font-bold text-gray-900 leading-snug hover:text-blue-900 transition-colors"
                        style={{ fontFamily: 'Playfair Display, Georgia, serif' }}
                      >
                        <Link href={`/articles/${article.slug}`}>{article.title}</Link>
                      </h3>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                        {article.author_name && (
                          <>
                            <span className="font-medium text-gray-600">{article.author_name}</span>
                            <span className="text-gray-300">·</span>
                          </>
                        )}
                        <span>{formatDate(article.published_at)}</span>
                        <span className="text-gray-300">·</span>
                        <span className="inline-flex items-center gap-1 text-gray-400">
                          <Eye size={12} aria-hidden />
                          {formatStatCount(article.views ?? 0)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-gray-400">
                          <Share2 size={12} aria-hidden />
                          {formatStatCount(parseArticleShares(article.shares).total)}
                        </span>
                      </div>
                      {article.excerpt && (
                        <p className="mt-2 text-sm text-gray-600 leading-relaxed line-clamp-2">
                          {article.excerpt}
                        </p>
                      )}
                      <Link
                        href={`/articles/${article.slug}`}
                        className="mt-3 inline-flex items-center text-sm font-semibold transition-colors"
                        style={{ color: '#B8860B' }}
                      >
                        Read More →
                      </Link>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <NewsletterSignup />
      </main>

      <Footer />
    </>
  );
}

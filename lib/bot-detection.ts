/**
 * Decides whether a request came from automated software rather than a person's browser, so that crawlers,
 * link-preview fetchers, uptime checks and scripts do not inflate the figures advertisers are shown and the
 * readership the writers' pool is shared by.
 *
 * It is a filter on the User-Agent header, which any determined script can fake. It stops the honest bots and
 * lazy scripts, which are nearly all of them; it is not fraud protection. The ad route adds a second guard
 * (an ad only counts after it has been on screen, once per reader session).
 */

const BOT_PATTERNS: RegExp[] = [
  /bot\b/i, // Googlebot, bingbot, AhrefsBot, GPTBot ...
  /bot[\/;_ -]/i,
  /crawl/i,
  /spider/i,
  /slurp/i, // Yahoo
  /scrap(e|y|ing)/i,
  /headless/i, // HeadlessChrome
  /phantomjs|puppeteer|playwright|selenium|webdriver|nightmare|cypress/i,
  /lighthouse|pagespeed|gtmetrix|pingdom|uptime|statuscake|datadog|newrelic|site24x7/i,
  /preview|facebookexternalhit|whatsapp|telegram|slack(bot|-)|discord|linkedinbot|twitterbot|embedly|skypeuripreview/i,
  /curl\/|wget\/|python-requests|python-urllib|aiohttp|httpx|okhttp|java\/|libwww|go-http-client|node-fetch|axios\/|undici|got \(|postmanruntime|insomnia|httpie|restsharp|guzzle|apache-httpclient|scrapy|mechanize/i,
  /vercel-|feedfetcher|feedly|\brss\b/i,
  /facebookcatalog|petalbot|semrush|ahrefs|mj12|dotbot|bytespider|yandex|baidu|sogou|exabot|applebot|duckduckbot|ia_archiver|archive\.org/i,
  /gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|anthropic|perplexity|ccbot|amazonbot|cohere|diffbot|omgili/i,
  /google-(inspectiontool|read-aloud|site-verification)|adsbot|mediapartners|apis-google|storebot/i,
];

/** True when there is no User-Agent, a very short one, or one that matches a known automated client. */
export function isLikelyBot(userAgent: string | null | undefined): boolean {
  // "Cubot" is a real phone brand sold across Africa and Europe; its name must not read as "bot".
  const ua = String(userAgent ?? "").replace(/cubot/gi, "").trim();
  if (ua.length < 12) return true; // real browsers send long strings; an empty or tiny one is a script
  return BOT_PATTERNS.some((re) => re.test(ua));
}

/**
 * The article slug in a page path such as "/articles/some-slug" or "/article/some-slug" (also accepts a trailing
 * slash or query string). Anything else returns null: the ad was on a page that is not an article.
 */
export function articleSlugFromPath(path: unknown): string | null {
  if (typeof path !== 'string') return null;
  const m = /^\/articles?\/([A-Za-z0-9][A-Za-z0-9\-_%]{0,200})\/?(?:[?#].*)?$/.exec(path.trim());
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

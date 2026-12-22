// Vercel Edge Middleware — social link previews for article pages.
//
// The site is a client-rendered SPA: per-article OG tags are added by React
// at runtime, which social preview bots (Facebook, WhatsApp, X, Discord,
// Slack, …) never execute. Without this middleware every shared article
// shows the generic homepage card. Here we detect those bots on
// /article/:id, fetch the published article from Supabase REST, and return
// a minimal HTML document carrying the article's real title, description,
// image, and canonical URL.
//
// Deliberately NOT matched: Googlebot/Bingbot. They render JavaScript and
// should index the real page; serving them a stripped stand-in would be
// cloaking and would lose the article body.
//
// Fail-open everywhere: any error (missing env, Supabase down, timeout,
// unknown id) falls through to the SPA so humans are never affected.

const SITE_URL = "https://therostory.com";
const SITE_NAME = "The RoStory";
const CHAPTER_DELIMITER = "|||CHAPTER|||";

// Social/link-preview crawlers only (no search engines — see header note).
const PREVIEW_BOT_RE =
  /facebookexternalhit|facebookcatalog|facebot|twitterbot|linkedinbot|whatsapp|slackbot|slack-imgproxy|telegrambot|discordbot|pinterest(bot)?|redditbot|skypeuripreview|vkshare|viber|line-poker|snapchat|iframely|embedly|quora link preview|outbrain|nuzzel|bitlybot|tumblr|bluesky|mastodon|misskey|pleroma|signal-desktop/i;

// Matches both locale trees: /article/:id (English) and /ro/article/:id.
// Capture 1 is the optional "ro" marker, capture 2 the article id.
const ARTICLE_PATH_RE = /^(?:\/(ro))?\/article\/([^/]+)\/?$/;

// The site's other public pages are shared too. Their card is just a title
// and a line, so it is built here without a database call (a shelf's name
// apart). The English home page is missing on purpose: index.html already
// carries its card, and matching "/" would run this for every visitor.
const PAGE_PATH_RE = /^(?:\/(ro))?(\/[a-z-]+)?\/?$/;
const SHELF_PATH_RE = /^(?:\/(ro))?\/category\/([^/]+)\/?$/;

export const config = {
  matcher: [
    "/article/:id*", "/ro/article/:id*",
    "/category/:id*", "/ro/category/:id*",
    "/ro",
    "/map", "/ro/map", "/categories", "/ro/categories",
    "/my-story", "/ro/my-story", "/support", "/ro/support", "/contact-us", "/ro/contact-us",
    "/privacy", "/ro/privacy", "/terms", "/ro/terms",
  ],
};

type ArticleRow = {
  id: string;
  title_en: string | null;
  title_ro: string | null;
  content_en: string | null;
  content_ro: string | null;
  type: string | null;
  media_url: string | null;
  poster_url: string | null;
  media_urls: string[] | null;
  created_at: string | null;
  updated_at: string | null;
};

const escapeHtml = (input: string): string =>
  input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

// Mirrors src/lib/article-utils.ts:articleExcerpt — strip the chapter
// delimiter and markdown-ish markers, collapse whitespace, clamp length.
const excerpt = (text: string, maxLength: number): string => {
  const clean = text
    .split(CHAPTER_DELIMITER)
    .join(" ")
    .replace(/[#*_>`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= maxLength) return clean;
  return clean.slice(0, maxLength).trimEnd() + "…";
};

// Mirrors src/lib/image-url.ts:storageOgImage. Not imported from there: this
// runs on Vercel's edge runtime, which does not resolve the app's "@/" alias.
//
// Social bots were handed the raw storage object — 7.2 MB for the article I
// measured, against an 8 MB ceiling at Facebook and 5 MB at X, so the larger
// covers rendered as cards with no image at all. Cropped to exactly the
// 1200x630 the og:image:width/height tags below declare. format=origin rather
// than webp: these are fetched once per share by a scraper, not by readers, so
// the bytes hardly matter next to universal scraper support.
const OBJECT_MARKER = "/storage/v1/object/public/";
const RENDER_MARKER = "/storage/v1/render/image/public/";
const OG_W = 1200;
const OG_H = 630;

const ogRendition = (url: string): string => {
  if (!url.includes(OBJECT_MARKER)) return url;
  if (/\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i.test(url)) return url;
  const [base, query] = url.replace(OBJECT_MARKER, RENDER_MARKER).split("?");
  const params = new URLSearchParams(query);
  params.set("width", String(OG_W));
  params.set("height", String(OG_H));
  params.set("resize", "cover");
  params.set("quality", "75");
  params.set("format", "origin");
  return `${base}?${params.toString()}`;
};

// Mirrors src/lib/article-utils.ts:articleCoverUrl — videos never fall back
// to media_url (that's the video file itself, useless as og:image).
const coverUrl = (article: ArticleRow): string => {
  if (article.type === "video") {
    return article.poster_url || `${SITE_URL}/og-image.jpg`;
  }
  if (article.type === "carousel") {
    return article.poster_url || article.media_urls?.[0] || article.media_url || `${SITE_URL}/og-image.jpg`;
  }
  return article.media_url || article.poster_url || `${SITE_URL}/og-image.jpg`;
};

const fetchArticle = async (id: string): Promise<ArticleRow | null> => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;

  const endpoint =
    `${supabaseUrl}/rest/v1/articles` +
    `?id=eq.${encodeURIComponent(id)}` +
    `&is_published=eq.true` +
    `&select=id,title_en,title_ro,content_en,content_ro,type,media_url,poster_url,media_urls,created_at,updated_at` +
    `&limit=1`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(endpoint, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as ArticleRow[];
    return rows[0] ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const buildHtml = (article: ArticleRow, language: "en" | "ro"): string => {
  // Serve the shared link in the language it was shared in. A /ro/article/x
  // link previously rendered an English card, because the middleware had no
  // notion of locale and always reached for the *_en columns first.
  const primaryTitle = language === "ro" ? article.title_ro : article.title_en;
  const fallbackTitle = language === "ro" ? article.title_en : article.title_ro;
  const primaryBody = language === "ro" ? article.content_ro : article.content_en;
  const fallbackBody = language === "ro" ? article.content_en : article.content_ro;

  const title = escapeHtml(primaryTitle || fallbackTitle || SITE_NAME);
  const description = escapeHtml(
    excerpt(primaryBody || fallbackBody || "", 160) ||
      (language === "ro"
        ? "Povestiri vizuale despre România — cultură, istorie, tradiții și locuri ascunse."
        : "Visual storytelling about Romania — culture, history, traditions, and hidden gems.")
  );
  const image = escapeHtml(ogRendition(coverUrl(article)));
  const enUrl = `${SITE_URL}/article/${article.id}`;
  const roUrl = `${SITE_URL}/ro/article/${article.id}`;
  const url = escapeHtml(language === "ro" ? roUrl : enUrl);
  const published = article.created_at ?? "";
  const modified = article.updated_at || article.created_at || "";

  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8" />
<title>${title} — ${SITE_NAME}</title>
<meta name="description" content="${description}" />
<link rel="canonical" href="${url}" />
<link rel="alternate" hreflang="en" href="${escapeHtml(enUrl)}" />
<link rel="alternate" hreflang="ro" href="${escapeHtml(roUrl)}" />
<link rel="alternate" hreflang="x-default" href="${escapeHtml(enUrl)}" />
<meta property="og:type" content="article" />
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${description}" />
<meta property="og:image" content="${image}" />
<meta property="og:image:width" content="${OG_W}" />
<meta property="og:image:height" content="${OG_H}" />
<meta property="og:url" content="${url}" />
<meta property="og:site_name" content="${SITE_NAME}" />
<meta property="og:locale" content="${language === "ro" ? "ro_RO" : "en_US"}" />
<meta property="og:locale:alternate" content="${language === "ro" ? "en_US" : "ro_RO"}" />
${published ? `<meta property="article:published_time" content="${escapeHtml(published)}" />` : ""}
${modified ? `<meta property="article:modified_time" content="${escapeHtml(modified)}" />` : ""}
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${title}" />
<meta name="twitter:description" content="${description}" />
<meta name="twitter:image" content="${image}" />
</head>
<body>
<h1>${title}</h1>
<p>${description}</p>
<p><a href="${url}">Read the full story on ${SITE_NAME}</a></p>
</body>
</html>`;
};

// Mirrors the PageHead of those pages: what a person sees in the tab is what
// the card says. middleware.test.ts fails when the two drift apart.
export const PAGE_CARDS: Record<string, Record<"en" | "ro", { title: string; description: string }>> = {
  "": {
    en: { title: "Stories of Romania", description: "Discover the culture, history, and traditions of Romania through visual stories — articles, films, and picture galleries from many corners of the country." },
    ro: { title: "Povești din România", description: "Descoperă cultura, istoria și tradițiile României prin povești vizuale — articole, filme și galerii de imagini din multe colțuri ale țării." },
  },
  "/map": {
    en: { title: "Story Atlas", description: "Every story in the archive on one map of Romania and one timeline. Filter by shelf, format and century, or follow a curated journey." },
    ro: { title: "Atlasul poveștilor", description: "Toate poveștile arhivei pe o singură hartă a României și o singură cronologie. Filtrează după raft, format și secol sau urmează un traseu." },
  },
  "/categories": {
    en: { title: "Shelves", description: "Browse stories of Romania organized by theme — history, traditions, nature, food, regions, and more." },
    ro: { title: "Rafturi", description: "Răsfoiește poveștile României organizate pe teme — istorie, tradiții, natură, mâncare, regiuni și multe altele." },
  },
  "/my-story": {
    en: { title: "My Story", description: "The story behind The RoStory — why this project exists, who's behind it, and the love for Romania that drives it." },
    ro: { title: "Povestea mea", description: "Povestea din spatele The RoStory — de ce există acest proiect, cine este în spatele lui și dragostea pentru România." },
  },
  "/support": {
    en: { title: "Become a contributor", description: "The RoStory is reader-supported. Your contribution funds field research, the pictures and films, translation, and the slow work of listening." },
    ro: { title: "Devino contribuitor", description: "The RoStory este susținut de cititori. Contribuția ta finanțează cercetarea pe teren, imaginile și filmele, traducerea și munca lentă de a asculta." },
  },
  "/contact-us": {
    en: { title: "Contact Us", description: "Have a question or a story to share? We'd love to hear from you!" },
    ro: { title: "Contactează-ne", description: "Ai o întrebare sau o poveste de împărtășit? Ne-ar plăcea să te ascultăm!" },
  },
  "/privacy": {
    en: { title: "Privacy Policy", description: "How we handle your data, in plain language" },
    ro: { title: "Politica de Confidențialitate", description: "Cum gestionăm datele tale, pe înțelesul tuturor" },
  },
  "/terms": {
    en: { title: "Terms of Service", description: "The agreement between you and The RoStory" },
    ro: { title: "Termeni și Condiții", description: "Acordul dintre tine și The RoStory" },
  },
};

const buildPageHtml = (title: string, description: string, path: string, language: "en" | "ro"): string => {
  const t = escapeHtml(title);
  const d = escapeHtml(description);
  const enUrl = `${SITE_URL}${path || "/"}`;
  const roUrl = `${SITE_URL}/ro${path}`;
  const url = escapeHtml(language === "ro" ? roUrl : enUrl);
  const image = `${SITE_URL}/og-image.jpg`;
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8" />
<title>${t} — ${SITE_NAME}</title>
<meta name="description" content="${d}" />
<link rel="canonical" href="${url}" />
<link rel="alternate" hreflang="en" href="${escapeHtml(enUrl)}" />
<link rel="alternate" hreflang="ro" href="${escapeHtml(roUrl)}" />
<link rel="alternate" hreflang="x-default" href="${escapeHtml(enUrl)}" />
<meta property="og:type" content="website" />
<meta property="og:title" content="${t}" />
<meta property="og:description" content="${d}" />
<meta property="og:image" content="${image}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:url" content="${url}" />
<meta property="og:site_name" content="${SITE_NAME}" />
<meta property="og:locale" content="${language === "ro" ? "ro_RO" : "en_US"}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${t}" />
<meta name="twitter:description" content="${d}" />
<meta name="twitter:image" content="${image}" />
</head>
<body>
<h1>${t}</h1>
<p>${d}</p>
<p><a href="${url}">Open on ${SITE_NAME}</a></p>
</body>
</html>`;
};

const cardResponse = (html: string): Response =>
  new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=3600",
      "X-Robots-Tag": "noindex",
      Vary: "User-Agent",
    },
  });

const fetchShelfName = async (id: string): Promise<{ name_en: string | null; name_ro: string | null } | null> => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/categories?id=eq.${encodeURIComponent(id)}&select=name_en,name_ro&limit=1`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` }, signal: controller.signal },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as { name_en: string | null; name_ro: string | null }[];
    return rows[0] ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

export default async function middleware(request: Request): Promise<Response | undefined> {
  const userAgent = request.headers.get("user-agent") || "";
  if (!PREVIEW_BOT_RE.test(userAgent)) {
    // Humans (and JS-rendering search crawlers) get the SPA as usual.
    return undefined;
  }

  const { pathname } = new URL(request.url);

  const pageMatch = PAGE_PATH_RE.exec(pathname);
  const card = pageMatch ? PAGE_CARDS[pageMatch[2] ?? ""] : undefined;
  if (pageMatch && card) {
    const lang = pageMatch[1] === "ro" ? "ro" : "en";
    return cardResponse(buildPageHtml(card[lang].title, card[lang].description, pageMatch[2] ?? "", lang));
  }
  const shelfMatch = SHELF_PATH_RE.exec(pathname);
  if (shelfMatch) {
    const lang = shelfMatch[1] === "ro" ? "ro" : "en";
    let shelfId: string;
    try { shelfId = decodeURIComponent(shelfMatch[2]); } catch { return undefined; }
    if (!shelfId || shelfId.length > 100) return undefined;
    const shelf = await fetchShelfName(shelfId);
    if (!shelf) return undefined;
    const name = (lang === "ro" ? shelf.name_ro : shelf.name_en) || shelf.name_en || shelf.name_ro || SITE_NAME;
    const description = lang === "ro"
      ? `Povești despre ${name} — descoperă România pe The RoStory.`
      : `Stories about ${name} — explore Romania with The RoStory.`;
    return cardResponse(buildPageHtml(name, description, `/category/${encodeURIComponent(shelfId)}`, lang));
  }

  const match = ARTICLE_PATH_RE.exec(pathname);
  if (!match) return undefined;

  const language = match[1] === "ro" ? "ro" : "en";
  // decodeURIComponent throws URIError on malformed percent-encoding
  // (/article/%, /article/%zz). Uncaught, that returns a 500 to the bot —
  // the one path in this file that wasn't fail-open. A malformed id can't
  // match a row anyway, so treat it exactly like an unknown one.
  let id: string;
  try {
    id = decodeURIComponent(match[2]);
  } catch {
    return undefined;
  }
  if (!id || id.length > 100) return undefined;

  const article = await fetchArticle(id);
  if (!article) return undefined;

  return new Response(buildHtml(article, language), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Let Vercel's CDN absorb repeat bot fetches for an hour; previews
      // don't need to be fresher than that.
      "Cache-Control": "public, max-age=0, s-maxage=3600",
      "X-Robots-Tag": "noindex",
      Vary: "User-Agent",
    },
  });
}

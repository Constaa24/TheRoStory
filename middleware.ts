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

type Lang = "en" | "ro";

type ArticleRow = {
  id: string;
  title_en: string | null;
  title_ro: string | null;
  content_en: string | null;
  content_ro: string | null;
  type: string | null;
  subtype: string | null;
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

/**
 * The site's own excerpt (src/lib/article-utils.ts, excerptText, says why
 * each step is there): middleware.test.ts fails when the two drift apart.
 */
export const excerpt = (raw: string, maxLength: number, poem: boolean): string => {
  let text = raw
    .split(CHAPTER_DELIMITER)
    .map((chapter) => chapter.replace(/^\s*#\s+[^\n]*\n?/, ""))
    .join(poem ? "\n" : " ")
    .replace(/[*_`]/g, "")
    .replace(/[#>]/g, " ");
  if (poem) text = text.trim().replace(/[ \t]*\n\s*/g, " / ");
  text = text.replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength + 1);
  const atWord = /\s/.test(cut) ? cut.replace(/\s+\S*$/, "") : text.slice(0, maxLength);
  return atWord.replace(/[\s.,;:!?/—–-]+$/, "") + "…";
};

// Mirrors src/lib/image-url.ts:storageOgImage. Not imported from there: this
// runs on Vercel's edge runtime, which does not resolve the app's "@/" alias.
//
// Social bots were handed the raw storage object — 7.2 MB for the article I
// measured, against an 8 MB ceiling at Facebook and 5 MB at X, so the larger
// covers rendered as cards with no image at all. Cropped to exactly the size
// the og:image:width/height tags below declare. format=origin rather than
// webp: not every scraper reads webp.
const OBJECT_MARKER = "/storage/v1/object/public/";
const RENDER_MARKER = "/storage/v1/render/image/public/";

type Picture = { url: string; width: number; height: number };
const LARGE = { width: 1200, height: 630 };

// WhatsApp may drop a picture over 600 KB, and most covers are PNGs that
// weigh 1 to 1.7 MB at the large size. At this one all are well under it.
// It is only for WhatsApp, which draws its cards small: the others are sharper
// with the large one. (Signal calls itself WhatsApp too.)
const WHATSAPP_RE = /whatsapp/i;
const SMALL = { width: 600, height: 315 };

const ogRendition = (url: string, size: typeof LARGE): Picture => {
  if (!url.includes(OBJECT_MARKER) || /\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i.test(url)) return { url, ...LARGE };
  const [base, query] = url.replace(OBJECT_MARKER, RENDER_MARKER).split("?");
  const params = new URLSearchParams(query);
  params.set("width", String(size.width));
  params.set("height", String(size.height));
  params.set("resize", "cover");
  params.set("quality", "75");
  params.set("format", "origin");
  return { url: `${base}?${params.toString()}`, ...size };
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

/** One row from the public API, or null: when anything is wrong the site answers instead. */
const fetchRow = async <T>(query: string): Promise<T | null> => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/${query}&limit=1`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as T[];
    return rows[0] ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const fetchArticle = (id: string) => fetchRow<ArticleRow>(
  `articles?id=eq.${encodeURIComponent(id)}&is_published=eq.true` +
  "&select=id,title_en,title_ro,content_en,content_ro,type,subtype,media_url,poster_url,media_urls,created_at,updated_at",
);

const fetchShelfName = (id: string) => fetchRow<{ name_en: string | null; name_ro: string | null }>(
  `categories?id=eq.${encodeURIComponent(id)}&select=name_en,name_ro`,
);

type Card = {
  title: string;
  description: string;
  image: Picture;
  /** The address without its language: "/article/x", or "" for the home page. */
  path: string;
  language: Lang;
  /** What the link on the card's own page says. */
  open: string;
  story?: { published: string; modified: string };
};

const cardHtml = ({ title, description, image, path, language, open, story }: Card): string => {
  const t = escapeHtml(title);
  const d = escapeHtml(description);
  const img = escapeHtml(image.url);
  const enUrl = escapeHtml(`${SITE_URL}${path || "/"}`);
  const roUrl = escapeHtml(`${SITE_URL}/ro${path}`);
  const url = language === "ro" ? roUrl : enUrl;
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8" />
<title>${t} - ${SITE_NAME}</title>
<meta name="description" content="${d}" />
<link rel="canonical" href="${url}" />
<link rel="alternate" hreflang="en" href="${enUrl}" />
<link rel="alternate" hreflang="ro" href="${roUrl}" />
<link rel="alternate" hreflang="x-default" href="${enUrl}" />
<meta property="og:type" content="${story ? "article" : "website"}" />
<meta property="og:title" content="${t}" />
<meta property="og:description" content="${d}" />
<meta property="og:image" content="${img}" />
<meta property="og:image:width" content="${image.width}" />
<meta property="og:image:height" content="${image.height}" />
<meta property="og:image:alt" content="${t}" />
<meta property="og:url" content="${url}" />
<meta property="og:site_name" content="${SITE_NAME}" />
<meta property="og:locale" content="${language === "ro" ? "ro_RO" : "en_US"}" />
<meta property="og:locale:alternate" content="${language === "ro" ? "en_US" : "ro_RO"}" />
${story?.published ? `<meta property="article:published_time" content="${escapeHtml(story.published)}" />` : ""}
${story?.modified ? `<meta property="article:modified_time" content="${escapeHtml(story.modified)}" />` : ""}
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${t}" />
<meta name="twitter:description" content="${d}" />
<meta name="twitter:image" content="${img}" />
<meta name="twitter:image:alt" content="${t}" />
</head>
<body>
<h1>${t}</h1>
<p>${d}</p>
<p><a href="${url}">${escapeHtml(open)}</a></p>
</body>
</html>`;
};

// The language the link was shared in comes first; a story missing that
// translation falls back to the other one.
const articleCard = (article: ArticleRow, language: Lang, size: typeof LARGE): string => {
  const [title, otherTitle, body, otherBody] = language === "ro"
    ? [article.title_ro, article.title_en, article.content_ro, article.content_en]
    : [article.title_en, article.title_ro, article.content_en, article.content_ro];
  return cardHtml({
    title: title || otherTitle || SITE_NAME,
    description: excerpt(body || otherBody || "", 160, article.subtype === "poetry") ||
      (language === "ro"
        ? "Povestiri vizuale despre România — cultură, istorie, tradiții și locuri ascunse."
        : "Visual storytelling about Romania — culture, history, traditions, and hidden gems."),
    image: ogRendition(coverUrl(article), size),
    path: `/article/${article.id}`,
    language,
    open: language === "ro" ? `Citește povestea pe ${SITE_NAME}` : `Read the full story on ${SITE_NAME}`,
    story: { published: article.created_at ?? "", modified: article.updated_at || article.created_at || "" },
  });
};

const pageCard = (title: string, description: string, path: string, language: Lang): string => cardHtml({
  title, description, path, language,
  image: { url: `${SITE_URL}/og-image.jpg`, ...LARGE },
  open: language === "ro" ? `Deschide pe ${SITE_NAME}` : `Open on ${SITE_NAME}`,
});

// Mirrors the PageHead of those pages: what a person sees in the tab is what
// the card says. middleware.test.ts fails when the two drift apart.
export const PAGE_CARDS: Record<string, Record<Lang, { title: string; description: string }>> = {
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
    en: { title: "Become a supporter", description: "Every contribution directly supports our visual storytelling, web hosting, careful fact-checking, and the unhurried work of listening to every story." },
    ro: { title: "Devino susținător", description: "Fiecare contribuție susține direct producția vizuală, găzduirea platformei, verificarea informațiilor și timpul necesar pentru a asculta fiecare poveste." },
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

const cardResponse = (html: string): Response =>
  new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Vercel's CDN answers repeat bots for an hour; a preview need not be
      // fresher than that.
      "Cache-Control": "public, max-age=0, s-maxage=3600",
      "X-Robots-Tag": "noindex",
      Vary: "User-Agent",
    },
  });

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
    return cardResponse(pageCard(card[lang].title, card[lang].description, pageMatch[2] ?? "", lang));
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
    return cardResponse(pageCard(name, description, `/category/${encodeURIComponent(shelfId)}`, lang));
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

  return cardResponse(articleCard(article, language, WHATSAPP_RE.test(userAgent) ? SMALL : LARGE));
}

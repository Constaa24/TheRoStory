import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { getLocalized, type Article } from "@/lib/data/story";
import { fetchJourneyStop, fetchPublicArticle, incrementView, takePrefetchedArticle, type JourneyStop } from "@/lib/data/archive";
import { useLanguage } from "@/hooks/use-language";
import { useAuth } from "@/hooks/use-auth";
import { EditorialArticle } from "@/components/organisms/EditorialArticle";
import { logError, toJsonLd } from "@/lib/utils";
import { articleCoverUrl, articleExcerpt } from "@/lib/article-utils";
import { storageImage } from "@/lib/image-url";
import { PageHead } from "@/components/layout/PageHead";
import { LoadError } from "@/components/ui/load-error";
import NotFound from "@/pages/NotFound";
import { SITE_NAME, SITE_URL } from "@/lib/constants";
import { localizedPath } from "@/lib/locale";

/** How long a story that has arrived waits for its journey, at most. */
const JOURNEY_WAIT_MS = 500;

const ArticleDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { language } = useLanguage();
  const { user, isAdmin, isLoading: authLoading } = useAuth();
  const [article, setArticle] = useState<Article | null>(null);
  const [views, setViews] = useState(0);
  // undefined: not known in time, so the story page looks for it itself.
  const [journeyStop, setJourneyStop] = useState<JourneyStop | null | undefined>(undefined);
  // A film's length, which only its file knows (for the structured data).
  const [runtime, setRuntime] = useState<{ id: string; seconds: number } | null>(null);
  const onRuntime = useCallback((seconds: number) => { if (id) setRuntime({ id, seconds }); }, [id]);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // Bumped by "Try again" to run the load once more.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setIsLoading(true);
    setNotFound(false);
    setLoadFailed(false);

    (async () => {
      try {
        // Usually already under way: main.tsx asks for the story in the
        // address bar at boot (see prefetchPublicArticle). A retry always
        // asks afresh.
        const prefetched = attempt === 0 ? takePrefetchedArticle(id) : undefined;
        // Asked for at the same moment as the story, so it is normally here
        // first; the strip it fills sits above the title, and adding it
        // afterwards pushed the whole story down.
        const journey = fetchJourneyStop(id).catch(() => null);
        const { article, views } = await (prefetched ?? fetchPublicArticle(id));
        if (cancelled) return;
        if (article) {
          const stop = await Promise.race([
            journey,
            new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), JOURNEY_WAIT_MS)),
          ]);
          if (cancelled) return;
          setJourneyStop(stop);
          setArticle(article);
          setViews(views);
          // Count the view only once we know the article exists and is
          // published — firing earlier counted drafts and produced noise
          // for nonexistent ids. (The RPC also guards server-side now.)
          // The count itself waits for the sign-in check (see below).
        } else {
          // The article is genuinely absent — deleted, or unpublished since
          // the link was shared. Render NotFound in place rather than
          // navigating away: bouncing to "/" left the reader on the homepage
          // with no explanation, and left Google with a 200-status redirect
          // to the homepage (a soft 404) instead of the noindex that
          // NotFound carries. The URL stays honest too, so a reload doesn't
          // silently land somewhere else.
          setNotFound(true);
        }
      } catch (error) {
        if (cancelled) return;
        // A fetch *failure* is different from an absent article — the story
        // may well exist and Supabase is simply unreachable — so it is not a
        // 404. It used to send the reader back where they came from, which
        // for a shared link meant the home page, with no word of what went
        // wrong and the link gone from the address bar. Now the page stays,
        // says so, and offers to try again.
        logError("ArticleDetail.fetchArticle", error);
        setLoadFailed(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [id, attempt]);

  // A view is a reader's. The editors' own visits (checking a story, or
  // opening it from the desk) and the author's would only inflate the count,
  // so they wait for the sign-in check and are then left out.
  const countedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!article || authLoading || countedRef.current === article.id) return;
    countedRef.current = article.id;
    if (isAdmin || (user?.id && user.id === article.userId)) return;
    incrementView(article.id);
  }, [article, authLoading, isAdmin, user?.id]);

  if (isLoading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div role="status" className="font-display italic text-2xl" style={{ color: 'var(--gold)' }}>
          {language === 'en' ? 'Opening the page…' : 'Se deschide pagina…'}
        </div>
      </div>
    );
  }

  if (notFound) return <NotFound />;

  if (loadFailed) {
    return (
      <div className="ed-container rs-in" style={{ minHeight: "60vh" }}>
        <LoadError
          message={language === "en"
            ? "This story could not be opened right now. It is usually a passing connection problem."
            : "Povestea nu a putut fi deschisă acum. De obicei este o problemă temporară de conexiune."}
          onRetry={() => setAttempt((n) => n + 1)}
        />
        <p className="text-center m-0" style={{ marginTop: -40 }}>
          <button type="button" className="rs-word" onClick={() => (window.history.state?.idx ? navigate(-1) : navigate("/"))}>
            {language === "en" ? "← Go back" : "← Înapoi"}
          </button>
        </p>
      </div>
    );
  }

  if (!article) return null;

  const title = getLocalized(article, "title", language);
  // articleExcerpt strips the |||CHAPTER||| delimiter — substring() leaked
  // it into the meta description of multi-chapter stories.
  const description = articleExcerpt(article, language, 160);
  const imageUrl = articleCoverUrl(article) || `${SITE_URL}/og-image.jpg`;
  // The rendition the page itself shows, not the writer's multi-megabyte
  // original (api/sitemap.ts lists the same one).
  const pictureUrl = storageImage(imageUrl, "feature");
  // Locale-prefixed: the Romanian rendering of a story is its own indexable
  // URL and must be self-canonical, not point at the English one.
  const articlePath = `/article/${article.id}`;
  const articleUrl = `${SITE_URL}${localizedPath(language, articlePath)}`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: title,
    description,
    image: pictureUrl,
    datePublished: article.createdAt,
    dateModified: article.updatedAt || article.createdAt,
    inLanguage: language === "en" ? "en" : "ro",
    mainEntityOfPage: { "@type": "WebPage", "@id": articleUrl },
    // Stories are written by the archive itself; naming an author keeps
    // search engines from showing the Article as author-less. A poem is its
    // poet's, who is named on the page but not in a column of its own.
    ...(article.subtype === "poetry" ? {} : { author: { "@type": "Organization", name: SITE_NAME, url: SITE_URL } }),
    publisher: {
      "@type": "Organization",
      name: SITE_NAME,
      logo: { "@type": "ImageObject", url: `${SITE_URL}/logo.png` },
    },
  };

  // A film is also described as a video, so a search result can say so.
  const videoUrl = article.type === "video" ? article.mediaUrl : null;
  const videoLd = videoUrl ? {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: title,
    description: description || title,
    thumbnailUrl: article.posterUrl ? storageImage(article.posterUrl, "feature") : pictureUrl,
    uploadDate: article.createdAt,
    contentUrl: videoUrl,
    // ISO 8601, e.g. PT2M7S.
    ...(runtime?.id === article.id && runtime.seconds >= 1
      ? { duration: `PT${Math.floor(runtime.seconds / 60)}M${Math.floor(runtime.seconds % 60)}S` }
      : {}),
    inLanguage: language === "en" ? "en" : "ro",
  } : null;

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: language === "en" ? "Home" : "Acasă", item: `${SITE_URL}${localizedPath(language, "/")}` },
      { "@type": "ListItem", position: 2, name: title, item: articleUrl },
    ],
  };

  return (
    <>
      {/* Routed through PageHead like every other page rather than
          hand-rolling the tags: the local copy had drifted and was missing
          og:image:width/height/alt and twitter:image:alt, which social
          previews use to lay the card out. og:type goes through the prop —
          passing it as a child would emit a second og:type rather than
          replacing PageHead's default. */}
      <PageHead
        title={title}
        description={description}
        imageUrl={imageUrl}
        language={language}
        canonical={articleUrl}
        alternatePath={articlePath}
        ogType="article"
      >
        <meta property="article:published_time" content={article.createdAt} />
        <meta
          property="article:modified_time"
          content={article.updatedAt || article.createdAt}
        />
        <script type="application/ld+json">{toJsonLd(jsonLd)}</script>
        {videoLd && <script type="application/ld+json">{toJsonLd(videoLd)}</script>}
        <script type="application/ld+json">{toJsonLd(breadcrumbLd)}</script>
      </PageHead>
      <EditorialArticle article={article} views={views} journeyStop={journeyStop} onRuntime={onRuntime} />
    </>
  );
};

export default ArticleDetailPage;

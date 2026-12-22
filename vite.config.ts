import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // autoUpdate: when a new SW ships, the old one is replaced on next load
      // without a user prompt. Acceptable here because the SW only caches
      // static shell + a small Supabase storage allowlist; no offline data.
      registerType: 'autoUpdate',
      // `defer`: the registration script used to load as a plain <script> in
      // <head>, render-blocking (~150 ms on a throttled phone) for something
      // that only needs to run after the page is up.
      injectRegister: 'script-defer',
      // The site already ships /site.webmanifest at the root and links to it
      // from index.html. Don't generate another one.
      manifest: false,
      workbox: {
        // Pre-cache hashed app shell assets only. Images/videos are pulled
        // at runtime — see runtimeCaching below.
        // The 8 KB logo is in too, so the header isn't a hole when offline.
        globPatterns: ['**/*.{js,css,html,ico,svg,woff2}', 'logo-128.webp'],
        // The self-hosted fonts (public/fonts) are cached on first use by the
        // rule below instead: precaching would download all ten files —
        // every style and subset, ~650 KB — for a reader who needs three.
        // ...but not the whole application. The pattern above matches every
        // emitted chunk, so a first visit quietly downloaded all 41 of them
        // (~1.3 MB) in the background — including the editorial back office
        // and all three story editors, which only an admin or writer can
        // open, and the map bundle for readers who never leave the homepage.
        // That undoes the route-level code splitting in App.tsx: the chunks
        // were correctly kept out of the initial parse, then shipped anyway.
        //
        // These routes are excluded from the precache and served by the
        // runtime rule below instead: still cached once visited, no longer
        // paid for by everyone. Roughly 220 KB of admin-only code and 170 KB
        // of map leave the first-visit path.
        //
        // Names are the manualChunks / lazy-import chunk names from the
        // rollupOptions block below — keep the two in sync.
        globIgnores: [
          '**/AdminDashboard-*.js',
          '**/TextStoryCreate-*.js',
          '**/VideoStoryCreate-*.js',
          '**/CarouselStoryCreate-*.js',
          '**/StoryPreview-*.js',
          '**/Map-*.js',
          // The Atlas's own stylesheet goes with its code (atlas.css,
          // imported by Map.tsx): 26 KB that only the map needs.
          '**/Map-*.css',
          '**/map-*.js',
          '**/motion-*.js',
          // The fields the three story editors share (see manualChunks):
          // left unnamed, Rollup called the chunk after whichever module it
          // met first, so no pattern here could follow it.
          '**/editor-*.js',
          'fonts/**',
        ],
        // The auth callback exchanges PKCE codes against Supabase and must
        // hit the network — never serve a cached HTML shell here. Same for
        // anything under /admin/ where a stale shell could mismatch the
        // current role. /sitemap.xml is served by api/sitemap.ts: crawlers
        // never run a service worker so they always got the real XML, but
        // without this a human opening the URL in an SW-controlled tab is
        // handed the SPA shell instead.
        // `(?:\/ro)?` on the app routes: locales live at /auth/callback and
        // /ro/auth/callback (see lib/locale.ts), and a denylist that only
        // knew the English spelling would hand the Romanian PKCE callback and
        // the Romanian admin routes a cached shell — exactly the failures
        // these entries exist to prevent. /sitemap.xml has no locale twin.
        navigateFallbackDenylist: [
          /^(?:\/ro)?\/auth\/callback/,
          /^(?:\/ro)?\/admin/,
          // A file asked for by name (the sitemap, robots.txt, a picture
          // opened in its own tab) is a file, not a page of the site.
          /\/[^/]+\.[a-z\d]{2,5}$/i,
        ],
        // Don't fetch a navigation fallback for cross-origin requests.
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            // The route chunks held back from the precache by globIgnores.
            // They still get cached — just on first use rather than for
            // everyone up front. CacheFirst is safe because the filenames are
            // content-hashed: a new build produces a new URL, so a cached
            // entry can never be stale, only orphaned (and the expiration
            // below reaps those).
            urlPattern: ({ url, sameOrigin }) =>
              !!sameOrigin && /^\/assets\/.*\.(?:js|css)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'route-chunks',
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Videos in Supabase storage MUST bypass the SW cache entirely.
            // Workbox's StaleWhileRevalidate fetches the full body and serves
            // 200 OK from cache, but <video> elements issue Range requests
            // and expect 206 Partial Content. Caching breaks playback.
            // NetworkOnly lets the request flow straight through to the
            // network so the browser can negotiate ranges normally.
            urlPattern: ({ url }) =>
              /supabase\.co\/storage\/v1\/object\/public\//.test(url.href) &&
              /\.(mp4|webm|mov|m4v|ogv)(\?|$)/i.test(url.pathname),
            handler: 'NetworkOnly',
          },
          {
            // Public Supabase storage assets (article images, posters, avatars).
            // Stale-while-revalidate gives instant repeat loads without
            // serving forever-stale media. Videos are excluded above.
            // Shorter TTL than before so admin previews of draft media
            // don't linger client-side for a week on shared devices.
            //
            // Matches BOTH storage paths. Images now come from
            // `render/image/public/` (resized on demand — see lib/image-url.ts)
            // while videos and any untransformed object still come from
            // `object/public/`. A pattern covering only the latter would leave
            // every resized image uncached, so repeat visits would re-fetch
            // the whole set. maxEntries is raised because one source image can
            // legitimately occupy several cache entries, one per requested
            // width (the query string is part of the cache key).
            urlPattern: /^https:\/\/.*\.supabase\.co\/storage\/v1\/(?:object|render\/image)\/public\/.*/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'supabase-storage',
              // 1 hour: balance between repeat-visit speed and not pinning
              // unpublished draft media in the cache for days.
              expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // The self-hosted fonts. Their names carry the font's version
            // (scripts/fetch-fonts.mjs), so a cached file is never stale.
            urlPattern: ({ url, sameOrigin }) =>
              !!sameOrigin && /^\/fonts\/.*\.woff2$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'fonts',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      // Disable the SW in dev so we don't fight Vite's HMR.
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    // Drop public source maps. The previous 'hidden' setting still wrote .map
    // files to /assets which Vercel deploys publicly — anyone could grab them
    // by guessing /assets/*.map. Set to true and upload to Sentry instead if
    // you need them for monitoring.
    sourcemap: false,
    target: 'es2020',
    rollupOptions: {
      output: {
        // The chunk the three story editors share (their field groups, the
        // form layout, the unsaved-work machinery) is named `editor`, so
        // globIgnores can keep it out of every reader's precache. Left alone,
        // Rollup names it after whichever module it meets first, which no
        // pattern can follow. It is only renamed while every module in it is
        // one of these editor-only files: if a reader's page ever shares it,
        // it keeps its own name and is precached as before, rather than
        // silently leaving a reader's code out of the cache. (A manualChunks
        // rule can't do this: Rollup moves a manual chunk's dependencies in
        // with it, and reader pages then load the editors' chunk.)
        chunkFileNames: (chunk) => {
          const editorOnly =
            chunk.moduleIds.length > 0 &&
            chunk.moduleIds.every((id) =>
              /[\\/]src[\\/](?:components[\\/]organisms[\\/](?:StoryNoteFields|PlaceTimeFields|PublishingFields|StoryDraftUi|FilmExtrasFields)|components[\\/]ui[\\/](?:form-field|unsaved-changes-dialog)|hooks[\\/](?:use-story-draft|use-unsaved-changes)|lib[\\/]atlas[\\/]place-date)\.tsx?$/.test(id)
            );
          return editorOnly ? 'assets/editor-[hash].js' : 'assets/[name]-[hash].js';
        },
        manualChunks(id: string) {
          // The Atlas's geometry (~330 KB of county, border and river paths)
          // is shared by the map page and the story editors' pin picker.
          // Naming its chunk `map` keeps it under the globIgnores rule above,
          // so it is fetched on first use rather than precached for every
          // visitor. Only the geometry: the projection (plate.json, ~1 KB)
          // also serves the story pages' small "where" map and must not drag
          // the geometry along with it.
          if (/[\\/]src[\\/]lib[\\/]atlas[\\/]atlas-geo\.json/.test(id)) return 'map';
          if (!id.includes('node_modules')) return undefined;

          // Heavy or feature-scoped libraries get their own chunks so the
          // landing page doesn't pay for them up-front.
          if (id.includes('framer-motion')) return 'motion';
          if (id.includes('lucide-react')) return 'icons';
          if (id.includes('@radix-ui')) return 'radix';

          if (id.includes('@supabase')) return 'supabase';
          if (
            id.includes('react-router-dom') ||
            id.includes('react-dom') ||
            // Match the bare 'react' package, but not other packages that
            // happen to start with the letters 'react' (react-dom etc.).
            /[\\/]react[\\/]/.test(id)
          ) {
            return 'react-vendor';
          }

          return undefined;
        },
      },
    },
  },
  server: {
    port: 3000,
    strictPort: true,
    // Localhost only. Binding every interface exposed the dev server to the
    // whole network (Vite advisory GHSA-p4f5-76q4-ffq7). To test on a phone,
    // start it with DEV_HOST=1 on a network you trust. Vite's default
    // allowedHosts stays active either way (DNS-rebinding check).
    // 127.0.0.1 rather than "localhost", which can mean ::1 only: the e2e
    // suite and the CI preview reach the server at 127.0.0.1. (`vite
    // preview` inherits this.)
    host: process.env.DEV_HOST === "1" ? true : "127.0.0.1",
  }
});

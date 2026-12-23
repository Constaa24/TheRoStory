# The RoStory

A bilingual (English / Romanian) visual storytelling platform dedicated to showcasing Romania's culture, history, traditions, and hidden gems.

## About

The RoStory was born from a desire to correct misconceptions and limited perceptions of Romania encountered abroad. The platform educates people about Romania's rich history, breathtaking nature, warm culture, and unexpected contributions to science and innovation.

## Tech Stack

- **Framework:** React 19 + TypeScript
- **Build Tool:** Vite 7
- **Routing:** React Router DOM v7
- **Styling:** Tailwind CSS + shadcn/ui (Radix UI primitives)
- **Animation:** plain CSS, off for readers who ask for reduced motion
- **Backend:** Supabase (PostgreSQL, Auth, Storage)
- **Email:** Resend
- **Maps:** a custom SVG map of Romania's 42 counties, drawn from geometry precomputed at build time (d3-geo + TopoJSON in `scripts/generate-atlas-geo.mjs`; only the paths ship)
- **Deployment:** Vercel

## Features

### The Atlas (`/map`)
An SVG map of Romania's 42 counties where every story has a place
and a time. Readers filter by theme and format, scrub a timeline from the
earliest story to today, follow curated journeys stop by stop, and switch to
a list view; every story opens a card that links to it.

### Article System
Three content types, each with its own storybook layout:
- **Text**: multi-chapter prose, as an essay, a short story or a poem (the
  original and its translation side by side). Chapters can carry a dated
  moment ("1383 · The first stones"); with two or more, the story opens with
  a timeline that links to them.
- **Video (films)**: a custom player with a poster, subtitles in English and
  Romanian (uploaded as .srt or .vtt), chapters marked on the progress bar,
  and *Read along*, a transcript under the film that follows playback.
- **Carousel (visual essays)**: picture books with a caption per frame.

Each story has view counts, favorites, sharing, printing, comments, an
optional "About this story" note, and related and nearby stories.

### Bilingual Support
Full English and Romanian translations throughout the entire interface.

### Authentication
Email/password and Google OAuth sign-in. Role-based access control with admin, writer, and reader roles.

### Admin Dashboard
Full CMS for managing articles, categories, and users. Supports creating and editing all three story types with media uploads to Supabase Storage.

### Category Browser
Browse stories organized by thematic categories with article counts and filtering.

## Pages

| Route | Description |
|---|---|
| `/` | Home: the hero, the newest stories, a filterable grid, and a random story |
| `/map` | The Atlas: stories by place and time, themes, journeys, list view |
| `/categories` | Category browser with story counts |
| `/category/:id` | Stories within a single category |
| `/article/:id` | A story, in the storybook layout for its kind (essay, short story, poem, visual essay, film) |
| `/my-story` | About page explaining the creator's mission |
| `/support` | Donation page for supporting the project |
| `/contact-us` | Contact form powered by Resend |
| `/profile` | User profile management and favorites |
| `/auth` | Sign in, sign up, and password recovery |
| `/reset-password` | Password reset (recovery-link landing) |
| `/newsletter/confirm` | Newsletter double opt-in confirmation |
| `/privacy`, `/terms` | Privacy policy (with cookies, `#cookies`) and terms (with `#pictures`, the AI disclosure) |
| `/admin/*` | Admin dashboard for content and user management |

Every route also exists under `/ro` for Romanian, e.g. `/ro/article/:id`.

## Where things are

| Folder | What it holds |
|---|---|
| `src/pages` | A file for each page |
| `src/components/story`, `organisms`, `ui`, `layout` | What the reader's pages are built from |
| `src/components/atlas`, `src/lib/atlas` | The Atlas: its parts, and the rules behind them |
| `src/components/desk` | The admin dashboard's sections |
| `src/components/editor` | The three story editors: one form, one way of saving, and what each kind of story adds (`text-story.ts`, `visual-essay.ts`, `film-story.ts`) |
| `src/lib/data` | Everything that talks to Supabase, by subject: reading the archive, notes, the shelf of favourites, accounts, uploads, saving a story, the desk |
| `src/styles`, `src/index.css` | The site's stylesheets; the Atlas and the editors have their own beside their parts |
| `api`, `middleware.ts` | On Vercel: the sitemap, and the cards other sites show for a shared link |
| `supabase` | The database (`migrations`) and the edge functions |
| `e2e` | The browser tests; unit tests sit beside what they test |

## Getting Started

```bash
# Navigate to the project directory
cd TheRoStory

# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build
```

## Available Scripts

```bash
npm run dev          # Start Vite dev server
npm run build        # Production build
npm run preview      # Preview production build
npm test             # Unit tests (Vitest)
npm run test:e2e     # Browser tests: accessibility, keyboard, Atlas, features (Playwright)
npm run lint         # Run all linting (TypeScript, ESLint, Stylelint)
npm run lint:types   # TypeScript typecheck (src + middleware.ts/api)
npm run lint:js      # ESLint only
npm run lint:css     # Stylelint only
npm run audit:all    # npm audit over the whole tree, accepted advisories named (see below)
npm run lint:edge    # Type-check the Deno edge functions (requires Deno)
npm run test:edge    # Unit tests of the edge functions' shared code (requires Deno)
npm run icons        # Regenerate the app icons from brand/logo-master.png
npm run atlas:geo    # Regenerate the Atlas county geometry
npm run fonts        # Re-download the self-hosted typefaces
```

`lint:edge` is intentionally outside `npm run lint`: the Supabase edge
functions import via `jsr:` and `https://esm.sh/...` specifiers that `tsc`
cannot resolve, so they need Deno's own checker. It is kept out of
`npm run lint` so the main pipeline doesn't fail on machines without Deno
installed — but CI runs it in its own `edge` job (`.github/workflows/ci.yml`),
so a type error under `supabase/functions/` no longer depends on someone
remembering. Run it locally before deploying changes there:

```bash
npm run lint:edge
```

It runs with an explicit `--config supabase/functions/deno.check.json`,
and that file exists for one reason: `"nodeModulesDir": "none"`. Without
it, Deno sees the `node_modules` at the repo root and insists on resolving
every `npm:` type reference from there. The edge runtime's own type
declarations (`jsr:@supabase/functions-js/edge-runtime.d.ts`) reference
`npm:openai` for the built-in `Supabase.ai` API we don't use, so the check
died with `Could not find a matching package for 'npm:openai'` before it
type-checked a single line of our code. The functions are a Deno project
that merely lives inside an npm project; they should never read that
`node_modules`. The config name is deliberately not `deno.json` so the
Supabase CLI's deploy path — which references import maps by explicit
path in `config.toml` — cannot pick it up.


## Deployment

**A push to `main` is a release, of all three parts at once:**

- **The site.** Vercel builds it and puts it live.
- **The database.** Supabase's GitHub integration applies every new file in
  `supabase/migrations/` to the production database.
- **The edge functions.** The same integration deploys everything in
  `supabase/functions/`.

None of them waits for the checks on GitHub, so run them first: `npm run lint`,
`npm test`, `npm run test:e2e`, and `npm run lint:edge` / `npm run test:edge`
when a function changed. A migration can't be undone by reverting the commit;
try it on a copy of the database rules before pushing.

### New tables and functions are closed by default

Since migration `20261222120000`, a new table, sequence or function in
`public` (and a new function in any schema) is open to nobody but the service
role. Grant what the site needs in the same migration, by name:

```sql
alter table public.example enable row level security;
grant select on public.example to anon, authenticated;
revoke all on function private.example() from public;
grant execute on function private.example() to authenticated;
```

A policy without its grant fails with "permission denied", which shows the
first time the page is opened.

## App icons

**Never edit anything in `public/` by hand.** Every icon is generated:

```bash
npm run icons        # regenerates all eleven from brand/logo-master.png
```

`brand/logo-master.png` (512x512, full lockup — illustration *and* the
"RoStory" wordmark) is the only file a human touches. `scripts/generate-icons.mjs`
derives the rest and prints what it measured.

### Why they are generated

The hand-exported set had two faults, and both came from nothing deriving
anything. Every icon was off-centre by the same amount — the artwork sat 22px
from the left of the 512 canvas and 41px from the right, 54 from the top and
67 from the bottom — because they had been cropped to the canvas rather than
to the art. And they carried the wordmark down to 16x16, where it renders as
an unreadable grey smear, and into the 42px navbar logo, where it duplicated
the typeset "The RoStory" sitting directly beside it.

So the icons use the **mark** — the illustration alone. Apple's HIG and
Android's icon guidance both advise against text in app icons, because it is
illegible at the sizes they actually render; the site already spells the name
in HTML text next to the logo. The wordmark survives in the master, and in
`og-image.jpg`, which is the one place it is seen large.

The script finds the mark by measuring the master's alpha channel: the widest
fully-transparent horizontal band inside the artwork is the gutter between
illustration and wordmark, and everything above it is the mark. Nothing is
hardcoded, so re-drawing the logo re-derives the crop. Hardcoding those rows
would reintroduce the drift this replaces.

### The Google Search favicon

`favicon-96x96.png` exists only for Google. Search picks among the icons a page
declares in `<link rel="icon">` / `apple-touch-icon` — it does **not** read the
web app manifest — and it documents wanting a favicon that is a multiple of
48px square. Before this, nothing declared qualified: 16 and 32 are not
multiples of 48, apple-touch is 180, and the `android-chrome-192` that would
have been ideal was manifest-only and therefore invisible to it. Google was
rendering the icon upscaled and soft at 128px as a result.

Search also masks the favicon to a **circle**, so anything beyond the inscribed
circle is cut. That is why this one is drawn at 0.88 rather than full bleed:
measured, its furthest ink sits at 43px against a 48px radius. The 16 and 32
stay full-bleed because browser tab strips are square and every pixel counts
at that size — and they were measured too, at 7.91/8 and 16.14/16, so the
circle costs them nothing either.

**Google caches favicons on its own schedule.** A deploy does not update the
one in search results; expect days to weeks. Requesting indexing on the
homepage in Search Console is the only way to nudge it.

### Two things that are not arbitrary

`apple-touch-icon.png` and `maskable-icon-512x512.png` are **opaque**, on the
manifest's own `background_color`. iOS composites transparency onto black and
applies its own mask; Android crops maskable icons to an OS-chosen shape
(circle, squircle, teardrop) and transparent corners show through as holes.

The maskable icon is drawn at 64% because Android's safe zone is a circle of
radius 40% — 205px of 512. At that scale the mark is 327x208, whose
half-diagonal is 194px, inside 205 with room to spare. Raising the fill past
roughly 0.68 starts clipping corners on a circular mask.


## Edge function secrets

The seven Supabase edge functions read their configuration from Supabase's own
secret store, not from `.env`. Three are injected automatically on every
project (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`);
the six below (one optional) must be set by hand, and nothing in the build or the deploy
fails if they are missing. The site keeps serving, the forms keep accepting
input, and the mail silently never arrives — so they are listed here rather
than left to be rediscovered.

| Secret | Used by | What breaks without it |
|---|---|---|
| `RESEND_API_KEY` | contact-email, newsletter-subscribe, newsletter-confirm, newsletter-dispatch, admin-api | All outbound mail; account deletion stops removing the Resend contact |
| `CONTACT_FROM_EMAIL` | contact-email, newsletter-subscribe, newsletter-dispatch | Contact form, and the newsletter's sender when `NEWSLETTER_FROM_EMAIL` is unset |
| `CONTACT_TO_EMAIL` | contact-email | Where the contact form delivers |
| `NEWSLETTER_FROM_EMAIL` | newsletter-subscribe, newsletter-dispatch | Newsletter double opt-in mail and the dispatch |
| `NEWSLETTER_SEGMENT_ID` | newsletter-confirm, newsletter-dispatch | Optional: pins the Resend segment a dispatch goes to. Without it, the account's only segment, or the one named for the newsletter |
| `RESEND_WEBHOOK_SECRET` | newsletter-webhook | Svix signature check — every webhook is rejected, so unsubscribes stop syncing back |

Set them against the linked project:

```bash
supabase secrets set RESEND_API_KEY=re_...
supabase secrets set CONTACT_FROM_EMAIL="The RoStory <hello@therostory.com>"
supabase secrets set CONTACT_TO_EMAIL=you@example.com
supabase secrets set NEWSLETTER_FROM_EMAIL="The RoStory <hello@therostory.com>"
supabase secrets set RESEND_WEBHOOK_SECRET=whsec_...
```

`supabase secrets list` shows which are present (values are returned as
digests, never in clear). The `CONTACT_FROM_EMAIL` / `NEWSLETTER_FROM_EMAIL`
addresses must be on a domain verified in Resend or delivery fails at the
provider, not here.

## Dependency advisories

`npm audit --omit=dev` reports **0 vulnerabilities**: nothing a reader
downloads has a known advisory. Keep it that way; CI fails on any.

The full tree, build tools included, is checked by `npm run audit:all`
(`scripts/audit.mjs`). It fails on every advisory except those in its
`ACCEPTED` list, each with the reason it can't reach a reader and a date to
look at it again. `npm audit` itself has no way to acknowledge an advisory,
so without the list CI is either red for good or loosened for everything.

The list is empty: the last entry (`picomatch`, GHSA-fc5q-39xc-vjpf) was
patched in December 2026.

## Browser tests in CI

The `e2e` job in `.github/workflows/ci.yml` runs the Playwright suite
(accessibility with axe, keyboard paths, the Atlas, story features, the
editors' unsaved copy) on a desktop and a phone, and a short round on an
iPhone in Safari's engine (`e2e/iphone.spec.ts`). It reads the live archive,
so it needs two repository secrets (Settings → Secrets and variables →
Actions): `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, the same public
values as `.env`. They are set on this repository; if they are ever removed the job says so and passes. The suite
writes nothing: every write, a counted view included, is answered in the
browser.

### Build tooling — `overrides` in package.json (November 2026)

Three advisories sat in the dev tree with no upgrade that fixed them, because
the latest releases of the tools that pull them in still require the
vulnerable versions. All three are build-time only; none reaches the bundle.
`overrides` fixes them underneath the tools:

| Package | Advisory | Pulled in by | Override |
|---|---|---|---|
| `minimatch` | GHSA-g3hv-75wg-m249 (DoS), `<11.0.1` | ESLint 10.14, typescript-eslint 8.72, workbox's `glob` | `^11.0.3` |
| `glob` | GHSA-3g3m-2fjr-6pw4, `9.0.0–14.0.1` | `workbox-build` 7.4 (vite-plugin-pwa) | `^14.0.3` |
| `deepmerge` | GHSA-gcqx-w48m-w2h4 (prototype poisoning), `4.2.0–4.3.1` | `@rollup/plugin-node-resolve` (workbox-build) | `vendor/deepmerge` |

`minimatch` 11 keeps 10's export shape, and `glob` 14 is the patched release
of the API workbox already uses; the build and the service worker it emits
are unchanged.

`deepmerge` has **no** patched release: 4.3.1 is the latest and is affected.
Downgrading below 4.2.0 would satisfy the scanner while removing the
prototype guard 4.2.0 added, so instead `vendor/deepmerge` is upstream 4.3.1
with the one fix — a `"__proto__"` key is written as an own property instead
of being assigned, which replaced the merged object's prototype. It is a
devDependency (`file:`) that the override references as `$deepmerge`; a
`file:` spec placed directly in `overrides` makes `npm ci` reject the
lockfile. `src/lib/vendor-deepmerge.test.ts` checks the attack fails and that
merging is otherwise identical.

Remove each override when the tools that need it ship patched versions
(`npm ls minimatch glob deepmerge` shows who still asks for what).

### react-router — GHSA-qwww-vcr4-c8h2 — resolved, keep 7.18.2 or newer

This section used to argue at length that the advisory didn't apply to us,
because the vulnerable code path was React Router's RSC-mode server handler
and this app is a client-rendered SPA in declarative mode. That reasoning
was sound and is no longer needed: the advisory's range is
`>=7.12.0 <7.18.2`, and the project runs **7.18.2**, the release that
patched it.

Worth knowing rather than deleting outright, because 7.18.2 is not an
incidental version number. It is also the fix floor for several other
advisories in the 7.x line — inefficient route matching (DoS), arbitrary
constructor injection via `deserializeErrors()`, the backslash open-redirect
bypass, and RSCErrorHandler protocol validation all require `>=7.18.0`, and
this one requires `.2`. The `^7.18.2` range in `package.json` is what keeps
an `npm install` from ever walking back below that floor — don't loosen it
to `^7` and don't pin it downward.

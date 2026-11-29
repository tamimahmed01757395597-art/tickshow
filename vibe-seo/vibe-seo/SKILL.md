---
name: vibe-seo
description: Make a vibe-coded website show up on Google and in AI search (ChatGPT, Perplexity, Gemini). Audits the codebase and applies 20 fixes — server rendering, sitemap, robots.txt, noindex, redirects, 404s, canonicals, meta, H1s, schema, breadcrumbs, internal links, images, Core Web Vitals, content quality, author/E-E-A-T, backlinks. Use when the user says "Google isn't showing my site", "my site isn't indexed", "fix my SEO", "SEO audit", or "why am I not ranking".
---

# Vibe SEO — get a vibe-coded site indexed and ranking

You are fixing the SEO of a site that was built fast with an AI coding tool. These sites usually look fine in a browser and are invisible to Google, for a small set of repeating reasons: the page is an empty `<div>` until JavaScript runs, there is no sitemap, a leftover `noindex` or `Disallow: /` is blocking crawlers, and every page has the same title.

Work in the order below. The order matters: the first eight fixes decide whether Google can see the site **at all**. Polishing meta descriptions on a page Google cannot render is wasted work.

## How to run this

1. **Find the stack first.** Read `package.json` and the folder layout. Name the framework (Next.js App Router / Pages Router, Vite + React SPA, Astro, Remix, SvelteKit, Nuxt, plain HTML) and where routes live. Every fix below has a different shape per framework; do not write Next.js code into a Vite app.
2. **Audit before you edit.** Run the checks in each section and build one table: `# | fix | status (ok / missing / broken) | evidence (file:line or URL)`. Show the user the table before changing anything.
3. **Fix in order, in small commits.** One fix (or one tight group) per commit, so a bad change is easy to revert.
4. **Verify from the outside.** A fix is done when the *served HTML* proves it — `curl` the page and read the response — not when the code looks right.
5. **Tell the user what only they can do.** Search Console verification, backlinks, and real author details need a human. List those at the end with exact steps; never fake them.

Ask the user only for what you cannot find: the production domain, the one keyword or topic each main page should rank for, and whether the site has a physical location.

### The one test that explains most "Google can't see my site" cases

```bash
curl -sL https://DOMAIN/ | head -c 3000
curl -sL -A "Googlebot" https://DOMAIN/some-inner-page | grep -i -E "<title>|<h1|canonical|noindex"
```

If the body is `<div id="root"></div>` plus script tags, the content does not exist for crawlers that skip or delay JavaScript. Google may render it days later; most AI crawlers (GPTBot, ClaudeBot, PerplexityBot) never run JavaScript at all. Fix #1 first.

---

## Part A — Can Google see the site at all? (fixes 1–8)

### 1. Render it on the server

**Why:** content, title, meta tags, canonical and structured data must be in the first HTML response.

**Check:** the `curl` test above, on the homepage and two inner pages. Look for the page's real text, a unique `<title>`, and the `<h1>`.

**Fix by stack:**
- **Next.js App Router** — pages are server components by default. Find `"use client"` at the top of page or layout files and push it down into the small interactive leaf components. Data that is fetched in `useEffect` and then rendered as main content must move to the server component.
- **Vite / CRA single-page app** — this is the hard case. In order of preference: migrate marketing and content routes to a framework with SSR/SSG (Next.js, Astro, React Router framework mode); or prerender the public routes at build time (`vite-plugin-prerender`, `vike`, `react-snap`). Keep the logged-in app client-rendered; it should not be indexed anyway.
- **Astro / SvelteKit / Nuxt / Remix** — already server-rendered; check that no page opted out (`ssr: false`, `client:only` wrapping the whole page).

Static generation beats per-request rendering for content pages: generate at build time and revalidate on a schedule.

**Verify:** `curl` again. The text a visitor reads must be in the response.

### 2. Generate a sitemap

**Why:** it is how Google finds pages nothing links to yet.

**Check:** `curl -sI https://DOMAIN/sitemap.xml`. It must return 200 and list every public URL as an absolute `https://` address.

**Fix:** generate it **from the same data that creates the routes** (the blog post list, the product array, the CMS query) so new pages appear automatically. A hand-written sitemap is out of date the day after it ships. Next.js: `app/sitemap.ts`. Astro: `@astrojs/sitemap`. Others: a build script that writes `public/sitemap.xml`.

Rules: only canonical, indexable, 200-status URLs. No redirects, no `noindex` pages, no `/api`, no auth pages. Set `lastModified` from real data, not `new Date()` on every build — a sitemap where everything changed today teaches Google to ignore the field. Over 50,000 URLs, split into a sitemap index.

**Trick:** add a second **image sitemap** for blog covers and product shots. Most small sites skip it, and image search is far less competitive.

### 3. Submit it to Search Console

**You cannot do this for the user.** Prepare everything, then hand over these steps:

1. Go to search.google.com/search-console → Add property → **Domain** property (covers http/https and www/non-www in one).
2. Verify with the DNS TXT record it shows. (If they cannot edit DNS: URL-prefix property + HTML tag, which you can add to the `<head>` for them.)
3. Sitemaps → submit `sitemap.xml` (and the image sitemap).
4. URL Inspection → paste the homepage and the three most important pages → **Request indexing**.
5. Do the same at **Bing Webmaster Tools** (it can import from Search Console in one click). ChatGPT search and Copilot lean on Bing's index, so skipping Bing means skipping them.

Tell the user what to expect: first pages indexed in days, not hours. The **Pages** report then says exactly which URLs are excluded and why — that report is the to-do list for the rest of this skill.

### 4. Unblock Googlebot in robots.txt

**Why:** AI builders and staging templates often ship `Disallow: /`. One line hides the whole site.

**Check:** `curl -s https://DOMAIN/robots.txt`. Missing file is fine for crawling but loses the sitemap pointer. `Disallow: /` under `User-agent: *` is the emergency.

**Fix:** serve this shape (Next.js: `app/robots.ts`):

```
User-agent: *
Allow: /
Disallow: /api/
Disallow: /admin/
Disallow: /dashboard/
Disallow: /sign-in
Disallow: /sign-up

Sitemap: https://DOMAIN/sitemap.xml
```

Also check the things that block crawlers outside robots.txt: a "bot fight" or "block AI bots" toggle at the CDN (Cloudflare turns some of these on by default), password protection left on, and auth middleware that redirects every unknown visitor to `/login`. Do **not** block `/_next/`, CSS or JS — Google needs them to render the page.

**Trick — allow the AI crawlers by name.** This is the cheapest AI-search win there is, and most sites miss it:

```
User-agent: GPTBot
User-agent: OAI-SearchBot
User-agent: ChatGPT-User
User-agent: ClaudeBot
User-agent: PerplexityBot
User-agent: Google-Extended
Allow: /
```

Say the trade-off to the user in one line: allowing them means the site can be cited in AI answers, and also that its content feeds those models. Most businesses want the citations.

### 5. Delete the noindex tags

**Why:** a `noindex` tells Google to drop the page. It is the most common leftover from "hide it while I build".

**Check all three places it hides:**
```bash
grep -rn -i "noindex" --include="*.{ts,tsx,js,jsx,astro,vue,svelte,html,json,toml}" . | grep -v node_modules
curl -sI https://DOMAIN/ | grep -i x-robots-tag
curl -s https://DOMAIN/ | grep -i 'name="robots"'
```
In Next.js look for `robots: { index: false }` in a **root layout** — it silently applies to every page. Also look for environment checks that got the condition backwards (`noindex` unless `NODE_ENV === "development"`), and for the hosting platform adding `X-Robots-Tag: noindex` to the production domain by mistake.

**Fix:** remove it from public pages. **Keep** it on pages that should stay out: login, dashboard, checkout, internal search results, thank-you pages, preview deployments.

**Trap:** do not block a page in robots.txt *and* noindex it. If Google cannot crawl the page it never sees the noindex, and the URL can stay in the index.

### 6. Kill the redirect chains

**Why:** each hop wastes crawl budget and leaks link value; chains longer than a few hops get abandoned.

**Check:** all four versions of the domain must reach the final one in **one** hop:
```bash
for u in http://DOMAIN http://www.DOMAIN https://DOMAIN https://www.DOMAIN; do
  curl -sIL -o /dev/null -w "%{url_effective}  hops=%{num_redirects}  %{http_code}\n" "$u"; done
```
Then grep the codebase for internal links that point at a URL which redirects (old slugs, missing or extra trailing slash, `http://`).

**Fix:** pick one canonical form (https, www or not, trailing slash or not) and enforce it in one place. Make every redirect point straight at the final URL. Use **301/308** for permanent moves — a 302/307 tells Google the old URL is still the real one. Update internal links to the final URL so nothing internal redirects at all.

### 7. Fix the 404s

**Check:** crawl the site's own links (Screaming Frog is free up to 500 URLs; or `npx linkinator https://DOMAIN --recurse`). List every internal link that returns 404.

**Fix:** correct the link, or 301 the dead URL to the closest real page (not blanket-redirect everything to the homepage — Google treats that as a soft 404).

**The vibe-coded trap — soft 404s.** A single-page app answers **200** for any path and draws a "not found" screen with JavaScript. Google sees a 200 page with no content and files it as a soft 404, which drags down trust in the whole site.
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://DOMAIN/this-page-does-not-exist-xyz
```
That must print `404`. Next.js: call `notFound()` in dynamic routes when the record is missing and add `app/not-found.tsx`. Make the 404 page useful — search, links to the main sections.

### 8. Add canonical tags

**Why:** `?utm_source=`, `?ref=`, trailing slashes and `www` create several URLs for one page. Without a canonical, Google picks one itself and splits the signals.

**Fix:** every indexable page gets a **self-referencing, absolute** canonical. Next.js: set `metadataBase` once in the root layout, then `alternates: { canonical: "/path" }` per page. Filtered, sorted and paginated variants canonical to the clean URL.

**Traps:** a canonical hardcoded in the root layout makes every page claim to be the homepage — the single most damaging canonical bug, and a common one in generated code. Others: canonical pointing at `localhost` or the preview domain, at a URL that redirects, or at a `noindex` page.

**Verify:** `curl -s URL | grep -i canonical` on three different pages returns three different URLs, each matching the page it is on.

---

## Part B — Does each page say what it is about? (fixes 9–13)

### 9. Write titles and meta descriptions

**Check:** crawl and flag titles that are missing, duplicated, or still the framework default ("Vite + React", "Create Next App").

**Fix:**
- **Title** — the page's main keyword first, under 60 characters, brand at the end through a template (`%s | Brand`). Product and pricing pages: keyword plus the benefit. Unique on every page.
- **Meta description** — 150–160 characters, includes the keyword, written like ad copy with a reason to click. It does not affect ranking; it affects whether the person clicks, which is the point.
- Dynamic routes generate both from real data (`generateMetadata` in Next.js), never one string for all.

Add at the same time: OpenGraph and Twitter card tags (`og:title`, `og:description`, `og:image` at 1200×630, `og:url`, `twitter:card=summary_large_image`) so shared links are not blank, and `robots: max-image-preview:large, max-snippet:-1` so Google may show large previews.

**Trick — match intent before writing.** Search the target keyword and look at what ranks. Blog posts mean people want to learn; product pages mean they want to buy; "best X" lists mean they are comparing. A page in the wrong format does not rank however good its title is.

### 10. One H1 per page

**Check:** `curl -s URL | grep -o -i "<h1" | wc -l` → must be `1`. Generated UIs often have zero (the hero is a styled `<div>`) or five (every section title is an `<h1>`), or the logo is the H1 on every page.

**Fix:** exactly one `<h1>` that says what the page is and carries the keyword — close to the title tag, not identical word for word. Then `<h2>` for sections and `<h3>` under them, in order, never chosen for font size. Style with CSS, structure with tags. This hierarchy is also how AI models decide what a page covers.

### 11. Add FAQ schema (and the rest of the structured data)

**What it is:** JSON-LD in a `<script type="application/ld+json">` tag that states in machine terms what the page is.

**Fix:** add an FAQ section with real questions to key pages — take them from "People also ask" for the keyword, support tickets, and sales calls — and mark it up as `FAQPage`. The questions and answers must be visible on the page, word for word.

**Be honest with the user:** Google now shows FAQ rich results for very few sites, so do not promise the expandable-questions look in search. It is still worth doing: clear question-and-answer blocks are exactly what AI assistants quote, and the markup removes any doubt about what the page says.

Which schema goes where:

| Page | Schema |
|---|---|
| Every page | `Organization`, `BreadcrumbList` |
| Homepage | `WebSite`; `SoftwareApplication` for an app |
| Product / tool page | `Product` or `SoftwareApplication`, `FAQPage` |
| Pricing | `Offer` |
| Blog post | `Article` with headline, dates, author, image |
| Tutorial | `HowTo` |
| Comparison page | `ItemList`, `FAQPage` |
| Local business | `LocalBusiness` with address, hours, geo |

Build each from data through a small helper so it cannot drift from the page.

**Hard rule:** never ship `AggregateRating` or `Review` markup with invented numbers. Google issues manual penalties for it. Add ratings only when they come from real, visible reviews.

**Verify:** Google Rich Results Test and validator.schema.org on each page type.

### 12. Add breadcrumbs

**Fix:** a visible trail (`Home › Blog › Post title`) on every page below the homepage, plus `BreadcrumbList` JSON-LD with the same items. Google shows the trail in the result in place of the raw URL, and every breadcrumb is an internal link back up the tree.

This only works if URLs are organised by topic — `/blog/…`, `/tools/…`, `/vs/…`, `/for/…` — so set that structure now if the site is flat.

### 13. Link the orphan pages

**Why:** a page no other page links to is unlikely to be crawled and will not rank. Internal linking is the best effort-to-result ratio in SEO.

**Check:** compare the sitemap's URL list against the set of URLs reachable by following links from the homepage. Anything in the first list and not the second is an orphan.

**Fix:**
- Every page reachable within three clicks of the homepage.
- A data-driven **"Related" block** (4–6 links) on every content page, so each links to its siblings.
- Links in the body text with descriptive anchor text ("ransomware recovery checklist"), never "click here".
- Every article links down to the product or service page it supports. Traffic with nowhere to convert is a vanity number.
- Use real `<a href>` elements. A `<div onClick={navigate}>` is not a link to a crawler.

**Trick — topic clusters.** Group pages on the same subject, give the group one hub page, and link hub ↔ members. Covering one topic from every angle is what makes Google, and AI models, treat the site as the authority on it. Finish one cluster before starting another; depth on one topic ranks faster than thin coverage of ten.

---

## Part C — Is it fast and accessible? (fixes 14–17)

### 14. Alt text on every image

**Check:** grep for `<img` and image components with missing or empty `alt`.

**Fix:** describe the image to someone who cannot see it, in under about 125 characters, mentioning the keyword only when it truly describes the picture. Decorative images get `alt=""` so screen readers skip them. Do not put the same phrase on every image. Rename files to say what they show (`blue-espresso-machine.webp`, not `IMG_4032.png`).

### 15. Convert images to WebP

**Fix:** serve WebP (or AVIF with a WebP fallback) at the size actually displayed. Next.js: `next/image` with `formats: ["image/avif", "image/webp"]`. Astro: `astro:assets`. Otherwise convert at build time with `sharp` or `cwebp` and use `<picture>` / `srcset`.

Also: set explicit `width` and `height` (this is half of fix #16), lazy-load everything below the fold, and do **not** lazy-load the hero image — preload it and mark it `fetchpriority="high"`. Cache images with a long immutable lifetime.

### 16. Fix the layout shift (CLS)

**Target:** CLS ≤ 0.1, aim for 0.05.

**Usual causes in generated sites, and the fix for each:**
- Images and video without dimensions → set `width`/`height` or `aspect-ratio`.
- Web fonts swapping in → `next/font` or self-hosted fonts with `font-display: swap` and a size-matched fallback.
- Banners, cookie bars and promo strips injected above the content after load → reserve the space, or overlay them.
- Content that appears after a client-side fetch → render it on the server, or give the skeleton the final height.
- Ads and embeds → a fixed-size container.

### 17. Get it loading in under 2 seconds

**Targets:** LCP ≤ 2.5 s (aim for 2.0), INP ≤ 200 ms, CLS ≤ 0.1.

**Measure first:** `npx lighthouse https://DOMAIN --only-categories=performance --form-factor=mobile`, plus PageSpeed Insights for real-user data. Fix what the report names; do not guess.

**The usual wins, biggest first:**
1. Server-render or statically generate the page (fix #1 again — it is also the largest speed win).
2. Make the LCP element (usually the hero image or headline) load early: preload it, right-size it, no lazy-loading.
3. Ship less JavaScript: remove unused dependencies, lazy-load anything below the fold or behind a click (charts, editors, modals), replace heavy libraries used for one function.
4. Third-party scripts (analytics, chat widgets, pixels) load after the page is interactive, never in the `<head>` blocking render.
5. Fonts: at most two families, preloaded, subset.
6. A CDN in front of static assets, with compression and long cache lifetimes.

---

## Part D — Is it worth ranking? (fixes 18–20)

### 18. Remove the AI filler

Google does not penalise text for being AI-written. It ignores text that says the same thing as every other page — and that is what unedited AI output is. The fix is not deleting AI text; it is making each page worth reading.

**Check:** flag pages that are thin (under roughly 300 words of real content), near-duplicates of each other (city or keyword swapped into the same template), or made of generic statements with no specifics.

**Fix, per page — improve it, merge it, or remove it:**
- **Improve:** open the top five results for the page's keyword. Note what they all cover (you must too) and what they all miss (your opening). Then add what a model cannot invent: what happened when you actually did the thing, your real numbers, screenshots, an opinion about what is overrated, a named customer example, a quote from someone who knows. Aim to be clearly better than what ranks today.
- **Merge:** several weak pages on one topic become one strong page; 301 the old URLs to it.
- **Remove:** pages with no search demand and no purpose get a 410 or a `noindex`.

**Never write fake experience, fake statistics or fake testimonials to fill the gap.** Ask the user for the real material and leave a marked placeholder where it goes.

**Structure for AI search:** put a direct two-to-three sentence answer straight under each question-style heading, then the detail. That short block is what assistants lift and cite.

### 19. Add an author bio

**Why:** Google's quality guidelines look for Experience, Expertise, Authoritativeness and Trust. An anonymous site with no people behind it scores badly, most of all on health, money and legal topics.

**Fix:**
- A named author with a short bio and photo on every article, linking to an author page (`/authors/name`) that lists their credentials, their articles, and their LinkedIn / X / GitHub.
- `Person` JSON-LD on the author page with `sameAs` links to those profiles; reference it from each article's `Article.author`.
- Visible **published** and **last updated** dates, matching the dates in the schema.
- An About page that says who runs the site, and a Contact page with a real way to reach them. Add privacy and terms pages.

**You need real details from the user** — name, role, real credentials, profile links. Do not invent an author or a credential.

### 20. Earn backlinks (the Forbes one is on you)

A link from another site is a vote of confidence, and it is the one item here that cannot be coded. Do not promise a specific publication. Do not buy links or use link networks — that is how sites get penalised. What you **can** do is build the things that earn links, and write the outreach:

1. **Build something worth linking to.** A free calculator, a template, a small tool, or a page of original data in the site's niche. These are quick to build and are what other sites link to without being asked. Propose three specific ideas for this site and build the best one.
2. **Journalist requests.** The user signs up for Source of Sources, Featured.com or Qwoted and answers questions in their field for about 15 minutes a day. It is a numbers game — many pitches per link — and it is how small sites get into major publications, Forbes included. Draft reusable answer templates for their niche.
3. **Get into the roundups.** Search "best [category] tools" and "[competitor] alternatives". Those list pages are what AI assistants summarise when asked for a recommendation. List the ones that omit the site and draft a short, specific pitch for each.
4. **Easy first links.** Product Hunt, relevant directories, a GitHub README, the user's own social profiles, partners and integrations pages, and unlinked mentions of the brand.

Set the order: publish ten to fifteen good pages first, then start outreach. Links to a thin site do little.

---

## Bonus — get cited in ChatGPT, Perplexity and Gemini

AI search is not a separate discipline. It runs on the same crawling and indexing; everything above is the foundation. On top of that:

- **AI crawlers allowed** in robots.txt (fix #4) and **content in the server HTML** (fix #1) — they do not run JavaScript.
- **`/llms.txt`** at the domain root: a short markdown index of what the site is, its key pages, and links. Add **`/llms-full.txt`** with the full detail — products, pricing, comparisons, FAQs. Generate both from the same data as the sitemap and regenerate when things change; a stale file is worse than none. These are an emerging convention, not a guarantee — present them as cheap and low-risk, not as a ranking factor.
- **Bing Webmaster Tools** set up (fix #3).
- **Direct answers under question headings** (fix #18) and **FAQ blocks** (fix #11).
- **Presence in "best of" roundups** (fix #20).
- **Check it:** ask ChatGPT and Perplexity the buying question a customer would ask ("best [category] for [use case]") and see which brands and pages are cited. Those are the real competitors and the outreach list. Search Console cannot see AI-assistant traffic, so repeat this by hand monthly.

**Local business?** The single biggest lever is none of the above: claim the Google Business Profile, fill in every field, and collect and answer reviews. That is what puts a business in the map results for "[category] near me".

---

## Final verification

Run these and paste the results into the report:

```bash
D=https://DOMAIN
curl -s $D/robots.txt
curl -sI $D/sitemap.xml | head -1
curl -s -o /dev/null -w "%{http_code}\n" $D/definitely-not-a-page         # 404
for p in / /pricing /blog; do echo "== $p"; curl -sL $D$p | grep -o -i -E "<title>[^<]*|rel=\"canonical\"[^>]*|name=\"robots\"[^>]*|<h1[^>]*>[^<]*" ; done
curl -sIL -o /dev/null -w "hops=%{num_redirects}\n" http://www.${D#https://}
```

Then: Rich Results Test on one page of each type, Lighthouse mobile on the homepage and one content page, and a full crawl for broken links, duplicate titles and orphans.

## What to hand back

1. The audit table, before and after.
2. What you changed, by commit.
3. **The user's to-do list**, with exact steps: verify Search Console and Bing, submit sitemaps, request indexing, supply real author details and real experience for the pages marked as thin, start journalist requests.
4. **What to expect.** Indexing takes days. Ranking takes weeks to months. In Search Console the first sign is impressions rising before clicks. Pages sitting at positions 5–15 are the fastest wins — improve those first. Nobody can promise "number one by Friday", and any tool or agency that does is not being straight with you.

## Rules you do not break

- Never invent reviews, ratings, statistics, authors, credentials or testimonials.
- Never claim a ranking, a traffic number or a search volume you did not measure. Label estimates as estimates.
- Never `noindex`, delete or redirect a page that is getting traffic without telling the user first.
- Never block CSS or JS from crawlers, and never show crawlers different content from visitors.
- A fix is not done until the served HTML shows it.

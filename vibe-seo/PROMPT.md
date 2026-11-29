# The prompt

Paste this into Claude Code (or Cursor, Codex, any coding agent) at the root of your website's code. Fill in the three lines at the top first.

If you installed the skill (see the bottom of this page), you can just type: `/vibe-seo my domain is example.com`

---

```
My site: https://YOUR-DOMAIN.com
What it is and who it's for: [one sentence]
The main thing I want to be found for: [keyword or topic]

Google isn't showing my site. I want you to audit this codebase and fix its SEO. The goal is that Google and AI search (ChatGPT, Perplexity, Gemini) can crawl, understand and index every public page.

Before you change anything:
1. Read package.json and the folder structure. Tell me which framework this is and where the routes live.
2. Fetch my live pages with curl (homepage plus two inner pages) and check what the raw HTML contains without JavaScript. That is what crawlers see.
3. Give me an audit table for the 20 items below: status (ok / missing / broken) and the evidence (file and line, or the URL and what it returned). Wait for my go-ahead.

Then fix them in this order, one small commit per fix. The first eight decide whether Google can see the site at all, so do not skip ahead.

CAN GOOGLE SEE IT
1. Server rendering — page text, title, meta tags and structured data must be in the first HTML response, not added by JavaScript. If this is a client-only React app, tell me the options (migrate the public pages to SSR/SSG, or prerender them) before doing it.
2. Sitemap — generate sitemap.xml from the same data that creates the routes, so new pages appear on their own. Only canonical, indexable, 200-status URLs. Real lastModified dates.
3. Search Console — you can't do this for me. Give me exact steps to verify the domain, submit the sitemap and request indexing, in Google Search Console and Bing Webmaster Tools.
4. robots.txt — make sure nothing blocks Googlebot (no stray "Disallow: /"), block only private paths (/api, /admin, /dashboard, auth pages), link the sitemap, and allow the AI crawlers by name: GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, PerplexityBot, Google-Extended. Also check for CDN bot-blocking and auth middleware that redirects crawlers to a login page.
5. noindex — find every noindex (meta tags, framework metadata in root layouts, X-Robots-Tag headers, environment checks) and remove it from public pages. Keep it on login, dashboard, checkout and preview deployments.
6. Redirect chains — http, https, www and non-www must each reach the final URL in one hop with a 301/308. Update internal links so none of them point at a URL that redirects.
7. 404s — fix or redirect every broken internal link. Unknown URLs must return a real 404 status, not a 200 page that draws "not found" with JavaScript.
8. Canonical tags — a self-referencing absolute canonical on every indexable page. Check it isn't hardcoded in the root layout so that every page points at the homepage.

DOES EACH PAGE SAY WHAT IT'S ABOUT
9. Titles and meta descriptions — unique per page. Title: keyword first, under 60 characters, brand at the end. Description: 150–160 characters, written to earn the click. Add OpenGraph and Twitter card tags with a 1200×630 image.
10. One H1 per page that says what the page is, then H2/H3 in order. Headings are chosen for structure, not font size.
11. Structured data — JSON-LD built from real data: Organization and BreadcrumbList on every page, FAQPage where there is a real visible FAQ, Article on posts, Product or SoftwareApplication on product pages. Never add rating or review markup with made-up numbers.
12. Breadcrumbs — a visible trail on every page below the homepage, matching the BreadcrumbList markup.
13. Orphan pages — find pages nothing links to. Add a data-driven "Related" block, descriptive in-text links, and a link from every article to the product page it supports. Everything within three clicks of the homepage. Real <a href> links only.

IS IT FAST AND ACCESSIBLE
14. Alt text — real descriptions on every meaningful image, empty alt on decorative ones, descriptive file names.
15. Images — WebP or AVIF, sized to how they're displayed, width and height set, lazy-loaded below the fold. The hero image is preloaded, not lazy-loaded.
16. Layout shift — CLS under 0.1. Reserve space for images, fonts, banners and anything that loads late.
17. Speed — run Lighthouse on mobile first and fix what it names. Targets: LCP under 2.5s, INP under 200ms. Less JavaScript, third-party scripts deferred, fonts preloaded.

IS IT WORTH RANKING
18. Thin content — list pages that are thin, near-duplicates, or generic filler. For each, recommend improve, merge or remove. Don't write fake experience or statistics to pad them; tell me what real material you need from me and leave a marked placeholder.
19. Author and trust — author bio and author page with Person schema, visible published and updated dates, About and Contact pages. Ask me for the real details. Don't invent an author.
20. Backlinks — you can't get these for me. Instead: propose three free tools, templates or data pages for my niche that other sites would link to and build the best one; list the "best [category]" roundup pages that leave me out; and draft the outreach messages.

ALSO, FOR AI SEARCH
- Add /llms.txt (a short index of what the site is and its key pages) and /llms-full.txt (full detail), generated from the same data as the sitemap.
- Under every question-style heading, put a direct two-to-three sentence answer before the detail.

RULES
- Verify every fix by fetching the served HTML with curl, not by reading the code. Show me the output.
- Never invent reviews, ratings, statistics, authors or testimonials.
- Never noindex, delete or redirect a page that might be getting traffic without asking me.
- Don't promise rankings. Tell me honestly what to expect and when.

When you're done, give me: the audit table before and after, what you changed by commit, my own to-do list with exact steps, and what I should watch in Search Console over the next 30 days.
```

---

## Install it as a skill instead

A skill is the same thing in more depth: the reasoning, the traps, and the per-framework fixes for each item. Copy the `vibe-seo` folder to:

- **Claude Code:** `~/.claude/skills/vibe-seo/` (all projects) or `.claude/skills/vibe-seo/` inside one project
- **Cursor:** `.cursor/skills/vibe-seo/`

Start a new session and type `/vibe-seo`.

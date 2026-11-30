import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, "..", "dist");

const rawSiteUrl = (process.env.VITE_SITE_URL ?? process.env.SITE_URL ?? "https://tickshow-three.vercel.app").trim();
const ORIGIN = new URL(rawSiteUrl).origin;

const OG_IMAGE = "/og-image.jpg";

function formatTicketPrice(amount) {
  return Number(amount) === 0 ? "Free" : `৳${Number(amount).toLocaleString("en-US")}`;
}

const NAV = [
  ["/", "Home"],
  ["/events", "Explore events"],
  ["/about", "About us"],
  ["/faqs", "FAQs"],
  ["/contact", "Contact"],
];

const FAQ = [
  {
    q: "How do I get tickets on TickShow?",
    a: "Find an event, open its page, and choose Get tickets for paid events or Register free for free events. You will be asked to sign in first.",
  },
  {
    q: "Where do I find my tickets after registration or payment?",
    a: "Tickets appear in your account under Orders & tickets, and the ticket email contains a private ticket link.",
  },
  {
    q: "Which areas does TickShow cover?",
    a: "TickShow lists events in Manikganj and Dhaka, Bangladesh.",
  },
];

const PAGES = [
  {
    path: "/",
    title: "TickShow | Your City. Your Events. Your Moments.",
    description:
      "Find live music, sports, festivals, theatre and more in Manikganj and Dhaka. Discover what is happening and book tickets on TickShow.",
    h1: "Your city. Your events. Your moments.",
    intro:
      "TickShow helps people in Manikganj and Dhaka discover live music, sports, festivals, theatre, workshops and other events, then book tickets in one place.",
    sections: [
      ["Upcoming events", "Browse the current lineup and open an event for dates, venue and ticket details.", "/events"],
      ["How it works", "Discover an event, sign in, then check out for paid events or register for free events.", "/how-it-works"],
      ["About TickShow", "TickShow is a local event discovery and ticketing site for Manikganj and Dhaka.", "/about"],
    ],
    schema: ["WebSite"],
  },
  {
    path: "/events",
    title: "Explore events in Manikganj & Dhaka | TickShow",
    description:
      "Browse upcoming concerts, sports, festivals, theatre, workshops and business events across Manikganj and Dhaka on TickShow.",
    h1: "Explore events",
    intro: "See what is happening nearby and open an event for the full details and tickets.",
    sections: [
      ["Browse by category", "Filter the lineup by music, sports, festivals, theatre, technology, workshops and more.", "/categories"],
      ["Upcoming shows", "Look ahead at the events coming up in Manikganj and Dhaka.", "/upcoming"],
    ],
  },
  {
    path: "/upcoming",
    title: "Upcoming events in Manikganj & Dhaka | TickShow",
    description: "Look ahead at upcoming shows, games, festivals and gatherings listed on TickShow.",
    h1: "Upcoming events",
    intro: "A forward look at the events coming up across Manikganj and Dhaka.",
    sections: [["See the full lineup", "Browse all visible events on TickShow.", "/events"]],
  },
  {
    path: "/categories",
    title: "Event categories on TickShow",
    description: "Explore TickShow events by category: music, sports, festivals, theatre, technology, workshops and more.",
    h1: "Event categories",
    intro: "Find the kind of event you are looking for, from live music and sports to workshops and business events.",
    sections: [["All events", "Browse every visible event on TickShow.", "/events"]],
  },
  {
    path: "/about",
    title: "About TickShow | Local event discovery in Manikganj",
    description: "Learn what TickShow is: a local event discovery and ticketing site for Manikganj and Dhaka, Bangladesh.",
    h1: "About TickShow",
    intro:
      "TickShow is a small team focused on making it easier to find and book events in Manikganj and Dhaka.",
    sections: [
      ["Contact", "Questions, ideas or a venue we should know about? Use the contact page to send a note.", "/contact"],
      ["How it works", "Discover, book and then show up with your ticket.", "/how-it-works"],
    ],
  },
  {
    path: "/how-it-works",
    title: "How TickShow works | Discover, book, attend",
    description: "Discover an event, sign in, book tickets and attend with a printable ticket from TickShow.",
    h1: "How it works",
    intro: "Three steps from finding something to doing it.",
    sections: [
      ["Discover", "Browse events by date or category.", "/events"],
      ["Book or register", "Sign in, choose your tickets, then check out or register for a free event.", "/events"],
      ["Attend", "Find your emailed ticket in your account and bring it to the event.", "/support"],
    ],
  },
  {
    path: "/contact",
    title: "Contact TickShow",
    description: "Contact TickShow about events, bookings or questions in Manikganj and Dhaka.",
    h1: "Get in touch",
    intro: "Questions, ideas, or a venue we should know about? Send us a note with the form below.",
    sections: [
      ["Direct contact", "For direct enquiries, email {{SUPPORT_EMAIL}}.", "/support"],
      ["Booking support", "Need help with an order or ticket? Visit booking support.", "/support"],
    ],
  },
  {
    path: "/faqs",
    title: "TickShow FAQs | Tickets, orders and events",
    description: "Answers to common TickShow questions about buying tickets and finding your order.",
    h1: "Frequently asked questions",
    intro: "Short answers to the questions people ask most often.",
    faq: FAQ,
    sections: [["Still need help?", "Visit booking support for more help.", "/support"]],
  },
  {
    path: "/help",
    title: "TickShow help center",
    description: "Find help with TickShow events, bookings, tickets and account questions.",
    h1: "Help center",
    intro: "Start with the frequently asked questions or contact the team.",
    sections: [
      ["FAQs", "Read short answers about buying and finding tickets.", "/faqs"],
      ["Booking support", "Get help with an existing order.", "/support"],
    ],
  },
  {
    path: "/support",
    title: "Booking support | TickShow tickets and orders",
    description: "Get help with TickShow orders, ticket delivery and event bookings.",
    h1: "Booking support",
    intro: "If something went wrong with an order or ticket, start here.",
    sections: [
      ["FAQs", "Check the short answers first.", "/faqs"],
      ["Contact", "Send a note with your order reference.", "/contact"],
    ],
  },
  {
    path: "/terms",
    title: "Terms & conditions | TickShow",
    description: "TickShow terms and conditions for using the event discovery and ticketing site.",
    h1: "Terms & conditions",
    intro: "A short summary of the terms for using TickShow.",
    sections: [
      ["Payments", "Checkout currently runs in Stripe TEST MODE. No real money is charged.", "/faqs"],
      ["Contact", "Questions about these terms? Use the contact page or email {{SUPPORT_EMAIL}}.", "/contact"],
    ],
  },
  {
    path: "/privacy",
    title: "Privacy policy | TickShow",
    description: "How TickShow handles account, order and ticket information.",
    h1: "Privacy policy",
    intro: "What TickShow stores and why.",
    sections: [
      [
        "Cookies and storage",
        "TickShow uses Supabase authentication, which keeps a sign-in session in your browser so you can remain logged in. A localStorage preference remembers that you dismissed the cookie notice.",
        "/faqs",
      ],
      [
        "Optional analytics",
        "Optional anonymous page-view analytics may be enabled by the site operator. When enabled, Plausible counts page views without advertising cookies.",
        "/faqs",
      ],
      ["Contact", "Questions about your data? Use the contact page or email {{SUPPORT_EMAIL}}.", "/contact"],
    ],
  },
];

const esc = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const jsonLd = (value) => `<script type="application/ld+json">${JSON.stringify(value).replaceAll("<", "\\u003c")}</script>`;

function breadcrumbs(pathname) {
  if (pathname === "/") return [];
  const segments = pathname.split("/").filter(Boolean);
  const crumbs = [{ name: "Home", url: "/" }];
  if (segments[0] === "event") {
    crumbs.push({ name: "Events", url: "/events" });
  } else if (segments.length === 1) {
    crumbs.push({ name: PAGES.find((page) => page.path === pathname)?.h1 ?? segments[0], url: pathname });
  } else {
    crumbs.push({ name: segments.map((s) => s.replaceAll("-", " ")).join(" "), url: pathname });
  }
  return crumbs;
}

function renderPage(page, events, supportEmail) {
  const withEmail = (text) => String(text ?? "").replaceAll("{{SUPPORT_EMAIL}}", supportEmail);
  const crumbs = breadcrumbs(page.path);
  const breadcrumbHtml = crumbs.length
    ? `<nav class="seo-breadcrumb" aria-label="Breadcrumb">${crumbs
        .map((c, i) => `${i ? " › " : ""}${i === crumbs.length - 1 ? esc(c.name) : `<a href="${esc(c.url)}">${esc(c.name)}</a>`}`)
        .join("")}</nav>`
    : "";

  let body = `${breadcrumbHtml}<h1>${esc(page.h1)}</h1><p class="seo-intro">${esc(withEmail(page.intro))}</p>`;

  if (page.faq) {
    body += `<section><h2>Questions and answers</h2>${page.faq
      .map((item) => `<h3>${esc(withEmail(item.q))}</h3><p>${esc(withEmail(item.a))}</p>`)
      .join("")}</section>`;
  }

  if (page.path === "/events" || page.path === "/upcoming") {
    body += `<section><h2>Events</h2><ul>${events
      .slice(0, 12)
      .map(
        (event) =>
          `<li><a href="/event/${encodeURIComponent(event.slug)}">${esc(event.title)}</a>${event.date_label ? ` — ${esc(event.date_label)}` : ""}</li>`,
      )
      .join("")}</ul></section>`;
  }

  body += page.sections
    .map(
      ([heading, text, href]) =>
        `<section><h2>${esc(withEmail(heading))}</h2><p>${esc(withEmail(text))}</p><p><a href="${esc(href)}">Learn more</a></p></section>`,
    )
    .join("");

  const schema = [
    {
      "@type": "Organization",
      "@id": `${ORIGIN}/#organization`,
      name: "TickShow",
      url: ORIGIN,
      description: "Local event discovery and ticketing for Manikganj and Dhaka, Bangladesh.",
      areaServed: "Manikganj, Dhaka, Bangladesh",
    },
  ];
  if (crumbs.length) {
    schema.push({
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map((crumb, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: crumb.name,
        item: new URL(crumb.url, ORIGIN).toString(),
      })),
    });
  }
  if (page.schema?.includes("WebSite")) {
    schema.push({ "@type": "WebSite", "@id": `${ORIGIN}/#website`, url: ORIGIN, name: "TickShow" });
  }
  if (page.faq) {
    schema.push({
      "@type": "FAQPage",
      mainEntity: page.faq.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    });
  }

  return { body, schema };
}

function renderEvent(event) {
  const title = event.title ?? "Event";
  const description = String(event.about ?? "").trim() || `${title} tickets and event details on TickShow.`;
  const crumbs = breadcrumbs(`/event/${event.slug}`);
  const ticketPrice = formatTicketPrice(event.price_amount);
  const facts = [event.date_label, event.venue, event.city, ticketPrice]
    .filter(Boolean)
    .map(esc)
    .join(" · ");
  const image = event.image_url
    ? `<img src="${esc(event.image_url)}" alt="${esc(event.image_alt || `${title} event poster`)}" width="1200" height="675" />`
    : "";

  const ticketHeading = Number(event.price_amount) === 0 ? "Register free" : "Get tickets";
  const ticketCopy =
    Number(event.price_amount) === 0
      ? "Open the event on TickShow to register. Your free ticket is emailed after registration."
      : "Open the event on TickShow to see ticket availability and complete checkout.";
  const body = `<nav class="seo-breadcrumb" aria-label="Breadcrumb">${crumbs
    .map((c, i) => `${i ? " › " : ""}${i === crumbs.length - 1 ? esc(c.name) : `<a href="${esc(c.url)}">${esc(c.name)}</a>`}`)
    .join("")}</nav><h1>${esc(title)}</h1>${image}${facts ? `<p class="seo-facts">${facts}</p>` : ""}<p class="seo-intro">${esc(description)}</p><section><h2>${ticketHeading}</h2><p>${ticketCopy}</p><p><a href="/events">Browse all events</a></p></section>`;

  const eventSchema = {
    "@type": "Event",
    name: title,
    description,
    url: new URL(`/event/${event.slug}`, ORIGIN).toString(),
  };
  if (event.image_url) eventSchema.image = event.image_url;
  if (event.date_value) eventSchema.startDate = event.date_value;
  eventSchema.isAccessibleForFree = Number(event.price_amount) === 0;
  if (event.venue || event.city) {
    eventSchema.location = { "@type": "Place", name: event.venue || event.city, address: event.city || undefined };
  }

  return {
    body,
    schema: [
      {
        "@type": "Organization",
        "@id": `${ORIGIN}/#organization`,
        name: "TickShow",
        url: ORIGIN,
        description: "Local event discovery and ticketing for Manikganj and Dhaka, Bangladesh.",
        areaServed: "Manikganj, Dhaka, Bangladesh",
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((crumb, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: crumb.name,
          item: new URL(crumb.url, ORIGIN).toString(),
        })),
      },
      eventSchema,
    ],
  };
}

function makeHtml(base, { pathname, title, description, body, schema, image = OG_IMAGE, noindex = false }) {
  const canonical = new URL(pathname, ORIGIN).toString();
  const ogImage = new URL(image, ORIGIN).toString();
  const head = [
    `<link rel="canonical" href="${esc(canonical)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${esc(canonical)}" />`,
    `<meta property="og:image" content="${esc(ogImage)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${esc(ogImage)}" />`,
    `<meta name="robots" content="${noindex ? "noindex,nofollow,noarchive" : "index,follow,max-image-preview:large,max-snippet:-1"}" />`,
    ...schema.map(jsonLd),
    `<style>.seo-snapshot{max-width:960px;margin:32px auto;padding:0 20px;font-family:system-ui,sans-serif;line-height:1.6}.seo-snapshot nav a,.seo-snapshot section a{color:#2f6f2f}.seo-snapshot img{max-width:100%;height:auto}.seo-snapshot h1{font-size:2rem}.seo-snapshot h2{font-size:1.3rem;margin-top:2rem}.seo-breadcrumb{font-size:.9rem;color:#555}</style>`,
  ].join("\n");

  return base
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`)
    .replace(
      /<meta name="description" content="[\s\S]*?" \/>/i,
      `<meta name="description" content="${esc(description)}" />`,
    )
    .replace(/<meta name="robots" content="[\s\S]*?" \/>/i, "")
    .replace("</head>", `${head}\n</head>`)
    .replace('<div id="root"></div>', `<div id="root"><div class="seo-snapshot">${body}</div></div>`);
}

const DEFAULT_SUPPORT_EMAIL = "support@tickshow.com";

async function fetchSupportEmail() {
  const url = (process.env.VITE_SUPABASE_URL ?? "").trim();
  const key = (process.env.VITE_SUPABASE_ANON_KEY ?? "").trim();
  if (!url || !key) return DEFAULT_SUPPORT_EMAIL;
  const endpoint =
    `${url.replace(/\/+$/, "")}/rest/v1/platform_settings` +
    `?select=value&key=eq.public.support_email&is_public=eq.true`;
  try {
    const response = await fetch(endpoint, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!response.ok) return DEFAULT_SUPPORT_EMAIL;
    const rows = await response.json();
    const value = rows?.[0]?.value;
    return typeof value === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)
      ? value
      : DEFAULT_SUPPORT_EMAIL;
  } catch {
    return DEFAULT_SUPPORT_EMAIL;
  }
}

async function fetchEvents() {
  const url = (process.env.VITE_SUPABASE_URL ?? "").trim();
  const key = (process.env.VITE_SUPABASE_ANON_KEY ?? "").trim();
  if (!url || !key) return [];
  const endpoint =
    `${url.replace(/\/+$/, "")}/rest/v1/storefront_events` +
    `?select=slug,title,about,image_url,image_alt,date_label,date_value,venue,city,is_cancelled,updated_at` +
    `&is_visible=eq.true&order=display_order.asc`;
  try {
    const response = await fetch(endpoint, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!response.ok) return [];
    const rows = await response.json();
    return Array.isArray(rows) ? rows.filter((row) => row?.slug && !row.is_cancelled) : [];
  } catch {
    return [];
  }
}

function writeRoute(routePath, html) {
  const relative = routePath === "/" ? "index.html" : `${routePath.replace(/^\//, "")}/index.html`;
  const target = path.resolve(DIST, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, html);
}

export async function prerenderPublic() {
  const base = readFileSync(path.resolve(DIST, "index.html"), "utf8")
    .replaceAll('href="./favicon', 'href="/favicon')
    .replaceAll('href="./site.webmanifest"', 'href="/site.webmanifest"');
  const [events, supportEmail] = await Promise.all([fetchEvents(), fetchSupportEmail()]);

  for (const page of PAGES) {
    const rendered = renderPage(page, events, supportEmail);
    writeRoute(
      page.path,
      makeHtml(base, {
        pathname: page.path,
        title: page.title,
        description: page.description,
        body: rendered.body,
        schema: rendered.schema,
      }),
    );
  }

  const eventRoutes = [];
  for (const event of events) {
    const pathname = `/event/${event.slug}`;
    const rendered = renderEvent(event);
    const title = `${event.title} | TickShow`;
    const description = String(event.about ?? "").trim().slice(0, 155) || `${event.title} tickets on TickShow.`;
    writeRoute(
      pathname,
      makeHtml(base, {
        pathname,
        title,
        description,
        body: rendered.body,
        schema: rendered.schema,
        image: event.image_url || OG_IMAGE,
      }),
    );
    eventRoutes.push({ pathname, title, description, updatedAt: event.updated_at });
  }

  const publicUrls = [...PAGES.map((p) => p.path), ...eventRoutes.map((e) => e.pathname)];
  const sitemap =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    publicUrls
      .map((url) => {
        const event = eventRoutes.find((e) => e.pathname === url);
        const lastmod = event?.updatedAt ? `\n    <lastmod>${esc(event.updatedAt)}</lastmod>` : "";
        return `  <url>\n    <loc>${esc(new URL(url, ORIGIN).toString())}</loc>${lastmod}\n  </url>`;
      })
      .join("\n") +
    `\n</urlset>\n`;

  const imageSitemap =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n` +
    events
      .filter((event) => event.image_url)
      .map(
        (event) =>
          `  <url>\n    <loc>${esc(new URL(`/event/${event.slug}`, ORIGIN).toString())}</loc>\n` +
          `    <image:image>\n      <image:loc>${esc(event.image_url)}</image:loc>\n      <image:title>${esc(event.title)}</image:title>\n    </image:image>\n  </url>`,
      )
      .join("\n") +
    `\n</urlset>\n`;

  const robots = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /auth/callback",
    "Disallow: /supabase/",
    "Disallow: /admin",
    "Disallow: /admin/",
    "Disallow: /staff-access",
    "Disallow: /staff-invite",
    "Disallow: /tickshow-control",
    "Disallow: /tickshow-control/",
    "",
    "User-agent: GPTBot",
    "User-agent: OAI-SearchBot",
    "User-agent: ChatGPT-User",
    "User-agent: ClaudeBot",
    "User-agent: PerplexityBot",
    "User-agent: Google-Extended",
    "Allow: /",
    "",
    `Sitemap: ${new URL("/sitemap.xml", ORIGIN).toString()}`,
    `Sitemap: ${new URL("/image-sitemap.xml", ORIGIN).toString()}`,
    "",
  ].join("\n");

  const llms = [
    "# TickShow",
    "",
    "TickShow is a local event discovery and ticketing site for Manikganj and Dhaka, Bangladesh.",
    "",
    "## Key pages",
    ...publicUrls.map((url) => `- [${url}](${new URL(url, ORIGIN).toString()})`),
    "",
  ].join("\n");

  const llmsFull = [
    "# TickShow — full index",
    "",
    "TickShow helps people in Manikganj and Dhaka discover live music, sports, festivals, theatre, workshops and other events and book tickets.",
    "",
    ...PAGES.flatMap((page) => [`## ${page.h1}`, page.intro, `URL: ${new URL(page.path, ORIGIN).toString()}`, ""]),
    "## Events",
    ...eventRoutes.flatMap((event) => [
      `### ${event.title}`,
      event.description,
      `URL: ${new URL(event.pathname, ORIGIN).toString()}`,
      "",
    ]),
  ].join("\n");

  const notFound = makeHtml(base, {
    pathname: "/404",
    title: "Page not found | TickShow",
    description: "The page you requested could not be found on TickShow.",
    body: `<h1>Page not found</h1><p>That page does not exist. You can still <a href="/">return home</a> or <a href="/events">browse events</a>.</p>`,
    schema: [
      {
        "@type": "Organization",
        "@id": `${ORIGIN}/#organization`,
        name: "TickShow",
        url: ORIGIN,
        description: "Local event discovery and ticketing for Manikganj and Dhaka, Bangladesh.",
        areaServed: "Manikganj, Dhaka, Bangladesh",
      },
    ],
    noindex: true,
  });

  writeFileSync(path.resolve(DIST, "sitemap.xml"), sitemap);
  writeFileSync(path.resolve(DIST, "image-sitemap.xml"), imageSitemap);
  writeFileSync(path.resolve(DIST, "robots.txt"), robots);
  writeFileSync(path.resolve(DIST, "llms.txt"), llms);
  writeFileSync(path.resolve(DIST, "llms-full.txt"), llmsFull);
  writeFileSync(path.resolve(DIST, "404.html"), notFound);
}

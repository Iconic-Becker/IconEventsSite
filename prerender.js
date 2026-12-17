// Renders each route to static HTML after `vite build` so crawlers get real
// content on first request. React hydrates over it in the browser.
//
// Routes and the sitemap are both derived from CASE_STUDIES, so adding an
// event to src/case-studies.js is enough: its page is prerendered and listed
// without touching this file.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { render, preloadRoute } from './dist-ssr/entry-server.js'
import { CASE_STUDIES } from './src/case-studies.js'
import { PRIVACY, TERMS } from './src/legal.js'
import { SERVICE_PAGES, pagePath } from './src/services.js'

const SITE = 'https://www.iconic.events'

// Per route metadata, so the static HTML a crawler receives carries the right
// title and description rather than the homepage's.
const ROUTES = [
  {
    path: '/',
    title: 'Event Production Company Miami & Las Vegas | Iconic Events',
    description:
      'Iconic Events is an event production company in Miami and Las Vegas. We engineer summits, masterminds, and launches for founders and creators.',
    image: '/og/default.jpg',
  },
  {
    path: '/case-studies',
    title: 'Event Production Case Studies for Founders | Iconic Events',
    description:
      'Event production case studies from Iconic Events: how we built summits, masterminds, and launches for founders, creators, and agencies in eight countries.',
    image: '/og/case-studies.jpg',
  },
  ...CASE_STUDIES.map((study) => ({
    path: `/case-studies/${study.slug}`,
    title: study.metaTitle ?? `${study.name} · Case Study · Iconic Events`,
    description: study.metaDescription ?? study.summary,
    image: `/og/${study.slug}.jpg`,
  })),
]

// /nextsteps is prerendered so a refresh or a bookmark resolves, but kept out
// of the sitemap: it is a post-submission confirmation page, marked noindex in
// the page itself and disallowed in robots.txt.
// The enquiry form as its own page, and the short contact page beside it.
ROUTES.push(
  {
    path: '/get-a-quote',
    title: 'Get a Quote | Iconic Events',
    description:
      'Tell Iconic Events about the room you want to build. Event production, stage design and experience architecture for live in person events.',
    image: '/og/default.jpg',
  },
  {
    path: '/about',
    title: 'Event Production Company | Iconic Events',
    description:
      'Iconic Events is an event production company and agency engineering sell-from-stage events that drive membership and sponsorship revenue for founders.',
    image: '/og/default.jpg',
  },
  {
    path: '/faq',
    title: 'Event Production FAQ | Iconic Events',
    description:
      "Common questions about Iconic Events' event production timeline, requirements, and process, from who we work with to what happens after you reach out.",
    image: '/og/default.jpg',
  },
  {
    path: '/contact',
    title: 'Miami Event Production Company | Iconic Events',
    description:
      'Contact Iconic Events, a Miami and Las Vegas event production company, to talk about your next sell-from-stage membership or sponsorship room.',
    image: '/og/default.jpg',
  },
)
// The nav's own pages, so it never sends anyone back to the homepage.
ROUTES.push(
  {
    path: '/services',
    title: 'Event Production Services | Iconic Events',
    description:
      'Strategy, creative, production, content, operations and revenue for live events, under one team and a single line of authority. Iconic Events, event production since 2017.',
    image: '/og/default.jpg',
  },
  // The service pages and the city pages, from the same list the router
  // reads, so a page cannot exist without being prerendered.
  ...SERVICE_PAGES.map((page) => ({
    path: pagePath(page),
    title: page.seoTitle,
    description: page.description,
    image: '/og/default.jpg',
    // A draft stays out of the sitemap and is marked noindex until signed off.
    sitemap: !page.draft,
  })),
  {
    path: '/reviews',
    title: 'Client Reviews | Iconic Events',
    description:
      'What founders and creators say about working with Iconic Events, in their own words, with the event each review comes from.',
    image: '/og/default.jpg',
  },
)

// The privacy policy and terms. Indexed: ad platforms and visitors look for
// them, and Meta checks the privacy policy URL on lead forms.
for (const doc of [PRIVACY, TERMS]) {
  ROUTES.push({ path: doc.path, title: `${doc.title} | Iconic Events`, description: doc.description, image: '/og/default.jpg' })
}

// Every case study photograph on one page, each linked to its event.
ROUTES.push({
  path: '/gallery',
  title: 'Gallery | Iconic Events',
  description:
    'Photographs from the rooms Iconic Events has produced. Stage, light, detail and audience, each linked to its case study.',
  image: '/og/default.jpg',
})

// The vendor sign-up. Indexed: vendors searching for production companies to
// work with should be able to find it.
ROUTES.push({
  path: '/vendors',
  title: 'Vendor sign-up | Iconic Events',
  description:
    'Join the vendor list at Iconic Events. We work with audio visual, lighting, staging, catering, photography and production partners across South Florida and beyond.',
  image: '/og/default.jpg',
})

// The thank you page after an enquiry, where the conversion is counted.
// /nextsteps was its first URL and is kept so anything pointed at it still
// resolves.
ROUTES.push({
  path: '/thank-you',
  title: 'Request confirmed · Iconic Events',
  description:
    'Your request has been received. A director from Iconic Events will be in touch within 48 hours.',
  image: '/og/default.jpg',
  sitemap: false,
})

ROUTES.push({
  path: '/nextsteps',
  title: 'Request confirmed · Iconic Events',
  description:
    'Your request has been received. A director from Iconic Events will be in touch within 48 hours.',
  image: '/og/default.jpg',
  sitemap: false,
})

// Staff check-in. Prerendered so a refresh resolves, kept out of the sitemap,
// and marked noindex. The personal token lives in the query string, so this
// page is also rendered without the analytics tag that would otherwise receive
// that URL.
ROUTES.push({
  path: '/eod',
  title: 'End of day | Iconic Events',
  description: 'Private end of day check-in for the Iconic Events team.',
  image: '/og/default.jpg',
  sitemap: false,
  private: true,
})


const template = fs.readFileSync('dist/index.html', 'utf-8')

// A page split into its own chunk (see src/lib/split-page.jsx) has to be
// fetched before the browser can hydrate it. Naming the chunk in that page's
// head lets the browser fetch it alongside the main bundle rather than after.
const chunk = (name) => fs.readdirSync('dist/assets').find((f) => f.startsWith(`${name}-`) && f.endsWith('.js'))
const SPLIT_CHUNKS = { '/gallery': chunk('GalleryPage') }

const escape = (value) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Without these, a link shared to Slack, WhatsApp or LinkedIn renders as a
// bare URL: no image, no title, no description.
// The card URL carries a short hash of the file. WhatsApp and Slack cache a
// preview by image URL, so a redrawn card would otherwise keep showing the
// old one; a new hash makes them fetch it again.
const cardVersion = (rel) =>
  createHash('sha1').update(fs.readFileSync(`public${rel}`)).digest('hex').slice(0, 8)

function socialTags(route) {
  const url = `${SITE}${route.path}`
  // A case study without its own card yet shares the default rather than a
  // link to a file that does not exist.
  const wanted = route.image ?? '/og/default.jpg'
  const rel = fs.existsSync(`public${wanted}`) ? wanted : '/og/default.jpg'
  const image = `${SITE}${rel}?v=${cardVersion(rel)}`
  return [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Iconic Events" />`,
    `<meta property="og:title" content="${escape(route.title)}" />`,
    `<meta property="og:description" content="${escape(route.description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${escape(route.title)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escape(route.title)}" />`,
    `<meta name="twitter:description" content="${escape(route.description)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
  ].map((tag) => `  ${tag}`).join('\n')
}

// The check-in link carries a token. Drop the tag manager on that page so the
// token is not sent out with the page URL. Other pages keep it.
function withoutAnalytics(html) {
  return html
    .replace(/\s*<!-- Google Tag Manager -->[\s\S]*?<!-- End Google Tag Manager -->/, '')
    .replace(/\s*<!-- Google Tag Manager \(noscript\) -->[\s\S]*?<!-- End Google Tag Manager \(noscript\) -->/, '')
}

for (const route of ROUTES) {
  // A split page's code has to be loaded before it can render to a string.
  await preloadRoute(route.path)
  let html = template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escape(route.title)}</title>`)
    .replace(
      /<meta\s+name="description"[\s\S]*?\/>/,
      `<meta name="description" content="${escape(route.description)}" />`
    )
    .replace(
      '</head>',
      `  <link rel="canonical" href="${SITE}${route.path}" />\n${
        SPLIT_CHUNKS[route.path] ? `  <link rel="modulepreload" crossorigin href="/assets/${SPLIT_CHUNKS[route.path]}" />\n` : ''
      }${socialTags(route)}\n${
        route.sitemap === false
          ? '  <meta name="robots" content="noindex, nofollow" />\n'
          : '  <meta name="robots" content="index, follow" />\n'
      }${route.private ? '  <meta name="referrer" content="no-referrer" />\n' : ''}  </head>`
    )
    .replace('<div id="root"></div>', `<div id="root">${render(route.path)}</div>`)

  if (route.private) html = withoutAnalytics(html)

  // Write both route/index.html and route.html so the extensionless URL
  // resolves on static servers that prefer either convention.
  const files =
    route.path === '/'
      ? ['dist/index.html']
      : [path.join('dist', route.path, 'index.html'), path.join('dist', `${route.path}.html`)]

  for (const file of files) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, html)
    console.log(`prerendered ${route.path} -> ${file}`)
  }
}

// A static host serves 404.html for a path with no file, so the branded
// not-found page reaches anyone who mistypes or follows a dead case study
// link. Without it they would get the host's default error page.
fs.writeFileSync(
  'dist/404.html',
  template
    .replace(/<title>[\s\S]*?<\/title>/, '<title>Page not found · Iconic Events</title>')
    .replace('</head>', '  <meta name="robots" content="noindex" />\n  </head>')
    .replace('<div id="root"></div>', `<div id="root">${render('/case-studies/__not-found__')}</div>`)
)
console.log('wrote dist/404.html')

// Sitemap is generated from the same list, so it can never fall behind the
// routes that actually exist.
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...ROUTES.filter((route) => route.sitemap !== false).map(
    (route) => `  <url>\n    <loc>${SITE}${route.path}</loc>\n  </url>`
  ),
  '</urlset>',
  '',
].join('\n')

fs.writeFileSync('dist/sitemap.xml', sitemap)
console.log(
  `wrote dist/sitemap.xml with ${ROUTES.filter((r) => r.sitemap !== false).length} urls`
)

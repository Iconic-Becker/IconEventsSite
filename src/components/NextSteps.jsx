import { useEffect } from "react"
import { responsive } from "../lib/img.js"
import { CASE_STUDIES, galleryPool } from "../case-studies.js"
import { claimEnquiryConversion } from "../lib/conversion.js"
import SiteFooter from "./SiteFooter.jsx"
import { REVIEWS, VideoReviews } from "./ReviewsPage.jsx"

/* The thank you page a visitor reaches after a successful enquiry, at
   /thank-you. /nextsteps was its first URL and still renders it, so links and
   tags set up against that path keep working.

   Its job is to close the loop, then remind them who they just wrote to:
   the figures the homepage stands behind, clients in their own words, the
   work itself, and the room in photographs. Only approved quotes appear, the
   same ones /reviews carries, so a new one shows here once it is approved. It is also where the
   enquiry conversion is counted: see src/lib/conversion.js. */
export default function NextSteps() {
  // Only studies with a photo to show: a card with no cover reads as broken.
  const cover = (study) => study.media.hero ?? study.media.band ?? study.media.resultLeft
  const studies = CASE_STUDIES.filter(cover).slice(0, 3)
  // The gallery pool takes a frame from each study in turn, so twelve frames
  // span the work rather than one event. Covers used above are skipped.
  const used = new Set(studies.map((study) => cover(study).src))
  const frames = galleryPool().filter((frame) => !used.has(frame.src)).slice(0, 12)

  /* The conversion. Only a visit that follows a confirmed send carries the
     token, so a refresh, a bookmark or a bot counts nothing. Trigger on these
     event names in GTM. generate_lead is GA4's own lead event, which the SEO
     team's reporting expects; enquiry_submitted is kept so nothing already
     wired to it has to change. */
  useEffect(() => {
    if (!claimEnquiryConversion()) return
    window.dataLayer = window.dataLayer || []
    window.dataLayer.push({ event: "enquiry_submitted" })
    window.dataLayer.push({ event: "generate_lead" })
    /* The live GTM container (GTM-PS4743JW) fires its GA4 generate_lead tag
       only on a trigger for "form_submit_success". That event used to come
       from a Custom HTML tag watching #contact for the old on-page
       confirmation text, which no longer exists, so no lead reached GA4.
       Pushing it here, behind the same one-time token, restores the tag
       without a container change. If the container later gets triggers on
       generate_lead or enquiry_submitted directly, drop this line so a lead
       is not counted twice. */
    window.dataLayer.push({ event: "form_submit_success" })
  }, [])

  useEffect(() => {
    document.title = "Request confirmed · Iconic Events"
    const description = document.querySelector('meta[name="description"]')
    if (description) {
      description.setAttribute(
        "content",
        "Your request has been received. A director from Iconic Events will be in touch within 48 hours."
      )
    }
    /* A confirmation page has no business in search results. */
    let robots = document.querySelector('meta[name="robots"]')
    if (!robots) {
      robots = document.createElement("meta")
      robots.setAttribute("name", "robots")
      document.head.appendChild(robots)
    }
    robots.setAttribute("content", "noindex, nofollow")
    return () => robots.setAttribute("content", "index, follow")
  }, [])

  return (
    <main className="min-h-screen bg-onyx text-bone">
      <header className="border-b border-bone/10 bg-onyx">
        <nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-6">
          <a href="/" aria-label="Iconic Events home">
            <img src="/logos/IE_logo_white.png" alt="Iconic Events" className="h-8 w-auto" />
          </a>
          <a href="/" className="font-sans text-xs font-bold uppercase tracking-[0.18em] text-bone/60 hover:text-brass">
            Back to site
          </a>
        </nav>
      </header>

      {/* confirmation */}
      <section className="relative overflow-hidden border-b border-brass/25 py-20 sm:py-28">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.04]"
          style={{ backgroundImage: "url(/images/patterns/pattern-white.webp)", backgroundSize: "420px auto" }}
        />
        <div className="relative mx-auto max-w-6xl px-5 sm:px-6">
          <img src="/logos/IE_sigil_gold.png" alt="" className="h-12 w-auto" />
          <p className="mt-9 font-sans text-xs font-bold uppercase tracking-[0.24em] text-brass">
            Request received
          </p>
          <h1 className="mt-5 max-w-[20ch] font-serif text-5xl font-semibold leading-[0.98] sm:text-8xl">
            Huzzah. We&rsquo;ve got it.
          </h1>
          <p className="mt-7 max-w-[58ch] font-sans text-lg leading-relaxed text-bone/70 sm:text-xl">
            Your brief is with the team. A director will read it and get back to you as soon as we can,
            within 48 hours at the latest.
          </p>
          <p className="mt-4 max-w-[58ch] font-sans text-lg leading-relaxed text-bone/70 sm:text-xl">
            While you wait, hear it from the people we have built rooms for.
          </p>
        </div>
      </section>

      {/* clients, in writing, then on camera */}
      {REVIEWS.length > 0 && (
        <section aria-labelledby="clients" className="bg-bone py-16 text-onyx sm:py-24">
          <div className="mx-auto max-w-4xl px-5 sm:px-6">
            <p className="font-sans text-xs font-bold uppercase tracking-[0.24em] text-tidepool">From our clients</p>
            <h2 id="clients" className="mt-4 font-serif text-4xl font-semibold leading-none sm:text-6xl">
              Don&rsquo;t take our word for it.
            </h2>
            <ul className="mt-12 space-y-16">
              {REVIEWS.map((r) => (
                <li key={r.slug}>
                  <figure>
                    <span aria-hidden="true" className="block font-serif text-7xl leading-none text-brass">&ldquo;</span>
                    <blockquote className="mt-2 font-serif text-2xl leading-snug sm:text-4xl">{r.quote}</blockquote>
                    <figcaption className="mt-8 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t-4 border-tidepool pt-4">
                      <span className="font-sans text-sm font-bold uppercase tracking-[0.14em]">{r.name}</span>
                      {r.title && <span className="font-sans text-sm text-onyx/60">{r.title}</span>}
                      <a
                        href={`/case-studies/${r.slug}`}
                        className="ml-auto font-sans text-xs font-bold uppercase tracking-[0.16em] text-tidepool underline decoration-brass underline-offset-4 transition hover:text-brass"
                      >
                        {r.event} →
                      </a>
                    </figcaption>
                  </figure>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <div className="border-b border-bone/10">
        <VideoReviews />
      </div>

      {/* case studies */}
      <section className="border-b border-bone/10 py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div>
              <p className="font-sans text-xs font-bold uppercase tracking-[0.24em] text-brass">
                The work
              </p>
              <h2 className="mt-4 max-w-[22ch] font-serif text-4xl font-semibold leading-none sm:text-6xl">
                Read how the rooms were built.
              </h2>
            </div>
            <a href="/case-studies" className="font-sans text-xs font-bold uppercase tracking-[0.18em] text-brass hover:text-bone">
              All case studies →
            </a>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-3">
            {studies.map((study) => {
              const image = cover(study)
              return (
                <a
                  key={study.slug}
                  href={`/case-studies/${study.slug}`}
                  className="group relative min-h-[280px] overflow-hidden border border-bone/15"
                >
                  {image && (
                    <img
                      {...responsive(image.src, "(min-width: 768px) 33vw, 90vw")}
                      alt=""
                      loading="lazy"
                      className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-onyx via-onyx/30 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 p-5">
                    <p className="font-sans text-[10px] font-bold uppercase tracking-[0.16em] text-brass">
                      {study.format ?? study.details.client}
                    </p>
                    <h3 className="mt-2 font-serif text-2xl font-semibold">{study.name}</h3>
                  </div>
                </a>
              )
            })}
          </div>
        </div>
      </section>

      {/* gallery */}
      <section className="py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <h2 className="max-w-[22ch] font-serif text-4xl font-semibold leading-none sm:text-6xl">More images from our events.</h2>
            <a href="/gallery" className="font-sans text-xs font-bold uppercase tracking-[0.18em] text-brass hover:text-bone">
              Full gallery →
            </a>
          </div>
          <div className="mt-9 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {frames.map((frame) => (
              <a key={frame.src} href={frame.href} className="group block overflow-hidden">
                <img
                  {...responsive(frame.src, "(min-width: 640px) 33vw, 50vw")}
                  alt={frame.alt ?? `${frame.study}, produced by Iconic Events`}
                  loading="lazy"
                  className="aspect-[4/3] w-full object-cover transition duration-700 group-hover:scale-105"
                />
              </a>
            ))}
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  )
}

import { useEffect, useRef, useState } from "react"
import { sendLead, sendLeadDetails, ENQUIRY_EMAIL } from "../lib/enquiry.js"
import { isReachable } from "../lib/reply-to.js"
import { countEnquiry, countEnquiryDetails, THANK_YOU_PATH } from "../lib/conversion.js"
import { CONTACT_PHONE } from "../lib/contact.js"
import { responsive } from "../lib/img.js"
import Icon from "./Icon.jsx"

/* The enquiry, as a short conversation: four moments, one at a time, and
   only the second is required (Iconic's design, Dec 2026). It replaced a
   fourteen field brief.

   1. What the event is. One tap.
   2. Who to reply to, and where: a name, plus an email or a phone number.
      Continue sends the lead and counts the conversion, because the screen
      promises a person will reply even if the visitor stops here.
   3. When. One tap.
   4. What people should say when they walk out, written into a note that
      assembles itself from the answers above.

   Steps 3 and 4 follow in a second email when answered. Finishing goes to
   /thank-you. Corners stay sharp, as everywhere on the site; only the
   timeline dots are round. The panel is a container: side by side when it has the room,
   stacked when it does not, so the same markup works full width on the
   homepage and inside the half column of /get-a-quote. */

/* Anything sent sooner than this after the panel appeared is a script:
   nobody picks an event and types a name and contact in three seconds. */
const MIN_FILL_MS = 3000

const EVENTS = [
  { label: "Summit or conference", echo: "A summit or conference. Good.", phrase: "a summit or conference" },
  { label: "Launch", echo: "A launch. Good.", phrase: "a launch" },
  { label: "Retreat or mastermind", echo: "A retreat or mastermind. Good.", phrase: "a retreat or mastermind" },
  { label: "Customer or VIP event", echo: "A customer or VIP event. Good.", phrase: "a customer or VIP event" },
  { label: "Not sure yet", echo: "Not sure yet. That is what the call is for.", phrase: null },
]

const TIMINGS = [
  { label: "Next 3 months", phrase: "in the next 3 months" },
  { label: "3 to 6 months", phrase: "3 to 6 months from now" },
  { label: "6 to 12 months", phrase: "6 to 12 months from now" },
  { label: "Later", phrase: "a year or more from now" },
  { label: "Just exploring", phrase: null },
]

const PHOTOS = {
  room: { src: "/images/gallery/g33.webp", pos: "center 45%" },
  crowd: { src: "/images/gallery/g32.webp", pos: "center 35%" },
}

// Warm, low key: the photo sets the room without competing with the question.
const TONE = { filter: "grayscale(1) sepia(0.5) brightness(0.72) contrast(1.05)" }

// Long enough to see the choice land, short enough not to feel like a wait.
const ADVANCE_MS = 320

/* The note in step 4, built from the answers. Returns parts so the answers
   can be set in italic brass, the way the design has it. */
function noteParts(event, timing) {
  const what = event?.phrase ?? "an event"
  if (timing && !timing.phrase) return [["We are exploring "], [what, true], ["."]]
  if (timing) return [["We are planning "], [what, true], [", "], [timing.phrase, true], ["."]]
  return [["We are planning "], [what, true], ["."]]
}

function Photo({ photo }) {
  return (
    <div className="relative h-44 overflow-hidden @3xl:absolute @3xl:inset-y-0 @3xl:left-0 @3xl:h-auto @3xl:w-1/2" aria-hidden="true">
      <img
        {...responsive(photo.src, "(min-width: 1024px) 450px, 100vw")}
        alt=""
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover"
        style={{ ...TONE, objectPosition: photo.pos }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-onyx/40 via-transparent to-onyx @3xl:bg-gradient-to-r @3xl:from-transparent @3xl:via-transparent @3xl:to-onyx/70" />
    </div>
  )
}

function Question({ id, headingRef, echo, children }) {
  return (
    <>
      {echo && <p className="font-serif text-lg italic text-bone/60">{echo}</p>}
      <h3
        id={id}
        ref={headingRef}
        tabIndex={-1}
        className={`font-serif text-4xl font-medium leading-[1.05] text-bone outline-none @3xl:text-5xl ${echo ? "mt-3" : ""}`}
      >
        {children}
      </h3>
    </>
  )
}

function Skip({ onClick, label = "Skip" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-11 px-2 font-sans text-sm text-bone/55 underline-offset-4 transition hover:text-bone hover:underline"
    >
      {label}
    </button>
  )
}

function Pill({ children, disabled, type = "button", onClick }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="group flex min-h-12 w-full items-center justify-center gap-2 bg-brass px-8 font-sans text-sm font-bold text-onyx transition hover:brightness-110 disabled:opacity-60"
    >
      {children}
      {!disabled && <Icon name="arrow" className="h-4 w-4 transition group-hover:translate-x-1" />}
    </button>
  )
}

export default function Conversation() {
  const [step, setStep] = useState(0)
  const [event, setEvent] = useState(null)
  const [name, setName] = useState("")
  const [contact, setContact] = useState("")
  const [timing, setTiming] = useState(null)
  const [outcome, setOutcome] = useState("")
  const [botcheck, setBotcheck] = useState("")
  const [tried, setTried] = useState(false)
  const [status, setStatus] = useState("idle")
  const shownAt = useRef(0)
  const bot = useRef(false)
  const moved = useRef(false)
  const panelRef = useRef(null)
  const headingRef = useRef(null)

  useEffect(() => {
    shownAt.current = Date.now()
  }, [])

  /* After every move but the first render: put focus on the new question, so
     a screen reader announces it, and bring the panel back into view if the
     visitor had scrolled past its top on a phone. */
  useEffect(() => {
    if (!moved.current) return
    const top = panelRef.current?.getBoundingClientRect().top ?? 0
    if (top < 0) panelRef.current.scrollIntoView({ block: "start" })
    headingRef.current?.focus({ preventScroll: true })
  }, [step])

  function go(next) {
    moved.current = true
    setStep(next)
  }

  function pickEvent(option) {
    setEvent(option)
    setTimeout(() => go(1), ADVANCE_MS)
  }

  function pickTiming(option) {
    setTiming(option)
    setTimeout(() => go(3), ADVANCE_MS)
  }

  const nameOk = name.trim().length > 0
  const contactOk = isReachable(contact)

  async function sendContact(e) {
    e.preventDefault()
    setTried(true)
    if (!nameOk || !contactOk) return
    /* Bots: the hidden field is filled, or this came too fast. They carry on
       through the questions as a person would, but nothing is sent, nothing
       is counted, and they never reach /thank-you. */
    if (botcheck || Date.now() - shownAt.current < MIN_FILL_MS) {
      bot.current = true
      go(2)
      return
    }
    setStatus("loading")
    try {
      await sendLead({ name, contact, event: event?.label })
      countEnquiry()
      setStatus("idle")
      go(2)
    } catch (error) {
      console.error("Enquiry failed to send:", error)
      setStatus("error")
    }
  }

  async function finish(withOutcome) {
    const said = withOutcome ? outcome.trim() : ""
    if (bot.current) {
      go(4)
      return
    }
    if (timing || said) {
      setStatus("loading")
      const note = noteParts(event, timing).map(([text]) => text).join("") + (said ? ` People should walk out saying "${said}"` : "")
      try {
        await sendLeadDetails({ name, contact, event: event?.label, timing: timing?.label, outcome: said, note })
        countEnquiryDetails()
      } catch (error) {
        // The lead itself is already in; only the extra answers are lost.
        console.error("Enquiry details failed to send:", error)
      }
    }
    // A full page load, so every pixel sees a plain page view of the URL.
    window.location.assign(THANK_YOU_PATH)
  }

  const photo = step === 0 ? PHOTOS.room : step === 2 ? PHOTOS.crowd : null

  return (
    <section
      ref={panelRef}
      aria-label="Start a conversation"
      className="@container relative scroll-mt-24 overflow-hidden border border-bone/20 bg-onyx text-bone shadow-[0_24px_80px_rgba(0,0,0,0.35)]"
    >
      <div className="relative @3xl:min-h-[36rem]">
        {photo && <Photo photo={photo} />}

        {/* the sigil, and how far along this is */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between px-6 pt-6 @3xl:px-10 @3xl:pt-8">
          <img src="/logos/IE_sigil_gold.png" alt="" className="h-9 w-auto" />
          {step < 4 && (
            <ol className="mt-2 flex w-40 gap-1.5 @3xl:w-[calc(50%-5rem)]" aria-label={`Question ${step + 1} of 4`}>
              {[0, 1, 2, 3].map((i) => (
                <li key={i} className={`h-0.5 flex-1 ${i <= step ? "bg-brass" : "bg-bone/20"}`} />
              ))}
            </ol>
          )}
        </div>

        {step === 0 && (
          <div className="relative px-6 pb-6 pt-6 @3xl:ml-[50%] @3xl:flex @3xl:min-h-[36rem] @3xl:flex-col @3xl:px-10 @3xl:pt-28">
            <Question id="q-event" headingRef={headingRef}>What are you bringing people together for?</Question>
            <ul className="mt-7 space-y-1" aria-labelledby="q-event">
              {EVENTS.map((option) => {
                const chosen = event?.label === option.label
                return (
                  <li key={option.label}>
                    <button
                      type="button"
                      aria-pressed={chosen}
                      onClick={() => pickEvent(option)}
                      className={`flex min-h-12 w-full items-center justify-between px-3.5 text-left font-serif text-xl transition @3xl:text-2xl ${
                        chosen ? "bg-brass text-onyx" : "text-bone/85 hover:bg-bone/[0.06] hover:text-bone"
                      }`}
                    >
                      {option.label}
                      {chosen && <span aria-hidden="true" className="font-sans text-base">&#10003;</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
            <div className="mt-auto flex justify-end pt-6">
              <Skip onClick={() => go(1)} />
            </div>
          </div>
        )}

        {step === 1 && (
          <form onSubmit={sendContact} noValidate className="relative grid gap-8 px-6 pb-6 pt-24 @3xl:min-h-[36rem] @3xl:grid-cols-2 @3xl:items-center @3xl:gap-12 @3xl:px-10 @3xl:pt-24">
            <div>
              <Question id="q-contact" headingRef={headingRef} echo={event?.echo}>
                Who should we reply to, and where?
              </Question>
              <p className="mt-5 font-sans text-sm text-bone/60">
                or call{" "}
                <a href={`tel:${CONTACT_PHONE.tel}`} className="text-brass underline-offset-4 hover:underline">
                  {CONTACT_PHONE.display}
                </a>
              </p>
            </div>
            <div>
              <div className="bg-bone p-6 text-onyx shadow-[0_18px_50px_rgba(0,0,0,0.4)] @3xl:p-7">
                {status === "error" && (
                  <p role="alert" className="mb-5 font-sans text-sm leading-relaxed text-[#a3271f]">
                    That didn&rsquo;t send. Try again, or call {CONTACT_PHONE.display} or email{" "}
                    <a href={`mailto:${ENQUIRY_EMAIL}`} className="underline underline-offset-2">{ENQUIRY_EMAIL}</a>.
                  </p>
                )}
                <label className="block">
                  <span className="sr-only">Your name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    autoComplete="name"
                    required
                    aria-invalid={tried && !nameOk}
                    className="min-h-12 w-full border-b border-onyx/25 bg-transparent font-sans text-base text-onyx placeholder-onyx/50 outline-none transition focus:border-b-2 focus:border-brass focus-visible:outline-none!"
                  />
                </label>
                <label className="mt-3 block">
                  <span className="sr-only">Email or phone</span>
                  <input
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="Email or phone"
                    autoComplete="email"
                    inputMode="email"
                    required
                    aria-invalid={tried && !contactOk}
                    aria-describedby="contact-hint"
                    className="min-h-12 w-full border-b border-onyx/25 bg-transparent font-sans text-base text-onyx placeholder-onyx/50 outline-none transition focus:border-b-2 focus:border-brass focus-visible:outline-none!"
                  />
                </label>
                <p id="contact-hint" className="mt-2 font-sans text-xs text-onyx/60">Personal email is fine.</p>
                {tried && (!nameOk || !contactOk) && (
                  <p role="alert" className="mt-3 font-sans text-sm text-[#a3271f]">
                    {!nameOk ? "Your name, so we know who to ask for." : "An email address or a phone number we can reach you on."}
                  </p>
                )}
                {/* Honeypot. Hidden from people and screen readers; bots fill it. */}
                <input
                  type="checkbox"
                  name="botcheck"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  checked={Boolean(botcheck)}
                  onChange={(e) => setBotcheck(e.target.checked ? "on" : "")}
                  className="hidden"
                />
                <div className="mt-6">
                  <Pill type="submit" disabled={status === "loading"}>
                    {status === "loading" ? "Sending…" : "Continue"}
                  </Pill>
                </div>
              </div>
              <p className="mx-auto mt-5 max-w-sm text-center font-sans text-xs leading-relaxed text-bone/60">
                When you click Continue, we receive your name and contact, so a person can reply even if you stop here.
              </p>
              <p className="mt-4 text-center">
                <a href="/privacy" className="font-sans text-xs text-bone/45 underline-offset-4 hover:text-bone hover:underline">
                  Privacy Policy
                </a>
              </p>
            </div>
          </form>
        )}

        {step === 2 && (
          <div className="relative px-6 pb-6 pt-6 @3xl:ml-[50%] @3xl:flex @3xl:min-h-[36rem] @3xl:flex-col @3xl:px-10 @3xl:pt-28">
            <Question id="q-timing" headingRef={headingRef} echo="Got it. Two more, if you like.">
              When are you thinking?
            </Question>
            <ul className="relative mt-7" aria-labelledby="q-timing">
              <span aria-hidden="true" className="absolute bottom-6 left-[1.05rem] top-6 w-px bg-brass/35" />
              {TIMINGS.map((option) => {
                const chosen = timing?.label === option.label
                return (
                  <li key={option.label}>
                    <button
                      type="button"
                      aria-pressed={chosen}
                      onClick={() => pickTiming(option)}
                      className={`group flex min-h-12 w-full items-center gap-5 text-left font-serif text-xl transition @3xl:text-2xl ${chosen ? "text-bone" : "text-bone/80 hover:text-bone"}`}
                    >
                      <span className="relative flex w-[2.1rem] shrink-0 justify-center" aria-hidden="true">
                        <span
                          className={`block rounded-[9999px] border bg-onyx transition ${
                            chosen ? "h-6 w-6 border-[5px] border-brass shadow-[0_0_18px_rgba(184,153,104,0.6)]" : "h-3 w-3 border-brass group-hover:border-bone"
                          }`}
                        />
                      </span>
                      {option.label}
                    </button>
                  </li>
                )
              })}
            </ul>
            <div className="mt-auto flex justify-end pt-6">
              <Skip onClick={() => go(3)} />
            </div>
          </div>
        )}

        {step === 3 && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              finish(true)
            }}
            className="relative grid gap-8 px-6 pb-6 pt-24 @3xl:min-h-[36rem] @3xl:grid-cols-2 @3xl:items-center @3xl:gap-12 @3xl:px-10 @3xl:pt-24"
          >
            <Question id="q-outcome" headingRef={headingRef}>What should people say when they walk out?</Question>
            <div>
              <div className="bg-bone p-6 text-onyx shadow-[0_18px_50px_rgba(0,0,0,0.4)] @3xl:p-7">
                <p className="font-sans text-[10px] font-bold uppercase tracking-[0.2em] text-brass">Your note so far</p>
                <p className="mt-3 font-serif text-xl leading-snug @3xl:text-2xl">
                  {noteParts(event, timing).map(([text, answer], i) =>
                    answer ? <em key={i} className="text-[#8a6d3f]">{text}</em> : <span key={i}>{text}</span>
                  )}{" "}
                  People should walk out saying
                </p>
                <label className="mt-2 block">
                  <span className="sr-only">What should people say when they walk out?</span>
                  <input
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value)}
                    maxLength={200}
                    placeholder="“I finally know my next move.”"
                    className="min-h-12 w-full border-b border-brass/60 bg-transparent font-serif text-xl italic text-[#8a6d3f] placeholder-onyx/35 outline-none transition focus:border-b-2 focus:border-brass focus-visible:outline-none! @3xl:text-2xl"
                  />
                </label>
                <p className="mt-3 font-sans text-xs text-onyx/60">One line is plenty.</p>
              </div>
              <div className="mt-6">
                <Pill type="submit" disabled={status === "loading"}>
                  {status === "loading" ? "Sending…" : "Add to my note"}
                </Pill>
              </div>
              <div className="mt-3 flex justify-end">
                <Skip onClick={() => finish(false)} label={status === "loading" ? "Sending…" : "Skip"} />
              </div>
            </div>
          </form>
        )}

        {/* Only a bot sees this: people go on to /thank-you. */}
        {step === 4 && (
          <div role="status" className="relative px-6 pb-12 pt-28 @3xl:flex @3xl:min-h-[36rem] @3xl:flex-col @3xl:justify-center @3xl:px-10">
            <h3 ref={headingRef} tabIndex={-1} className="font-serif text-4xl font-medium outline-none @3xl:text-5xl">
              Huzzah. We&rsquo;ve got it.
            </h3>
            <p className="mt-4 font-sans text-base text-bone/65">A director will be in touch within 48 hours.</p>
          </div>
        )}
      </div>
    </section>
  )
}

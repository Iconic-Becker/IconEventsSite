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
   /thank-you.

   One dark surface from edge to edge: no card inside the panel, so it never
   alternates dark and light. Every step has the same skeleton (photo, which
   question this is, the question, the answer, Back and Skip), so the panel
   does not change shape as it moves. The panel is a container: photo beside
   the question when it has the room, a band above it when it does not, so
   the same markup works full width on the homepage and inside the column of
   /get-a-quote. Corners stay sharp, as everywhere on the site. */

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

/* One per question. The photo sets the room for it; `name` is read out with
   the count, so a visitor always knows where they are. */
const STEPS = [
  { name: "The event", photo: { src: "/images/gallery/g33.webp", pos: "center 45%" } },
  { name: "Your details", required: true, photo: { src: "/images/gallery/g26.webp", pos: "center 40%" } },
  { name: "The timing", photo: { src: "/images/gallery/g32.webp", pos: "center 30%" } },
  { name: "The feeling", photo: { src: "/images/gallery/g3.webp", pos: "center 35%" } },
]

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

/* The photos, stacked, the current one faded up. Only the ones seen so far
   and the next are in the page, so the next is already loaded when its
   question arrives and the last two cost nothing to a visitor who never
   gets that far. */
function Photos({ step, seen }) {
  return (
    <div className="relative h-28 overflow-hidden @3xl:h-auto" aria-hidden="true">
      {STEPS.map(({ photo }, i) =>
        i <= seen + 1 ? (
          <img
            key={photo.src}
            {...responsive(photo.src, "(min-width: 1024px) 450px, 100vw")}
            alt=""
            loading="lazy"
            className={`absolute inset-0 h-full w-full object-cover transition-[opacity,scale] duration-[900ms] ease-out motion-reduce:transition-none ${
              i === step || (step > 3 && i === 3) ? "scale-100 opacity-100" : "scale-105 opacity-0"
            }`}
            style={{ ...TONE, objectPosition: photo.pos }}
          />
        ) : null
      )}
      {/* melts into the panel: downward as a band, sideways beside the question */}
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#101615]/30 to-[#101615] @3xl:bg-gradient-to-r @3xl:via-transparent @3xl:to-[#101615]" />
    </div>
  )
}

function Question({ id, headingRef, echo, children }) {
  return (
    <>
      {echo && <p className="mb-3 font-serif text-lg italic text-brass">{echo}</p>}
      <h3
        id={id}
        ref={headingRef}
        tabIndex={-1}
        className="font-serif text-4xl font-medium leading-[1.05] text-bone outline-none @3xl:text-[2.75rem]"
      >
        {children}
      </h3>
    </>
  )
}

/* One tap answers. Each is a full width row with a rule under it and an
   arrow at the end, so it reads as something to press, not a line of text. */
function Options({ options, chosen, onPick, labelledBy }) {
  return (
    <ul className="mt-7 border-t border-bone/15" aria-labelledby={labelledBy}>
      {options.map((option, i) => {
        const on = chosen?.label === option.label
        return (
          <li key={option.label} className="step-row border-b border-bone/15" style={{ animationDelay: `${80 + i * 45}ms` }}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onPick(option)}
              className={`group relative flex min-h-[3.25rem] w-full items-center justify-between gap-4 pr-3 text-left font-serif text-xl transition-all duration-300 @3xl:text-2xl ${
                on ? "bg-brass pl-4 text-onyx" : "pl-1 text-bone/85 hover:bg-bone/[0.05] hover:pl-4 hover:text-bone"
              }`}
            >
              {!on && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-0.5 origin-center scale-y-0 bg-brass transition-transform duration-300 group-hover:scale-y-100"
                />
              )}
              {option.label}
              {on ? (
                <span aria-hidden="true" className="font-sans text-base">&#10003;</span>
              ) : (
                <Icon name="arrow" className="h-4 w-4 shrink-0 text-brass opacity-60 transition duration-300 group-hover:translate-x-1 group-hover:opacity-100" />
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Field({ label, hint, hintId, ...props }) {
  return (
    <label className="block">
      <span className="font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-bone/65">{label}</span>
      <input
        {...props}
        aria-describedby={hint ? hintId : undefined}
        className="mt-2 min-h-12 w-full border border-bone/20 bg-bone/[0.04] px-4 font-sans text-base text-bone outline-none transition focus:border-brass focus:bg-bone/[0.07] focus-visible:outline-none! aria-[invalid=true]:border-[#e8897f]"
      />
      {hint && <span id={hintId} className="mt-2 block font-sans text-xs text-bone/50">{hint}</span>}
    </label>
  )
}

function Quiet({ onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group inline-flex min-h-11 items-center gap-2 font-sans text-xs font-bold uppercase tracking-[0.16em] text-bone/55 transition hover:text-bone"
    >
      {children}
    </button>
  )
}

function Back({ onClick }) {
  return (
    <Quiet onClick={onClick}>
      <Icon name="arrow" className="h-3.5 w-3.5 rotate-180 transition group-hover:-translate-x-1" />
      Back
    </Quiet>
  )
}

function Skip({ onClick, label = "Skip" }) {
  return (
    <Quiet onClick={onClick}>
      {label}
      <Icon name="arrow" className="h-3.5 w-3.5 transition group-hover:translate-x-1" />
    </Quiet>
  )
}

function Pill({ children, disabled, type = "button", onClick }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="group flex min-h-[3.25rem] w-full items-center justify-center gap-2 bg-brass px-8 font-sans text-sm font-bold uppercase tracking-[0.14em] text-onyx transition hover:brightness-110 disabled:opacity-60"
    >
      {children}
      {!disabled && <Icon name="arrow" className="h-4 w-4 transition group-hover:translate-x-1" />}
    </button>
  )
}

/* Back on the left, Skip (or whatever else belongs there) on the right, in
   the same place on every step. */
function Foot({ children }) {
  return <div className="mt-auto flex items-center justify-between gap-4 pt-7">{children}</div>
}

export default function Conversation() {
  const [step, setStep] = useState(0)
  const [seen, setSeen] = useState(0)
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
    setSeen((s) => Math.max(s, next))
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

  const current = STEPS[step]

  return (
    <section
      ref={panelRef}
      aria-label="Start a conversation"
      className="conversation @container relative scroll-mt-24 overflow-hidden border border-bone/15 bg-[#101615] text-bone shadow-[0_30px_90px_rgba(0,0,0,0.55)]"
    >
      {/* How far along: a brass line that grows across the top edge. */}
      <div className="absolute inset-x-0 top-0 z-10 h-[3px] bg-bone/10" aria-hidden="true">
        <div
          className="h-full bg-brass transition-[width] duration-700 ease-out motion-reduce:transition-none"
          style={{ width: `${Math.min(step + 1, 4) * 25}%` }}
        />
      </div>

      <div className="@3xl:grid @3xl:min-h-[38rem] @3xl:grid-cols-2">
        <Photos step={step} seen={seen} />

        <div className="relative flex min-h-[30rem] flex-col px-6 pb-4 pt-5 @3xl:px-10 @3xl:pb-6 @3xl:pt-10">
          {current && (
            <p className="flex items-baseline justify-between gap-4 whitespace-nowrap font-sans text-[11px] font-bold uppercase tracking-[0.2em]">
              <span className="text-brass">
                Question {step + 1} of 4<span className="hidden text-bone/55 @md:inline"> · {current.name}</span>
              </span>
              <span className="tracking-[0.16em] text-bone/45">{current.required ? "Required" : "Optional"}</span>
            </p>
          )}

          {step === 0 && (
            <div key="event" className="step-in mt-7 flex flex-1 flex-col">
              <Question id="q-event" headingRef={headingRef}>What are you bringing people together for?</Question>
              <Options options={EVENTS} chosen={event} onPick={pickEvent} labelledBy="q-event" />
              <Foot>
                <span />
                <Skip onClick={() => go(1)} />
              </Foot>
            </div>
          )}

          {step === 1 && (
            <form key="contact" onSubmit={sendContact} noValidate className="step-in mt-7 flex flex-1 flex-col">
              <Question id="q-contact" headingRef={headingRef} echo={event?.echo}>
                Who should we reply to, and where?
              </Question>
              {status === "error" && (
                <p role="alert" className="mt-6 border-l-2 border-[#e8897f] pl-4 font-sans text-sm leading-relaxed text-[#e8897f]">
                  That didn&rsquo;t send. Try again, or call {CONTACT_PHONE.display} or email{" "}
                  <a href={`mailto:${ENQUIRY_EMAIL}`} className="underline underline-offset-2">{ENQUIRY_EMAIL}</a>.
                </p>
              )}
              <div className="mt-7 space-y-4">
                <Field
                  label="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  required
                  aria-invalid={tried && !nameOk}
                />
                <Field
                  label="Email or phone"
                  hint="Personal email is fine."
                  hintId="contact-hint"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  autoComplete="email"
                  inputMode="email"
                  required
                  aria-invalid={tried && !contactOk}
                />
              </div>
              {tried && (!nameOk || !contactOk) && (
                <p role="alert" className="mt-4 font-sans text-sm text-[#e8897f]">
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
              <p className="mt-4 font-sans text-xs leading-relaxed text-bone/55">
                When you click Continue, we receive your name and contact, so a person can reply even if you stop here.{" "}
                <a href="/privacy" className="text-bone/70 underline underline-offset-4 transition hover:text-bone">
                  Privacy Policy
                </a>
              </p>
              <Foot>
                <Back onClick={() => go(0)} />
                <p className="font-sans text-xs text-bone/55">
                  or call{" "}
                  <a href={`tel:${CONTACT_PHONE.tel}`} className="font-bold text-brass underline-offset-4 hover:underline">
                    {CONTACT_PHONE.display}
                  </a>
                </p>
              </Foot>
            </form>
          )}

          {step === 2 && (
            <div key="timing" className="step-in mt-7 flex flex-1 flex-col">
              <Question id="q-timing" headingRef={headingRef} echo="Got it. Two more, if you like.">
                When are you thinking?
              </Question>
              <Options options={TIMINGS} chosen={timing} onPick={pickTiming} labelledBy="q-timing" />
              <Foot>
                <span />
                <Skip onClick={() => go(3)} />
              </Foot>
            </div>
          )}

          {step === 3 && (
            <form
              key="outcome"
              onSubmit={(e) => {
                e.preventDefault()
                finish(true)
              }}
              className="step-in mt-7 flex flex-1 flex-col"
            >
              <Question id="q-outcome" headingRef={headingRef}>What should people say when they walk out?</Question>
              <div className="mt-7 border-l-2 border-brass pl-5">
                <p className="font-sans text-[10px] font-bold uppercase tracking-[0.2em] text-bone/55">Your note so far</p>
                <p className="mt-3 font-serif text-xl leading-snug text-bone/90 @3xl:text-2xl">
                  {noteParts(event, timing).map(([text, answer], i) =>
                    answer ? <em key={i} className="text-brass">{text}</em> : <span key={i}>{text}</span>
                  )}{" "}
                  People should walk out saying
                </p>
                <label className="mt-1 block">
                  <span className="sr-only">What should people say when they walk out?</span>
                  <input
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value)}
                    maxLength={200}
                    placeholder="“I finally know my next move.”"
                    className="min-h-12 w-full border-b border-bone/30 bg-transparent font-serif text-xl italic text-brass placeholder-bone/35 outline-none transition focus:border-brass focus-visible:outline-none! @3xl:text-2xl"
                  />
                </label>
                <p className="mt-3 font-sans text-xs text-bone/50">One line is plenty.</p>
              </div>
              <div className="mt-7">
                <Pill type="submit" disabled={status === "loading"}>
                  {status === "loading" ? "Sending…" : "Send my note"}
                </Pill>
              </div>
              <Foot>
                <Back onClick={() => go(2)} />
                <Skip onClick={() => finish(false)} label={status === "loading" ? "Sending…" : "Skip and finish"} />
              </Foot>
            </form>
          )}

          {/* Only a bot sees this: people go on to /thank-you. */}
          {step === 4 && (
            <div role="status" className="step-in flex flex-1 flex-col justify-center">
              <h3 ref={headingRef} tabIndex={-1} className="font-serif text-4xl font-medium outline-none @3xl:text-5xl">
                Huzzah. We&rsquo;ve got it.
              </h3>
              <p className="mt-4 font-sans text-base text-bone/65">A director will be in touch within 48 hours.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

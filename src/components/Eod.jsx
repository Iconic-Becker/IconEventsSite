import { useEffect, useRef, useState } from "react"
import { factFor } from "../lib/eod-facts.js"
import { greetingFor } from "../lib/eod-greetings.js"

/* Private end-of-day check-in. The name is the personal link
   (/eod?p=<name>&k=<token>), so there is no name field. Missing or wrong
   tokens show one sentence and nothing else.

   Copy on this page stays short and never uses an em dash. The invalid-link
   sentence matches MSG.invalid in eod.js. */
const INVALID = "This link is not valid. Ask Claire for your personal link."
const TITLE = "End of day | Iconic Events"
const DESCRIPTION = "Private end of day check-in for the Iconic Events team."

const STATUSES = [
  ["done", "Done"],
  ["in progress", "In progress"],
  ["blocked", "Blocked"],
  ["not started", "Not started"],
]

const fieldClass =
  "w-full max-w-full border border-onyx/20 bg-white px-3 py-3 text-left font-sans text-base text-onyx outline-none transition placeholder:text-onyx/40 focus:border-tidepool focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"

function shiftISODate(iso, days) {
  const [year, month, day] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0")
  const dd = String(date.getUTCDate()).padStart(2, "0")
  return `${date.getUTCFullYear()}-${mm}-${dd}`
}

function prettyDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return ""
  const [year, month, day] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day, 12))
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date)
}

function Band({ children }) {
  return (
    <header className="bg-tidepool text-bone">
      <div className="mx-auto w-full max-w-lg px-5 pb-8 pt-6 text-center">
        <img src="/logos/IE_logo_white.png" alt="Iconic Events" className="mx-auto block h-16 w-auto" />
        {children}
      </div>
    </header>
  )
}

function Flame() {
  return (
    <svg viewBox="0 0 24 32" aria-hidden="true" className="mx-auto h-10 w-8 text-brass">
      <path
        fill="currentColor"
        d="M12.2 1.2c.3 3.4-1.6 5.6-3 7.6-1.6 2.2-3.2 4-3.2 7.2 0 4.6 3.2 8 7.2 8 4 0 7-3.2 7-7.4 0-2.6-1-4.6-2.4-6.4-.2 2-1.6 3.2-2.8 3.2-.4-2.8.6-5.2 1.8-7.4C15.4 5.6 14 3.2 12.2 1.2z"
      />
    </svg>
  )
}

function dayWord(count) {
  return count === 1 ? "day" : "days"
}

function Streak({ streak }) {
  const current = streak.current
  const best = streak.best
  const teamTop = streak.teamTop
  return (
    <section
      aria-label={`${current} ${dayWord(current)} streak. Your best is ${best} ${dayWord(best)}. Top streak on the team right now is ${teamTop} ${dayWord(teamTop)}.`}
      className="mx-auto mt-12 max-w-md"
    >
      <Flame />
      <p className="mt-3 font-serif text-5xl font-semibold leading-none text-tidepool">{current}-day streak</p>
      {streak.milestone ? (
        <p className="mt-4 text-balance font-serif text-2xl font-semibold leading-snug text-brass">{streak.milestone}</p>
      ) : null}
      <p className="mt-5 font-sans text-sm text-onyx/70">Your best: {best} {dayWord(best)}</p>
      <p className="mt-1 font-sans text-sm text-onyx/70">Top streak on the team right now: {teamTop} {dayWord(teamTop)}</p>
    </section>
  )
}

function Label({ id, children, hint }) {
  return (
    <div className="mb-2 text-center">
      <label htmlFor={id} className="block font-sans text-xs font-bold uppercase tracking-[0.16em] text-onyx">
        {children}
      </label>
      {hint ? <p className="mt-1 font-sans text-sm leading-relaxed text-onyx/60">{hint}</p> : null}
    </div>
  )
}

export default function Eod() {
  const link = useRef({ p: "", k: "" })
  const [reload, setReload] = useState(0)
  const [view, setView] = useState("loading")
  const [loadError, setLoadError] = useState("")
  const [name, setName] = useState("")
  const [today, setToday] = useState("")
  const [date, setDate] = useState("")
  const [items, setItems] = useState([])
  const [workedOn, setWorkedOn] = useState("")
  const [tomorrow, setTomorrow] = useState("")
  const [energy, setEnergy] = useState(0)
  const [need, setNeed] = useState("")
  const [error, setError] = useState("")
  const [sending, setSending] = useState(false)
  const [streak, setStreak] = useState(null)

  useEffect(() => {
    document.title = TITLE
    const description = document.querySelector('meta[name="description"]')
    if (description) description.setAttribute("content", DESCRIPTION)
    let robots = document.querySelector('meta[name="robots"]')
    if (!robots) {
      robots = document.createElement("meta")
      robots.setAttribute("name", "robots")
      document.head.appendChild(robots)
    }
    robots.setAttribute("content", "noindex, nofollow")
    return () => robots.setAttribute("content", "index, follow")
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    link.current = {
      p: (params.get("p") || "").trim().toLowerCase(),
      k: (params.get("k") || "").trim(),
    }
    let cancelled = false

    async function load() {
      const { p, k } = link.current
      if (!p || !k) {
        if (!cancelled) setView("invalid")
        return
      }
      try {
        const response = await fetch(`/api/eod/items?p=${encodeURIComponent(p)}&k=${encodeURIComponent(k)}`)
        let data = {}
        try {
          data = await response.json()
        } catch {
          data = {}
        }
        if (cancelled) return
        if (response.status === 401 || response.status === 403) {
          setView("invalid")
          return
        }
        if (!response.ok) {
          setLoadError(typeof data.error === "string" ? data.error : "The check-in could not be loaded. Try again in a minute.")
          setView("error")
          return
        }
        setName(data.name || "")
        setToday(data.today || "")
        setDate(data.today || "")
        setItems(
          (data.items || []).map((item) => ({
            item: item.item,
            text: item.text || "",
            status: item.status || "not started",
            note: "",
          }))
        )
        setView("ready")
      } catch {
        if (cancelled) return
        setLoadError("The check-in could not be loaded. Try again in a minute.")
        setView("error")
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [reload])

  function setItemStatus(key, status) {
    setItems((current) => current.map((item) => (item.item === key ? { ...item, status } : item)))
  }

  function setItemNote(key, note) {
    setItems((current) => current.map((item) => (item.item === key ? { ...item, note } : item)))
  }

  async function onSubmit(event) {
    event.preventDefault()
    if (sending) return
    if (!date) {
      setError("Pick a valid day.")
      return
    }
    if (!tomorrow.trim()) {
      setError("Add your top priority for tomorrow.")
      return
    }
    if (!energy) {
      setError("Pick an energy level from 1 to 5.")
      return
    }
    setError("")
    setSending(true)
    try {
      const response = await fetch("/api/eod", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p: link.current.p,
          k: link.current.k,
          date,
          workedOn,
          tomorrow,
          energy,
          need,
          items: items.map(({ item, status, note }) => ({ item, status, note })),
        }),
      })
      let data = {}
      try {
        data = await response.json()
      } catch {
        data = {}
      }
      if (response.status === 401 || response.status === 403) {
        setView("invalid")
        return
      }
      if (!response.ok) {
        setError(typeof data.error === "string" ? data.error : "The check-in could not be saved. Try again in a minute.")
        return
      }
      if (data.name) setName(data.name)
      setStreak(data.streak && Number.isInteger(data.streak.current) ? data.streak : null)
      setView("done")
      window.scrollTo(0, 0)
    } catch {
      setError("The check-in could not be saved. Try again in a minute.")
    } finally {
      setSending(false)
    }
  }

  const greetingDate = prettyDate(date || today)
  const hello = greetingFor(name, today)
  const fact = factFor(name, today)

  return (
    <main className="min-h-screen bg-bone text-onyx">
      {view === "loading" && (
        <>
          <Band>
            <h1 className="mt-6 font-serif text-4xl font-semibold leading-tight">End of day</h1>
          </Band>
          <div className="mx-auto max-w-lg px-5 py-8 text-center">
            <p className="font-sans text-base text-onyx/70">Loading your check-in.</p>
          </div>
        </>
      )}

      {view === "invalid" && (
        <>
          <Band />
          <div className="mx-auto max-w-lg px-5 py-8 text-center">
            <h1 className="font-serif text-3xl font-semibold leading-tight sm:text-4xl">{INVALID}</h1>
          </div>
        </>
      )}

      {view === "error" && (
        <>
          <Band />
          <div className="mx-auto max-w-lg px-5 py-8 text-center">
            <p role="alert" className="font-serif text-3xl font-semibold leading-tight">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => setReload((n) => n + 1)}
              className="mt-6 bg-tidepool px-5 py-3 font-sans text-sm font-bold uppercase tracking-[0.16em] text-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
            >
              Try again
            </button>
          </div>
        </>
      )}

      {view === "done" && (
        <>
          <Band />
          <div className="mx-auto max-w-lg px-5 py-8 text-center">
            <h1 className="text-balance font-serif text-4xl font-semibold leading-tight">Thanks, {name}. You&rsquo;re done for today.</h1>
            {greetingDate ? <p className="mt-3 font-sans text-sm text-onyx/60">{greetingDate}</p> : null}
            {streak ? <Streak streak={streak} /> : null}
            {fact ? (
              <div className="mx-auto mt-14 max-w-md border-y border-brass px-2 py-8">
                <p className="font-sans text-xs font-bold uppercase tracking-[0.18em] text-brass">Fun fact of the day</p>
                <p className="mt-5 text-balance font-serif text-4xl font-semibold leading-snug text-tidepool">{fact}</p>
              </div>
            ) : null}
          </div>
        </>
      )}

      {view === "ready" && (
        <>
          <Band>
            <h1 className="mt-6 text-balance font-serif text-3xl font-semibold leading-tight sm:text-4xl">{hello}</h1>
            {greetingDate ? <p className="mt-2 font-sans text-sm text-bone/75">{greetingDate}</p> : null}
          </Band>
          <form noValidate onSubmit={onSubmit} autoComplete="off" className="mx-auto max-w-lg space-y-8 px-5 py-8">
            <div>
              <Label id="eod-date" hint="Filled in with today. Change it for a late entry.">
                Which day is this for?
              </Label>
              <input
                id="eod-date"
                type="date"
                required
                value={date}
                min={today ? shiftISODate(today, -120) : undefined}
                max={today || undefined}
                onChange={(event) => {
                  setDate(event.target.value)
                  setError("")
                }}
                className={fieldClass}
              />
            </div>

            <section aria-labelledby="eod-items-label">
              <h2 id="eod-items-label" className="text-center font-sans text-xs font-bold uppercase tracking-[0.16em] text-onyx">
                Your SU items this week
              </h2>
              {items.length === 0 ? (
                <p className="mt-3 text-center font-sans text-base leading-relaxed text-onyx/80">No open SU items this week.</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {items.map((item) => (
                    <li key={item.item} className="bg-tidepool-tint p-4 text-onyx">
                      <p className="font-sans text-base font-bold leading-snug">
                        {item.item}
                        {item.text ? <span className="font-normal"> · {item.text}</span> : null}
                      </p>
                      <div role="radiogroup" aria-label={`Status for ${item.item}`} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {STATUSES.map(([value, label]) => {
                          const selected = item.status === value
                          return (
                            <button
                              key={value}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => setItemStatus(item.item, value)}
                              className={`min-h-11 px-2 py-2 text-center font-sans text-sm leading-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass ${
                                selected ? "bg-tidepool text-bone" : "border border-onyx/15 bg-bone text-onyx"
                              }`}
                            >
                              {label}
                            </button>
                          )
                        })}
                      </div>
                      <input
                        type="text"
                        value={item.note}
                        maxLength={280}
                        placeholder="Note, optional"
                        aria-label={`Note for ${item.item}`}
                        onChange={(event) => setItemNote(item.item, event.target.value)}
                        className={`${fieldClass} mt-3`}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div>
              <Label id="eod-worked">What else did you work on today?</Label>
              <textarea
                id="eod-worked"
                value={workedOn}
                onChange={(event) => {
                  setWorkedOn(event.target.value)
                  setError("")
                }}
                rows={4}
                maxLength={4000}
                className={`${fieldClass} resize-y`}
              />
            </div>

            <div>
              <Label id="eod-tomorrow">Top priority tomorrow</Label>
              <input
                id="eod-tomorrow"
                type="text"
                required
                value={tomorrow}
                maxLength={280}
                onChange={(event) => {
                  setTomorrow(event.target.value)
                  setError("")
                }}
                className={fieldClass}
              />
            </div>

            <fieldset className="text-center">
              <legend className="mx-auto block w-full text-center font-sans text-xs font-bold uppercase tracking-[0.16em] text-onyx">Energy today</legend>
              <p className="mt-1 font-sans text-sm text-onyx/60">1 is drained. 5 is full.</p>
              <div role="radiogroup" aria-label="Energy today" className="mt-3 flex gap-2">
                {[1, 2, 3, 4, 5].map((value) => {
                  const selected = energy === value
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setEnergy(value)
                        setError("")
                      }}
                      className={`min-h-12 min-w-0 flex-1 font-sans text-base font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass ${
                        selected ? "bg-tidepool text-bone" : "border border-onyx/15 bg-white text-onyx"
                      }`}
                    >
                      {value}
                    </button>
                  )
                })}
              </div>
            </fieldset>

            <div>
              <Label id="eod-need">Anything you need from Icon?</Label>
              <input
                id="eod-need"
                type="text"
                value={need}
                maxLength={280}
                onChange={(event) => {
                  setNeed(event.target.value)
                  setError("")
                }}
                className={fieldClass}
              />
            </div>

            {error ? (
              <p role="alert" className="text-center font-sans text-sm leading-relaxed text-[#a3271f]">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={sending}
              className="w-full bg-tidepool px-4 py-3.5 font-sans text-sm font-bold uppercase tracking-[0.18em] text-bone transition hover:brightness-110 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
            >
              {sending ? "Sending" : "Submit"}
            </button>
          </form>
        </>
      )}
    </main>
  )
}

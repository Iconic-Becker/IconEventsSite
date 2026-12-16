import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { GREETINGS, greetingFor } from "../src/lib/eod-greetings.js"

const PEOPLE = ["Joanne", "Hannah", "Chrissy", "Juan", "Dale"]

function shift(iso, days) {
  const [year, month, day] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0")
  const dd = String(date.getUTCDate()).padStart(2, "0")
  return `${date.getUTCFullYear()}-${mm}-${dd}`
}

describe("daily greeting", () => {
  it("keeps a warm pool with the person's name and the odd Madan line", () => {
    assert.ok(GREETINGS.length >= 40)
    const named = GREETINGS.filter((line) => line.includes("{name}"))
    assert.ok(named.length > GREETINGS.length / 2)
    assert.ok(GREETINGS.some((line) => line.includes("Madan")))
    assert.ok(GREETINGS.includes("Hello {name}, you look wonderful today."))
    assert.ok(GREETINGS.some((line) => line.includes("rainbows") && line.includes("Madan")))
    for (const line of GREETINGS) {
      assert.equal(line.includes("\u2014"), false)
      assert.equal(line.includes("\u2013"), false)
    }
  })

  it("stays put for the same person and day, and moves for someone else or the next day", () => {
    const juan = greetingFor("Juan", "2026-12-16")
    assert.equal(greetingFor("Juan", "2026-12-16"), juan)
    assert.equal(greetingFor("juan", "2026-12-16"), juan.replaceAll("Juan", "juan"))
    assert.match(juan, /Juan|Madan|rainbows/)
    assert.equal(juan.includes("\u2014"), false)

    const byPerson = new Set(PEOPLE.map((name) => greetingFor(name, "2026-12-16")))
    assert.ok(byPerson.size >= 3)

    const juanDays = new Set()
    for (let i = 0; i < 48; i++) juanDays.add(greetingFor("Juan", shift("2026-12-16", i)))
    assert.ok(juanDays.size >= 20)

    let differed = 0
    for (let i = 0; i < 30; i++) {
      const day = shift("2026-12-16", i)
      if (greetingFor("Juan", day) !== greetingFor("Chrissy", day)) differed += 1
    }
    assert.ok(differed >= 20)
  })
})

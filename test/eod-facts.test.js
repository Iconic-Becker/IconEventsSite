import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { FACTS, factFor, factIndex } from "../src/lib/eod-facts.js"
import { GREETINGS, greetingIndex } from "../src/lib/eod-greetings.js"

const PEOPLE = ["Joanne", "Hannah", "Chrissy", "Juan", "Dale"]

function shift(iso, days) {
  const [year, month, day] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0")
  const dd = String(date.getUTCDate()).padStart(2, "0")
  return `${date.getUTCFullYear()}-${mm}-${dd}`
}

describe("fun fact of the day", () => {
  it("keeps a large pool of plain facts, with no dashes", () => {
    assert.ok(FACTS.length >= 60)
    const unique = new Set(FACTS)
    assert.equal(unique.size, FACTS.length)
    for (const fact of FACTS) {
      assert.ok(fact.length > 20)
      assert.ok(fact.length < 180)
      assert.equal(fact.includes("\u2014"), false)
      assert.equal(fact.includes("\u2013"), false)
      assert.equal(fact.includes("{name}"), false)
    }
  })

  it("stays on the same fact for a person and a day, and does not share the greeting slot", () => {
    const juan = factFor("Juan", "2026-12-16")
    assert.equal(factFor("Juan", "2026-12-16"), juan)
    assert.equal(factFor("juan", "2026-12-16"), juan)
    assert.ok(FACTS.includes(juan))

    const byPerson = new Set(PEOPLE.map((name) => factFor(name, "2026-12-16")))
    assert.ok(byPerson.size >= 3)

    const juanDays = new Set()
    let sharedSlot = 0
    for (let i = 0; i < 90; i++) {
      const day = shift("2026-12-16", i)
      juanDays.add(factFor("Juan", day))
      const factSlot = factIndex("Juan", day) % GREETINGS.length
      if (factSlot === greetingIndex("Juan", day)) sharedSlot += 1
    }
    assert.ok(juanDays.size >= 40)
    assert.equal(sharedSlot, 0)
  })
})

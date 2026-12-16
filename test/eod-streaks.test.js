import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  bestStreak,
  currentStreak,
  entriesFromSheet,
  isWeekday,
  milestoneFor,
  parseSheetDate,
  streakEndingOn,
  streakSummary,
} from "../src/lib/eod-streaks.js"

function setOf(dates) {
  return new Set(dates)
}

describe("weekday streaks", () => {
  it("bridges Friday to Monday and ignores the weekend", () => {
    const dates = setOf(["2026-12-11", "2026-12-12", "2026-12-14"])
    assert.equal(isWeekday("2026-12-12"), false)
    assert.equal(isWeekday("2026-12-13"), false)
    assert.equal(streakEndingOn(dates, "2026-12-14"), 2)
    assert.equal(streakEndingOn(dates, "2026-12-12"), 1)
  })

  it("stops at a missing weekday", () => {
    const dates = setOf(["2026-12-10", "2026-12-14"])
    assert.equal(streakEndingOn(dates, "2026-12-14"), 1)
    assert.equal(bestStreak(dates), 1)
  })

  it("lets a late entry close a gap", () => {
    const before = setOf(["2026-12-14", "2026-12-16"])
    assert.equal(streakEndingOn(before, "2026-12-16"), 1)
    const after = setOf(["2026-12-14", "2026-12-15", "2026-12-16"])
    assert.equal(streakEndingOn(after, "2026-12-15"), 2)
    assert.equal(streakEndingOn(after, "2026-12-16"), 3)
    assert.equal(bestStreak(after), 3)
  })

  it("keeps today open for someone who has not filed yet", () => {
    const dates = setOf(["2026-12-14", "2026-12-15"])
    assert.equal(currentStreak(dates, "2026-12-16"), 2)
    assert.equal(currentStreak(dates, "2026-12-15"), 2)
    const gapped = setOf(["2026-12-14"])
    assert.equal(currentStreak(gapped, "2026-12-16"), 0)
  })

  it("uses Seoul for Dale and Bogota for everyone else", () => {
    const summary = streakSummary({
      entries: [
        { date: "2026-12-15", name: "joanne" },
        { date: "2026-12-14", name: "dale" },
        { date: "2026-12-15", name: "dale" },
        { date: "2026-12-16", name: "dale" },
      ],
      name: "Joanne",
      submittedDate: "2026-12-15",
      daleToday: "2026-12-16",
      othersToday: "2026-12-15",
    })
    assert.equal(summary.current, 1)
    assert.equal(summary.teamTop, 3)
    assert.equal(JSON.stringify(summary).includes("dale"), false)
    assert.equal(JSON.stringify(summary).includes("joanne"), false)
  })

  it("counts a legacy sheet date and a hand-typed row", () => {
    const entries = entriesFromSheet([
      ["Date", "Name"],
      ["2026-10-20", "Hannah"],
      ["21 Oct 2026", "Hannah"],
      ["Oct 22, 2026", "Hannah"],
      [46318, "Hannah"],
      ["10/23/2026", "Hannah"],
    ])
    assert.deepEqual(entries.map((entry) => entry.date), [
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
      "2026-10-23",
      "2026-10-23",
    ])
    const summary = streakSummary({
      entries,
      name: "Hannah",
      submittedDate: "2026-10-23",
      daleToday: "2026-10-23",
      othersToday: "2026-10-23",
    })
    assert.equal(summary.current, 4)
    assert.equal(summary.milestone, "")
  })

  it("speaks up only on the milestone days", () => {
    assert.equal(milestoneFor(4), "")
    assert.match(milestoneFor(5), /Five/)
    assert.match(milestoneFor(10), /Ten/)
    assert.match(milestoneFor(20), /Twenty/)
    assert.match(milestoneFor(50), /Fifty/)
    assert.equal(milestoneFor(11), "")
    for (const line of [milestoneFor(5), milestoneFor(10), milestoneFor(20), milestoneFor(50)]) {
      assert.equal(line.includes("\u2014"), false)
      assert.equal(line.includes("\u2013"), false)
    }
  })
})

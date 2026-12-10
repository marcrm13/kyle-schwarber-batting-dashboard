// Offline tests for the iPhone widget. Run with: node --test tests/widget
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadWidget, texts, fixturePath } from "./harness.mjs";

const w = await loadWidget();
const splits = JSON.parse(readFileSync(fixturePath, "utf8")).stats[0].splits;

test("formatAvg rounds half up and drops the leading zero", () => {
  assert.equal(w.formatAvg(5, 16), ".313"); // .3125
  assert.equal(w.formatAvg(1, 8), ".125");
  assert.equal(w.formatAvg(1, 3), ".333");
  assert.equal(w.formatAvg(2, 3), ".667");
  assert.equal(w.formatAvg(0, 4), ".000");
  assert.equal(w.formatAvg(4, 4), "1.000");
  assert.equal(w.formatAvg(0, 0), "—");
});

test("parseParameter reads window size and postseason flag", () => {
  assert.deepEqual(w.parseParameter(null), { windowSize: 10, gameType: "R" });
  assert.deepEqual(w.parseParameter("15"), { windowSize: 15, gameType: "R" });
  assert.deepEqual(w.parseParameter("5 P"), { windowSize: 5, gameType: "P" });
  assert.deepEqual(w.parseParameter("p"), { windowSize: 10, gameType: "P" });
  assert.deepEqual(w.parseParameter("0"), { windowSize: 10, gameType: "R" });
  assert.deepEqual(w.parseParameter("500"), { windowSize: 50, gameType: "R" });
});

test("currentSeason shows last year until March", () => {
  assert.equal(w.currentSeason(new Date(2027, 1, 28)), 2026);
  assert.equal(w.currentSeason(new Date(2027, 2, 1)), 2027);
  assert.equal(w.currentSeason(new Date(2026, 11, 10)), 2026);
});

test("window average is total hits over total at-bats", () => {
  const games = w.parseGameLog({ stats: [{ splits }] }).slice(-10);
  const expectedH = splits.slice(-10).reduce((n, s) => n + s.stat.hits, 0);
  const expectedAb = splits.slice(-10).reduce((n, s) => n + s.stat.atBats, 0);
  const summary = w.summarize(games);
  assert.equal(summary.games, 10);
  assert.equal(summary.h, expectedH);
  assert.equal(summary.ab, expectedAb);
  assert.equal(summary.avgText, w.formatAvg(expectedH, expectedAb));
  assert.equal(summary.endDate, "2026-08-25");
});

test("game log is sorted oldest first even when the API is not", () => {
  const shuffled = [...splits].reverse();
  const rows = w.parseGameLog({ stats: [{ splits: shuffled }] });
  assert.equal(rows[0].date, "2026-08-01");
  assert.equal(rows.at(-1).date, "2026-08-25");
});

test("delta compares the rounded figures", () => {
  assert.equal(w.deltaVsSeason({ avg: 0.3, h: 3, ab: 10 }, { avg: 0.25, h: 1, ab: 4 }), 50);
  assert.equal(w.deltaVsSeason({ avg: null, h: 0, ab: 0 }, { avg: 0.25, h: 1, ab: 4 }), null);
});

test("gameLine reads like a box score", () => {
  assert.equal(
    w.gameLine({ h: 2, ab: 4, hr: 1, bb: 0, home: true, opponent: "NYM" }),
    "2-for-4, HR vs NYM"
  );
  assert.equal(
    w.gameLine({ h: 0, ab: 3, hr: 0, bb: 2, home: false, opponent: "ATL" }),
    "0-for-3, 2 BB @ ATL"
  );
});

test("reaches into earlier seasons when the current one is short", async () => {
  // Pretend today is in 2027 and 2027 has no games: the widget should fall
  // back to the 2026 fixture rather than show an empty window.
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...a) { super(...(a.length ? a : [2027, 4, 1])); }
    static now() { return new RealDate(2027, 4, 1).getTime(); }
  };
  try {
    const { widget, requests } = await loadWidget({ mode: "run", family: "small" });
    const seasons = requests.map((u) => new URL(u).searchParams.get("season"));
    assert.deepEqual(seasons.slice(0, 2), ["2027", "2026"]);
    assert.ok(texts(widget).includes("Last 10"));
  } finally {
    globalThis.Date = RealDate;
  }
});

for (const family of ["small", "medium", "large", "accessoryInline", "accessoryCircular", "accessoryRectangular"]) {
  test(`renders the ${family} widget from live-shaped data`, async () => {
    const { widget } = await loadWidget({ mode: "run", family });
    const all = texts(widget).join(" | ");
    const games = w.parseGameLog({ stats: [{ splits }] }).slice(-10);
    const avg = w.summarize(games).avgText;
    assert.ok(all.includes(avg), `${family} should show ${avg}: ${all}`);
  });
}

test("falls back to the cached copy when the API is down", async () => {
  const files = new Map();
  await loadWidget({ mode: "run", family: "medium", files });
  assert.equal(files.size, 1);
  const { widget } = await loadWidget({
    mode: "run",
    family: "medium",
    files,
    api: () => new Error("offline"),
  });
  const all = texts(widget).join(" | ");
  assert.match(all, /Offline · as of/);
  assert.match(all, /Last 10/);
});

test("says so plainly when the API is down and nothing is cached", async () => {
  const { widget } = await loadWidget({
    mode: "run",
    family: "medium",
    api: () => new Error("The network connection was lost."),
  });
  const all = texts(widget).join(" | ");
  assert.match(all, /Couldn't reach the MLB Stats API/);
  assert.match(all, /network connection was lost/);
});

test("window parameter changes the window", async () => {
  const { widget } = await loadWidget({ mode: "run", family: "small", parameter: "5" });
  assert.ok(texts(widget).includes("Last 5"));
});

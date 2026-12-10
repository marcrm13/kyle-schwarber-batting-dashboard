// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: blue; icon-glyph: baseball-ball;

/*
 * Kyle Schwarber — recent batting average, as an iPhone widget.
 *
 * Runs in Scriptable (https://scriptable.app), a free iOS app. See
 * ios/README.md for setup. Data comes live from the public MLB Stats API, the
 * same source and the same math as the Posit Connect dashboard (mlb_data.py):
 *
 *   - "Last N" is the last N games he appeared in, oldest season reached into
 *     when the current one is short;
 *   - the average is total hits / total at-bats over the window, not the mean
 *     of per-game averages;
 *   - averages round half up to three places, published-style (.3125 -> .313).
 *
 * Widget parameter (long-press the widget -> Edit Widget -> Parameter):
 *   blank   ten-game window, regular season
 *   15      any window size from 1 to 50
 *   15 P    a "P" anywhere switches to the postseason
 *
 * Sizes: small, medium and large home-screen widgets, plus the lock-screen
 * inline, circular and rectangular widgets.
 */

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const PLAYER_ID = 656941; // Kyle Schwarber
const PLAYER_SHORT = "Schwarber";
const DEFAULT_WINDOW = 10;

// Paste the URL of your Posit Connect dashboard here to open it when the
// widget is tapped. Leave blank to open the script in Scriptable instead.
const DASHBOARD_URL = "";

const API_BASE = "https://statsapi.mlb.com/api/v1";
const MAX_SEASONS_BACK = 3;
const REFRESH_MINUTES = 30;
const CACHE_FILE = "schwarber-widget-cache.json";

// The dashboard's palette (theme.py): light and dark picked explicitly.
const PALETTE = {
  surface: ["#fcfcfb", "#1a1a19"],
  textPrimary: ["#0b0b0b", "#ffffff"],
  textSecondary: ["#52514e", "#c3c2b7"],
  textMuted: ["#7a7972", "#96958c"],
  accent: ["#2a78d6", "#3987e5"],
  track: ["#86b6ef", "#184f95"],
  up: ["#1f7a3f", "#5cc27f"],
  down: ["#b3261e", "#f2867e"],
};

// ---------------------------------------------------------------------------
// Pure helpers (no Scriptable APIs, so they can be tested in Node)
// ---------------------------------------------------------------------------

/** Parse the widget parameter into { windowSize, gameType }. */
function parseParameter(raw) {
  const text = String(raw || "").trim();
  const number = text.match(/\d+/);
  let windowSize = number ? parseInt(number[0], 10) : DEFAULT_WINDOW;
  if (!(windowSize >= 1)) windowSize = DEFAULT_WINDOW;
  windowSize = Math.min(windowSize, 50);
  const gameType = /p/i.test(text) ? "P" : "R";
  return { windowSize, gameType };
}

/** The season most worth showing: last year's until March. */
function currentSeason(today) {
  const d = today || new Date();
  return d.getMonth() + 1 <= 2 ? d.getFullYear() - 1 : d.getFullYear();
}

function toInt(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : 0;
}

/** One gameLog split -> a flat row, as mlb_data._split_to_row does. */
function splitToRow(split) {
  const stat = split.stat || {};
  const team = split.team || {};
  const opponent = split.opponent || {};
  return {
    date: split.date,
    season: toInt(split.season),
    gamePk: toInt((split.game || {}).gamePk),
    team: team.abbreviation || team.name || "",
    opponent: opponent.abbreviation || opponent.name || "",
    home: Boolean(split.isHome),
    ab: toInt(stat.atBats),
    h: toInt(stat.hits),
    hr: toInt(stat.homeRuns),
    rbi: toInt(stat.rbi),
    bb: toInt(stat.baseOnBalls),
  };
}

/** A gameLog payload -> rows, oldest game first. */
function parseGameLog(payload) {
  const rows = [];
  for (const block of (payload && payload.stats) || []) {
    for (const split of block.splits || []) {
      if (split.date) rows.push(splitToRow(split));
    }
  }
  rows.sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.gamePk - b.gamePk
  );
  return rows;
}

/** Season totals payload -> { avg, h, ab, games }. */
function parseSeason(payload, season) {
  const splits = [];
  for (const block of (payload && payload.stats) || []) {
    splits.push(...(block.splits || []));
  }
  if (!splits.length) return { season, avg: null, h: 0, ab: 0, games: 0 };
  const stat = splits[0].stat || {};
  const h = toInt(stat.hits);
  const ab = toInt(stat.atBats);
  return {
    season,
    h,
    ab,
    games: toInt(stat.gamesPlayed),
    avg: ab ? h / ab : null,
  };
}

/**
 * Three-decimal average text from integer hits and at-bats, rounding half up.
 * Works on the integers so no floating-point edge can round the wrong way.
 */
function formatAvg(h, ab) {
  if (!ab) return "—";
  const thousandths = Math.floor((2000 * h + ab) / (2 * ab));
  const whole = Math.floor(thousandths / 1000);
  const frac = String(thousandths % 1000).padStart(3, "0");
  return whole ? `${whole}.${frac}` : `.${frac}`;
}

/** Window summary: totals and the rounded average text. */
function summarize(games) {
  const h = games.reduce((sum, g) => sum + g.h, 0);
  const ab = games.reduce((sum, g) => sum + g.ab, 0);
  const hr = games.reduce((sum, g) => sum + g.hr, 0);
  const rbi = games.reduce((sum, g) => sum + g.rbi, 0);
  return {
    games: games.length,
    h,
    ab,
    hr,
    rbi,
    avg: ab ? h / ab : null,
    avgText: formatAvg(h, ab),
    startDate: games.length ? games[0].date : null,
    endDate: games.length ? games[games.length - 1].date : null,
  };
}

/** "Aug 25" from "2026-08-25", without time-zone surprises. */
function shortDate(iso) {
  if (!iso) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [, m, d] = iso.split("-").map((x) => parseInt(x, 10));
  return `${months[m - 1]} ${d}`;
}

/** "2-for-4, HR" style line for one game. */
function gameLine(game) {
  const where = game.home ? "vs" : "@";
  const extras = [];
  if (game.hr) extras.push(game.hr > 1 ? `${game.hr} HR` : "HR");
  if (game.bb) extras.push(game.bb > 1 ? `${game.bb} BB` : "BB");
  const tail = extras.length ? `, ${extras.join(", ")}` : "";
  return `${game.h}-for-${game.ab}${tail} ${where} ${game.opponent}`;
}

/**
 * Compare the window to the season in thousandths of a point, using the
 * rounded figures so the number shown matches the two averages shown.
 */
function deltaVsSeason(windowSummary, season) {
  if (windowSummary.avg == null || season.avg == null) return null;
  const toThousandths = (h, ab) => Math.floor((2000 * h + ab) / (2 * ab));
  return (
    toThousandths(windowSummary.h, windowSummary.ab) -
    toThousandths(season.h, season.ab)
  );
}

// ---------------------------------------------------------------------------
// Data (Scriptable Request + a file cache for offline launches)
// ---------------------------------------------------------------------------

async function getJSON(path, params) {
  const query = Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  const request = new Request(`${API_BASE}/${path}?${query}`);
  request.timeoutInterval = 15;
  request.headers = { Accept: "application/json" };
  return request.loadJSON();
}

async function fetchData({ windowSize, gameType }) {
  const season = currentSeason();
  const seasons = [];
  let total = 0;
  for (let offset = 0; offset <= MAX_SEASONS_BACK; offset++) {
    const payload = await getJSON(`people/${PLAYER_ID}/stats`, {
      stats: "gameLog",
      group: "hitting",
      season: season - offset,
      gameType,
    });
    const rows = parseGameLog(payload);
    if (rows.length) {
      seasons.unshift(rows);
      total += rows.length;
    }
    if (total >= windowSize) break;
  }
  const log = [].concat(...seasons);
  const games = log.slice(-windowSize);

  const seasonPayload = await getJSON(`people/${PLAYER_ID}/stats`, {
    stats: "season",
    group: "hitting",
    season,
    gameType,
  });

  return {
    fetchedAt: new Date().toISOString(),
    windowSize,
    gameType,
    games,
    seasonStats: parseSeason(seasonPayload, season),
  };
}

function cachePath(fm) {
  return fm.joinPath(fm.documentsDirectory(), CACHE_FILE);
}

function cacheKey({ windowSize, gameType }) {
  return `${windowSize}-${gameType}`;
}

function readCache(options) {
  try {
    const fm = FileManager.local();
    const path = cachePath(fm);
    if (!fm.fileExists(path)) return null;
    const all = JSON.parse(fm.readString(path));
    return all[cacheKey(options)] || null;
  } catch (e) {
    return null;
  }
}

function writeCache(options, data) {
  try {
    const fm = FileManager.local();
    const path = cachePath(fm);
    let all = {};
    if (fm.fileExists(path)) all = JSON.parse(fm.readString(path));
    all[cacheKey(options)] = data;
    fm.writeString(path, JSON.stringify(all));
  } catch (e) {
    // A failed cache write only costs the offline fallback.
  }
}

/** Live data, or the last good copy marked stale, or the error. */
async function loadData(options) {
  try {
    const data = await fetchData(options);
    writeCache(options, data);
    return { data, stale: false, error: null };
  } catch (error) {
    const cached = readCache(options);
    return { data: cached, stale: Boolean(cached), error };
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function color(role) {
  const [light, dark] = PALETTE[role];
  return Color.dynamic(new Color(light), new Color(dark));
}

function addText(stack, text, font, role, opts = {}) {
  const t = stack.addText(text);
  t.font = font;
  t.textColor = color(role);
  t.lineLimit = opts.lines || 1;
  if (opts.minScale) t.minimumScaleFactor = opts.minScale;
  return t;
}

function windowLabel(data) {
  const kind = data.gameType === "P" ? " (postseason)" : "";
  return `Last ${data.games.length}${kind}`;
}

function deltaText(delta) {
  if (delta == null) return null;
  if (delta === 0) return { text: "even w/ season", role: "textMuted" };
  const sign = delta > 0 ? "▲" : "▼";
  const points = Math.abs(delta);
  return {
    text: `${sign} ${points} pt${points === 1 ? "" : "s"} vs season`,
    role: delta > 0 ? "up" : "down",
  };
}

/**
 * Per-game bars, as in the dashboard's hits chart: the light track is at-bats,
 * the solid fill is hits. Built from stacks rather than an image so it follows
 * light and dark mode on its own.
 */
function addBars(parent, games, height, availableWidth, maxBarWidth) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.bottomAlignContent();
  const maxAb = Math.max(1, ...games.map((g) => g.ab));
  const unit = height / maxAb;
  const gap = games.length > 15 ? 2 : 3;
  const barWidth = Math.max(3, Math.min(maxBarWidth, Math.floor(
    (availableWidth - gap * (games.length - 1)) / games.length
  )));

  games.forEach((game, i) => {
    if (i) row.addSpacer(gap);
    const bar = row.addStack();
    bar.layoutVertically();
    bar.size = new Size(barWidth, height);
    bar.addSpacer(); // pushes the filled part to the bottom

    const missed = Math.max(0, game.ab - game.h);
    if (missed) {
      const track = bar.addStack();
      track.size = new Size(barWidth, Math.round(missed * unit));
      track.backgroundColor = color("track");
    }
    if (game.h) {
      const hit = bar.addStack();
      hit.size = new Size(barWidth, Math.round(game.h * unit));
      hit.backgroundColor = color("accent");
    }
    if (!game.ab) {
      // Appeared without an at-bat: a hairline so the game still shows.
      const stub = bar.addStack();
      stub.size = new Size(barWidth, 1);
      stub.backgroundColor = color("textMuted");
    }
    bar.cornerRadius = 1.5;
  });
  return row;
}

function addHeadline(stack, data, summary, sizes) {
  addText(stack, PLAYER_SHORT.toUpperCase(), Font.semiboldSystemFont(sizes.label), "textMuted");
  stack.addSpacer(2);
  addText(stack, windowLabel(data), Font.mediumSystemFont(sizes.label), "textSecondary");
  const avg = addText(stack, summary.avgText, Font.boldRoundedSystemFont(sizes.avg), "textPrimary", { minScale: 0.6 });
  addText(stack, `${summary.h}-for-${summary.ab}`, Font.mediumSystemFont(sizes.detail), "textSecondary");
}

function addSeasonLine(stack, data, summary, size) {
  const season = data.seasonStats;
  const seasonText = season.avg == null
    ? `${season.season}: no games yet`
    : `${season.season} season ${formatAvg(season.h, season.ab)}`;
  addText(stack, seasonText, Font.systemFont(size), "textSecondary", { minScale: 0.8 });
  const delta = deltaText(deltaVsSeason(summary, season));
  if (delta) addText(stack, delta.text, Font.semiboldSystemFont(size), delta.role, { minScale: 0.8 });
}

function addFooter(stack, data, stale, size) {
  const last = data.games[data.games.length - 1];
  if (last) {
    addText(stack, `${shortDate(last.date)}: ${gameLine(last)}`, Font.systemFont(size), "textMuted", { minScale: 0.75 });
  }
  if (stale) {
    const fetched = new Date(data.fetchedAt);
    const df = new DateFormatter();
    df.useShortTimeStyle();
    df.useShortDateStyle();
    addText(stack, `Offline · as of ${df.string(fetched)}`, Font.italicSystemFont(size), "textMuted", { minScale: 0.75 });
  }
}

function buildSmall(widget, data, summary, stale) {
  const col = widget.addStack();
  col.layoutVertically();
  addHeadline(col, data, summary, { label: 11, avg: 36, detail: 12 });
  col.addSpacer();
  addSeasonLine(col, data, summary, 11);
  if (stale) addFooter(col, { ...data, games: [] }, true, 9);
}

function buildMedium(widget, data, summary, stale) {
  const row = widget.addStack();
  row.layoutHorizontally();

  const left = row.addStack();
  left.layoutVertically();
  addHeadline(left, data, summary, { label: 11, avg: 36, detail: 12 });
  left.addSpacer();
  addSeasonLine(left, data, summary, 11);

  row.addSpacer(12);

  const right = row.addStack();
  right.layoutVertically();
  addText(right, "Hits / at-bats by game", Font.mediumSystemFont(10), "textMuted");
  right.addSpacer(6);
  addBars(right, data.games, 62, 150, 12);
  right.addSpacer();
  addFooter(right, data, stale, 10);
}

function buildLarge(widget, data, summary, stale) {
  const top = widget.addStack();
  top.layoutHorizontally();
  const left = top.addStack();
  left.layoutVertically();
  addHeadline(left, data, summary, { label: 12, avg: 44, detail: 13 });
  top.addSpacer();
  const right = top.addStack();
  right.layoutVertically();
  right.addSpacer(18);
  addSeasonLine(right, data, summary, 12);
  const extras = right.addStack();
  addText(extras, `${summary.hr} HR · ${summary.rbi} RBI in window`, Font.systemFont(12), "textSecondary");

  widget.addSpacer(10);
  addText(widget, "Hits / at-bats by game", Font.mediumSystemFont(11), "textMuted");
  widget.addSpacer(6);
  addBars(widget, data.games, 70, 300, 24);
  widget.addSpacer(10);

  const recent = data.games.slice(-6).reverse();
  for (const game of recent) {
    const line = widget.addStack();
    line.layoutHorizontally();
    const date = addText(line, shortDate(game.date), Font.mediumMonospacedSystemFont(12), "textMuted");
    date.lineLimit = 1;
    line.addSpacer(10);
    addText(line, gameLine(game), Font.systemFont(12), "textPrimary");
    line.addSpacer();
    widget.addSpacer(3);
  }
  widget.addSpacer();
  if (stale) addFooter(widget, { ...data, games: [] }, true, 10);
}

function buildAccessory(widget, family, data, summary) {
  const label = `L${data.games.length}`;
  if (family === "accessoryInline") {
    widget.addText(`⚾︎ ${PLAYER_SHORT} ${label} ${summary.avgText}`);
    return;
  }
  if (family === "accessoryCircular") {
    widget.addAccessoryWidgetBackground = true;
    const col = widget.addStack();
    col.layoutVertically();
    col.centerAlignContent();
    const a = col.addText(summary.avgText);
    a.font = Font.boldRoundedSystemFont(15);
    a.minimumScaleFactor = 0.6;
    a.centerAlignText();
    const l = col.addText(label);
    l.font = Font.mediumSystemFont(10);
    l.centerAlignText();
    return;
  }
  // accessoryRectangular
  const head = widget.addText(`${PLAYER_SHORT} · ${label}`);
  head.font = Font.semiboldSystemFont(12);
  const avg = widget.addText(`${summary.avgText}  (${summary.h}-for-${summary.ab})`);
  avg.font = Font.boldRoundedSystemFont(16);
  avg.minimumScaleFactor = 0.7;
  const season = data.seasonStats;
  if (season.avg != null) {
    const s = widget.addText(`Season ${formatAvg(season.h, season.ab)}`);
    s.font = Font.systemFont(11);
  }
}

function buildError(widget, family, error) {
  if (family && family.startsWith("accessory")) {
    widget.addText(`${PLAYER_SHORT}: no data`);
    return;
  }
  addText(widget, PLAYER_SHORT.toUpperCase(), Font.semiboldSystemFont(11), "textMuted");
  widget.addSpacer(4);
  addText(widget, "Couldn't reach the MLB Stats API.", Font.semiboldSystemFont(13), "textPrimary", { lines: 3 });
  widget.addSpacer(4);
  addText(widget, String((error && error.message) || error || "Unknown error"), Font.systemFont(10), "textMuted", { lines: 3 });
}

function buildWidget(family, result) {
  const widget = new ListWidget();
  const accessory = family && family.startsWith("accessory");
  if (!accessory) {
    widget.backgroundColor = color("surface");
    widget.setPadding(14, 14, 14, 14);
  }
  widget.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60 * 1000);
  if (DASHBOARD_URL) widget.url = DASHBOARD_URL;

  const { data, stale, error } = result;
  if (!data || !data.games.length) {
    if (data && !data.games.length) {
      buildError(widget, family, new Error("No games found for this season."));
    } else {
      buildError(widget, family, error);
    }
    return widget;
  }

  const summary = summarize(data.games);
  if (accessory) buildAccessory(widget, family, data, summary);
  else if (family === "small") buildSmall(widget, data, summary, stale);
  else if (family === "large" || family === "extraLarge") buildLarge(widget, data, summary, stale);
  else buildMedium(widget, data, summary, stale);
  return widget;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main() {
  const options = parseParameter(args.widgetParameter);
  const result = await loadData(options);

  if (config.runsInWidget) {
    Script.setWidget(buildWidget(config.widgetFamily, result));
  } else {
    // Run from inside Scriptable: preview the medium widget.
    const widget = buildWidget("medium", result);
    await widget.presentMedium();
  }
  Script.complete();
}

// Test hook: tests/widget/harness.mjs defines __WIDGET_TEST__ to get the
// helpers instead of running. Scriptable never defines it.
if (typeof __WIDGET_TEST__ !== "undefined") {
  __WIDGET_TEST__.exports = {
    parseParameter, currentSeason, parseGameLog, parseSeason, formatAvg,
    summarize, deltaVsSeason, gameLine, shortDate, buildWidget, fetchData,
  };
} else {
  await main();
}

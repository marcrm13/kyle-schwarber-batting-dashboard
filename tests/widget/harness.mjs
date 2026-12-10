// A small stand-in for Scriptable's runtime, so ios/schwarber-widget.js can be
// tested in Node. It records the widget tree the script builds; render.mjs
// turns that tree into an approximate HTML preview.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, "..", "..");
export const widgetPath = path.join(repoRoot, "ios", "schwarber-widget.js");
export const fixturePath = path.join(repoRoot, "tests", "fixtures", "gamelog_2026.json");

class Color {
  constructor(hex) { this.hex = hex; }
  static dynamic(light, dark) { return { light: light.hex, dark: dark.hex }; }
}

class Size {
  constructor(width, height) { this.width = width; this.height = height; }
}

const font = (weight, design = "default") => (size) => ({ size, weight, design });
const Font = {
  systemFont: font("regular"),
  mediumSystemFont: font("medium"),
  semiboldSystemFont: font("semibold"),
  boldSystemFont: font("bold"),
  italicSystemFont: font("italic"),
  boldRoundedSystemFont: font("bold", "rounded"),
  mediumMonospacedSystemFont: font("medium", "monospaced"),
};

class WidgetText {
  constructor(text) {
    this.type = "text";
    this.text = text;
    this.align = "left";
  }
  centerAlignText() { this.align = "center"; }
}

class Container {
  constructor(type) {
    this.type = type;
    this.children = [];
    this.layout = "vertical";
    this.align = null;
  }
  addText(text) { const t = new WidgetText(text); this.children.push(t); return t; }
  addStack() { const s = new WidgetStack(); this.children.push(s); return s; }
  addSpacer(length) { this.children.push({ type: "spacer", length: length ?? null }); }
}

class WidgetStack extends Container {
  constructor() { super("stack"); this.layout = "horizontal"; }
  layoutHorizontally() { this.layout = "horizontal"; }
  layoutVertically() { this.layout = "vertical"; }
  topAlignContent() { this.align = "start"; }
  centerAlignContent() { this.align = "center"; }
  bottomAlignContent() { this.align = "end"; }
}

class ListWidget extends Container {
  constructor() { super("widget"); this.padding = [16, 16, 16, 16]; }
  setPadding(t, l, b, r) { this.padding = [t, l, b, r]; }
  async presentSmall() {}
  async presentMedium() {}
  async presentLarge() {}
}

class DateFormatter {
  useShortDateStyle() {}
  useShortTimeStyle() {}
  string(date) { return date.toISOString().slice(0, 16).replace("T", " "); }
}

/** Fixture-backed API: the 2026 game log, empty for every other season. */
export function fixtureApi() {
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  const splits = fixture.stats[0].splits;
  return (url) => {
    const params = new URL(url).searchParams;
    const season = params.get("season");
    const isFixtureSeason = season === "2026" && params.get("gameType") === "R";
    if (params.get("stats") === "gameLog") {
      return isFixtureSeason ? fixture : { stats: [] };
    }
    if (!isFixtureSeason) return { stats: [] };
    const sum = (key) => splits.reduce((n, s) => n + (s.stat[key] || 0), 0);
    return {
      stats: [{
        splits: [{
          stat: {
            gamesPlayed: splits.length,
            atBats: sum("atBats"),
            hits: sum("hits"),
            homeRuns: sum("homeRuns"),
            rbi: sum("rbi"),
          },
        }],
      }],
    };
  };
}

/**
 * Run the widget script with mocked Scriptable globals.
 *
 * mode "exports": returns the script's helpers without running main().
 * mode "run": runs main() as a widget and returns the widget it set.
 */
export async function loadWidget({
  mode = "exports",
  api = fixtureApi(),
  family = "medium",
  parameter = null,
  files = new Map(),
  requests = [],
} = {}) {
  const source = readFileSync(widgetPath, "utf8");

  class Request {
    constructor(url) { this.url = url; this.headers = {}; }
    async loadJSON() {
      requests.push(this.url);
      const result = api(this.url);
      if (result instanceof Error) throw result;
      return result;
    }
  }

  const FileManager = {
    local: () => ({
      documentsDirectory: () => "/docs",
      joinPath: (a, b) => `${a}/${b}`,
      fileExists: (p) => files.has(p),
      readString: (p) => files.get(p),
      writeString: (p, s) => files.set(p, s),
    }),
  };

  let widget = null;
  const Script = { setWidget: (w) => { widget = w; }, complete: () => {} };
  const config = { runsInWidget: true, widgetFamily: family };
  const args = { widgetParameter: parameter };
  const testHook = mode === "exports" ? {} : undefined;

  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const names = ["ListWidget", "Color", "Size", "Font", "Request", "FileManager",
    "DateFormatter", "Script", "config", "args", "__WIDGET_TEST__"];
  const run = new AsyncFunction(...names, source);
  await run(ListWidget, Color, Size, Font, Request, FileManager,
    DateFormatter, Script, config, args, testHook);

  return mode === "exports" ? testHook.exports : { widget, files, requests };
}

/** Every text string in a widget tree, in order. */
export function texts(node) {
  if (node.type === "text") return [node.text];
  return (node.children || []).flatMap(texts);
}

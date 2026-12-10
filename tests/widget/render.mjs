// Approximate preview of the widget, from the tree the script builds against
// the offline fixture. Not pixel-exact iOS, but close enough to catch layout
// that overflows or reads badly.
//
//   node tests/widget/render.mjs out.html
//
// Then open out.html, or screenshot it with Playwright.

import { writeFileSync } from "node:fs";
import { loadWidget } from "./harness.mjs";

const SIZES = {
  small: [158, 158],
  medium: [338, 158],
  large: [338, 354],
  accessoryRectangular: [160, 72],
  accessoryCircular: [72, 72],
  accessoryInline: [240, 24],
};

const weight = { regular: 400, italic: 400, medium: 500, semibold: 600, bold: 700 };

function esc(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
}

function pick(c, mode, fallback) {
  if (!c) return fallback;
  return c[mode] || c.hex || fallback;
}

function node(n, mode, axis) {
  if (n.type === "spacer") {
    if (n.length == null) return `<div style="flex:1 1 0"></div>`;
    const dim = axis === "row" ? "width" : "height";
    return `<div style="flex:none;${dim}:${n.length}px"></div>`;
  }
  if (n.type === "text") {
    const f = n.font || { size: 16, weight: "regular" };
    const family = f.design === "rounded" ? "ui-rounded, 'SF Pro Rounded', system-ui"
      : f.design === "monospaced" ? "ui-monospace, Menlo, monospace" : "system-ui, -apple-system";
    const style = [
      `font:${f.weight === "italic" ? "italic " : ""}${weight[f.weight] || 400} ${f.size}px/${1.2} ${family}`,
      `color:${pick(n.textColor, mode, mode === "dark" ? "#fff" : "#000")}`,
      "white-space:nowrap", "overflow:hidden", "text-overflow:ellipsis", "max-width:100%",
      `text-align:${n.align}`,
    ].join(";");
    return `<div style="${style}">${esc(n.text)}</div>`;
  }
  const dir = n.layout === "horizontal" ? "row" : "column";
  const align = { start: "flex-start", center: "center", end: "flex-end" }[n.align]
    || (dir === "row" ? "flex-start" : "flex-start");
  const style = [
    "display:flex", `flex-direction:${dir}`, `align-items:${align}`, "min-width:0",
    n.size ? `width:${n.size.width}px;height:${n.size.height}px;flex:none` : "",
    n.backgroundColor ? `background:${pick(n.backgroundColor, mode)}` : "",
    n.cornerRadius ? `border-radius:${n.cornerRadius}px;overflow:hidden` : "",
  ].join(";");
  return `<div style="${style}">${n.children.map((c) => node(c, mode, dir)).join("")}</div>`;
}

function widgetHtml(widget, family, mode) {
  const [w, h] = SIZES[family];
  const accessory = family.startsWith("accessory");
  const [pt, pl, pb, pr] = accessory ? [0, 0, 0, 0] : widget.padding;
  const bg = accessory ? "rgba(128,128,128,.25)" : pick(widget.backgroundColor, mode);
  const radius = family === "accessoryCircular" ? "50%" : accessory ? "10px" : "22px";
  const color = accessory ? "#fff" : "inherit";
  const inner = widget.children.map((c) => node(c, mode, "column")).join("");
  return `<figure><div class="w" style="width:${w}px;height:${h}px;background:${bg};border-radius:${radius};
    padding:${pt}px ${pr}px ${pb}px ${pl}px;color:${color};justify-content:${accessory ? "center" : "center"};
    align-items:${family === "accessoryCircular" ? "center" : "stretch"}">${inner}</div>
    <figcaption>${family} · ${mode}</figcaption></figure>`;
}

const families = Object.keys(SIZES);
const rendered = [];
for (const family of families) {
  const { widget } = await loadWidget({ mode: "run", family });
  rendered.push([family, widget]);
}

const section = (mode, bg) => `<section style="background:${bg}">
  ${rendered.map(([f, w]) => widgetHtml(w, f, mode)).join("")}</section>`;

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Widget preview</title>
<style>
  body{margin:0;font-family:system-ui}
  section{display:flex;flex-wrap:wrap;gap:28px;padding:28px;align-items:flex-start}
  figure{margin:0}
  figcaption{font-size:11px;color:#888;margin-top:6px;text-align:center}
  .w{display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;
     box-shadow:0 1px 3px rgba(0,0,0,.15)}
</style></head><body>
${section("light", "#dfe6ee")}
${section("dark", "#0d0d0f")}
</body></html>`;

const out = process.argv[2] || "widget-preview.html";
writeFileSync(out, html);
console.log(`wrote ${out}`);

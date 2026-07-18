// Imperative helpers that dress the stock jDip SVG in Map Room clothes and
// draw live game state onto it. The SVG is injected once; these functions
// mutate its layers as state changes. No rules logic lives here.

import { POWER_DEEP, powerDeep } from "./format";
import type { MapMeta } from "./types";
import { ParsedOrder, baseProvince } from "./orders";

export const UNIT_HALF = 20; // jdipNS unit coords are the top-left of a 40px box

const PAPER = "#E9DFC6";
const SEAL = "#B8442F";
const INK = "#141008";

/** Blend a power color into the paper tone for territory tints. */
function blendWithPaper(hex: string, amount: number): string {
  const paper = [0xe9, 0xdf, 0xc6];
  const raw = hex.replace("#", "");
  const rgb = [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16));
  const mixed = rgb.map((channel, i) =>
    Math.round(paper[i] + (channel - paper[i]) * amount),
  );
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** One-time restyle of the injected SVG: palette, labels, our layers. */
export function dressMap(svg: SVGSVGElement): void {
  svg.removeAttribute("width");
  svg.removeAttribute("height");

  const tintRules = Object.entries(POWER_DEEP)
    .map(([power, color]) => {
      const tint = blendWithPaper(color, 0.4);
      return `.${power.toLowerCase()} { fill: ${tint}; stroke: #4d4536; stroke-width: 1; }`;
    })
    .join("\n");

  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = `
    .nopower { fill: ${PAPER}; stroke: #4d4536; stroke-width: 1; }
    .neutral { fill: ${PAPER}; stroke: #4d4536; stroke-width: 1; }
    .water   { fill: #93a8a0; stroke: #3c4a42; stroke-width: 1; }
    .impassable { fill: #4a463c; stroke: #3c3a30; }
    ${tintRules}
    .labeltext18, .labeltext24 { fill: #4d4536 !important; stroke: none !important; opacity: 0.75; }
    .currentnotetext, .currentphasetext, .currentnoterect { display: none; }
    #MouseLayer * { cursor: inherit; }
    ._hl-target { stroke: #8a6d1f !important; stroke-width: 2.6 !important; filter: brightness(1.12); cursor: pointer; }
    ._hl-selected { stroke: #6b4f14 !important; stroke-width: 3 !important; filter: brightness(1.2); }
    .webui-unit { cursor: default; }
    .webui-unit--own { cursor: pointer; }
    .webui-unit--own .unit-ring { animation: unit-breathe 2.4s ease-in-out infinite; }
    .webui-unit--selected .unit-ring { animation: none; opacity: 1 !important; }
    @keyframes unit-breathe { 0%,100% { opacity: 0.25; } 50% { opacity: 0.9; } }
    @media (prefers-reduced-motion: reduce) { .webui-unit--own .unit-ring { animation: none; opacity: 0.6; } }
  `;
  svg.appendChild(style);

  for (const id of ["webui-sc", "webui-orders", "webui-units", "webui-marks"]) {
    const layer = document.createElementNS("http://www.w3.org/2000/svg", "g");
    layer.setAttribute("id", id);
    if (id !== "webui-units") layer.setAttribute("pointer-events", "none");
    svg.appendChild(layer);
  }
}

function layer(svg: SVGSVGElement, id: string): SVGGElement {
  return svg.querySelector(`#${id}`) as SVGGElement;
}

function clear(node: Element | null): void {
  while (node?.firstChild) node.removeChild(node.firstChild);
}

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

export function unitCenter(meta: MapMeta, loc: string): [number, number] | null {
  const province =
    meta.provinces[loc.toUpperCase()] ?? meta.provinces[baseProvince(loc)];
  const coords = province?.coords?.unit;
  if (!coords) return null;
  return [coords[0] + UNIT_HALF, coords[1] + UNIT_HALF];
}

function dislodgedCenter(meta: MapMeta, loc: string): [number, number] | null {
  const province =
    meta.provinces[loc.toUpperCase()] ?? meta.provinces[baseProvince(loc)];
  const coords = province?.coords?.dislodged ?? province?.coords?.unit;
  if (!coords) return null;
  return [coords[0] + UNIT_HALF, coords[1] + UNIT_HALF];
}

/* ------------------------------------------------------------------ */
/* Territory ownership tint                                            */
/* ------------------------------------------------------------------ */

export function paintInfluence(
  svg: SVGSVGElement,
  influence: Record<string, string[]>,
): void {
  const mapLayer = svg.querySelector("#MapLayer");
  if (!mapLayer) return;
  // Reset every province to its default class-driven colour…
  mapLayer.querySelectorAll("path[data-owned]").forEach((path) => {
    path.removeAttribute("style");
    path.removeAttribute("data-owned");
  });
  // …then tint the currently influenced ones.
  for (const [power, provinces] of Object.entries(influence)) {
    const tint = blendWithPaper(powerDeep(power), 0.5);
    for (const province of provinces) {
      const path = mapLayer.querySelector(
        `path[id="_${baseProvince(province).toLowerCase()}"]`,
      ) as SVGPathElement | null;
      if (path && !path.classList.contains("water")) {
        path.style.setProperty("fill", tint, "important");
        path.setAttribute("data-owned", power);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Supply-centre ownership rings                                       */
/* ------------------------------------------------------------------ */

export function paintSupplyCenters(
  svg: SVGSVGElement,
  centers: Record<string, string[]>,
): void {
  const target = layer(svg, "webui-sc");
  clear(target);
  const scLayer = svg.querySelector("#SupplyCenterLayer");
  if (!scLayer) return;
  for (const [power, owned] of Object.entries(centers)) {
    for (const sc of owned) {
      const marker = scLayer.querySelector(
        `use[id="sc_${baseProvince(sc)}"]`,
      ) as SVGUseElement | null;
      if (!marker) continue;
      const x = parseFloat(marker.getAttribute("x") ?? "0");
      const y = parseFloat(marker.getAttribute("y") ?? "0");
      target.appendChild(
        el("circle", {
          cx: x + 10,
          cy: y + 10,
          r: 10,
          fill: "none",
          stroke: powerDeep(power),
          "stroke-width": 3,
          opacity: 0.95,
        }),
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* Units                                                               */
/* ------------------------------------------------------------------ */

export interface UnitGlyph {
  unit: string; // "A PAR" (may include coast)
  power: string;
  dislodged: boolean;
}

export function paintUnits(
  svg: SVGSVGElement,
  meta: MapMeta,
  units: UnitGlyph[],
  ownPower: string | null,
  selectableLocs: Set<string>,
  selectedLoc: string | null,
): void {
  const target = layer(svg, "webui-units");
  clear(target);

  for (const { unit, power, dislodged } of units) {
    const [unitType, loc] = unit.split(/\s+/, 2);
    if (!loc) continue;
    const center = dislodged ? dislodgedCenter(meta, loc) : unitCenter(meta, loc);
    if (!center) continue;
    const [x, y] = center;
    const color = powerDeep(power);
    const own = ownPower !== null && power === ownPower && !dislodged;
    const selectable = own && selectableLocs.has(loc.toUpperCase());
    const selected = selectedLoc?.toUpperCase() === loc.toUpperCase();

    const group = el("g", { class: "webui-unit", "data-loc": loc.toUpperCase() });
    if (selectable) group.classList.add("webui-unit--own");
    if (selected) group.classList.add("webui-unit--selected");

    if (selectable || selected) {
      group.appendChild(
        el("circle", {
          class: "unit-ring",
          cx: x,
          cy: y,
          r: 21,
          fill: "none",
          stroke: "#c9b078",
          "stroke-width": 3,
          opacity: 0.5,
        }),
      );
    }

    group.appendChild(
      el("circle", {
        cx: x,
        cy: y,
        r: 15.5,
        fill: color,
        stroke: dislodged ? SEAL : INK,
        "stroke-width": dislodged ? 3 : 2,
        ...(dislodged ? { "stroke-dasharray": "4,3" } : {}),
      }),
    );

    const label = el("text", {
      x,
      y: y + 5,
      "text-anchor": "middle",
      "font-family": "IBM Plex Mono, monospace",
      "font-size": 14.5,
      "font-weight": 600,
      fill: "#F3ECD9",
    });
    label.textContent = unitType === "F" ? "F" : "A";
    group.appendChild(label);

    target.appendChild(group);
  }
}

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

export interface DrawnOrder {
  parsed: ParsedOrder;
  power: string;
  failed?: boolean;
  resultLabel?: string;
}

function curvedPath(x1: number, y1: number, x2: number, y2: number, bend = 0.12): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const cx = mx - dy * bend;
  const cy = my + dx * bend;
  return `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
}

function arrowHead(x: number, y: number, angle: number, color: string, size = 9): SVGElement {
  const head = el("path", {
    d: `M 0 0 L ${-size} ${size * 0.55} L ${-size * 0.75} 0 L ${-size} ${-size * 0.55} Z`,
    fill: color,
    transform: `translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})`,
  });
  return head;
}

function shorten(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  byStart: number,
  byEnd: number,
): [number, number, number, number, number] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  return [x1 + ux * byStart, y1 + uy * byStart, x2 - ux * byEnd, y2 - uy * byEnd, Math.atan2(dy, dx)];
}

export function paintOrders(
  svg: SVGSVGElement,
  meta: MapMeta,
  orders: DrawnOrder[],
  options: { animate: boolean },
): void {
  const target = layer(svg, "webui-orders");
  clear(target);
  let drawIndex = 0;

  for (const { parsed, power, failed } of orders) {
    const color = failed ? SEAL : powerDeep(power);
    const start = unitCenter(meta, parsed.loc || "");

    const group = el("g", { class: "ord" });
    const delay = options.animate ? drawIndex * 70 : 0;

    const strokeCommon = {
      stroke: color,
      opacity: failed ? 0.62 : 0.92,
    };

    const addLine = (
      d: string,
      width: number,
      dash?: string,
      withHead?: { x: number; y: number; angle: number },
    ) => {
      const halo = el("path", { class: "ord__halo", d, "stroke-width": width + 2.6 });
      const line = el("path", {
        class: "ord__line",
        d,
        "stroke-width": width,
        ...strokeCommon,
        ...(dash ? { "stroke-dasharray": dash } : {}),
      });
      group.appendChild(halo);
      group.appendChild(line);
      if (withHead) {
        const head = arrowHead(withHead.x, withHead.y, withHead.angle, color);
        head.classList.add("ord__mark");
        (head.style as CSSStyleDeclaration).setProperty("--mark-delay", `${delay + 320}ms`);
        group.appendChild(head);
      }
      if (options.animate && !dash) {
        // Dash-draw animation only for solid strokes (dashes would collapse).
        const length = (line as SVGPathElement).getTotalLength?.() ?? 200;
        group.classList.add("ord--draw");
        (group.style as CSSStyleDeclaration).setProperty("--len", `${length}`);
        (group.style as CSSStyleDeclaration).setProperty("--delay", `${delay}ms`);
      }
    };

    switch (parsed.kind) {
      case "move":
      case "retreat": {
        const destination = unitCenter(meta, parsed.dest ?? "");
        if (!start || !destination) break;
        const [x1, y1, x2, y2, angle] = shorten(
          start[0],
          start[1],
          destination[0],
          destination[1],
          13,
          9,
        );
        addLine(
          curvedPath(x1, y1, x2, y2),
          parsed.kind === "retreat" ? 2.6 : 3.4,
          parsed.kind === "retreat" ? "7,4" : parsed.via ? "10,4" : undefined,
          { x: x2, y: y2, angle },
        );
        break;
      }
      case "support": {
        if (!start) break;
        let endPoint: [number, number] | null = null;
        if (parsed.targetDest && parsed.targetLoc) {
          const from = unitCenter(meta, parsed.targetLoc);
          const to = unitCenter(meta, parsed.targetDest);
          if (from && to) endPoint = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
        } else if (parsed.targetLoc) {
          endPoint = unitCenter(meta, parsed.targetLoc);
        }
        if (!endPoint) break;
        const [x1, y1, x2, y2] = shorten(start[0], start[1], endPoint[0], endPoint[1], 13, 6);
        addLine(curvedPath(x1, y1, x2, y2, 0.18), 2.4, "5,4");
        const anchor = el("circle", {
          class: "ord__mark",
          cx: x2,
          cy: y2,
          r: 4.4,
          fill: "none",
          stroke: color,
          "stroke-width": 2.2,
        });
        (anchor.style as CSSStyleDeclaration).setProperty("--mark-delay", `${delay + 200}ms`);
        group.appendChild(anchor);
        break;
      }
      case "convoy": {
        if (!start || !parsed.targetLoc || !parsed.targetDest) break;
        const from = unitCenter(meta, parsed.targetLoc);
        const to = unitCenter(meta, parsed.targetDest);
        if (!from || !to) break;
        const mid: [number, number] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
        const [x1, y1, x2, y2] = shorten(start[0], start[1], mid[0], mid[1], 13, 6);
        addLine(curvedPath(x1, y1, x2, y2, 0.2), 2.2, "2,5");
        break;
      }
      case "hold": {
        if (!start) break;
        const ring = el("circle", {
          class: "ord__mark",
          cx: start[0],
          cy: start[1],
          r: 16,
          fill: "none",
          stroke: color,
          "stroke-width": 2.6,
          opacity: 0.9,
        });
        (ring.style as CSSStyleDeclaration).setProperty("--mark-delay", `${delay}ms`);
        group.appendChild(ring);
        break;
      }
      case "build": {
        const where = unitCenter(meta, parsed.loc);
        if (!where) break;
        const burst = el("circle", {
          class: "ord__mark",
          cx: where[0],
          cy: where[1],
          r: 15,
          fill: "none",
          stroke: "#c9b078",
          "stroke-width": 2.4,
          "stroke-dasharray": "4,3",
        });
        (burst.style as CSSStyleDeclaration).setProperty("--mark-delay", `${delay}ms`);
        group.appendChild(burst);
        break;
      }
      case "disband": {
        const where = dislodgedCenter(meta, parsed.loc);
        if (!where) break;
        for (const sign of [1, -1]) {
          const stroke = el("line", {
            class: "ord__mark",
            x1: where[0] - 9,
            y1: where[1] - 9 * sign,
            x2: where[0] + 9,
            y2: where[1] + 9 * sign,
            stroke: SEAL,
            "stroke-width": 3,
          });
          (stroke.style as CSSStyleDeclaration).setProperty("--mark-delay", `${delay}ms`);
          group.appendChild(stroke);
        }
        break;
      }
      default:
        break;
    }

    target.appendChild(group);
    drawIndex += 1;
  }
}

/* ------------------------------------------------------------------ */
/* Result marks (bounce crosses, dislodged rings)                      */
/* ------------------------------------------------------------------ */

export function paintResultMarks(
  svg: SVGSVGElement,
  meta: MapMeta,
  results: Record<string, string[]>,
  animate: boolean,
): void {
  const target = layer(svg, "webui-marks");
  clear(target);
  let index = 0;
  for (const [unit, codes] of Object.entries(results)) {
    const meaningful = codes.filter((code) => code && code !== "");
    if (meaningful.length === 0) continue;
    const loc = unit.split(/\s+/)[1];
    if (!loc) continue;
    const center = unitCenter(meta, loc);
    if (!center) continue;
    const [x, y] = center;

    if (meaningful.includes("dislodged")) {
      const ring = el("circle", {
        class: animate ? "ord__mark" : "",
        cx: x,
        cy: y,
        r: 17.5,
        fill: "none",
        stroke: SEAL,
        "stroke-width": 2.2,
        "stroke-dasharray": "4,3",
      });
      (ring.style as CSSStyleDeclaration).setProperty("--mark-delay", `${600 + index * 60}ms`);
      target.appendChild(ring);
    }
    if (meaningful.some((code) => ["bounce", "void", "cut", "no convoy", "disrupted"].includes(code))) {
      const badge = el("g", { class: animate ? "ord__mark" : "" });
      (badge.style as CSSStyleDeclaration).setProperty("--mark-delay", `${650 + index * 60}ms`);
      badge.appendChild(
        el("circle", { cx: x + 13, cy: y - 13, r: 7.5, fill: SEAL, stroke: INK, "stroke-width": 1.2 }),
      );
      const cross = el("text", {
        x: x + 13,
        y: y - 9.6,
        "text-anchor": "middle",
        "font-size": 10,
        "font-weight": 700,
        fill: "#F6EFE0",
        "font-family": "IBM Plex Mono, monospace",
      });
      cross.textContent = "✕";
      badge.appendChild(cross);
      target.appendChild(badge);
    }
    index += 1;
  }
}

/* ------------------------------------------------------------------ */
/* Highlights                                                          */
/* ------------------------------------------------------------------ */

export function paintHighlights(
  svg: SVGSVGElement,
  targets: Set<string>,
  selected: string | null,
): void {
  svg.querySelectorAll("._hl-target, ._hl-selected").forEach((node) => {
    node.classList.remove("_hl-target", "_hl-selected");
  });
  const mapLayer = svg.querySelector("#MapLayer");
  if (!mapLayer) return;
  for (const province of targets) {
    const path = mapLayer.querySelector(`path[id="_${province.toLowerCase()}"]`);
    path?.classList.add("_hl-target");
  }
  if (selected) {
    const path = mapLayer.querySelector(`path[id="_${baseProvince(selected).toLowerCase()}"]`);
    path?.classList.add("_hl-selected");
  }
}

/** Resolve a clicked element to a province abbreviation. */
export function provinceFromElement(start: Element | null): string | null {
  let node = start;
  while (node && node instanceof Element) {
    const id = node.getAttribute("id") ?? "";
    if (/^_[a-z]{3}$/.test(id)) return id.slice(1).toUpperCase();
    if (/^[a-z]{3}$/.test(id)) return id.toUpperCase();
    const dataLoc = node.getAttribute("data-loc");
    if (dataLoc) return baseProvince(dataLoc);
    node = node.parentElement;
  }
  return null;
}

/** Resolve a clicked element to an exact unit location (with coast). */
export function unitLocFromElement(start: Element | null): string | null {
  let node = start;
  while (node && node instanceof Element) {
    const dataLoc = node.getAttribute("data-loc");
    if (dataLoc && node.classList.contains("webui-unit")) return dataLoc;
    node = node.parentElement;
  }
  return null;
}

// Self-contained SVG renderers for the fieldratchet board/heatmap/learning views.
//
// Every function returns one complete <svg ...>...</svg> string with no external
// CSS or JS so the output is valid both inside the Electron GUI and from the CLI.

import { Design, Layout, Score, IterationRecord, Role, Hotspot } from "./types";
import { Box, Pt } from "./geometry";
import { padWorld, courtyardWorld, netPads, mstEdges } from "./layoututil";

// ---------- tiny helpers ----------

/** Escape text for safe inclusion in XML text nodes / attribute values. */
function esc(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Round to ~2 decimals, drop trailing zeros, guard against NaN/Infinity. */
function fmt(n: number): string {
  if (!isFinite(n)) return "0";
  const r = Math.round(n * 100) / 100;
  return String(r);
}

// ---------- role styling ----------

interface RoleStyle {
  body: string;   // body fill
  stroke: string; // body edge
}

function roleStyle(role: Role): RoleStyle {
  switch (role) {
    case "mcu":
    case "ic":
    case "adc":
    case "imu":
    case "motor_driver":
      return { body: "#1c3a66", stroke: "#4f86c6" }; // blue-ish
    case "regulator":
    case "inductor":
      return { body: "#6b3a10", stroke: "#d98a3a" }; // orange
    case "connector":
    case "usb":
      return { body: "#0d4a4a", stroke: "#2fb8b8" }; // teal
    case "sensor":
    case "crystal":
      return { body: "#3a1d5c", stroke: "#9b5fd0" }; // purple
    case "rf":
    case "antenna":
      return { body: "#5c1d4a", stroke: "#d05f9b" }; // magenta
    default:
      return { body: "#23252e", stroke: "#5a5f6e" }; // neutral
  }
}

// ---------- view scaling ----------

interface View {
  W: number;     // board width (mm)
  H: number;     // board height (mm)
  margin: number;
  scale: number; // px per mm
  pxW: number;
  pxH: number;
}

function viewFor(boardW: number, boardH: number, maxPx = 900): View {
  const margin = 3;
  const W = boardW, H = boardH;
  const vw = W + margin * 2;
  const vh = H + margin * 2;
  const scale = Math.max(1, Math.min(maxPx / vw, maxPx / vh));
  return {
    W, H, margin, scale,
    pxW: Math.round(vw * scale),
    pxH: Math.round(vh * scale),
  };
}

function svgOpen(v: View): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${v.pxW}" height="${v.pxH}" ` +
    `viewBox="${-v.margin} ${-v.margin} ${fmt(v.W + v.margin * 2)} ${fmt(v.H + v.margin * 2)}" ` +
    `font-family="monospace">`;
}

// ---------- shared board geometry ----------

function boardSubstrate(v: View, dim = false): string {
  const fill = dim ? "#0a201a" : "#0d2a22";
  const stroke = dim ? "#15553d" : "#1f7a5a";
  return `<rect x="0" y="0" width="${fmt(v.W)}" height="${fmt(v.H)}" ` +
    `fill="${fill}" stroke="${stroke}" stroke-width="0.3"/>`;
}

function mountingHolesSVG(design: Design): string {
  let out = "";
  for (const m of design.board.mountingHoles) {
    out += `<circle cx="${fmt(m.x)}" cy="${fmt(m.y)}" r="${fmt(m.drill / 2)}" ` +
      `fill="#05100c" stroke="#9aa0aa" stroke-width="0.25"/>`;
    if (m.keepout > 0) {
      out += `<circle cx="${fmt(m.x)}" cy="${fmt(m.y)}" r="${fmt(m.keepout)}" ` +
        `fill="none" stroke="#9aa0aa" stroke-width="0.1" stroke-dasharray="0.6 0.6" opacity="0.4"/>`;
    }
  }
  return out;
}

function boxRect(b: Box, attrs: string): string {
  return `<rect x="${fmt(b.minX)}" y="${fmt(b.minY)}" ` +
    `width="${fmt(b.maxX - b.minX)}" height="${fmt(b.maxY - b.minY)}" ${attrs}/>`;
}

// ---------- 1) board ----------

export function renderBoardSVG(
  design: Design,
  layout: Layout,
  opts?: { showRatsnest?: boolean; showRoutes?: boolean; title?: string },
): string {
  const showRatsnest = opts?.showRatsnest !== false;
  const showRoutes = opts?.showRoutes !== false;
  const v = viewFor(design.board.width, design.board.height);

  let s = svgOpen(v);
  s += `<rect x="${-v.margin}" y="${-v.margin}" width="${fmt(v.W + v.margin * 2)}" ` +
    `height="${fmt(v.H + v.margin * 2)}" fill="#0b1020"/>`;
  s += boardSubstrate(v);
  s += mountingHolesSVG(design);

  // ratsnest (under components)
  if (showRatsnest) {
    let rats = "";
    for (const net of design.nets) {
      if (net.classes.includes("ground")) continue;
      const pts = netPads(design, layout, net);
      for (const [a, b] of mstEdges(pts)) {
        rats += `<line x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" ` +
          `stroke="#ffffff" stroke-width="0.08"/>`;
      }
    }
    if (rats) s += `<g opacity="0.25">${rats}</g>`;
  }

  // components
  for (const comp of design.components) {
    const pl = layout.placements[comp.ref];
    if (!pl) continue;
    const fp = design.footprints[comp.ref];
    const st = roleStyle(comp.role);

    // translucent body, rotated about the placement origin
    if (fp && fp.bodyW > 0 && fp.bodyH > 0) {
      s += `<rect x="${fmt(-fp.bodyW / 2)}" y="${fmt(-fp.bodyH / 2)}" ` +
        `width="${fmt(fp.bodyW)}" height="${fmt(fp.bodyH)}" ` +
        `fill="${st.body}" stroke="${st.stroke}" stroke-width="0.15" opacity="0.65" ` +
        `transform="translate(${fmt(pl.x)} ${fmt(pl.y)}) rotate(${fmt(pl.rot)})"/>`;
    }

    // courtyard outline
    const cw = courtyardWorld(design, pl);
    s += boxRect(cw, `fill="none" stroke="${st.stroke}" stroke-width="0.08" ` +
      `stroke-dasharray="0.5 0.4" opacity="0.45"`);

    // pads
    if (fp) {
      for (const pad of fp.pads) {
        const w = padWorld(design, layout, comp.ref, pad.num);
        if (!w) continue;
        const rotated = (pl.rot % 180) !== 0;
        const pw = rotated ? pad.h : pad.w;
        const ph = rotated ? pad.w : pad.h;
        const fill = pad.type === "smd" ? "#caa84a" : "#b08a30";
        const rx = pad.shape === "circle" ? Math.min(pw, ph) / 2 :
          pad.shape === "oval" ? Math.min(pw, ph) / 2 :
          pad.shape === "roundrect" ? 0.12 : 0;
        s += `<rect x="${fmt(w.x - pw / 2)}" y="${fmt(w.y - ph / 2)}" ` +
          `width="${fmt(pw)}" height="${fmt(ph)}" rx="${fmt(rx)}" ry="${fmt(rx)}" ` +
          `fill="${fill}"/>`;
        if (pad.type === "thru" && pad.drill && pad.drill > 0) {
          s += `<circle cx="${fmt(w.x)}" cy="${fmt(w.y)}" r="${fmt(pad.drill / 2)}" ` +
            `fill="#0a0a0a"/>`;
        }
      }
    }

    // ref label at center
    s += `<text x="${fmt(pl.x)}" y="${fmt(pl.y)}" font-size="0.9" fill="#c8ccd4" ` +
      `text-anchor="middle" dominant-baseline="central">${esc(comp.ref)}</text>`;
  }

  // routes (above components)
  if (showRoutes) {
    for (const seg of layout.routes) {
      const col = seg.layer === "F.Cu" ? "#d33" : "#3a7bd5";
      s += `<line x1="${fmt(seg.a.x)}" y1="${fmt(seg.a.y)}" x2="${fmt(seg.b.x)}" y2="${fmt(seg.b.y)}" ` +
        `stroke="${col}" stroke-width="${fmt(seg.width)}" stroke-linecap="round" opacity="0.85"/>`;
    }
    for (const via of layout.vias) {
      const r = Math.max(0.25, design.board.viaDia / 2);
      s += `<circle cx="${fmt(via.at.x)}" cy="${fmt(via.at.y)}" r="${fmt(r)}" ` +
        `fill="#cccccc" stroke="#7a7f8a" stroke-width="0.08"/>`;
    }
  }

  // title
  if (opts?.title) {
    s += `<text x="0.5" y="${fmt(-v.margin + 1.6)}" font-size="1.6" fill="#e6e9f0" ` +
      `font-weight="bold">${esc(opts.title)}</text>`;
  }

  s += `</svg>`;
  return s;
}

// ---------- 2) heatmap ----------

function severityRadius(sev: Hotspot["severity"]): number {
  return sev === "high" ? 10 : sev === "medium" ? 6 : 4;
}
function severityGrad(sev: Hotspot["severity"]): string {
  return sev === "high" ? "heatHigh" : sev === "medium" ? "heatMed" : "heatLow";
}

export function renderHeatmapSVG(design: Design, layout: Layout, score: Score): string {
  const v = viewFor(design.board.width, design.board.height);

  let s = svgOpen(v);

  // gradient defs
  s += `<defs>`;
  s += `<radialGradient id="heatHigh">` +
    `<stop offset="0%" stop-color="#ff2a2a" stop-opacity="0.85"/>` +
    `<stop offset="50%" stop-color="#ff7a18" stop-opacity="0.45"/>` +
    `<stop offset="100%" stop-color="#ff7a18" stop-opacity="0"/></radialGradient>`;
  s += `<radialGradient id="heatMed">` +
    `<stop offset="0%" stop-color="#ff7a18" stop-opacity="0.7"/>` +
    `<stop offset="55%" stop-color="#ffb13a" stop-opacity="0.35"/>` +
    `<stop offset="100%" stop-color="#ffb13a" stop-opacity="0"/></radialGradient>`;
  s += `<radialGradient id="heatLow">` +
    `<stop offset="0%" stop-color="#ffd23a" stop-opacity="0.55"/>` +
    `<stop offset="60%" stop-color="#ffe07a" stop-opacity="0.25"/>` +
    `<stop offset="100%" stop-color="#ffe07a" stop-opacity="0"/></radialGradient>`;
  s += `</defs>`;

  s += `<rect x="${-v.margin}" y="${-v.margin}" width="${fmt(v.W + v.margin * 2)}" ` +
    `height="${fmt(v.H + v.margin * 2)}" fill="#0b1020"/>`;
  s += boardSubstrate(v, true);
  s += mountingHolesSVG(design);

  // faint courtyards for context
  let ctx = "";
  for (const comp of design.components) {
    const pl = layout.placements[comp.ref];
    if (!pl) continue;
    const cw = courtyardWorld(design, pl);
    ctx += boxRect(cw, `fill="none" stroke="#3a4050" stroke-width="0.07"`);
    ctx += `<text x="${fmt(pl.x)}" y="${fmt(pl.y)}" font-size="0.8" fill="#5a6070" ` +
      `text-anchor="middle" dominant-baseline="central">${esc(comp.ref)}</text>`;
  }
  s += `<g opacity="0.6">${ctx}</g>`;

  // heat blobs
  for (const h of score.hotspots) {
    const r = severityRadius(h.severity);
    s += `<circle cx="${fmt(h.at.x)}" cy="${fmt(h.at.y)}" r="${fmt(r)}" ` +
      `fill="url(#${severityGrad(h.severity)})"/>`;
  }

  // --- overlay panel in screen px units (separate svg layered via foreign coords) ---
  // We draw the legend + field bars in board-mm space at the bottom for self-containment.
  const panelY = v.H - 0.5;
  const lineH = 1.4;
  const top = score.hotspots.slice(0, 5);
  let legend = "";
  legend += `<rect x="0.5" y="${fmt(panelY - top.length * lineH - 5.5)}" ` +
    `width="${fmt(Math.min(v.W - 1, 60))}" height="${fmt(top.length * lineH + 5)}" ` +
    `fill="#0b1020" opacity="0.78" stroke="#2a3040" stroke-width="0.1"/>`;
  let ty = panelY - top.length * lineH - 4.0;
  legend += `<text x="1.2" y="${fmt(ty)}" font-size="1.2" fill="#e6e9f0" font-weight="bold">` +
    `Risk hotspots (total ${fmt(score.total)})</text>`;
  ty += lineH;
  for (const h of top) {
    const col = h.severity === "high" ? "#ff5a5a" : h.severity === "medium" ? "#ffb13a" : "#ffe07a";
    legend += `<circle cx="1.6" cy="${fmt(ty - 0.35)}" r="0.45" fill="${col}"/>`;
    legend += `<text x="2.6" y="${fmt(ty)}" font-size="1.0" fill="#c8ccd4">` +
      `${esc(h.kind)}: ${esc(h.message)}</text>`;
    ty += lineH;
  }
  s += legend;

  // field score bars (top-right)
  const fields: Array<[string, number, string]> = [
    ["coupling", score.field.coupling, "#d05f9b"],
    ["returnPath", score.field.returnPath, "#4f86c6"],
    ["switching", score.field.switching, "#d98a3a"],
    ["antenna", score.field.antenna, "#9b5fd0"],
    ["thermal", score.field.thermal, "#ff5a5a"],
  ];
  let maxF = 0.0001;
  for (const f of fields) maxF = Math.max(maxF, Math.abs(f[1]));
  const barX = v.W - 18;
  const barMaxW = 14;
  let by = 1.5;
  let bars = `<text x="${fmt(barX)}" y="${fmt(by)}" font-size="1.1" fill="#e6e9f0" ` +
    `font-weight="bold">field scores</text>`;
  by += 1.6;
  for (const [name, val, col] of fields) {
    const w = (Math.abs(val) / maxF) * barMaxW;
    bars += `<rect x="${fmt(barX)}" y="${fmt(by - 1.0)}" width="${fmt(w)}" height="1.0" fill="${col}"/>`;
    bars += `<text x="${fmt(barX)}" y="${fmt(by - 1.3)}" font-size="0.8" fill="#c8ccd4">` +
      `${esc(name)} ${fmt(val)}</text>`;
    by += 2.0;
  }
  s += `<g opacity="0.95">${bars}</g>`;

  s += `</svg>`;
  return s;
}

// ---------- 3) learning curve ----------

export function renderLearningCurveSVG(history: IterationRecord[]): string {
  const PW = 720, PH = 300;
  const mL = 50, mR = 20, mT = 40, mB = 36;
  const plotW = PW - mL - mR;
  const plotH = PH - mT - mB;

  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}" ` +
    `viewBox="0 0 ${PW} ${PH}" font-family="monospace">`;
  s += `<rect x="0" y="0" width="${PW}" height="${PH}" fill="#0b1020"/>`;
  s += `<text x="12" y="22" font-size="14" fill="#e6e9f0" font-weight="bold">` +
    `Self-improvement: score per iteration (lower is better)</text>`;

  if (history.length === 0) {
    s += `<text x="${PW / 2}" y="${PH / 2}" font-size="14" fill="#7a8090" ` +
      `text-anchor="middle">no iterations yet</text></svg>`;
    return s;
  }

  // y-domain over both series
  let yMin = Infinity, yMax = -Infinity;
  for (const r of history) {
    yMin = Math.min(yMin, r.rawScore, r.bestScore);
    yMax = Math.max(yMax, r.rawScore, r.bestScore);
  }
  if (!isFinite(yMin) || !isFinite(yMax)) { yMin = 0; yMax = 1; }
  if (yMin === yMax) { yMin -= 1; yMax += 1; }
  const pad = (yMax - yMin) * 0.08;
  yMin -= pad; yMax += pad;

  const xMin = history[0].iter;
  const xMax = history[history.length - 1].iter;
  const xSpan = xMax - xMin || 1;

  const xOf = (it: number) => mL + ((it - xMin) / xSpan) * plotW;
  const yOf = (val: number) => mT + (1 - (val - yMin) / (yMax - yMin)) * plotH;

  // gridlines + y labels
  const nGrid = 4;
  for (let i = 0; i <= nGrid; i++) {
    const yv = yMin + ((yMax - yMin) * i) / nGrid;
    const yy = yOf(yv);
    s += `<line x1="${mL}" y1="${fmt(yy)}" x2="${mL + plotW}" y2="${fmt(yy)}" ` +
      `stroke="#1e2434" stroke-width="1"/>`;
    s += `<text x="${mL - 6}" y="${fmt(yy + 3)}" font-size="9" fill="#7a8090" ` +
      `text-anchor="end">${esc(fmt(yv))}</text>`;
  }

  // axes
  s += `<line x1="${mL}" y1="${mT}" x2="${mL}" y2="${mT + plotH}" stroke="#3a4050" stroke-width="1"/>`;
  s += `<line x1="${mL}" y1="${mT + plotH}" x2="${mL + plotW}" y2="${mT + plotH}" ` +
    `stroke="#3a4050" stroke-width="1"/>`;

  // raw score (faint)
  let rawPath = "";
  history.forEach((r, i) => {
    rawPath += (i === 0 ? "M" : "L") + `${fmt(xOf(r.iter))} ${fmt(yOf(r.rawScore))} `;
  });
  s += `<path d="${rawPath.trim()}" fill="none" stroke="#5a6a8a" stroke-width="1.2" opacity="0.55"/>`;

  // best score (bright cyan)
  let bestPath = "";
  history.forEach((r, i) => {
    bestPath += (i === 0 ? "M" : "L") + `${fmt(xOf(r.iter))} ${fmt(yOf(r.bestScore))} `;
  });
  s += `<path d="${bestPath.trim()}" fill="none" stroke="#22d3ee" stroke-width="2"/>`;

  // promotion markers (triangles)
  for (const r of history) {
    if (r.promoted && r.promoted.length > 0) {
      const cx = xOf(r.iter), cy = yOf(r.bestScore);
      s += `<path d="M${fmt(cx)} ${fmt(cy - 4)} L${fmt(cx - 3.5)} ${fmt(cy + 3)} ` +
        `L${fmt(cx + 3.5)} ${fmt(cy + 3)} Z" fill="#facc15" stroke="#0b1020" stroke-width="0.5"/>`;
    }
  }

  // x labels: first/last
  s += `<text x="${fmt(xOf(xMin))}" y="${mT + plotH + 14}" font-size="9" fill="#7a8090" ` +
    `text-anchor="middle">iter ${esc(String(xMin))}</text>`;
  s += `<text x="${fmt(xOf(xMax))}" y="${mT + plotH + 14}" font-size="9" fill="#7a8090" ` +
    `text-anchor="middle">iter ${esc(String(xMax))}</text>`;

  // min/last value annotations
  const last = history[history.length - 1];
  let bestVal = Infinity, bestIter = xMin;
  for (const r of history) if (r.bestScore < bestVal) { bestVal = r.bestScore; bestIter = r.iter; }
  s += `<text x="${mL + plotW}" y="${mT + plotH + 28}" font-size="10" fill="#22d3ee" ` +
    `text-anchor="end">best ${esc(fmt(bestVal))} @ iter ${esc(String(bestIter))} | ` +
    `last ${esc(fmt(last.bestScore))}</text>`;

  // legend
  s += `<line x1="${mL}" y1="${mT + plotH + 26}" x2="${mL + 16}" y2="${mT + plotH + 26}" ` +
    `stroke="#22d3ee" stroke-width="2"/>`;
  s += `<text x="${mL + 20}" y="${mT + plotH + 29}" font-size="9" fill="#c8ccd4">best</text>`;
  s += `<line x1="${mL + 60}" y1="${mT + plotH + 26}" x2="${mL + 76}" y2="${mT + plotH + 26}" ` +
    `stroke="#5a6a8a" stroke-width="1.2"/>`;
  s += `<text x="${mL + 80}" y="${mT + plotH + 29}" font-size="9" fill="#c8ccd4">raw</text>`;

  s += `</svg>`;
  return s;
}

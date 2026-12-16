// Hit regions (shapes, connections, sequence lifelines) parsed from d2 0.11 SVG output.
// Port of spike/mod/architect-spike/d2hits.js, extended with labels (SPIKE.md E).

export function pathBox(d) {
  const t = d.match(/[MLCSQTHVZAmlcsqthvza]|-?\d*\.?\d+(?:e-?\d+)?/g) || [];
  let cmd = "", i = 0, x = 0, y = 0;
  const xs = [], ys = [];
  const num = () => parseFloat(t[i++]);
  while (i < t.length) {
    if (/[A-Za-z]/.test(t[i])) cmd = t[i++];
    if (cmd === "Z" || cmd === "z") continue;
    if (cmd === "H") x = num();
    else if (cmd === "V") y = num();
    else if (cmd === "A") { num(); num(); num(); num(); num(); x = num(); y = num(); }
    else { x = num(); y = num(); }
    if (Number.isNaN(x) || Number.isNaN(y)) break;
    xs.push(x); ys.push(y);
  }
  if (!xs.length) return null;
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

function union(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function attr(tag, name) {
  const m = new RegExp("\\s" + name + '="([^"]*)"').exec(tag);
  return m ? m[1] : null;
}

function elBox(tag) {
  if (tag.startsWith("<rect") || tag.startsWith("<svg")) {
    const w = +attr(tag, "width"), h = +attr(tag, "height");
    if (!w && !h) return null;
    return { x: +attr(tag, "x") || 0, y: +attr(tag, "y") || 0, w, h };
  }
  if (tag.startsWith("<ellipse") || tag.startsWith("<circle")) {
    const rx = +(attr(tag, "rx") ?? attr(tag, "r")), ry = +(attr(tag, "ry") ?? attr(tag, "r"));
    return { x: +attr(tag, "cx") - rx, y: +attr(tag, "cy") - ry, w: 2 * rx, h: 2 * ry };
  }
  if (tag.startsWith("<path")) return pathBox(attr(tag, "d") || "");
  if (tag.startsWith("<polygon")) {
    const p = (attr(tag, "points") || "").trim().split(/[\s,]+/).map(Number);
    const xs = p.filter((_, i) => i % 2 === 0), ys = p.filter((_, i) => i % 2 === 1);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  return null;
}

export function decodeEntities(s) {
  return s
    .replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
}

function decodeId(b64) {
  let bin;
  try { bin = atob(b64); } catch { return null; }
  let text = bin;
  try { text = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); } catch { /* keep latin-1 */ }
  // d2 HTML-escapes ids before base64-encoding them (SPIKE.md surprise 12).
  return decodeEntities(text);
}

const CONNECTION_ID = /(^|\.)\(.*(->|<-|--|<->).*\)\[\d+\]$/;

export function isConnectionId(id) {
  return CONNECTION_ID.test(id);
}

/** The endpoints of a connection id such as `a.(b -> c)[0]`: {from: "a.b", to: "a.c", arrow: "->"}. */
export function connectionEnds(id) {
  const m = /^(?:(.*)\.)?\((.*?) (->|<-|--|<->) (.*?)\)\[(\d+)\]$/.exec(id);
  if (!m) return null;
  const scope = m[1] ? m[1] + "." : "";
  return { from: scope + m[2], to: m[4] ? scope + m[4] : null, arrow: m[3], index: +m[5] };
}

/**
 * The id d2 records for an object, from the ways an author may write it in `touches`.
 * A connection inside a container is filed under the deepest container both ends share:
 * `(gateway.limiter -> gateway.router)[0]` and `gateway.limiter -> gateway.router` both become
 * `gateway.(limiter -> router)[0]`. Shape ids come back unchanged.
 */
export function canonicalObjectId(id) {
  const text = String(id ?? "").trim();
  const m = /^(?:(.*?)\.)?\(\s*(.+?)\s*(<->|->|<-|--)\s*(.+?)\s*\)(?:\[(\d+)\])?$/.exec(text)
    ?? /^()(?!.*\()(.+?)\s*(<->|->|<-|--)\s*(.+?)()$/.exec(text);
  if (!m) return text;
  const scope = m[1] ? m[1].split(".") : [];
  const from = [...scope, ...m[2].split(".")], to = [...scope, ...m[4].split(".")];
  let shared = 0;
  while (shared < from.length - 1 && shared < to.length - 1 && from[shared] === to[shared]) shared++;
  const prefix = from.slice(0, shared).join(".");
  const body = `(${from.slice(shared).join(".")} ${m[3]} ${to.slice(shared).join(".")})[${m[5] || 0}]`;
  return prefix ? `${prefix}.${body}` : body;
}

/** The first text of an object: its label (for an sql table, its name; the column texts follow). */
function textLabel(chunk) {
  const re = /<text\b[^>]*>([\s\S]*?)<\/text>/g;
  let m;
  while ((m = re.exec(chunk))) {
    const text = decodeEntities(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (text) return text;
  }
  return null;
}

function textAttrs(chunk) {
  const m = /<text x="([\d.-]+)" y="([\d.-]+)"[^>]*style="([^"]*)"/.exec(chunk);
  if (!m) return null;
  const size = /font-size:([\d.]+)px/.exec(m[3]);
  const anchor = /text-anchor:(start|middle|end)/.exec(m[3]);
  return { x: +m[1], y: +m[2], size: size ? +size[1] : 16, anchor: anchor ? anchor[1] : "start" };
}

/** The box a shape's own label text takes, estimated from its position, size and length (d2 draws it as <text>). */
function textBox(chunk, label) {
  const a = textAttrs(chunk);
  if (!a || !label) return null;
  const w = label.length * a.size * 0.56;
  const x = a.anchor === "middle" ? a.x - w / 2 : a.anchor === "end" ? a.x - w : a.x;
  return { x, y: a.y - a.size, w, h: a.size * 1.25 };
}

/** The median font size of the diagram's text in viewBox units: what "readable" is measured against. */
export function typicalFontSize(svg) {
  const sizes = [...String(svg).matchAll(/<text\b[^>]*font-size:([\d.]+)px/g)].map((m) => +m[1]).sort((a, b) => a - b);
  return sizes.length ? sizes[Math.floor((sizes.length - 1) / 2)] : 16;
}

/**
 * Parses a d2 SVG into hit regions.
 * Returns {viewBox: {x, y, w, h} | null, fontSize, regions: [{id, kind: "shape"|"connection"|"lifeline", classes, label, box, labelBox, textBox}]}.
 * A connection's labelBox is its label wash; a shape's textBox estimates where its label text sits.
 * Coordinates are in viewBox units: display position = (x - viewBox.x) * displayWidth / viewBox.w.
 */
export function parseHits(svg) {
  const inner = /<svg class="d2-\d+ d2-svg"[^>]*viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg);
  const viewBox = inner ? { x: +inner[1], y: +inner[2], w: +inner[3], h: +inner[4] } : null;
  const starts = [];
  const re = /<g class="([A-Za-z0-9+/=]{4,})((?: [^"]*)?)"[^>]*>/g;
  let m;
  while ((m = re.exec(svg))) {
    const id = decodeId(m[1]);
    if (id == null) continue;
    starts.push({ id, classes: m[2].trim().split(/\s+/).filter(Boolean), at: m.index, body: m.index + m[0].length });
  }
  const regions = [];
  for (let k = 0; k < starts.length; k++) {
    const s = starts[k];
    const end = k + 1 < starts.length ? starts[k + 1].at : svg.length;
    const chunk = svg.slice(s.body, end).split("<mask")[0].replace(/<marker[\s\S]*?<\/marker>/g, "");
    const isConn = isConnectionId(s.id);
    let box = null, labelBox = null;
    const tags = chunk.match(/<(rect|path|ellipse|circle|polygon|svg)\b[^>]*>/g) || [];
    for (const tag of tags) {
      if (/class="[^"]*edge-label-wash/.test(tag)) { labelBox = elBox(tag); continue; }
      if (isConn && !/class="[^"]*connection/.test(tag)) continue;
      box = union(box, elBox(tag));
      if (!isConn) break;
    }
    const tm = /<text x="([\d.-]+)" y="([\d.-]+)"/.exec(chunk);
    if (!box && tm) box = { x: +tm[1] - 20, y: +tm[2] - 14, w: 40, h: 18 };
    if (!box) continue;
    if (isConn) {
      // Horizontal sequence messages have zero height (SPIKE.md E), so pad every connection box.
      const pad = 6;
      box = { x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad };
    }
    const kind = isConn ? (/ -- \)\[\d+\]$/.test(s.id) ? "lifeline" : "connection") : "shape";
    const label = textLabel(chunk);
    regions.push({ id: s.id, kind, classes: s.classes, label, box, labelBox, textBox: isConn ? null : textBox(chunk, label) });
  }
  return { viewBox, regions, fontSize: typicalFontSize(svg) };
}

/** Shapes without child shapes: the objects that count against a view's budget. */
export function leafShapes(hits) {
  const shapes = hits.regions.filter((r) => r.kind === "shape");
  return shapes.filter((s) => !shapes.some((o) => o.id.startsWith(s.id + ".")));
}

/** Converts a region box to display pixels for an image shown `displayWidth` wide. */
export function toDisplay(box, viewBox, displayWidth) {
  const s = displayWidth / viewBox.w;
  return { x: (box.x - viewBox.x) * s, y: (box.y - viewBox.y) * s, w: box.w * s, h: box.h * s };
}

/** The topmost region at a display point, preferring connection labels, then the smallest shape. */
export function hitAt(hits, point, displayWidth) {
  const s = displayWidth / hits.viewBox.w;
  const p = { x: point.x / s + hits.viewBox.x, y: point.y / s + hits.viewBox.y };
  const inside = (b) => b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
  const label = hits.regions.find((r) => r.kind === "connection" && inside(r.labelBox));
  if (label) return label;
  const shapes = hits.regions.filter((r) => r.kind === "shape" && inside(r.box)).sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h);
  if (shapes.length) return shapes[0];
  return hits.regions.find((r) => r.kind === "connection" && inside(r.box)) ?? null;
}

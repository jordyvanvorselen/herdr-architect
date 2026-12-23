// Builds the generated d2 theme file from a colour map such as Herdr's theme().

export const DEFAULT_DARK_COLORS = Object.freeze({
  background: "#111720",
  canvas: "#0e131b",
  foreground: "#eeeeef",
  muted: "#96989c",
  dim: "#65696f",
  raised: "#262c34",
  popover: "#1f252d",
  accent: "#91b6ee",
  ansi1: "#e58c9a",
  ansi2: "#89c5aa",
  ansi3: "#d9be82",
  ansi5: "#b9a0e2",
});

export const DEFAULT_LIGHT_COLORS = Object.freeze({
  background: "#ffffff",
  canvas: "#f6f7f9",
  foreground: "#1c2026",
  muted: "#5f6670",
  dim: "#8a9099",
  raised: "#eef0f3",
  popover: "#f6f7f9",
  accent: "#2f6fd0",
  ansi1: "#c2364b",
  ansi2: "#1f8a5b",
  ansi3: "#a36a00",
  ansi5: "#7a4fc2",
});

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function parseHex(color) {
  const m = HEX.exec(String(color ?? "").trim());
  if (!m) return null;
  let h = m[1];
  if (h.length <= 4) h = [...h].map((c) => c + c).join("");
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
}

/** Black or white, whichever reads better as text on `color`. */
export function readableOn(color) {
  const c = parseHex(color);
  if (!c) return "#000000";
  const [r, g, b] = [c.r, c.g, c.b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}

function toHex({ r, g, b }) {
  return "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
}

/** Mixes `top` over `bottom` with weight `amount` (0..1) times top's own alpha; returns opaque #rrggbb. */
export function mix(top, bottom, amount = 1) {
  const t = parseHex(top), b = parseHex(bottom);
  if (!t || !b) return null;
  const k = amount * t.a;
  return toHex({ r: t.r * k + b.r * (1 - k), g: t.g * k + b.g * (1 - k), b: t.b * k + b.b * (1 - k) });
}

/** The colour roles the vocabulary uses, resolved to opaque hex from a (possibly partial) colour map. */
export function themeRoles(colors = {}, { dark = true } = {}) {
  const base = dark ? DEFAULT_DARK_COLORS : DEFAULT_LIGHT_COLORS;
  const pick = (k) => (parseHex(colors[k]) ? colors[k] : base[k]);
  const bg = mix(pick("background"), base.background);
  const opaque = (c) => mix(c, bg);
  const fg = opaque(pick("foreground"));
  return {
    dark,
    background: bg,
    canvas: opaque(pick("canvas")),
    foreground: fg,
    muted: opaque(pick("muted")),
    dim: opaque(pick("dim")),
    line: mix(fg, bg, 0.32),
    raised: opaque(pick("raised")),
    popover: opaque(pick("popover")),
    accent: opaque(pick("accent")),
    new: opaque(pick("ansi2")),
    changed: opaque(pick("ansi3")),
    removed: opaque(pick("ansi1")),
    external: opaque(pick("ansi5")),
  };
}

/**
 * The d2 text of the generated theme file: d2-config (base theme + theme-overrides) and the
 * `arch-*` variables that d2/classes.d2 refers to.
 */
export function themeFileText(colors = {}, { dark = true } = {}) {
  const r = themeRoles(colors, { dark });
  const overrides = {
    N1: r.foreground, N2: r.muted, N3: r.dim, N4: r.line, N5: r.raised, N6: r.popover, N7: r.background,
    B1: r.accent, B2: r.accent, B3: r.line, B4: r.raised, B5: r.popover, B6: r.background,
    AA2: r.external, AA4: r.raised, AA5: r.popover, AB4: r.raised, AB5: r.popover,
  };
  const vars = {
    "arch-fg": r.foreground, "arch-muted": r.muted, "arch-line": r.line, "arch-surface": r.raised,
    "arch-canvas": r.background, "arch-accent": r.accent, "arch-new": r.new, "arch-changed": r.changed,
    "arch-removed": r.removed, "arch-external": r.external,
  };
  const lines = ["vars: {", "  d2-config: {", `    theme: ${dark ? 200 : 0}`, "    theme-overrides: {"];
  for (const [k, v] of Object.entries(overrides)) lines.push(`      ${k}: "${v}"`);
  lines.push("    }", "  }");
  for (const [k, v] of Object.entries(vars)) lines.push(`  ${k}: "${v}"`);
  lines.push("}", "");
  return lines.join("\n");
}

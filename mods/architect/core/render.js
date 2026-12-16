// Everything about running d2 that is not the process spawn or file IO itself.

export const KIND_CLASSES = Object.freeze(["service", "store", "queue", "person", "external"]);
export const STATUS_CLASSES = Object.freeze(["new", "changed", "removed"]);
export const KNOWN_CLASSES = Object.freeze([...KIND_CLASSES, ...STATUS_CLASSES]);

const SUPPLEMENTAL = "/System/Library/Fonts/Supplemental/";
/** SPIKE.md B: d2 must measure with the same static TTF the SVG is later drawn with. */
export const ARIAL_FONTS = Object.freeze({
  family: "Arial",
  regular: SUPPLEMENTAL + "Arial.ttf",
  bold: SUPPLEMENTAL + "Arial Bold.ttf",
  italic: SUPPLEMENTAL + "Arial Italic.ttf",
  semibold: SUPPLEMENTAL + "Arial Bold.ttf",
  mono: SUPPLEMENTAL + "Courier New.ttf",
});

function lineCount(text) {
  return text.length === 0 ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

/**
 * One d2 input for a view: theme file, then the vocabulary, then the view's own source.
 * `sourceStartLine` is the 1-based line of the view source inside the input, for mapping d2 errors back.
 */
export function assembleD2Input({ theme, classes, source }) {
  const block = (t) => (t.endsWith("\n") ? t : t + "\n");
  const prefix = block(theme) + block(classes);
  return { text: prefix + block(source), sourceStartLine: lineCount(prefix) + 1 };
}

/**
 * The d2 argument list. `input`/`output` may be "-" for stdin/stdout.
 * Pass `fonts: null` where the Arial TTFs are missing; postProcessSvg must then get the same `fonts: null`.
 */
export function d2Args({ input, output, fonts = ARIAL_FONTS, layout = null, sketch = false }) {
  const args = ["--omit-version"];
  if (fonts) {
    args.push("--font-regular", fonts.regular, "--font-bold", fonts.bold, "--font-italic", fonts.italic, "--font-semibold", fonts.semibold);
    if (fonts.mono) args.push("--font-mono", fonts.mono);
  }
  if (layout) args.push("--layout", layout);
  if (sketch) args.push("--sketch");
  if (output === "-") args.push("--stdout-format", "svg");
  args.push(input, output);
  return args;
}

/**
 * The font route of SPIKE.md B: drop the embedded @font-face blocks (GPUI and rsvg ignore them) and
 * draw with the font d2 measured with. `stripMasks` removes d2's label masks, which cost rsvg-convert
 * 90% of its time on large boards (SPIKE.md F) while the label wash keeps labels readable.
 */
export function postProcessSvg(svg, { fonts = ARIAL_FONTS, stripMasks = false } = {}) {
  let out = svg;
  if (fonts) {
    const fam = `font-family:"${fonts.family}"`;
    out = out
      .replace(/@font-face\s*\{[^}]*\}/g, "")
      .replace(/font-family:d2-\d+-font-regular/g, fam)
      .replace(/font-family:d2-\d+-font-bold/g, fam + ";font-weight:bold")
      .replace(/font-family:d2-\d+-font-semibold/g, fam + ";font-weight:600")
      .replace(/font-family:d2-\d+-font-italic/g, fam + ";font-style:italic")
      .replace(/font-family:d2-\d+-font-mono(-bold|-semibold|-italic)?/g, 'font-family:"Courier New"');
  }
  if (stripMasks) {
    out = out
      .replace(/\smask="url\([^)]*\)"/g, "")
      .replace(/\.edge-label-wash\{fill-opacity:[\d.]+\}/g, ".edge-label-wash{fill-opacity:1}");
  }
  return out;
}

/** rsvg-convert arguments (SPIKE.md F: scale 2 for fit-to-panel, 4 when zoomed past 1.5x). */
export function rsvgArgs({ input, output, scale = 2 }) {
  return ["-z", String(scale), "-f", "png", "-o", output, input];
}

export function renderScaleForZoom(zoom) {
  return zoom > 1.5 ? 4 : 2;
}

/**
 * d2's stderr as diagnostics, with input line numbers turned into view-relative ones
 * (`line`, 1-based inside the d2 block) and plan-relative ones (`planLine`, when the block's first
 * source line in plan.md is given). Info and success lines are dropped.
 * Returns [{severity: "error"|"warn", line|null, planLine|null, message}].
 */
export function parseD2Output(text, { sourceStartLine = 1, planLine = null } = {}) {
  const out = [];
  for (const raw of String(text ?? "").split("\n")) {
    const trimmed = raw.trim();
    if (!trimmed || /^(info|success|debug):/.test(trimmed)) continue;
    const severity = /^warn:/.test(trimmed) ? "warn" : "error";
    const body = trimmed.replace(/^(err|warn|error):\s*/, "").replace(/^failed to compile [^:]*?:\s+/, "");
    const m = /^(?:.*?):(\d+):(\d+):\s*(.*)$/.exec(body);
    if (m) {
      const viewLine = +m[1] - sourceStartLine + 1;
      const inView = viewLine >= 1;
      out.push({
        severity,
        line: inView ? viewLine : null,
        planLine: inView && planLine ? planLine + viewLine - 1 : null,
        message: m[3],
      });
    } else {
      out.push({ severity, line: null, planLine: null, message: body });
    }
  }
  return out;
}

/** A short stable hash (FNV-1a, 32 bit, hex) for content-addressed render names and plan keys. */
export function shortHash(...parts) {
  let h = 0x811c9dc5;
  for (const part of parts) {
    const s = String(part) + "\x00";
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Content-hashed render file name: image() caches by path (SPIKE.md 4), so every new render needs a new name. */
export function renderFileName({ input, scale = 1, ext = "svg" }) {
  return `${shortHash(input, scale)}.${ext}`;
}

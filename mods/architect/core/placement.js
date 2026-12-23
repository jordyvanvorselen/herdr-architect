// Where a comment lands on GitHub, resolved offline against the stored diff. A comment is never dropped:
// what cannot go inline is downgraded to a file-level comment.

import { diffFile, isCommentable, findDeclaration, hunkRanges, formatRanges, normalizePath, pathMatcher } from "./diffmap.js";

export const ANCHOR_LEVELS = Object.freeze(["module", "file", "symbol", "line"]);

/**
 * Parses an anchor location: "<path>[#symbol][:line]". A line is "42", "R42" (after the change, the default),
 * "L42" (before it, for removed lines) or a range "40-42". Returns {path, symbol, line, startLine, side} or null when empty.
 */
export function parseLocation(text) {
  let rest = String(text ?? "").trim().replace(/^`|`$/g, "");
  if (!rest) return null;
  let line = null, startLine = null, side = null;
  const at = /:([LR])?(\d+)(?:-(\d+))?$/i.exec(rest);
  if (at) {
    side = at[1] ? (at[1].toUpperCase() === "L" ? "LEFT" : "RIGHT") : null;
    if (at[3]) { startLine = +at[2]; line = +at[3]; } else line = +at[2];
    rest = rest.slice(0, at.index);
  }
  let symbol = null;
  const hash = rest.indexOf("#");
  if (hash >= 0) { symbol = rest.slice(hash + 1).trim() || null; rest = rest.slice(0, hash); }
  return { path: normalizePath(rest), symbol, line, startLine, side };
}

/** Parses "<level> <location>", as written after "anchor:" or "- anchor <id>:". Unknown levels are kept for lint to report. */
export function parseAnchor(text) {
  const m = /^\s*(\S+)\s*(.*)$/.exec(String(text ?? ""));
  if (!m) return null;
  const level = m[1].toLowerCase();
  return { level, ...(parseLocation(m[2]) ?? { path: "", symbol: null, line: null, startLine: null, side: null }), text: String(text).trim() };
}

/** The anchor as written in an inspection file. */
export function formatAnchor(anchor) {
  let loc = anchor.path;
  if (anchor.symbol) loc += "#" + anchor.symbol;
  if (anchor.line) loc += ":" + (anchor.side === "LEFT" ? "L" : "") + (anchor.startLine ? anchor.startLine + "-" : "") + anchor.line;
  return `${anchor.level} ${loc}`;
}

function fileLevel(path, anchor, reason, extra = {}) {
  return { path, kind: "file", side: null, line: null, startLine: null, level: anchor?.level ?? null, symbol: anchor?.symbol ?? null, downgraded: !!reason, reason: reason ?? null, ...extra };
}

function inline(path, anchor, side, line, startLine = null) {
  return { path, kind: "line", side, line, startLine, level: anchor.level, symbol: anchor.symbol ?? null, downgraded: false, reason: null };
}

function lineOf(anchor, file) {
  const side = anchor.side ?? (file.status === "removed" ? "LEFT" : "RIGHT");
  return { side, line: anchor.line, startLine: anchor.startLine };
}

function rangeCommentable(file, { side, line, startLine }) {
  if (!isCommentable(file, side, line)) return false;
  if (!startLine) return true;
  for (let n = startLine; n <= line; n++) if (!isCommentable(file, side, n)) return false;
  return true;
}

/** The first file of the diff below a folder path, for module anchors that name a folder. */
function firstFileUnder(diff, path) {
  const under = pathMatcher(path);
  return diff.files.find((f) => under(f.path))?.path ?? null;
}

/**
 * Where a comment with this anchor lands on GitHub: {path, kind: "line"|"file", side, line, startLine, level, symbol,
 * downgraded, reason}. `fallbackPaths` are tried, in order, when the anchor is missing or names a file the PR does not change
 * (the changed files of the commented object, say); the PR's first file comes last, so the comment always lands somewhere.
 * A symbol that lands file-level keeps `symbol`, so the published text can name it.
 */
export function resolvePlacement(anchor, diff, { fallbackPaths = [] } = {}) {
  const files = diff?.files ?? [];
  const fallback = (reason) => {
    const path = fallbackPaths.map((p) => diffFile(diff, p)?.path).find(Boolean) ?? files[0]?.path ?? null;
    return fileLevel(path, anchor, reason, { guessed: true });
  };
  if (!anchor || !anchor.path) return fallback(anchor ? "the anchor names no file" : "it has no anchor");
  let file = diffFile(diff, anchor.path);
  if (!file) {
    const below = firstFileUnder(diff ?? { files: [] }, anchor.path);
    if (below) return fileLevel(below, anchor, anchor.level === "module" ? null : `${anchor.path} is a folder`);
    return fallback(`${anchor.path} is not changed by this PR`);
  }
  const path = file.path;
  if (anchor.level === "module" || anchor.level === "file") return fileLevel(path, anchor, null);
  if (file.binary) return fileLevel(path, anchor, `${path} is a binary file`);
  if (anchor.line) {
    const at = lineOf(anchor, file);
    if (rangeCommentable(file, at)) return inline(path, anchor, at.side, at.line, at.startLine);
    const lines = at.startLine ? `lines ${at.startLine}-${at.line}` : `line ${at.line}`;
    return fileLevel(path, anchor, `${lines} ${at.side === "LEFT" ? "before the change " : ""}is not in the diff (it shows ${formatRanges(hunkRanges(file, at.side)) || "no lines"})`);
  }
  if (anchor.symbol) {
    const found = findDeclaration(file, anchor.symbol);
    if (found) return inline(path, anchor, found.side, found.line);
    return fileLevel(path, anchor, `the declaration of ${anchor.symbol} is not in the diff`);
  }
  return fileLevel(path, anchor, anchor.level === "line" ? "the anchor names no line" : null);
}

/** How a placement reads in the popup and the confirm: "line 42", "lines 40-42", "line 12 (before the change)", "file", "file, about onStatus". */
export function describePlacement(p) {
  if (!p || !p.path) return "nowhere";
  if (p.kind === "line") {
    const lines = p.startLine ? `lines ${p.startLine}-${p.line}` : `line ${p.line}`;
    return p.side === "LEFT" ? `${lines} (before the change)` : lines;
  }
  return p.symbol ? `file, about ${p.symbol}` : "file";
}

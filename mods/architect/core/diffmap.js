// A pull request's unified diff (as `gh pr diff` prints it) -> its files, their status, and the lines GitHub takes comments on.

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

/** Git writes paths with unusual characters C-quoted: "a/caf\303\251.txt". */
export function unquotePath(raw) {
  const s = raw.trim();
  if (!s.startsWith('"')) return s;
  const body = s.slice(1, s.endsWith('"') ? -1 : undefined);
  const named = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", a: "\x07", v: "\v" };
  let encoded = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== "\\") { encoded += encodeURIComponent(ch); continue; }
    const next = body[i + 1] ?? "";
    if (/[0-7]/.test(next)) { encoded += "%" + parseInt(body.slice(i + 1, i + 4), 8).toString(16).padStart(2, "0"); i += 3; }
    else { encoded += encodeURIComponent(named[next] ?? next); i += 1; }
  }
  try { return decodeURIComponent(encoded); } catch { return body; }
}

function stripPrefix(path, prefix) {
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/** "diff --git a/x b/y": the two paths, also when they contain spaces (then both halves are equal for unrenamed files). */
function gitHeaderPaths(rest) {
  if (rest.startsWith('"')) {
    const m = /^("(?:[^"\\]|\\.)*")\s+(.*)$/.exec(rest);
    if (m) return [stripPrefix(unquotePath(m[1]), "a/"), stripPrefix(unquotePath(m[2]), "b/")];
  }
  const half = (rest.length - 1) / 2;
  if (Number.isInteger(half) && rest[half] === " " && rest.slice(2, half) === rest.slice(half + 3)) {
    return [rest.slice(2, half), rest.slice(half + 3)];
  }
  const m = /^a\/(.*?) b\/(.*)$/.exec(rest);
  return m ? [m[1], m[2]] : [rest, rest];
}

function newFile(oldPath, path) {
  return { path, oldPath, status: "changed", binary: false, additions: 0, deletions: 0, hunks: [] };
}

/**
 * Parses a unified git diff. Never throws: lines it does not understand are skipped.
 * Returns {files: [{path, oldPath, status: "new"|"changed"|"removed"|"renamed", binary, additions, deletions,
 * hunks: [{oldStart, oldLines, newStart, newLines, context, lines: [{type: " "|"+"|"-", old, new, text}]}]}]}.
 * `path` is the path after the change; for a removed file it is the path it had.
 */
export function parseDiff(text) {
  const files = [];
  let file = null, hunk = null, oldLine = 0, newLine = 0;
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      const [a, b] = gitHeaderPaths(line.slice("diff --git ".length));
      file = newFile(a, b);
      files.push(file);
      hunk = null;
      continue;
    }
    if (!file) continue;
    if (hunk) {
      const type = line[0];
      if (type === "+" && hunk.newSeen < hunk.newLines) {
        hunk.lines.push({ type, old: null, new: newLine++, text: line.slice(1) });
        hunk.newSeen++; file.additions++;
        continue;
      }
      if (type === "-" && hunk.oldSeen < hunk.oldLines) {
        hunk.lines.push({ type, old: oldLine++, new: null, text: line.slice(1) });
        hunk.oldSeen++; file.deletions++;
        continue;
      }
      if ((type === " " || line === "") && hunk.oldSeen < hunk.oldLines && hunk.newSeen < hunk.newLines) {
        hunk.lines.push({ type: " ", old: oldLine++, new: newLine++, text: line.slice(1) });
        hunk.oldSeen++; hunk.newSeen++;
        continue;
      }
      if (type === "\\") continue;
      hunk = null;
    }
    const h = HUNK.exec(line);
    if (h) {
      hunk = {
        oldStart: +h[1], oldLines: h[2] === undefined ? 1 : +h[2], newStart: +h[3], newLines: h[4] === undefined ? 1 : +h[4],
        context: h[5].trim(), lines: [], oldSeen: 0, newSeen: 0,
      };
      oldLine = hunk.oldStart; newLine = hunk.newStart;
      file.hunks.push(hunk);
      continue;
    }
    if (/^new file mode /.test(line)) file.status = "new";
    else if (/^deleted file mode /.test(line)) file.status = "removed";
    else if (line.startsWith("rename from ")) { file.oldPath = unquotePath(line.slice(12)); file.status = "renamed"; }
    else if (line.startsWith("rename to ")) { file.path = unquotePath(line.slice(10)); file.status = "renamed"; }
    else if (line.startsWith("Binary files ") || line === "GIT binary patch") file.binary = true;
    else if (line.startsWith("--- ") && line.slice(4) !== "/dev/null") file.oldPath = stripPrefix(unquotePath(line.slice(4)), "a/");
    else if (line.startsWith("+++ ") && line.slice(4) !== "/dev/null") file.path = stripPrefix(unquotePath(line.slice(4)), "b/");
  }
  for (const f of files) {
    if (f.status === "removed") f.path = f.oldPath;
    if (f.status === "new") f.oldPath = null;
    for (const h of f.hunks) { delete h.oldSeen; delete h.newSeen; }
  }
  return { files };
}

/** The diff's file of a path, matched on the path after the change or, for renames, the one before. */
export function diffFile(diff, path) {
  const p = normalizePath(path);
  return diff?.files.find((f) => f.path === p) ?? diff?.files.find((f) => f.oldPath === p) ?? null;
}

export function changedPaths(diff) {
  return (diff?.files ?? []).map((f) => f.path);
}

export function normalizePath(path) {
  return String(path ?? "").trim().replace(/^\.\//, "").replace(/^\/+/, "");
}

/** The side a line number refers to: RIGHT is the file after the change, LEFT the file before it (GitHub's names). */
export const SIDES = Object.freeze(["RIGHT", "LEFT"]);

/**
 * The lines of a side GitHub takes inline comments on: RIGHT is added and context lines (numbered after the change),
 * LEFT is removed lines only (numbered before it), as SPIKE-INSPECT.md 3 found in GitHub's docs.
 */
export function commentableLines(file, side = "RIGHT") {
  if (!file || file.binary) return [];
  const left = side === "LEFT";
  return file.hunks.flatMap((h) => h.lines.filter((l) => (left ? l.type === "-" : l.type !== "-")).map((l) => (left ? l.old : l.new)));
}

/** Whether GitHub takes an inline comment on this line of this side. */
export function isCommentable(file, side, line) {
  return commentableLines(file, side).includes(line);
}

/** The commentable lines of a side as runs [{from, to}], for messages that say where comments can go. */
export function hunkRanges(file, side = "RIGHT") {
  const ranges = [];
  for (const n of [...new Set(commentableLines(file, side))].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1];
    if (last && n === last.to + 1) last.to = n; else ranges.push({ from: n, to: n });
  }
  return ranges;
}

export function formatRanges(ranges) {
  return ranges.map((r) => (r.from === r.to ? String(r.from) : `${r.from}-${r.to}`)).join(", ");
}

const DECLARATION_WORDS = "(?:class|interface|object|record|enum|struct|trait|type|typealias|fun|func|function|def|fn|module|namespace|impl|val|var|let|const)";
const MODIFIERS = "(?:public|private|protected|internal|static|final|abstract|override|async|suspend|open|export|default|synchronized|virtual)";
const CONTROL_WORDS = /^\s*(?:return|if|else|while|for|switch|case|catch|throw|new|await)\b/;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function symbolName(symbol) {
  return String(symbol).split(/[.#]/).pop();
}

/** A line that declares the symbol: after a declaration word (class, fun, def…), or as a method header (modifiers and a type, the name, "(", ending in "{", ":" or "="). */
export function declares(text, symbol) {
  const name = escapeRegExp(symbolName(symbol));
  if (new RegExp(`\\b${DECLARATION_WORDS}\\b[^=(]*?(?<![\\w$])${name}(?![\\w$])`).test(text)) return true;
  if (CONTROL_WORDS.test(text)) return false;
  const header = new RegExp(`^\\s*(?:@\\w+\\s+)*(?:${MODIFIERS}\\s+)*(?:[\\w<>\\[\\],.?]+\\s+)?${name}\\s*(?:<[^>]*>\\s*)?\\(`);
  return header.test(text) && /[{:=(]\s*$/.test(text.trimEnd());
}

/**
 * Where a symbol is declared among the lines the diff shows, or null. Lines after the change come first;
 * a removed file is searched on its old side.
 */
export function findDeclaration(file, symbol) {
  if (!file || file.binary || !symbol) return null;
  const sides = file.status === "removed" ? [["old", "LEFT"]] : [["new", "RIGHT"], ["old", "LEFT"]];
  for (const [key, side] of sides) {
    for (const h of file.hunks) {
      for (const l of h.lines) {
        const onSide = side === "LEFT" ? l.type === "-" : l.type !== "-";
        if (onSide && declares(l.text, symbol)) return { side, line: l[key] };
      }
    }
  }
  return null;
}

/** Whether a symbol name appears anywhere in the file's diff, hunk headers included. */
export function mentionsSymbol(file, symbol) {
  if (!file || !symbol) return false;
  const word = new RegExp(`(?<![\\w$])${escapeRegExp(symbolName(symbol))}(?![\\w$])`);
  return file.hunks.some((h) => word.test(h.context) || h.lines.some((l) => word.test(l.text)));
}

/** Up to `count` lines around a line of a side, as the diff shows them: [{line, text, type}]. For the comment popup's preview. */
export function linesAround(file, { side = "RIGHT", line = null, count = 3 } = {}) {
  if (!file) return [];
  const key = side === "LEFT" ? "old" : "new";
  const visible = file.hunks.flatMap((h) => h.lines.filter((l) => l[key] !== null && (side === "LEFT" || l.type !== "-")));
  if (!visible.length) return [];
  const at = line === null ? 0 : Math.max(0, visible.findIndex((l) => l[key] >= line));
  const start = Math.max(0, Math.min(at - Math.floor((count - 1) / 2), visible.length - count));
  return visible.slice(start, start + count).map((l) => ({ line: l[key], text: l.text, type: l.type }));
}

/**
 * A path pattern as written in an inspection: a plain path matches that file or everything below it (a folder),
 * "*" matches within one path segment, "**" across segments, "?" one character.
 */
export function pathMatcher(pattern) {
  const p = normalizePath(pattern).replace(/\/+$/, "");
  if (!/[*?]/.test(p)) return (path) => path === p || path.startsWith(p + "/");
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === "*" && p[i + 1] === "*") {
      i++;
      if (p[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*";
    } else if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else re += escapeRegExp(ch);
  }
  const rx = new RegExp(`^${re}(?:/.*)?$`);
  return (path) => rx.test(path);
}

/** The changed files a list of patterns covers, in diff order. A moved file belongs where it went, not where it came from. */
export function filesMatching(diff, patterns) {
  const matchers = patterns.map(pathMatcher);
  return (diff?.files ?? []).filter((f) => matchers.some((m) => m(f.path))).map((f) => f.path);
}

/** Totals for a set of files of the diff (all of them by default): {files, additions, deletions}. */
export function diffStats(diff, paths = null) {
  const set = paths ? new Set(paths) : null;
  const files = (diff?.files ?? []).filter((f) => !set || set.has(f.path));
  return { files: files.length, additions: files.reduce((n, f) => n + f.additions, 0), deletions: files.reduce((n, f) => n + f.deletions, 0) };
}

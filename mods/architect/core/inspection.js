// .architect/inspect-<pr>.md -> inspection model with stable ids (views V1.., findings F1.., published comments C1.., objects by d2 id).

import { splitDocument, subBlocks, parseView, quoteLines, proseOf } from "./plan.js";
import { parseAnchor, resolvePlacement } from "./placement.js";
import { filesMatching } from "./diffmap.js";
import { canonicalObjectId } from "./hits.js";

export const INSPECTION_SECTIONS = Object.freeze(["Views", "Findings", "Published"]);
export const INSPECTION_REQUIRED = Object.freeze(["Views"]);
export const REAL_ANSWERS = Object.freeze(["yes", "no", "unsure"]);

/**
 * The four verdicts of each kind of "claim vs actual" view, in the same order: matches, differs, absent, outside the claim.
 * The tab draws them as tags by symbol; the texts are what authors write.
 */
export const VERDICTS = Object.freeze({
  plan: Object.freeze([
    { text: "as planned", symbol: "✓" },
    { text: "built differently", symbol: "~" },
    { text: "missing", symbol: "✗" },
    { text: "unplanned", symbol: "+" },
  ]),
  review: Object.freeze([
    { text: "fixed as stated", symbol: "✓" },
    { text: "fixed differently", symbol: "~" },
    { text: "not fixed", symbol: "✗" },
    { text: "disputed", symbol: "?" },
  ]),
});

const VIEW_KINDS_WITH_VERDICTS = Object.freeze({ "plan vs actual": "plan", "review vs actual": "review" });
const FINDING_FIELDS = Object.freeze(["anchor", "object", "real", "unfixed", "fix", "verdict"]);
const PUBLISHED_FIELDS = Object.freeze(["thread", "verdict", "reply", "actual", "anchor", "object"]);
const RECORD_FIELDS = Object.freeze(["round", "author", "placement", "source", "url", "reply-to", "resolved"]);
const VIEW_LIST_LINE = /^\s*[-*+]\s+(anchor|verdict|files|aside|decision)\s+(.+?)\s*:\s*(.*)$/i;
const PLAN_LINE = /^\s*[-*+]\s+plan\s*:\s*(.+)$/i;

function canonicalSection(name) {
  return INSPECTION_SECTIONS.find((s) => s.toLowerCase() === name.trim().toLowerCase()) ?? null;
}

/** "plan" for a Plan vs actual view, "review" for a Review vs actual view, null for views without verdicts. */
export function verdictKindOf(view) {
  return VIEW_KINDS_WITH_VERDICTS[String(view?.kind ?? "").trim().toLowerCase().replace(/\s+/g, " ")] ?? null;
}

/**
 * Reads "<verdict>[, <note>]" against the verdicts of a kind ("plan", "review", or null for either).
 * The symbol alone is accepted too. Returns {verdict, symbol, slot, kind, note, raw}; verdict is null when it is not one of them.
 */
export function parseVerdict(text, kind = null) {
  const raw = String(text ?? "").trim();
  const lower = raw.toLowerCase();
  const kinds = kind ? [kind] : ["plan", "review"];
  for (const k of kinds) {
    const list = VERDICTS[k];
    const sorted = list.map((v, slot) => ({ ...v, slot })).sort((a, b) => b.text.length - a.text.length);
    for (const v of sorted) {
      for (const word of [v.text, v.symbol]) {
        if (lower === word || (lower.startsWith(word) && /^[\s,;:.\-–—(]/.test(lower.slice(word.length)))) {
          const note = raw.slice(word.length).replace(/^[\s,;:.\-–—]+/, "").trim();
          return { verdict: v.text, symbol: v.symbol, slot: v.slot, kind: k, note: note || null, raw };
        }
      }
    }
  }
  return { verdict: null, symbol: null, slot: null, kind: kind ?? null, note: null, raw };
}

/** "yes, the retry branch is never reached" -> {answer: "yes", evidence: "the retry branch is never reached"}. */
export function parseReal(text) {
  const raw = String(text ?? "").trim();
  const m = /^(yes|no|unsure)(?![\w])[\s,;:.\-–—]*(.*)$/i.exec(raw);
  return m ? { answer: m[1].toLowerCase(), evidence: m[2].trim() || null, raw } : { answer: null, evidence: raw || null, raw };
}

/** "~15 lines" -> 15; null when no number is written. */
export function fixLines(text) {
  const m = /(\d+)/.exec(String(text ?? ""));
  return m ? +m[1] : null;
}

function splitPatterns(value) {
  return value.split(/[,;]/).map((s) => s.trim().replace(/^`|`$/g, "")).filter(Boolean);
}

function parseHeader(title, preamble) {
  const head = /^PR\s*#(\d+)\s*(?:[:\-–—]\s*)?(.*)$/i.exec(title ?? "");
  const meta = { pr: head ? +head[1] : null, prTitle: head ? head[2].trim() : (title ?? "").trim(), base: null, head: null, commit: null, fileCount: null, round: null, metaLine: null };
  const summary = [];
  for (const q of quoteLines(preamble)) {
    const parts = q.text.split(/\s+[·|]\s+/).map((p) => p.trim());
    const known = parts.map((p) => {
      let m;
      if ((m = /^base\s*:\s*(.+)$/i.exec(p))) { meta.base = m[1].trim(); return true; }
      if ((m = /^head\s*:\s*(.+)$/i.exec(p))) { meta.head = m[1].trim(); return true; }
      if ((m = /^(\d+)\s+files?\b/i.exec(p))) { meta.fileCount = +m[1]; return true; }
      if ((m = /^round\s+(\d+)$/i.exec(p))) { meta.round = +m[1]; return true; }
      if ((m = /^(?:commit|sha)\s*:?\s*([0-9a-f]{7,40})$/i.exec(p))) { meta.commit = m[1].toLowerCase(); return true; }
      return false;
    });
    if (known.some(Boolean) && meta.metaLine === null) meta.metaLine = q.line;
    else summary.push(q.text);
  }
  const prose = proseOf(preamble.filter((l) => !(l.inFence || l.fenceOpen || l.fenceClose) && !/^>/.test(l.raw)));
  if (prose) summary.push(prose);
  return { ...meta, summary: summary.join("\n").trim() || null };
}

/**
 * "honoured, runs in ExportJobs" -> {honoured: true, note: "runs in ExportJobs"}; "not honoured" -> false. The symbols ✓ and ✗
 * are accepted too. `honoured` is null when the text is neither.
 */
export function parseHonoured(text) {
  const raw = String(text ?? "").trim();
  const m = /^(not\s+honou?red|honou?red|✓|✗)(?=$|[\s,;:.\-–—(])[\s,;:.\-–—]*(.*)$/i.exec(raw);
  if (!m) return { honoured: null, note: raw || null, raw };
  const word = m[1].toLowerCase();
  return { honoured: word === "✓" || word.startsWith("honou"), note: m[2].trim() || null, raw };
}

function parseInspectionView(block, index) {
  const lists = [];
  const rest = [];
  let plan = null;
  for (const l of block.body) {
    const code = l.inFence || l.fenceOpen || l.fenceClose;
    const m = !code && VIEW_LIST_LINE.exec(l.raw);
    const p = !code && !m && PLAN_LINE.exec(l.raw);
    if (m) lists.push({ key: m[1].toLowerCase(), objectId: m[2].trim().replace(/^`|`$/g, ""), value: m[3].trim(), line: l.n });
    else if (p && !plan) plan = { raw: p[1].trim(), line: l.n };
    else rest.push(l);
  }
  const view = parseView({ ...block, body: rest }, index);
  const verdictKind = verdictKindOf(view);
  const anchors = [], verdicts = [], files = [], aside = [], decisions = [];
  for (const item of lists) {
    const base = { objectId: item.objectId, line: item.line };
    if (item.key === "anchor") anchors.push({ ...base, anchor: parseAnchor(item.value) });
    else if (item.key === "verdict") verdicts.push({ ...base, ...parseVerdict(item.value, verdictKind) });
    else if (item.key === "decision") {
      const [id, ...label] = item.objectId.split(/\s+/);
      decisions.push({ id: id.replace(/[:.]$/, ""), label: label.join(" ").trim() || null, line: item.line, ...parseHonoured(item.value) });
    }
    else (item.key === "files" ? files : aside).push({ ...base, patterns: splitPatterns(item.value) });
  }
  return { ...view, verdictKind, anchors, verdicts, files, aside, decisions, plan };
}

/** Splits an entry's body into its "- key: value" fields (known keys, at the top) and the text after them. */
function fieldsAndBody(lines, known) {
  const fields = {};
  const body = [];
  let last = null;
  let inFields = true;
  for (const l of lines) {
    const code = l.inFence || l.fenceOpen || l.fenceClose;
    const m = inFields && !code && /^\s*[-*+]\s+([A-Za-z][A-Za-z-]*)\s*:\s*(.*)$/.exec(l.raw);
    if (m && known.includes(m[1].toLowerCase())) {
      const key = m[1].toLowerCase();
      if (fields[key]) fields[key].value += "\n" + m[2].trim();
      else fields[key] = { value: m[2].trim(), line: l.n };
      last = fields[key];
      continue;
    }
    if (inFields && last && !code && /^\s{2,}\S/.test(l.raw)) { last.value += " " + l.raw.trim(); continue; }
    if (inFields && !l.raw.trim()) continue;
    inFields = false;
    body.push(l);
  }
  return { fields, body };
}

function idAndTitle(heading, letter, index) {
  const written = new RegExp(`^${letter}(\\d+)\\s*[:.]\\s*`, "i").exec(heading);
  return { id: written ? `${letter}${+written[1]}` : `${letter}${index + 1}`, title: heading.slice(written ? written[0].length : 0).trim(), idWritten: !!written };
}

function parseFinding(block, index) {
  const { id, title, idWritten } = idAndTitle(block.heading, "F", index);
  const { fields, body } = fieldsAndBody(block.body, FINDING_FIELDS);
  const value = (k) => fields[k]?.value ?? null;
  const verdict = fields.verdict ? parseVerdict(fields.verdict.value, "plan") : null;
  return {
    id, idWritten, title, heading: block.heading, line: block.line,
    anchor: fields.anchor ? parseAnchor(fields.anchor.value) : null,
    object: value("object") ? value("object").replace(/^`|`$/g, "") : null,
    real: fields.real ? parseReal(fields.real.value) : null,
    unfixed: value("unfixed"),
    fix: value("fix"),
    fixLines: fixLines(value("fix")),
    verdict,
    drift: !!verdict,
    fields,
    body: proseOf(body),
  };
}

function parsePublished(block, index) {
  const { id, title, idWritten } = idAndTitle(block.heading, "C", index);
  const { fields, body } = fieldsAndBody(block.body, [...PUBLISHED_FIELDS, ...RECORD_FIELDS]);
  const value = (k) => fields[k]?.value ?? null;
  const record = Object.fromEntries(RECORD_FIELDS.filter((k) => fields[k]).map((k) => [k, fields[k].value]));
  const quote = [], note = [];
  for (const l of body) {
    if (!(l.inFence || l.fenceOpen || l.fenceClose) && /^>\s?/.test(l.raw)) quote.push(l.raw.replace(/^>\s?/, ""));
    else note.push(l);
  }
  return {
    id, idWritten, target: title, heading: block.heading, line: block.line,
    thread: value("thread"),
    verdict: fields.verdict ? parseVerdict(fields.verdict.value, "review") : null,
    reply: value("reply"),
    actual: value("actual"),
    anchor: fields.anchor ? parseAnchor(fields.anchor.value) : null,
    object: value("object") ? value("object").replace(/^`|`$/g, "") : null,
    record,
    fields,
    quote: quote.join("\n").trim(),
    note: proseOf(note),
  };
}

/**
 * Parses an inspection. Never throws: anything malformed is left for lintInspection to report.
 * Returns {type: "inspection", title, titleLine, pr, prTitle, base, head, commit, fileCount, round, metaLine, summary,
 * sections, views, findings, published}. Views carry the plan view fields plus anchors, verdicts, files and aside.
 */
export function parseInspection(text) {
  const { title, titleLine, preamble, sections } = splitDocument(text, canonicalSection);
  const bodyOf = (name) => sections.find((s) => s.canonical === name)?.body ?? [];
  return {
    type: "inspection",
    title,
    titleLine,
    ...parseHeader(title, preamble),
    sections: sections.map(({ name, canonical, line }) => ({ name, canonical, line })),
    views: subBlocks(bodyOf("Views")).map(parseInspectionView),
    findings: subBlocks(bodyOf("Findings")).map(parseFinding),
    published: subBlocks(bodyOf("Published")).map(parsePublished),
  };
}

/**
 * "inspection" when the text is an inspection, else "plan". A plan's own sections (Steps, Decisions) always make it a plan;
 * otherwise a title "# PR #<n>…", or a Findings or Published section, makes it an inspection. The CLI and the tab choose the
 * parser with it.
 */
export function documentType(text) {
  const { title, sections } = splitDocument(text, (name) => name.trim().toLowerCase());
  const names = new Set(sections.map((s) => s.canonical));
  if (names.has("steps") || names.has("decisions")) return "plan";
  if (title && /^PR\s*#\d+/i.test(title.trim())) return "inspection";
  if (names.has("findings") || names.has("published")) return "inspection";
  return "plan";
}

/** The PR number in a path like ".architect/inspect-412.md", or null. */
export function prFromPath(path) {
  const m = /(?:^|\/)inspect-(\d+)\.md$/.exec(String(path ?? ""));
  return m ? +m[1] : null;
}

/** Where an inspection of a PR lives, relative to the worktree. */
export function inspectionPath(pr, dir = ".architect") {
  return `${dir}/inspect-${pr}.md`;
}

/** The PR's unified diff the agent stores next to the inspection, so checks and placement stay offline. */
export function storedDiffPath(inspectionFile) {
  return String(inspectionFile).replace(/\.md$/, "") + ".diff";
}

/** What the tab writes after publishing; round 2 reads it. */
export function publishedRecordPath(inspectionFile) {
  return String(inspectionFile).replace(/\.md$/, "") + ".published.md";
}

function sameObject(a, b) {
  return canonicalObjectId(a) === canonicalObjectId(b);
}

/** The anchor of an object: from the given view first, then from any view. Null when no view anchors it. */
export function objectAnchor(inspection, objectId, viewId = null) {
  const views = [...inspection.views].sort((a, b) => (a.id === viewId ? -1 : b.id === viewId ? 1 : 0));
  for (const v of views) {
    const a = v.anchors.find((x) => sameObject(x.objectId, objectId));
    if (a) return a.anchor;
  }
  return null;
}

/**
 * The changed files that belong to an object, in diff order: its anchor's path, its `files` and `aside` patterns in any view,
 * and, for a container, those of the objects inside it. The comment popup offers these as other places to land.
 */
export function objectFiles(inspection, objectId, diff) {
  const id = canonicalObjectId(objectId);
  const inside = (other) => { const o = canonicalObjectId(other); return o === id || o.startsWith(id + "."); };
  const patterns = [];
  for (const v of inspection.views) {
    for (const a of v.anchors) if (inside(a.objectId) && a.anchor?.path) patterns.push(a.anchor.path);
    for (const f of [...v.files, ...v.aside]) if (inside(f.objectId)) patterns.push(...f.patterns);
  }
  return filesMatching(diff, patterns);
}

/** Changed files grouped by the objects whose `files`/`aside` patterns or anchors claim them, for the overview's file list. */
export function filesByObject(inspection, diff, viewId = null) {
  const views = viewId ? inspection.views.filter((v) => v.id === viewId) : inspection.views;
  const out = new Map();
  for (const v of views) {
    for (const item of [...v.anchors.map((a) => ({ objectId: a.objectId, patterns: a.anchor?.path ? [a.anchor.path] : [], aside: false })),
      ...v.files.map((f) => ({ ...f, aside: false })), ...v.aside.map((f) => ({ ...f, aside: true }))]) {
      const entry = out.get(item.objectId) ?? { objectId: item.objectId, files: [], aside: false };
      entry.aside ||= item.aside;
      for (const p of filesMatching(diff, item.patterns)) if (!entry.files.includes(p)) entry.files.push(p);
      out.set(item.objectId, entry);
    }
  }
  return [...out.values()];
}

/** Finding ids per object id, so the tab can badge objects with their count. */
export function findingsByObject(inspection) {
  const out = new Map();
  for (const f of inspection.findings) {
    if (!f.object) continue;
    const id = canonicalObjectId(f.object);
    out.set(id, [...(out.get(id) ?? []), f.id]);
  }
  return out;
}

/** Verdict tags of a view: Map(object id -> verdict), for the tab to draw beside the objects. */
export function verdictTags(view) {
  return new Map((view?.verdicts ?? []).filter((v) => v.verdict).map((v) => [canonicalObjectId(v.objectId), v]));
}

/**
 * Where a comment lands: its own anchor, else the anchor of the object it is about, else the first changed file of that
 * object; never nowhere (see resolvePlacement).
 */
export function commentPlacement(inspection, diff, { anchor = null, objectId = null, viewId = null } = {}) {
  const own = anchor ?? (objectId ? objectAnchor(inspection, objectId, viewId) : null);
  const fallbackPaths = objectId ? objectFiles(inspection, objectId, diff) : [];
  return resolvePlacement(own, diff, { fallbackPaths });
}

/** Where a finding lands on GitHub. */
export function findingPlacement(inspection, diff, finding) {
  return commentPlacement(inspection, diff, { anchor: finding.anchor, objectId: finding.object });
}

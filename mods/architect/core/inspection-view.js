// What the Inspection tab shows, as plain data: the rail's view tree, triage in words, badges, the order findings are
// stepped through, where a comment lands with a few lines of that place, and the overview's files by module.
// Pure: the tab draws these and keeps no logic of its own.
import { canonicalObjectId } from "./hits.js";
import { findingDecision, groupFindings, isSeen, publishedThisRound } from "./session.js";
import { objectFiles, commentPlacement, findingPlacement } from "./inspection.js";
import { parseAnchor, describePlacement, resolvePlacement } from "./placement.js";
import { diffFile, linesAround, diffStats, filesMatching } from "./diffmap.js";

const DETAIL_KIND = /^(.*?)\s*[›>]\s*(.+)$/;

function sameKind(a, b) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}

/**
 * The rail's views: [{index, view, depth, parent, label}]. A detail view (kind "Module map › alarm") nests under the
 * nearest earlier view of the kind before the "›"; without one it stays at the top level under its full kind.
 */
export function viewTree(views = []) {
  const out = [];
  views.forEach((view, index) => {
    const m = DETAIL_KIND.exec(view.kind ?? "");
    const parent = m ? [...out].reverse().find((o) => o.depth === 0 && sameKind(o.view.kind, m[1])) : null;
    if (parent) out.push({ index, view, depth: 1, parent: parent.index, label: m[2].trim() });
    else out.push({ index, view, depth: 0, parent: null, label: view.kind });
  });
  return out;
}

const REAL_WORDS = Object.freeze({ yes: "Real", no: "Not real", unsure: "Unsure" });

/** The triage fields in the words a card shows: {answer, real, evidence, unfixed, fix}. A drift finding shows its verdict. */
export function triage(finding) {
  if (finding.drift) {
    const v = finding.verdict ?? {};
    return { answer: null, real: v.verdict ? `${v.symbol} ${v.verdict}` : "Drift", evidence: null, unfixed: v.note ?? null, fix: null, drift: true, slot: v.slot ?? null };
  }
  const answer = finding.real?.answer ?? null;
  const n = finding.fixLines;
  const fix = n == null ? (finding.fix || null) : n === 0 ? "no fix needed" : `~${n} ${n === 1 ? "line" : "lines"}`;
  return { answer, real: REAL_WORDS[answer] ?? "Not triaged", evidence: finding.real?.evidence ?? null, unfixed: finding.unfixed ?? null, fix };
}

function within(objectId, selected) {
  if (!objectId || !selected) return false;
  const o = canonicalObjectId(objectId), s = canonicalObjectId(selected);
  return o === s || o.startsWith(s + ".");
}

/**
 * Counts for the badges on objects: Map(canonical object id -> {count, undecided}). A badge counts the findings still in
 * play (undecided or kept); dismissed and already published ones drop out, so the badges empty as the person triages.
 */
export function objectBadges(inspection, session) {
  const out = new Map();
  for (const f of inspection.findings) {
    if (!f.object) continue;
    const state = findingDecision(session, f).state;
    if (state !== "open" && state !== "kept") continue;
    const id = canonicalObjectId(f.object);
    const b = out.get(id) ?? { count: 0, undecided: 0 };
    out.set(id, { count: b.count + 1, undecided: b.undecided + (state === "open" ? 1 : 0) });
  }
  return out;
}

/**
 * The right column's findings: the groups of groupFindings (drift from an approved plan included, so the counts match
 * what Publish does), narrowed to one object (and what is inside it) when one is
 * selected, plus `order` (the ids n and p step through: the list, then the not-real group when it is open), `undecided`,
 * `handled` (every finding decided) and `toDecide` (what the "to decide" status shows: nothing once the round is published).
 */
export function findingsColumn(inspection, session, { object = null, showNotReal = false } = {}) {
  const groups = groupFindings(inspection, session);
  const keep = (x) => !object || within(x.finding.object, object);
  const review = groups.review.filter(keep), notReal = groups.notReal.filter(keep), drift = groups.drift.filter(keep);
  const order = [...review, ...drift, ...(showNotReal ? notReal : [])].map((x) => x.finding.id);
  const all = [...groups.review, ...groups.drift, ...groups.notReal];
  const undecided = all.filter((x) => x.decision.state === "open").length;
  const published = publishedThisRound(session);
  return { review, notReal, drift, order, undecided, toDecide: published ? 0 : undecided, published, total: inspection.findings.length, handled: all.length > 0 && undecided === 0 };
}

/** The finding after (step 1) or before (step -1) the current one in `order`; the first or last when none is current. */
export function stepFinding(order, current, step) {
  if (!order.length) return null;
  const i = order.indexOf(current);
  if (i < 0) return step > 0 ? order[0] : order[order.length - 1];
  return order[Math.max(0, Math.min(order.length - 1, i + step))];
}

/**
 * The view to show an object in: the current one when it has the object, else the first that does. `objectsByView` is
 * Map(view id -> Set of canonical ids) from the compiled diagrams; views not compiled yet are judged by their anchors.
 * Null when no view has it.
 */
export function viewIndexForObject(views, objectId, { objectsByView = new Map(), current = 0 } = {}) {
  if (!objectId) return null;
  const id = canonicalObjectId(objectId);
  const has = (v) => {
    const ids = objectsByView.get(v.id);
    if (ids) return ids.has(id);
    return [...(v.anchors ?? []), ...(v.files ?? []), ...(v.aside ?? []), ...(v.verdicts ?? [])].some((a) => canonicalObjectId(a.objectId) === id);
  };
  if (views[current] && has(views[current])) return current;
  const i = views.findIndex(has);
  return i < 0 ? null : i;
}

function lastSegments(path, n = 2) {
  const parts = String(path ?? "").split("/");
  return parts.length > n ? "…/" + parts.slice(-n).join("/") : String(path ?? "");
}

/** A path short enough for a card: its last two segments. */
export function shortPath(path) {
  return lastSegments(path);
}

function option(diff, placement, lines) {
  const file = diffFile(diff, placement.path);
  return {
    path: placement.path, placement, where: describePlacement(placement), status: file?.status ?? null,
    lines: linesAround(file, { side: placement.side ?? "RIGHT", line: placement.kind === "line" ? placement.line : null, count: lines }),
  };
}

/**
 * Where a comment lands, for the comment popup: {current, options, reason}. `current` is the chosen placement (or the
 * proposed one) with a few lines of that place from the stored diff; `options` are the proposed place and the other
 * changed files of the object, file-level, so the person can move it. Null without a stored diff.
 */
export function landing(inspection, diff, { objectId = null, viewId = null, finding = null, chosen = null, lines = 4 } = {}) {
  if (!diff?.files?.length) return null;
  const proposed = finding ? findingPlacement(inspection, diff, finding) : commentPlacement(inspection, diff, { objectId, viewId });
  if (!proposed?.path) return null;
  const options = [option(diff, proposed, lines)];
  const object = finding?.object ?? objectId;
  for (const path of object ? objectFiles(inspection, object, diff) : []) {
    if (options.some((o) => o.path === path)) continue;
    options.push(option(diff, resolvePlacement(parseAnchor(`file ${path}`), diff), lines));
  }
  const pick = chosen?.path ? options.find((o) => o.path === chosen.path && o.where === describePlacement(chosen)) ?? option(diff, chosen, lines) : options[0];
  return { current: pick, options, reason: proposed.reason ?? null, guessed: !!proposed.guessed };
}

/**
 * The overview's file list: one group per module of the view that claims files ({objectId, aside, seen, files, stats}),
 * files as {path, status, additions, deletions}, then "Not in any module" for changed files no group claims, so nothing is
 * hidden. Empty for views without file groups.
 */
export function moduleFiles(_inspection, diff, view, session) {
  if (!view || !diff?.files?.length || !(view.files?.length || view.aside?.length)) return [];
  const groupsOf = (list, aside) => list.map((g) => ({ objectId: g.objectId, aside, files: filesMatching(diff, g.patterns) }));
  const merged = new Map();
  for (const g of [...groupsOf(view.files ?? [], false), ...groupsOf(view.aside ?? [], true)]) {
    const e = merged.get(g.objectId) ?? { objectId: g.objectId, aside: false, files: [] };
    e.aside ||= g.aside;
    for (const p of g.files) if (!e.files.includes(p)) e.files.push(p);
    merged.set(g.objectId, e);
  }
  const entries = [...merged.values()].filter((e) => e.files.length);
  const claimed = new Set(entries.flatMap((e) => e.files));
  const fileOf = (path) => { const f = diffFile(diff, path); return { path, status: f?.status ?? null, additions: f?.additions ?? 0, deletions: f?.deletions ?? 0 }; };
  const groups = entries.map((e) => ({ objectId: e.objectId, aside: e.aside, seen: isSeen(session, e.objectId), files: e.files.map(fileOf), stats: diffStats(diff, e.files) }));
  const rest = diff.files.map((f) => f.path).filter((p) => !claimed.has(p));
  if (rest.length) groups.push({ objectId: null, aside: false, seen: false, files: rest.map(fileOf), stats: diffStats(diff, rest) });
  return groups;
}

/** The PR's size for the rail: "14 files · +980 −40"; null without a stored diff. */
export function prSize(diff) {
  if (!diff?.files?.length) return null;
  const s = diffStats(diff);
  return `${s.files} ${s.files === 1 ? "file" : "files"} · +${s.additions} −${s.deletions}`;
}

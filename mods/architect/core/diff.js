// What changed between two versions of a plan.

function byKey(list, key) {
  return new Map(list.map((x) => [key(x), x]));
}

function sameList(a = [], b = []) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * Objects of one view compared by d2 id: added, removed, and changed (label or applied classes differ).
 * Lifelines are left out: they follow their actor.
 */
export function diffObjects(before, after) {
  const pick = (hits) => (hits?.regions ?? []).filter((r) => r.kind !== "lifeline");
  const a = byKey(pick(before), (r) => r.id), b = byKey(pick(after), (r) => r.id);
  const added = [], removed = [], changed = [];
  for (const [id, r] of b) {
    const old = a.get(id);
    if (!old) added.push({ id, kind: r.kind, label: r.label });
    else if (old.label !== r.label || !sameList([...old.classes].sort(), [...r.classes].sort())) {
      changed.push({ id, kind: r.kind, before: { label: old.label, classes: old.classes }, after: { label: r.label, classes: r.classes } });
    }
  }
  for (const [id, r] of a) if (!b.has(id)) removed.push({ id, kind: r.kind, label: r.label });
  return { added, removed, changed };
}

/**
 * Compares two parsed plans. Views are matched by id (V1, V2… by position), steps by number,
 * decisions by id. `beforeHits`/`afterHits` map view ids to parseHits results; without them
 * object-level changes are empty and only the source comparison counts.
 */
export function diffPlans(before, after, { beforeHits = {}, afterHits = {} } = {}) {
  const views = diffViews(before.views, after.views, { beforeHits, afterHits });

  const stepText = (s) => JSON.stringify([s.title, s.depends, s.touches, s.pr, s.detail]);
  const steps = diffById(before.steps, after.steps, (s) => s.id, stepText);
  const decisionText = (d) => JSON.stringify([d.question, d.options.map((o) => [o.text, o.recommended]), d.context]);
  const decisions = diffById(before.decisions, after.decisions, (d) => d.id, decisionText);
  const changed = views.some((v) => v.status !== "unchanged") || [steps, decisions].some((d) => d.added.length || d.removed.length || d.changed.length)
    || before.title !== after.title || before.goal !== after.goal || JSON.stringify(before.risks.map((r) => r.text)) !== JSON.stringify(after.risks.map((r) => r.text));
  return { changed, views, steps, decisions };
}

/**
 * Views matched by id (V1, V2… by position), or with `match` (after view -> before view or null) by anything else: new, removed,
 * changed (source, prose or title) or unchanged, with object changes when both sides compiled. Entries carry the after view's
 * id; `beforeId` is added when the matched view had another id. `annotations(view)` adds what else counts as the view's
 * content (an inspection's anchors and verdicts).
 */
export function diffViews(beforeViews, afterViews, { beforeHits = {}, afterHits = {}, annotations = null, match = null } = {}) {
  const views = [];
  const oldViews = byKey(beforeViews, (v) => v.id);
  const counterpart = match ?? ((v) => oldViews.get(v.id) ?? null);
  const matched = new Set();
  for (const v of afterViews) {
    const old = counterpart(v);
    if (!old) { views.push({ id: v.id, title: v.title, status: "new", objects: diffObjects(null, afterHits[v.id]) }); continue; }
    matched.add(old);
    const sourceChanged = old.source !== v.source;
    const proseChanged = old.prose !== v.prose;
    const titleChanged = old.heading !== v.heading;
    // A side that did not compile has no objects to compare; calling all of them removed would mislead.
    const comparable = sourceChanged && beforeHits[old.id] && afterHits[v.id];
    const objects = comparable ? diffObjects(beforeHits[old.id], afterHits[v.id]) : { added: [], removed: [], changed: [] };
    const annotationsChanged = annotations ? annotations(old) !== annotations(v) : false;
    const status = sourceChanged || proseChanged || titleChanged || annotationsChanged ? "changed" : "unchanged";
    const entry = { id: v.id, title: v.title, status, sourceChanged, proseChanged, titleChanged, objects };
    if (old.id !== v.id) entry.beforeId = old.id;
    if (annotations) entry.annotationsChanged = annotationsChanged;
    views.push(entry);
  }
  for (const v of beforeViews) if (!matched.has(v)) views.push({ id: v.id, title: v.title, status: "removed" });
  return views;
}

function normalTitle(view) {
  return String(view.title ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const D2_SHAPE_LINE = /^\s*([A-Za-z_][\w.-]*)\s*(?::|\{|$)/;
const D2_EDGE = /([A-Za-z_][\w.-]*)\s*(?:<->|->|<-|--)\s*([A-Za-z_][\w.-]*)/g;

/** The objects a view is about: compiled ids when there are hits, else the shape and edge ends named in its d2, plus its list lines. */
function viewObjects(view, hits) {
  const ids = new Set();
  if (hits?.regions) for (const r of hits.regions) ids.add(r.id);
  else {
    for (const line of String(view.source ?? "").split("\n")) {
      if (/^\s*(#|\}|style|class|classes|direction|vars|near|label|shape|icon|width|height|link|tooltip)\b/.test(line) && !/->|<-|--/.test(line)) continue;
      for (const m of line.matchAll(D2_EDGE)) { ids.add(m[1]); ids.add(m[2]); }
      const shape = /->|<-|--/.test(line) ? null : D2_SHAPE_LINE.exec(line);
      if (shape) ids.add(shape[1]);
    }
  }
  for (const list of [view.anchors, view.verdicts, view.files, view.aside]) for (const item of list ?? []) ids.add(item.objectId);
  return ids;
}

function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const x of a) if (b.has(x)) shared++;
  return shared / (a.size + b.size - shared);
}

const SAME_VIEW_OVERLAP = 0.3;

/**
 * Pairs the views of two rounds by what they are rather than where they stand: the same kind and title first; then, per kind,
 * a lone view on each side (its title, a claim, was reworded); then the views of one kind that share the most objects.
 * Returns after view -> before view (or null for a new view).
 */
export function matchViewsByIdentity(beforeViews, afterViews, { beforeHits = {}, afterHits = {} } = {}) {
  const pairs = new Map();
  const freeBefore = new Set(beforeViews);
  const take = (after, before) => { pairs.set(after, before); freeBefore.delete(before); };
  const kindOf = (v) => String(v.kind ?? "").trim().toLowerCase();
  const unpaired = () => afterViews.filter((v) => !pairs.has(v));

  for (const after of afterViews) {
    const same = [...freeBefore].find((b) => kindOf(b) === kindOf(after) && normalTitle(b) === normalTitle(after));
    if (same) take(after, same);
  }
  for (const after of unpaired()) {
    const sameKindAfter = unpaired().filter((v) => kindOf(v) === kindOf(after));
    const sameKindBefore = [...freeBefore].filter((b) => kindOf(b) === kindOf(after));
    if (sameKindAfter.length === 1 && sameKindBefore.length === 1) take(after, sameKindBefore[0]);
  }
  const candidates = [];
  for (const after of unpaired()) {
    const objects = viewObjects(after, afterHits[after.id]);
    for (const before of freeBefore) {
      if (kindOf(before) !== kindOf(after)) continue;
      const score = overlap(objects, viewObjects(before, beforeHits[before.id]));
      if (score >= SAME_VIEW_OVERLAP) candidates.push({ after, before, score });
    }
  }
  candidates.sort((x, y) => y.score - x.score);
  for (const { after, before, score } of candidates) if (!pairs.has(after) && freeBefore.has(before)) take(after, before);

  return (after) => pairs.get(after) ?? null;
}

/** What an inspection view says beyond its diagram: anchors, verdicts and file groups, as comparable text. */
function inspectionAnnotations(view) {
  return JSON.stringify([
    view.anchors.map((a) => [a.objectId, a.anchor?.text ?? null]),
    view.verdicts.map((v) => [v.objectId, v.raw]),
    view.files.map((f) => [f.objectId, f.patterns]),
    view.aside.map((f) => [f.objectId, f.patterns]),
  ]);
}

/**
 * Compares two parsed inspections ("since round 1"): views matched by identity (matchViewsByIdentity), so the "Review vs
 * actual" view that round 2 puts first doesn't mark every view after it; anchors and verdicts count as content (a new verdict
 * is worth a dot); findings and published comments by id and text.
 */
export function diffInspections(before, after, { beforeHits = {}, afterHits = {} } = {}) {
  const match = matchViewsByIdentity(before.views, after.views, { beforeHits, afterHits });
  const views = diffViews(before.views, after.views, { beforeHits, afterHits, annotations: inspectionAnnotations, match });
  const findingText = (f) => JSON.stringify([f.title, f.anchor?.text ?? null, f.object, f.real?.raw ?? null, f.unfixed, f.fix, f.verdict?.raw ?? null, f.body]);
  const findings = diffById(before.findings, after.findings, (f) => f.id, findingText);
  const publishedText = (c) => JSON.stringify([c.target, c.thread, c.verdict?.raw ?? null, c.reply, c.actual, c.quote, c.note]);
  const published = diffById(before.published, after.published, (c) => c.id, publishedText);
  const changed = views.some((v) => v.status !== "unchanged") || [findings, published].some((d) => d.added.length || d.removed.length || d.changed.length)
    || before.title !== after.title || before.summary !== after.summary;
  return { changed, views, findings, published };
}

function diffById(before, after, key, text) {
  const a = byKey(before, key), b = byKey(after, key);
  const added = [], removed = [], changed = [];
  for (const [id, x] of b) {
    if (!a.has(id)) added.push(id);
    else if (text(a.get(id)) !== text(x)) changed.push(id);
  }
  for (const id of a.keys()) if (!b.has(id)) removed.push(id);
  return { added, removed, changed };
}

/** The ids of views that changed since the snapshot: the left rail puts a dot on these. */
export function changedViewIds(diff) {
  return diff.views.filter((v) => v.status === "new" || v.status === "changed").map((v) => v.id);
}

/**
 * The banner text above a view, or null when it did not change. Plans count versions ("Since v2"); inspections pass
 * {unit: "round"} for "Since round 1".
 */
export function viewBanner(viewDiff, sinceVersion, { unit = "v" } = {}) {
  if (!viewDiff || viewDiff.status === "unchanged" || viewDiff.status === "removed") return null;
  const since = unit === "v" ? `Since v${sinceVersion}` : `Since ${unit} ${sinceVersion}`;
  if (viewDiff.status === "new") return `${since}: new view`;
  const { added, removed, changed } = viewDiff.objects;
  const parts = [];
  if (added.length) parts.push(`${added.length} new`);
  if (changed.length) parts.push(`${changed.length} changed`);
  if (removed.length) parts.push(`${removed.length} removed`);
  if (parts.length) return `${since}: ${parts.join(", ")}`;
  if (viewDiff.sourceChanged) return `${since}: the diagram changed`;
  if (viewDiff.annotationsChanged) return `${since}: anchors or verdicts changed`;
  if (viewDiff.titleChanged) return `${since}: new title`;
  return `${since}: the text changed`;
}

/** Status of each object id for outlining in a changed view: Map(id -> "new"|"changed"). Removed objects are not in the new render. */
export function objectChangeMap(viewDiff) {
  const map = new Map();
  if (!viewDiff?.objects) return map;
  for (const o of viewDiff.objects.added) map.set(o.id, "new");
  for (const o of viewDiff.objects.changed) map.set(o.id, "changed");
  return map;
}

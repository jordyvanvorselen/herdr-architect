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
  const views = [];
  const oldViews = byKey(before.views, (v) => v.id);
  for (const v of after.views) {
    const old = oldViews.get(v.id);
    if (!old) { views.push({ id: v.id, title: v.title, status: "new", objects: diffObjects(null, afterHits[v.id]) }); continue; }
    const sourceChanged = old.source !== v.source;
    const proseChanged = old.prose !== v.prose;
    const titleChanged = old.heading !== v.heading;
    // A side that did not compile has no objects to compare; calling all of them removed would mislead.
    const comparable = sourceChanged && beforeHits[v.id] && afterHits[v.id];
    const objects = comparable ? diffObjects(beforeHits[v.id], afterHits[v.id]) : { added: [], removed: [], changed: [] };
    const status = sourceChanged || proseChanged || titleChanged ? "changed" : "unchanged";
    views.push({ id: v.id, title: v.title, status, sourceChanged, proseChanged, titleChanged, objects });
  }
  for (const v of before.views) if (!after.views.some((x) => x.id === v.id)) views.push({ id: v.id, title: v.title, status: "removed" });

  const stepText = (s) => JSON.stringify([s.title, s.depends, s.touches, s.pr, s.detail]);
  const steps = diffById(before.steps, after.steps, (s) => s.id, stepText);
  const decisionText = (d) => JSON.stringify([d.question, d.options.map((o) => [o.text, o.recommended]), d.context]);
  const decisions = diffById(before.decisions, after.decisions, (d) => d.id, decisionText);
  const changed = views.some((v) => v.status !== "unchanged") || [steps, decisions].some((d) => d.added.length || d.removed.length || d.changed.length)
    || before.title !== after.title || before.goal !== after.goal || JSON.stringify(before.risks.map((r) => r.text)) !== JSON.stringify(after.risks.map((r) => r.text));
  return { changed, views, steps, decisions };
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

/** The banner text above a view, or null when it did not change. */
export function viewBanner(viewDiff, sinceVersion) {
  if (!viewDiff || viewDiff.status === "unchanged" || viewDiff.status === "removed") return null;
  if (viewDiff.status === "new") return `Since v${sinceVersion}: new view`;
  const { added, removed, changed } = viewDiff.objects;
  const parts = [];
  if (added.length) parts.push(`${added.length} new`);
  if (changed.length) parts.push(`${changed.length} changed`);
  if (removed.length) parts.push(`${removed.length} removed`);
  if (parts.length) return `Since v${sinceVersion}: ${parts.join(", ")}`;
  if (viewDiff.sourceChanged) return `Since v${sinceVersion}: the diagram changed`;
  if (viewDiff.titleChanged) return `Since v${sinceVersion}: new title`;
  return `Since v${sinceVersion}: the text changed`;
}

/** Status of each object id for outlining in a changed view: Map(id -> "new"|"changed"). Removed objects are not in the new render. */
export function objectChangeMap(viewDiff) {
  const map = new Map();
  if (!viewDiff?.objects) return map;
  for (const o of viewDiff.objects.added) map.set(o.id, "new");
  for (const o of viewDiff.objects.changed) map.set(o.id, "changed");
  return map;
}

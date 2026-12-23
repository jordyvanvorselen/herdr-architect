// What the right column shows for the two "claim vs actual" views, as plain data: Drift (Plan vs actual: the approved plan,
// the verdict tally, drift cards grouped by verdict, the decisions answered during planning) and Published (Review vs
// actual: every comment published so far, what the author replied and what the code shows, and what the person decided).
// Pure: the tab draws these and keeps no logic of its own.
import { canonicalObjectId } from "./hits.js";
import { VERDICTS } from "./inspection.js";
import { findingDecision, threadDecision } from "./session.js";
import { resolveRefusal } from "./publish.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function within(objectId, selected) {
  if (!objectId || !selected) return false;
  const o = canonicalObjectId(objectId), s = canonicalObjectId(selected);
  return o === s || o.startsWith(s + ".");
}

/** "12 Dec", or "12 Dec 2025" when the year is not the current one; null for anything that is not a date. */
export function shortDate(at, now = Date.now()) {
  const d = new Date(at);
  if (at == null || Number.isNaN(d.getTime())) return null;
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === new Date(now).getFullYear() ? day : `${day} ${d.getFullYear()}`;
}

/** The count of each verdict on a view's objects, in the fixed order: [{slot, symbol, verdict, count}]. */
export function verdictTally(view) {
  const kind = view?.verdictKind;
  if (!kind) return [];
  return VERDICTS[kind].map((v, slot) => ({ slot, symbol: v.symbol, verdict: v.text, count: (view.verdicts ?? []).filter((x) => x.slot === slot && x.verdict).length }));
}

function stepNumbers(text) {
  const range = /^(\d+)\s*(?:-|–|to)\s*(\d+)$/i.exec(text.trim());
  if (range) {
    const [a, b] = [+range[1], +range[2]].sort((x, y) => x - y);
    return b - a > 50 ? [a, b] : Array.from({ length: b - a + 1 }, (_, i) => a + i);
  }
  return [...text.matchAll(/\d+/g)].map((m) => +m[0]);
}

/**
 * Which plan a Plan vs actual view judges: from its "- plan:" line, else from the inspection's header lines that mention
 * the plan. {title, version, approved, steps: [n], stepsText, of}; `approval` ({version, at}, read from the plan's own state
 * by the tab) fills in the version and date the text leaves out. Null when nothing is known.
 */
export function planReference(inspection, view, { approval = null, now = Date.now() } = {}) {
  const lines = [view?.plan?.raw, ...String(inspection?.summary ?? "").split("\n").filter((l) => /\bplan\b/i.test(l))].filter(Boolean);
  const text = lines[0] ?? "";
  if (!text && !approval) return null;
  const title = /["“]([^"”]+)["”]/.exec(text)?.[1] ?? null;
  const version = +(/\bv(\d+)\b/i.exec(text)?.[1] ?? 0) || approval?.version || null;
  const approvedText = /\bapproved\s+(?:on\s+)?(\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,}(?:\s+\d{4})?|[A-Za-z]{3,}\s+\d{1,2}(?:,?\s+\d{4})?)/i.exec(text)?.[1] ?? null;
  const fromApproval = approval?.at && (!approval.version || !version || approval.version === version) ? shortDate(approval.at, now) : null;
  const approved = approvedText ? (/^\d{4}-\d{2}-\d{2}$/.test(approvedText) ? shortDate(approvedText, now) : approvedText) : fromApproval;
  const steps = /\bsteps?\s+(\d+(?:\s*(?:,|and|&|-|–|to)\s*\d+)*)(?:\s+of\s+(\d+))?/i.exec(text);
  const numbers = steps ? stepNumbers(steps[1]) : [];
  return { title, version, approved, steps: numbers, stepsText: steps ? steps[0].replace(/^S/, "s") : null, of: steps?.[2] ? +steps[2] : null };
}

/** The approval of a plan from its own session (state.json of the Plan tab): {version, at} of that version, else the last one. */
export function planApproval(planSession, version = null) {
  const sends = [...(planSession?.history ?? []), planSession?.sent].filter((s) => s?.kind === "approval");
  const pick = (version && sends.filter((s) => s.version === version).pop()) || sends.pop();
  return pick ? { version: pick.version ?? null, at: pick.at ?? null } : null;
}

const DRIFT_GROUPS = [
  { slot: 2, title: "Missing" },
  { slot: 1, title: "Built differently" },
  { slot: 3, title: "Unplanned" },
];

/**
 * The Drift column of a Plan vs actual view: {plan, tally, groups: [{slot, symbol, title, items}], asPlanned: [items],
 * decisions, order, undecided}. An item is one judged object: {key, objectId, label, verdict, note, finding, decision};
 * `finding` is the drift finding about it (to comment on or dismiss) or null when the agent only gave a verdict. Drift
 * findings whose object has no verdict line still show, under their own verdict, so nothing the footer counts is hidden.
 * `object` narrows the column to one object and what is inside it; `labels` is Map(canonical id -> label) from the diagram.
 */
export function driftColumn(inspection, session, view, { object = null, labels = new Map(), approval = null, now = Date.now() } = {}) {
  const findings = inspection.findings.filter((f) => f.drift);
  const used = new Set();
  const labelOf = (id) => (id ? labels.get(canonicalObjectId(id)) ?? id.split(".").pop() : null);
  const items = [];
  for (const v of view?.verdicts ?? []) {
    if (!v.verdict) continue;
    const finding = matchingFinding(findings.filter((f) => !used.has(f.id)), v);
    if (finding) used.add(finding.id);
    items.push(item(session, { objectId: v.objectId, label: labelOf(v.objectId), verdict: v, finding }));
  }
  for (const f of findings) if (!used.has(f.id)) items.push(item(session, { objectId: f.object, label: f.object ? labelOf(f.object) : null, verdict: f.verdict, finding: f }));
  const shown = items.filter((x) => !object || within(x.objectId, object));
  const groups = DRIFT_GROUPS.map((g) => ({ ...g, symbol: VERDICTS.plan[g.slot].symbol, items: shown.filter((x) => x.verdict.slot === g.slot) })).filter((g) => g.items.length);
  const asPlanned = shown.filter((x) => x.verdict.slot === 0);
  const order = groups.flatMap((g) => g.items.map((x) => x.key));
  return {
    plan: planReference(inspection, view, { approval, now }),
    tally: verdictTally(view),
    groups, asPlanned,
    decisions: (view?.decisions ?? []).map((d) => ({ id: d.id, label: d.label, honoured: d.honoured, note: d.note })),
    order,
    undecided: items.filter((x) => x.decision?.state === "open").length,
    total: items.length,
  };
}

function words(text) {
  return new Set(String(text ?? "").toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
}

/**
 * The drift finding a verdict line is about: one on the same object, preferring the one whose verdict is the same and
 * whose note shares the most words with the verdict's, so two findings on one object each land on their own verdict.
 */
export function matchingFinding(findings, verdict) {
  const id = canonicalObjectId(verdict.objectId);
  const note = words(verdict.note);
  let best = null, bestScore = -1;
  for (const f of findings) {
    if (!f.object || canonicalObjectId(f.object) !== id) continue;
    const theirs = words(f.verdict?.note);
    const shared = [...note].filter((w) => theirs.has(w)).length;
    const score = (f.verdict?.verdict === verdict.verdict ? 1000 : 0) + shared;
    if (score > bestScore) { best = f; bestScore = score; }
  }
  return best;
}

function item(session, { objectId, label, verdict, finding }) {
  const decision = finding ? findingDecision(session, finding) : null;
  return {
    key: finding ? finding.id : "obj:" + canonicalObjectId(objectId ?? ""),
    objectId: objectId ?? null, label, verdict: { verdict: verdict.verdict, symbol: verdict.symbol, slot: verdict.slot },
    note: finding?.verdict?.note ?? verdict.note ?? null, finding, decision,
  };
}

const PUBLISHED_GROUPS = [
  { key: "not fixed", title: "Not fixed", open: true },
  { key: "disputed", title: "Disputed", open: true },
  { key: "fixed differently", title: "Fixed differently", open: true },
  { key: null, title: "Not judged yet", open: true },
  { key: "fixed as stated", title: "Fixed as stated", open: false },
];

/**
 * The object of a Review vs actual view that a published comment is about: its own `object`, else the object anchored on
 * the same file, preferring one with the comment's verdict (or a part of it that has that verdict), else the only object
 * with that verdict. Null when nothing ties them.
 */
export function publishedObject(c, view) {
  if (c.object) return c.object;
  if (!view) return null;
  const verdict = c.verdict?.verdict ?? null;
  const same = (view.verdicts ?? []).filter((v) => verdict && v.verdict === verdict).map((v) => canonicalObjectId(v.objectId));
  const path = c.anchor?.path ?? null;
  const byPath = path ? (view.anchors ?? []).filter((a) => a.anchor?.path === path).map((a) => canonicalObjectId(a.objectId)) : [];
  const hit = byPath.find((id) => same.includes(id)) ?? same.find((id) => byPath.some((p) => id.startsWith(p + ".")));
  if (hit) return hit;
  if (byPath.length) return [...byPath].sort((a, b) => b.split(".").length - a.split(".").length)[0];
  return same.length === 1 ? same[0] : null;
}

/** Who wrote a published comment: "AI" for a kept finding, "yours" otherwise; `github` when it was written on GitHub directly. */
export function publishedAuthor(c, record = null) {
  const entry = record?.entries?.find((e) => e.kind === "comment" && c.thread && e.thread === c.thread) ?? null;
  const author = c.record?.author ?? entry?.author ?? null;
  const source = c.record?.source ?? entry?.source ?? null;
  const github = source === "github" || /on github directly|outside the tab/i.test(c.note ?? "");
  return { author: author === "AI" ? "AI" : "yours", github, round: +(c.record?.round ?? entry?.round ?? 0) || null };
}

/**
 * The round-2 column: {round, tally, groups: [{key, title, symbol, open, items}], order, counts}. An item is
 * {key, published, objectId, decision, author, github, refusal}. `refusal` says, in words, why this thread can't be resolved
 * from the tab (null while GitHub was not asked yet and nothing in the inspection says so); `threads` is what the last
 * Publish press read. Not fixed and disputed come first, fixed as stated is collapsed unless `showFixed`.
 */
export function publishedColumn(inspection, session, { view = null, object = null, threads = null, record = null, showFixed = false } = {}) {
  const items = inspection.published.map((c) => {
    const who = publishedAuthor(c, record);
    return {
      key: "thread:" + c.id, published: c, objectId: publishedObject(c, view), decision: threadDecision(session, c), author: who.author, github: who.github,
      refusal: resolveRefusal(c, threads, { unread: !threads }),
    };
  });
  const shown = items.filter((x) => !object || within(x.objectId, object));
  const groups = PUBLISHED_GROUPS.map((g) => ({
    ...g, symbol: g.key ? VERDICTS.review.find((v) => v.text === g.key).symbol : null,
    items: shown.filter((x) => (x.published.verdict?.verdict ?? null) === g.key),
  })).filter((g) => g.items.length);
  const order = groups.filter((g) => g.open || showFixed).flatMap((g) => g.items.map((x) => x.key));
  const tally = VERDICTS.review.map((v, slot) => ({ slot, symbol: v.symbol, verdict: v.text, count: items.filter((x) => x.published.verdict?.verdict === v.text).length }));
  const rounds = items.map((x) => publishedAuthor(x.published, record).round).filter(Boolean);
  const before = Math.max(1, (Math.max(session.round ?? 1, inspection.round ?? 1)) - 1);
  return { round: rounds.length ? Math.max(...rounds) : before, rounds: [...new Set(rounds)].sort(), tally, groups, order, total: items.length, items };
}

/** "3 commits since your review" from the header, else the commits the record and the inspection name; null when unknown. */
export function commitsSince(inspection, record = null) {
  const said = /(\d+)\s+(?:new\s+)?commits?\s+since\s+(?:your|the|my)\s+review/i.exec(inspection?.summary ?? "");
  if (said) return `${said[1]} ${+said[1] === 1 ? "commit" : "commits"} since your review`;
  const last = [...(record?.reviews ?? [])].reverse().find((r) => r.commit)?.commit ?? null;
  const now = inspection?.commit ?? null;
  if (last && now && !now.startsWith(last) && !last.startsWith(now)) return `New commits since your review (${last.slice(0, 7)} → ${now.slice(0, 7)})`;
  return null;
}

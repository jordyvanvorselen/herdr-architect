// The Plan tab's review session as plain data: versions, the draft, and what was sent.

export function emptySession() {
  return {
    version: 1,
    chosen: {},
    comments: [],
    sent: null, // {version, hash, kind: "review"|"approval", at, terminal, decisions, comments}
    history: [],
    target: null,
  };
}

/** Reads state.json text; anything unreadable starts a fresh session rather than breaking the tab. */
export function parseSession(text) {
  if (!text) return emptySession();
  try {
    const data = JSON.parse(text);
    return data && typeof data === "object" && sessionKind(data) !== "inspection" ? { ...emptySession(), ...data } : emptySession();
  } catch {
    return emptySession();
  }
}

/** A plan that changed after it was sent (reviewed or approved) is the next version. */
export function bumpVersion(session, planHash) {
  if (session.sent && session.version === session.sent.version && planHash !== session.sent.hash) {
    return { ...session, version: session.sent.version + 1 };
  }
  return session;
}

/** The version the current one is compared with: the last one sent, when the plan moved on since. */
export function baseVersion(session) {
  return session.sent && session.version > session.sent.version ? session.sent.version : null;
}

export function chooseOption(session, decisionId, index) {
  const chosen = { ...session.chosen };
  if (chosen[decisionId] === index) delete chosen[decisionId];
  else chosen[decisionId] = index;
  return { ...session, chosen };
}

/**
 * Adds a comment, or replaces the one with the same id (popups post again on save). Text that is only whitespace removes it;
 * any other text is kept exactly as typed, because that is what GitHub gets.
 */
export function upsertComment(session, { id, target, text, at = Date.now(), placement }) {
  const rest = session.comments.filter((c) => c.id !== id);
  if (!String(text ?? "").trim()) return { ...session, comments: rest };
  const existing = session.comments.findIndex((c) => c.id === id);
  const comment = { id, target, text: String(text), at };
  if (placement !== undefined) comment.placement = placement;
  const comments = [...session.comments];
  if (existing >= 0) comments[existing] = comment; else comments.push(comment);
  return { ...session, comments };
}

export function removeComment(session, id) {
  return { ...session, comments: session.comments.filter((c) => c.id !== id) };
}

/** Decisions the plan no longer has are dropped from the draft, so a stale answer is never sent. */
export function pruneDraft(session, plan) {
  const ids = new Set(plan.decisions.map((d) => d.id));
  const chosen = Object.fromEntries(Object.entries(session.chosen).filter(([id, i]) => ids.has(id) && plan.decisions.find((d) => d.id === id).options[i]));
  return Object.keys(chosen).length === Object.keys(session.chosen).length ? session : { ...session, chosen };
}

/** What the session looks like once a review or approval went out: the draft is cleared, the send recorded. */
export function recordSend(session, { kind, hash, terminal, at = Date.now(), decisions = 0, comments = 0 }) {
  const sent = { version: session.version, hash, kind, at, terminal, decisions, comments };
  return { ...session, chosen: {}, comments: [], sent, history: [...session.history, sent].slice(-50) };
}

/**
 * The footer's state of the primary button. `action` is core/review.js primaryAction's result.
 * Once a version was sent and nothing new is drafted, the button says so instead of offering to send again.
 */
export function sendState(session, action) {
  const settled = session.sent && session.sent.version === session.version;
  if (action.kind === "approve" && settled) {
    return session.sent.kind === "approval"
      ? { enabled: false, label: `v${session.version} approved` }
      : { enabled: false, label: `Review of v${session.version} sent` };
  }
  return { enabled: true, label: action.label, kind: action.kind };
}

/** The footer's note next to the button when the checks report errors; null when there are none. Advice, never a gate. */
export function checksWarning(issues = []) {
  const n = issues.filter((i) => i.severity === "error").length;
  return n ? `${n} ${n === 1 ? "error" : "errors"} in checks` : null;
}

/**
 * What the person must confirm before a send goes out, or null when it can go: "terminal" when the target runs
 * no agent (a shell would run the pasted review as commands), "errors" when an approval has failing checks.
 * `origin` is {address, agent}; `confirmed` lists what was already confirmed for this send.
 */
export function sendBlocker({ origin, action, errors = 0, confirmed = [] }) {
  if (origin.address && !origin.agent && !confirmed.includes("terminal")) return "terminal";
  if (action.kind === "approve" && errors > 0 && !confirmed.includes("errors")) return "errors";
  return null;
}

/** How a terminal's address reads in props: "t1kv" stays, "machine/t1kv" stays. */
export function liveTarget(candidates, isAlive) {
  return candidates.find((c) => c && isAlive(c)) ?? null;
}

/** The plan path the review names: relative to the worktree when it lies inside it. */
export function planPathForAgent(planPath, cwd) {
  if (cwd && planPath.startsWith(cwd.replace(/\/$/, "") + "/")) return planPath.slice(cwd.replace(/\/$/, "").length + 1);
  return planPath;
}

/** Compact "3 min ago" for the footer. */
export function ago(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

// ---- Inspections: the draft of a GitHub review, as plain data. Plan sessions above are untouched by these. ----

export const REVIEW_VERDICTS = Object.freeze(["approve", "comment", "request-changes"]);
const REVIEW_VERDICT_LABELS = Object.freeze({ approve: "Approve", comment: "Comment", "request-changes": "Request changes" });

export function emptyInspectionSession() {
  return {
    type: "inspection",
    round: 1,
    findings: {}, // finding id -> {state: "kept"|"dismissed", text?: the person's edit}
    comments: [], // the person's own: {id, target, text, placement, at}
    seen: [], // object ids of modules marked as seen
    verdict: null, // chosen review verdict; null follows defaultVerdict
    threads: {}, // published comment id -> {action: "follow-up"|"accept"|"let-go"|null, text?, resolve?}
    published: null, // {round, hash, at, verdict, findings: [ids], comments, replies, resolved, url}
    threadsSent: null, // {round, resolved: [published ids], replied: [published ids]}: what this round already did to threads
    history: [],
  };
}

/**
 * Whose session a parsed state file holds: "inspection" (it says so), "plan" (a Plan tab's: version, chosen options or a send)
 * or null (nothing to tell). Each tab reads only its own kind, so a plan's state is never taken for an inspection's.
 */
export function sessionKind(data) {
  if (!data || typeof data !== "object") return null;
  if (data.type === "inspection") return "inspection";
  if (data.type != null || "chosen" in data || "sent" in data || "version" in data) return "plan";
  return null;
}

/** Reads an inspection's session file; anything unreadable, or a plan's session, starts a fresh draft. */
export function parseInspectionSession(text) {
  if (!text) return emptyInspectionSession();
  try {
    const data = JSON.parse(text);
    return data && typeof data === "object" && sessionKind(data) !== "plan" ? { ...emptyInspectionSession(), ...data, type: "inspection" } : emptyInspectionSession();
  } catch {
    return emptyInspectionSession();
  }
}

/**
 * An inspection that changed after its review was published is the next round: the agent rewrote it after the author pushed.
 * Finding decisions and seen marks belong to the old round's findings and modules, so they start over.
 */
export function bumpRound(session, inspectionHash) {
  const p = session.published;
  if (p && session.round === p.round && inspectionHash !== p.hash) return { ...session, round: p.round + 1, findings: {}, seen: [], threads: {}, verdict: null };
  return session;
}

/**
 * The round the inspection's header names, when it is ahead of the draft and nothing went out in the draft's round: an
 * inspection opened for the first time in round 2 is round 2, not round 1.
 */
export function adoptRound(session, inspectionRound) {
  const round = +inspectionRound || 1;
  if (round <= session.round || publishedThisRound(session)) return session;
  return { ...session, round };
}

/** Whether a review (or resolves) went out in the current round: the tab then shows its calm "published" state. */
export function publishedThisRound(session) {
  return !!(session.published && session.published.round === session.round);
}

/** The round the current one is compared with ("Since round 1"), or null while nothing was published before it. */
export function baseRound(session) {
  return session.published && session.round > session.published.round ? session.published.round : null;
}

function findingPublishedThisRound(session, findingId) {
  return publishedThisRound(session) && !!session.published.findings?.includes(findingId);
}

/**
 * Where a finding stands: "kept" (will publish), "dismissed", "open" (undecided, does not publish) or "published".
 * Findings the agent triaged as not real start dismissed, with `byAgent` set until the person decides themselves.
 * `text` is what would be published: the person's edit or the body.
 */
export function findingDecision(session, finding) {
  if (findingPublishedThisRound(session, finding.id)) return { state: "published", text: finding.body, edited: false, byAgent: false };
  const own = session.findings[finding.id];
  const text = own?.text ?? finding.body;
  if (own?.state) return { state: own.state, text, edited: own.text !== undefined && own.text !== finding.body, byAgent: false };
  const notReal = finding.real?.answer === "no";
  return { state: notReal ? "dismissed" : "open", text, edited: false, byAgent: notReal };
}

function setFinding(session, id, patch) {
  const current = session.findings[id] ?? {};
  return { ...session, findings: { ...session.findings, [id]: { ...current, ...patch } } };
}

export function keepFinding(session, id) {
  return setFinding(session, id, { state: "kept" });
}

export function dismissFinding(session, id) {
  return setFinding(session, id, { state: "dismissed" });
}

/**
 * Editing a finding keeps it: the person rewrote it because it should go out, exactly as typed. Text that is only whitespace
 * goes back to the agent's text.
 */
export function editFinding(session, id, text) {
  const value = String(text ?? "");
  if (!value.trim()) {
    const { text: _drop, ...rest } = session.findings[id] ?? {};
    return { ...session, findings: { ...session.findings, [id]: { ...rest, state: "kept" } } };
  }
  return setFinding(session, id, { state: "kept", text: value });
}

/** Back to the agent's triage and text. */
export function resetFinding(session, id) {
  const findings = { ...session.findings };
  delete findings[id];
  return { ...session, findings };
}

const REAL_ORDER = { unsure: 0, yes: 1 };

/**
 * The right column's groups: `review` holds the findings to triage, unsure first (they ask for judgement), then real ones,
 * then the rest in file order; `notReal` the ones the agent triaged "no", collapsed into one counted group; `drift` the
 * Plan vs actual findings. Each item is {finding, decision}.
 */
export function groupFindings(inspection, session) {
  const items = inspection.findings.map((finding, index) => ({ finding, decision: findingDecision(session, finding), index }));
  const rank = (x) => REAL_ORDER[x.finding.real?.answer] ?? 2;
  const strip = ({ finding, decision }) => ({ finding, decision });
  const drift = items.filter((x) => x.finding.drift);
  const triaged = items.filter((x) => !x.finding.drift);
  const notReal = triaged.filter((x) => x.finding.real?.answer === "no");
  const review = triaged.filter((x) => x.finding.real?.answer !== "no").sort((a, b) => rank(a) - rank(b) || a.index - b.index);
  return { review: review.map(strip), notReal: notReal.map(strip), drift: drift.map(strip) };
}

/** Changes where one of the person's comments lands (a place picked in the popup). */
export function placeComment(session, id, placement) {
  return { ...session, comments: session.comments.map((c) => (c.id === id ? { ...c, placement } : c)) };
}

/** Marks a module as seen, or unmarks it. */
export function toggleSeen(session, objectId) {
  const seen = session.seen.includes(objectId) ? session.seen.filter((s) => s !== objectId) : [...session.seen, objectId];
  return { ...session, seen };
}

export function isSeen(session, objectId) {
  return session.seen.includes(objectId);
}

/** Chooses the review verdict; choosing the one already chosen goes back to the default. */
export function chooseVerdict(session, verdict) {
  if (!REVIEW_VERDICTS.includes(verdict)) return session;
  return { ...session, verdict: session.verdict === verdict ? null : verdict };
}

/**
 * What happens to a published comment's thread on publish: {action, text, resolve, settled}.
 * Follow up replies in the thread; Accept and Let it go resolve it; "fixed as stated" is pre-ticked to resolve
 * and can be unticked. `settled` means the person considers the matter closed.
 */
export function threadDecision(session, published) {
  const sent = session.threadsSent?.round === session.round ? session.threadsSent : {};
  if (sent.resolved?.includes(published.id) || published.record?.resolved) return { action: "resolved", text: null, resolve: false, settled: true, done: true };
  if (sent.replied?.includes(published.id)) return { action: "replied", text: null, resolve: false, settled: false, done: true };
  const own = session.threads[published.id] ?? {};
  if (own.action === "follow-up") return { action: "follow-up", text: own.text ?? "", resolve: false, settled: false };
  if (own.action === "accept" || own.action === "let-go") return { action: own.action, text: null, resolve: own.resolve !== false, settled: true };
  const fixed = published.verdict?.verdict === "fixed as stated";
  const resolve = fixed && own.resolve !== false;
  return { action: null, text: null, resolve, settled: resolve };
}

function setThread(session, id, value) {
  const threads = { ...session.threads };
  if (value) threads[id] = value; else delete threads[id];
  return { ...session, threads };
}

/** A follow-up reply in the thread, kept exactly as typed; text that is only whitespace withdraws it. */
export function followUp(session, id, text) {
  const value = String(text ?? "");
  return setThread(session, id, value.trim() ? { action: "follow-up", text: value } : null);
}

/** Accepts a comment that was fixed differently: resolves its thread. */
export function acceptThread(session, id) {
  return setThread(session, id, { action: "accept" });
}

/** Lets a comment go: resolves its thread without asking more. */
export function letGo(session, id) {
  return setThread(session, id, { action: "let-go" });
}

/** Undoes Follow up, Accept or Let it go. */
export function clearThread(session, id) {
  return setThread(session, id, null);
}

/** Ticks or unticks resolving a thread (the confirm's checkbox). */
export function setResolve(session, id, resolve) {
  const own = session.threads[id] ?? { action: null };
  if (own.action === "follow-up") return session;
  return setThread(session, id, { ...own, resolve: !!resolve });
}

function draftComments(session) {
  return session.comments.length;
}

/**
 * The verdict the publish button starts with: Comment, except in round 2 and later, where it is Approve when every
 * published comment is settled (fixed as stated and still ticked, accepted or let go) and nothing new is raised:
 * no finding kept and no new comment of the person's own.
 */
export function defaultVerdict(inspection, session) {
  if (!inspection.published.length || publishedThisRound(session)) return "comment";
  const settled = inspection.published.every((c) => threadDecision(session, c).settled);
  const raised = inspection.findings.some((f) => findingDecision(session, f).state === "kept") || draftComments(session) > 0;
  return settled && !raised ? "approve" : "comment";
}

/** The verdict that will be posted: the person's choice, else the default. */
export function reviewVerdict(inspection, session) {
  return session.verdict ?? defaultVerdict(inspection, session);
}

/** Counts for the footer and the confirm. `comments` is what will be posted as new review comments. */
export function inspectionCounts(inspection, session, { refused = [] } = {}) {
  const all = inspection.findings.map((f) => findingDecision(session, f));
  const decisions = all.map((d) => d.state);
  // A thread GitHub won't let this person resolve (or with no thread id) is not counted as one Publish resolves.
  const threads = inspection.published.map((c) => {
    const d = threadDecision(session, c);
    return refused.includes(c.id) && d.resolve ? { ...d, resolve: false } : d;
  });
  const kept = decisions.filter((s) => s === "kept").length;
  return {
    mine: draftComments(session),
    kept,
    dismissed: all.filter((d) => d.state === "dismissed" && !d.byAgent).length,
    notReal: all.filter((d) => d.state === "dismissed" && d.byAgent).length,
    undecided: decisions.filter((s) => s === "open").length,
    comments: draftComments(session) + kept,
    followUps: threads.filter((t) => t.action === "follow-up").length,
    resolves: threads.filter((t) => t.resolve).length,
    openThreads: threads.filter((t) => !t.settled && !t.done && t.action !== "follow-up").length,
  };
}

/**
 * The footer: its summary line and the publish button's state, e.g. "3 mine · 2 AI kept · 4 dismissed · 1 not real" with
 * "Publish review · 5 comments", or in round 2 "1 follow-up · 3 threads to resolve · 1 open" with "Publish round 2 · Comment".
 * `toDecide` is the count the "to decide" pill shows: none once the round is published. `leftover`: a marker of an
 * earlier publish is still there, so the button stays on to record it.
 */
export function publishState(inspection, session, { refused = [], leftover = false } = {}) {
  const counts = inspectionCounts(inspection, session, { refused });
  const toDecide = publishedThisRound(session) ? 0 : counts.undecided;
  const verdict = reviewVerdict(inspection, session);
  const round2 = inspection.published.length > 0;
  const parts = [];
  if (round2) {
    if (counts.followUps) parts.push(`${counts.followUps} ${counts.followUps === 1 ? "follow-up" : "follow-ups"}`);
    if (counts.resolves) parts.push(`${counts.resolves} ${counts.resolves === 1 ? "thread" : "threads"} to resolve`);
    if (counts.openThreads) parts.push(`${counts.openThreads} open`);
  }
  if (counts.mine) parts.push(`${counts.mine} mine`);
  if (counts.kept) parts.push(`${counts.kept} AI kept`);
  if (counts.dismissed && !round2) parts.push(`${counts.dismissed} dismissed`);
  if (counts.notReal && !round2) parts.push(`${counts.notReal} not real`);
  const summary = parts.join(" · ") || "Nothing drafted yet";
  const something = counts.comments + counts.followUps + counts.resolves > 0 || verdict !== "comment";
  const round = Math.max(session.round, inspection.round ?? 1);
  if (!something && leftover) return { enabled: true, label: "Record the last publish", verdict, counts, summary, toDecide };
  if (!something && publishedThisRound(session)) {
    return { enabled: false, label: `Round ${session.published.round} published`, verdict, counts, summary, toDecide };
  }
  const onlyRetries = publishedThisRound(session) && counts.resolves > 0 && counts.comments + counts.followUps === 0 && verdict === "comment";
  if (onlyRetries) return { enabled: true, label: `Resolve ${counts.resolves} ${counts.resolves === 1 ? "thread" : "threads"}`, verdict, counts, summary, toDecide };
  const label = round2 ? `Publish round ${round} · ${REVIEW_VERDICT_LABELS[verdict]}` : `Publish review · ${counts.comments} ${counts.comments === 1 ? "comment" : "comments"}`;
  return { enabled: something, label, verdict, counts, summary, toDecide };
}

/** Drops draft state for findings and published comments the inspection no longer has, so nothing stale is posted. */
export function pruneInspectionDraft(session, inspection) {
  const findingIds = new Set(inspection.findings.map((f) => f.id));
  const threadIds = new Set(inspection.published.map((c) => c.id));
  const findings = Object.fromEntries(Object.entries(session.findings).filter(([id]) => findingIds.has(id)));
  const threads = Object.fromEntries(Object.entries(session.threads).filter(([id]) => threadIds.has(id)));
  const same = Object.keys(findings).length === Object.keys(session.findings).length && Object.keys(threads).length === Object.keys(session.threads).length;
  return same ? session : { ...session, findings, threads };
}

/**
 * Kept findings and the person's comments that the published record shows already went out this round (a publish whose
 * draft wasn't saved): they are marked published like any posted this round, so they stop being offered and warned about.
 * `hash` is the inspection's, as recordPublish takes it.
 */
export function markAlreadyPosted(session, { findings = [], commentIds = [], hash }) {
  if (!findings.length && !commentIds.length) return session;
  const before = publishedThisRound(session) ? session.published : { round: session.round, hash, at: Date.now(), verdict: null, findings: [], comments: 0, replies: 0, resolved: 0, url: null };
  return {
    ...session,
    findings: Object.fromEntries(Object.entries(session.findings).filter(([id]) => !findings.includes(id))),
    comments: session.comments.filter((c) => !commentIds.includes(c.id)),
    published: { ...before, findings: [...new Set([...(before.findings ?? []), ...findings])] },
  };
}

/**
 * The session once a review went out: the person's comments (posted now) are cleared and the publish recorded. Their
 * decisions on findings stay: a dismissed finding stays dismissed, a published one shows as published. Published findings,
 * sent follow-ups and resolved threads show as done for the rest of the round, so nothing is posted twice; a second publish
 * in the same round adds to them. Threads whose resolve failed keep the person's decision, so Publish can try them again.
 * `commentIds` names the comments that went out; one written while the publish ran stays in the draft.
 */
export function recordPublish(session, { hash, verdict, findings = [], comments = 0, replies = 0, resolved = 0, url = null, at = Date.now(), resolvedIds = [], unresolvedIds = [], repliedIds = [], commentIds = null }) {
  const before = publishedThisRound(session) ? session.published : null;
  const sent = session.threadsSent?.round === session.round ? session.threadsSent : null;
  const merge = (a = [], b = []) => [...new Set([...a, ...b])];
  const published = { round: session.round, hash, at, verdict, findings: merge(before?.findings, findings), comments, replies, resolved, url: url ?? before?.url ?? null };
  const threadsSent = resolvedIds.length || repliedIds.length || sent
    ? { round: session.round, resolved: merge(sent?.resolved, resolvedIds), replied: merge(sent?.replied, repliedIds) }
    : session.threadsSent ?? null;
  // Follow-ups went out with the review and resolved threads are done; any other decision (accepted or let go but not
  // resolved, a resolve the person unticked, a resolve that failed) stays, so nothing turns open again or is offered twice.
  const retry = Object.fromEntries(Object.entries(session.threads).filter(([id, d]) =>
    unresolvedIds.includes(id) || (d.action !== "follow-up" && !resolvedIds.includes(id))));
  return {
    ...session,
    findings: Object.fromEntries(Object.entries(session.findings).filter(([id]) => !findings.includes(id))),
    comments: commentIds ? session.comments.filter((c) => !commentIds.includes(c.id)) : [],
    threads: retry,
    verdict: null,
    published,
    threadsSent,
    history: [...session.history, published].slice(-50),
  };
}

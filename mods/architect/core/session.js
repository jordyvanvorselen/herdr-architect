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
    return data && typeof data === "object" ? { ...emptySession(), ...data } : emptySession();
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

/** Adds a comment, or replaces the one with the same id (popups post again on save). Empty text removes it. */
export function upsertComment(session, { id, target, text, at = Date.now() }) {
  const rest = session.comments.filter((c) => c.id !== id);
  if (!String(text ?? "").trim()) return { ...session, comments: rest };
  const existing = session.comments.findIndex((c) => c.id === id);
  const comment = { id, target, text: String(text).trim(), at };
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

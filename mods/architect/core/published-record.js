// What went out to GitHub, kept next to the inspection: .architect/inspect-<pr>.published.md (read by the agent in the next
// round) and .architect/inspect-<pr>.publishing (the pending review in flight, for crash recovery).

/** The marker written while a review is pending on GitHub. */
export function publishingPath(inspectionFile) {
  return String(inspectionFile).replace(/\.md$/, "") + ".publishing";
}

/** The marker's text: JSON with the pending review's id and what it was going to post, so an interrupted publish can be recorded. */
export function formatPublishingMarker(marker) {
  return JSON.stringify(marker, null, 2) + "\n";
}

/**
 * Reads a marker: its JSON, or a bare review id. Null when there is none or it names neither a review nor a run. A marker
 * written while a publish claims the pull request carries the run's `runId` and `at` (when it was last written), even
 * before GitHub gave the review an id.
 */
export function parsePublishingMarker(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return null;
    const review = typeof data.reviewId === "string" && data.reviewId;
    const run = typeof data.runId === "string" && data.runId;
    return review || run ? { ...data, reviewId: review || null } : null;
  } catch {
    const id = /^(PRR_\S+)$/.exec(raw.split("\n")[0].trim());
    return id ? { reviewId: id[1] } : null;
  }
}

/**
 * How long a marker's run counts as still going after it last wrote the marker. Every gh call of a run times out after a
 * minute and the run rewrites the marker before each one, so the marker of a run that is still going is never older.
 */
export const PUBLISH_LEASE_MS = 3 * 60 * 1000;

/**
 * Whether a marker belongs to a publish that is still running somewhere else (another tab or window): it names a run other
 * than `runId` and was written less than PUBLISH_LEASE_MS before `now`. A marker whose run ended (failed, or Herdr closed
 * during it and the lease ran out) is stale: it goes through the recover path instead.
 */
export function markerIsFresh(marker, now, runId = null) {
  if (!marker?.runId || marker.runId === runId) return false;
  const at = Date.parse(marker.at ?? ""), current = Date.parse(now ?? "");
  if (Number.isNaN(at) || Number.isNaN(current)) return false;
  return current - at < PUBLISH_LEASE_MS;
}

const RECORD_END = "<!-- end of the published record -->";

const ENTRY_FIELDS = Object.freeze(["thread", "anchor", "object", "round", "author", "placement", "source", "url", "reply-to", "resolved"]);

function quote(text) {
  return String(text ?? "").trim().split("\n").map((l) => (l ? "> " + l : ">")).join("\n");
}

function oneLine(value) {
  return String(value ?? "").replace(/\s*\n\s*/g, " ").trim();
}

/**
 * The text of the published record. `record`: {pr, repo, reviews: [{round, verdict, commit, url, at}], entries: [{id, kind:
 * "comment"|"reply", target, thread, round, author: "yours"|"AI", object, anchor, placement, source, url, replyTo, resolved, text}]}.
 * Comment entries use the inspection's "## Published" format: the agent copies one over as it is and adds verdict, reply and
 * actual; the parser there reads the extra fields (round, author, placement…) as data.
 */
export function formatPublishedRecord(record, { end = true } = {}) {
  const out = [`# Published review of PR #${record.pr ?? "?"}`, ""];
  const head = [record.repo ? `Repository: ${record.repo}` : null, `Rounds: ${new Set(record.reviews.map((r) => r.round)).size}`].filter(Boolean);
  out.push("> " + head.join(" · "), "", "Written by the Inspection tab after each publish. Comments are as posted; the thread ids are GitHub's.", "", "## Reviews", "");
  for (const r of record.reviews) {
    const parts = [r.verdict, r.commit ? `commit ${r.commit}` : null, r.url, r.at].filter(Boolean);
    out.push(`- round ${r.round}: ${parts.join(" · ")}`);
  }
  if (!record.reviews.length) out.push("- none yet");
  out.push("", "## Comments");
  for (const e of record.entries) {
    out.push("", `### ${e.id}: ${oneLine(e.target) || (e.kind === "reply" ? "reply" : "comment")}`);
    const fields = { thread: e.thread, round: e.round, author: e.author, object: e.object, anchor: e.anchor, placement: e.placement, source: e.source, url: e.url, "reply-to": e.replyTo, resolved: e.resolved ? `round ${e.resolved}` : null };
    for (const key of ENTRY_FIELDS) if (fields[key] !== null && fields[key] !== undefined && fields[key] !== "") out.push(`- ${key}: ${oneLine(fields[key])}`);
    out.push(quote(e.text));
  }
  if (end) out.push("", RECORD_END);
  return out.join("\n") + "\n";
}

/**
 * Whether a published record's text is whole, so it may be rewritten without losing earlier rounds: it ends with the end
 * line the tab writes, or (written before that line existed) it reads back to exactly the same text. No file (null) is
 * whole; an empty file or one cut off mid-write is not.
 */
export function publishedRecordIsComplete(text) {
  if (text === null || text === undefined) return true;
  const raw = String(text).replace(/\r\n?/g, "\n");
  if (!raw.trim()) return false;
  if (raw.trimEnd().endsWith(RECORD_END)) return true;
  return formatPublishedRecord(parsePublishedRecord(raw), { end: false }) === raw;
}

function entryNumber(id) {
  return +(/\d+/.exec(String(id))?.[0] ?? 0);
}

/** Parses the published record. Never throws; an empty or foreign text gives an empty record. */
export function parsePublishedRecord(text) {
  const record = { pr: null, repo: null, reviews: [], entries: [] };
  let section = null, entry = null, inText = false;
  for (const raw of String(text ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    let m;
    if ((m = /^#\s+Published review of PR\s*#(\d+)/i.exec(raw))) { record.pr = +m[1]; continue; }
    if (section === null && (m = /^>\s*(.*)$/.exec(raw))) {
      const repo = /Repository:\s*([^\s·]+)/i.exec(m[1]);
      if (repo) record.repo = repo[1];
      continue;
    }
    if ((m = /^##\s+(.+?)\s*$/.exec(raw))) { section = m[1].toLowerCase(); entry = null; continue; }
    if (section === "reviews" && (m = /^\s*-\s+round\s+(\d+)\s*:\s*(.*)$/i.exec(raw))) {
      const parts = m[2].split(/\s+·\s+/).map((p) => p.trim());
      const review = { round: +m[1], verdict: parts[0] || null, commit: null, url: null, at: null };
      for (const p of parts.slice(1)) {
        if (/^commit\s+/i.test(p)) review.commit = p.replace(/^commit\s+/i, "");
        else if (/^https?:\/\//.test(p)) review.url = p;
        else review.at = p;
      }
      record.reviews.push(review);
      continue;
    }
    if (section !== "comments") continue;
    if ((m = /^###\s+([CR]\d+)\s*:\s*(.*)$/.exec(raw))) {
      entry = { id: m[1], kind: m[1].startsWith("R") ? "reply" : "comment", target: m[2].trim(), thread: null, round: null, author: null, object: null, anchor: null, placement: null, source: null, url: null, replyTo: null, resolved: null, text: "" };
      record.entries.push(entry);
      inText = false;
      continue;
    }
    if (!entry) continue;
    if (!inText && (m = /^\s*-\s+([a-z-]+)\s*:\s*(.*)$/.exec(raw)) && ENTRY_FIELDS.includes(m[1])) {
      const value = m[2].trim();
      if (m[1] === "round") entry.round = /^\d+$/.test(value) ? +value : value;
      else if (m[1] === "resolved") entry.resolved = +(/\d+/.exec(value)?.[0] ?? 0) || null;
      else if (m[1] === "reply-to") entry.replyTo = value;
      else entry[m[1]] = value;
      continue;
    }
    if ((m = /^>\s?(.*)$/.exec(raw))) { inText = true; entry.text += (entry.text ? "\n" : "") + m[1]; }
  }
  for (const e of record.entries) e.text = e.text.trim();
  return record;
}

/** The next free entry id with this letter ("C" or "R"). */
export function nextEntryId(record, letter) {
  const used = record.entries.filter((e) => e.id.startsWith(letter)).map((e) => entryNumber(e.id));
  return letter + (Math.max(0, ...used) + 1);
}

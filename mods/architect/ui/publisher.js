// Runs the publish step machine of core/publish.js against the real world. The world comes in as `io`
// ({exec, readFile, writeFile, removeFile, saveSession}), so the whole run is testable under node --test with a fake gh.
import { nextStep, advance, confirmModel } from "../core/publish.js";
import { setResolve, parseInspectionSession, bumpRound, adoptRound, pruneInspectionDraft } from "../core/session.js";
import { publishingPath, parsePublishedRecord, publishedRecordIsComplete } from "../core/published-record.js";
import { publishedRecordPath, parseInspection } from "../core/inspection.js";
import { parseDiff } from "../core/diffmap.js";
import { shortHash } from "../core/render.js";

const MAX_STEPS = 400;

function message(e) {
  return String(e?.message ?? e ?? "").trim();
}

/** exec rejects when gh can't start or takes too long; the machine wants those as outcomes. */
export function outcomeOfError(e) {
  const text = message(e);
  return /timed?\s*out|timeout/i.test(text) ? { timedOut: true } : { spawnError: text || "gh could not start" };
}

async function perform(step, io) {
  if (step.kind === "read") {
    try { return { text: (await io.readFile(step.path)) ?? null }; } catch (e) { return { error: message(e) || "failed" }; }
  }
  if (step.lease) {
    try { await io.writeFile(step.lease.path, step.lease.text); } catch { /* the lease only tells other tabs this run is alive */ }
  }
  if (step.kind === "gh") {
    if (step.inputPath) {
      try { await io.writeFile(step.inputPath, JSON.stringify(step.input)); }
      catch (e) { return { code: 1, stdout: "", stderr: `Couldn't write the request for gh: ${message(e)}` }; }
    }
    try {
      const r = await io.exec("gh", step.args, { timeout: step.timeout });
      return { code: r.code, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
    } catch (e) {
      return outcomeOfError(e);
    } finally {
      if (step.inputPath) { try { await io.removeFile(step.inputPath); } catch { /* a leftover request file is harmless */ } }
    }
  }
  try {
    if (step.kind === "write") await io.writeFile(step.path, step.text);
    else if (step.kind === "remove") await io.removeFile(step.path);
    else if (step.kind === "session") await io.saveSession?.(step.outcome);
    else return { error: `unknown step kind ${step.kind}` };
    return { ok: true };
  } catch (e) {
    return { error: message(e) || "failed" };
  }
}

/** Runs a prepare or publish run to its end; `onStep(step)` fires before each step, for progress in the tab. */
export async function runProgram(run, io, { onStep = null } = {}) {
  let step, n = 0;
  while ((step = nextStep(run))) {
    if (++n > MAX_STEPS) throw new Error("the publish run did not end");
    onStep?.(step);
    run = advance(run, await perform(step, io));
  }
  return run;
}

/** The marker and the published record of an inspection file. */
export function publishFiles(inspectionFile) {
  return { publishing: publishingPath(inspectionFile), published: publishedRecordPath(inspectionFile) };
}

/**
 * The confirm with the person's choices of the dialog applied: the verdict, the summary line and the resolve ticks.
 * `base` holds what the tab read ({inspection, diff, session, facts, threads, marker, markerReview}).
 */
export function confirmWith(base, { verdict = null, summary = "", resolves = {} } = {}) {
  let session = verdict ? { ...base.session, verdict } : base.session;
  for (const [id, on] of Object.entries(resolves)) session = setResolve(session, id, on);
  return { session, model: confirmModel({ ...base, session, summary }) };
}

/**
 * The confirm's inputs as the files hold them right now, not as the tab last loaded them (its watcher reloads a moment after
 * a write). `texts`: {inspection, diff, record, session}, each null when there is no such file; a session that couldn't be
 * read or saved is `fallbackSession`. `prepared`: what preparePublish read from GitHub. The session is brought to the
 * file's round the way the tab does when it loads.
 */
export function confirmBaseFrom(texts, prepared = {}, { fallbackSession = null } = {}) {
  const inspection = texts.inspection == null ? null : parseInspection(texts.inspection);
  const draft = texts.session != null ? parseInspectionSession(texts.session) : fallbackSession;
  const session = inspection && draft ? pruneInspectionDraft(adoptRound(bumpRound(draft, shortHash(texts.inspection)), inspection.round), inspection) : draft;
  return {
    inspection, diff: texts.diff ? parseDiff(texts.diff) : null, session,
    facts: prepared?.facts ?? null, threads: prepared?.threads ?? null, marker: prepared?.marker ?? null, markerReview: prepared?.markerReview ?? null,
    record: texts.record == null ? null : parsePublishedRecord(texts.record), recordDamaged: !publishedRecordIsComplete(texts.record), backup: prepared?.backup ?? null,
  };
}

/**
 * Whether the confirm the person saw (its fingerprint) is still what would be posted now, with their choices applied.
 * Publishing goes ahead only then.
 */
export function stillAsConfirmed(base, choices, fingerprint) {
  return !!fingerprint && confirmWith(base, choices).model.fingerprint === fingerprint;
}

/**
 * One publish at a time, and each confirm only once: a second press, a double click or a stale dialog is refused.
 * begin(token) says whether this run may start.
 */
export class PublishGate {
  constructor() {
    this.busy = null;
    this.used = new Set();
  }

  begin(token) {
    if (this.busy || !token || this.used.has(token)) return false;
    this.busy = token;
    this.used.add(token);
    return true;
  }

  end() {
    this.busy = null;
  }
}

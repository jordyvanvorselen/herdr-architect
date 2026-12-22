// A small GitHub for publish tests: pending and submitted reviews with their comments, as GraphQL answers them, plus the
// worktree files and the tab's saved draft. It plays whole publishes (prepare, confirm, run) the way the Inspection tab
// does, and can kill the run or make one gh call fail at any step, so tests can check what ends up on the pull request.
import { CONTEXT_QUERY, THREADS_QUERY, START_REVIEW_MUTATION, SUBMIT_REVIEW_MUTATION, REVIEW_STATE_QUERY, DELETE_REVIEW_MUTATION } from "../mods/architect/core/github.js";
import { preparePublish, startPublish } from "../mods/architect/core/publish.js";
import { recordPublish, markAlreadyPosted } from "../mods/architect/core/session.js";
import { parsePublishingMarker } from "../mods/architect/core/published-record.js";
import { shortHash } from "../mods/architect/core/render.js";
import { runProgram, publishFiles, confirmWith, confirmBaseFrom } from "../mods/architect/ui/publisher.js";
import { fixture } from "./helpers.mjs";

export const HEAD = "a3f9c1d2e4b5a6978877665544332211aabbccdd";
export const INSPECTION_TEXT = fixture("inspect-small/inspect-412.md").replace("· 5 files", `· commit ${HEAD.slice(0, 7)} · 5 files`);
export const DIFF_TEXT = fixture("inspect-small/inspect-412.diff");
export const FILES = publishFiles(".architect/inspect-412.md");
const REPO = { nameWithOwner: "acme/alarms", url: "https://github.com/acme/alarms" };
const json = (data, code = 0) => ({ code, stdout: JSON.stringify(data), stderr: "" });
const BAD_GATEWAY = { code: 1, stdout: "", stderr: "gh: HTTP 502: Bad Gateway (https://api.github.com/graphql)" };

class Killed extends Error {}

export function simWorld(session) {
  const files = new Map();
  const reviews = new Map(); // id -> {id, state, createdAt, url, comments: [{body, path, kind}]}
  let clock = Date.parse("2026-12-21T15:00:00Z"), ids = 0;
  const world = { files, reviews, session, flaky: new Set(), unplaceable: new Set() };
  world.now = () => new Date((clock += 1000)).toISOString();
  world.wait = (ms) => { clock += ms; };
  world.pending = () => [...reviews.values()].find((r) => r.state === "PENDING") ?? null;
  /** Every comment body on a submitted review, as GitHub shows it to everyone. */
  world.visible = () => [...reviews.values()].filter((r) => r.state !== "PENDING").flatMap((r) => r.comments.map((c) => c.body));

  function context() {
    const ctx = JSON.parse(fixture("publish/context.json"));
    const p = world.pending();
    ctx.data.repository.pullRequest.reviews = { nodes: p ? [{ id: p.id, createdAt: p.createdAt, comments: { totalCount: p.comments.length, nodes: p.comments.map((c) => ({ body: c.body, path: c.path })) } }] : [] };
    return ctx;
  }

  function threads() {
    const nodes = [...reviews.values()].flatMap((r) => r.comments.filter((c) => c.kind === "thread").map((c) => ({
      id: c.thread, isResolved: false, isOutdated: false, subjectType: c.subjectType, path: c.path, line: c.line ?? null, originalLine: c.line ?? null, diffSide: "RIGHT",
      viewerCanResolve: true, viewerCanReply: true, resolvedBy: null,
      comments: { totalCount: 1, nodes: [{ id: "IC_" + c.thread, url: "u/" + c.thread, body: c.body, viewerDidAuthor: true, author: { login: "you" }, replyTo: null, pullRequestReview: { id: r.id, state: r.state } }] },
    })));
    return { data: { repository: { pullRequest: { headRefOid: HEAD, author: { login: "author" }, reviewThreads: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } } };
  }

  const notFound = (id) => json({ data: { node: null }, errors: [{ type: "NOT_FOUND", message: `Could not resolve to a node with the global id of '${id}'` }] }, 1);

  /** GitHub's answer to one call, and what it changes; `apply` false leaves GitHub as it was. */
  function answer(args, input, apply = true) {
    if (args[0] === "repo") return json(REPO);
    const { query, variables } = input;
    if (query === CONTEXT_QUERY) return json(context());
    if (query === THREADS_QUERY) return json(threads());
    if (query === REVIEW_STATE_QUERY) {
      const r = reviews.get(variables.id);
      return r ? json({ data: { node: { id: r.id, state: r.state, url: r.url, submittedAt: null } } }) : notFound(variables.id);
    }
    if (query === START_REVIEW_MUTATION) {
      if (world.pending()) return json({ data: null, errors: [{ message: "User can only have one pending review per pull request" }] }, 1);
      const id = `PRR_${++ids}`;
      if (apply) reviews.set(id, { id, state: "PENDING", createdAt: new Date(clock).toISOString(), url: null, comments: [] });
      return json({ data: { addPullRequestReview: { pullRequestReview: { id, state: "PENDING" } } } });
    }
    if (query === DELETE_REVIEW_MUTATION) {
      const r = reviews.get(variables.input.pullRequestReviewId);
      if (!r) return notFound(variables.input.pullRequestReviewId);
      if (r.state !== "PENDING") return json({ data: null, errors: [{ message: "Can not delete a submitted pull request review" }] }, 1);
      if (apply) reviews.delete(r.id);
      return json({ data: { deletePullRequestReview: { pullRequestReview: { id: r.id, state: "PENDING" } } } });
    }
    if (query === SUBMIT_REVIEW_MUTATION) {
      const r = reviews.get(variables.input.pullRequestReviewId);
      if (!r || r.state !== "PENDING") return notFound(variables.input.pullRequestReviewId);
      const url = `https://github.com/acme/alarms/pull/412#pullrequestreview-${r.id}`;
      if (apply) Object.assign(r, { state: variables.input.event === "APPROVE" ? "APPROVED" : "COMMENTED", url });
      return json({ data: { submitPullRequestReview: { pullRequestReview: { id: r.id, state: "COMMENTED", url, submittedAt: "now" } } } });
    }
    const data = {};
    for (const [alias, v] of Object.entries(variables)) {
      const r = reviews.get(v.pullRequestReviewId);
      if (alias.startsWith("a")) { data[alias] = { thread: { id: v.threadId, isResolved: true } }; continue; }
      if (!r || r.state !== "PENDING") return json({ data: null, errors: [{ message: "Could not resolve to a PullRequestReview", path: [alias] }] }, 1);
      const thread = `PRRT_${++ids}`;
      if (alias.startsWith("t") && world.unplaceable.has(v.path)) { data[alias] = { thread: null }; continue; }
      if (alias.startsWith("t")) {
        if (apply) r.comments.push({ kind: "thread", thread, body: v.body, path: v.path, line: v.line ?? null, subjectType: v.subjectType });
        data[alias] = { thread: { id: thread, path: v.path, line: v.line ?? null, subjectType: v.subjectType, comments: { nodes: [{ url: "u/" + thread }] } } };
      } else {
        if (apply) r.comments.push({ kind: "reply", thread: v.pullRequestReviewThreadId, body: v.body, path: null });
        data[alias] = { comment: { id: "C_" + thread, url: "u/" + thread } };
      }
    }
    return json({ data });
  }

  let current = null, fault = null;
  world.io = {
    readFile: async (path) => { if (fault?.at === current?.index && fault.mode === "error") throw new Error("disk error"); return files.get(path) ?? null; },
    writeFile: async (path, text) => {
      if (current?.step.kind === "write" && fault?.at === current.index && fault.mode === "error") throw new Error("disk full");
      files.set(path, text);
    },
    removeFile: async (path) => {
      if (current?.step.kind === "remove" && fault?.at === current.index && fault.mode === "error") throw new Error("busy");
      files.delete(path);
    },
    exec: async (_cmd, args) => {
      const input = args.includes("--input") ? JSON.parse(files.get(args[args.indexOf("--input") + 1])) : {};
      if (input.query === REVIEW_STATE_QUERY && world.flaky.has("review-state")) return BAD_GATEWAY;
      if (input.query === CONTEXT_QUERY && current?.step.name?.startsWith("check-") && world.flaky.has("check")) return BAD_GATEWAY;
      const mine = current && fault?.at === current.index ? fault.mode : null;
      if (mine === "fail-before") return BAD_GATEWAY;
      const out = answer(args, input);
      if (mine === "fail-after") return BAD_GATEWAY;
      if (mine === "timeout-after") throw new Error("timed out");
      return out;
    },
    saveSession: async (outcome) => {
      if (current && fault?.at === current.index && fault.mode === "error") throw new Error("disk full");
      world.session = recordPublish(world.session, { ...outcome, hash: shortHash(INSPECTION_TEXT) });
    },
  };

  /**
   * One press on Publish and a press on the confirm's button, as the tab does them. `fault`: {at: step index of the run,
   * mode: "kill" | "fail-before" | "fail-after" | "timeout-after" | "error"}. Returns {stage, ...}: "prepare" or "confirm"
   * when it stopped there (with the failure or outcome), "run" with the run's result, or "killed".
   */
  world.publish = async ({ fault: f = null, onSteps = null } = {}) => {
    fault = null; current = null;
    const marker = parsePublishingMarker(files.get(FILES.publishing));
    const prep = await runProgram(preparePublish({ pr: 412, marker, ghDir: "/gh", now: world.now }), world.io);
    if (prep.result.status !== "ready") return { stage: "prepare", failure: prep.result.failure };
    const prepared = { ...prep.result, marker };
    const texts = () => ({ inspection: INSPECTION_TEXT, diff: DIFF_TEXT, record: files.get(FILES.published) ?? null, session: JSON.stringify(world.session) });
    let model = confirmWith(confirmBaseFrom(texts(), prepared)).model;
    if (model.alreadyPosted.length) {
      world.session = markAlreadyPosted(world.session, { findings: model.alreadyPosted.filter((c) => c.source === "finding").map((c) => c.id), commentIds: model.alreadyPosted.filter((c) => c.source === "comment").map((c) => c.id), hash: shortHash(INSPECTION_TEXT) });
      model = confirmWith(confirmBaseFrom(texts(), prepared)).model;
    }
    if (!["review", "resolve-only", "recover"].includes(model.outcome) || !model.button.enabled) return { stage: "confirm", model };
    const base = confirmBaseFrom(texts(), prepared);
    const names = [];
    fault = f;
    try {
      const run = await runProgram(startPublish({ confirm: model, facts: prep.result.facts, inspection: base.inspection, files: FILES, previous: base.record, recordDamaged: base.recordDamaged, ghDir: "/gh", now: world.now }), world.io, {
        onStep: (step) => {
          current = { step, index: names.length };
          names.push(step.name);
          if (fault?.at === current.index && fault.mode === "kill") throw new Killed();
        },
      });
      return { stage: "run", result: run.result, names };
    } catch (e) {
      if (e instanceof Killed) return { stage: "killed", names };
      throw e;
    } finally {
      onSteps?.(names);
      fault = null; current = null;
    }
  };
  return world;
}

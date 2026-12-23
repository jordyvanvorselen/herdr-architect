import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { runProgram, outcomeOfError, publishFiles, confirmWith, stillAsConfirmed, PublishGate } from "../mods/architect/ui/publisher.js";
import { preparePublish, startPublish, foldText } from "../mods/architect/core/publish.js";
import { parseInspection } from "../mods/architect/core/inspection.js";
import { parseDiff } from "../mods/architect/core/diffmap.js";
import { emptyInspectionSession, keepFinding, upsertComment } from "../mods/architect/core/session.js";
import { fixture } from "./helpers.mjs";

const HEAD = "a3f9c1d2e4b5a6978877665544332211aabbccdd";
const REPO = { nameWithOwner: "acme/alarms", url: "https://github.com/acme/alarms" };
const ok = (data) => ({ code: 0, stdout: JSON.stringify(data), stderr: "" });
const inspection = parseInspection(fixture("inspect-small/inspect-412.md").replace("· 5 files", `· commit ${HEAD.slice(0, 7)} · 5 files`));
const diff = parseDiff(fixture("inspect-small/inspect-412.diff"));
const session = upsertComment(keepFinding(emptyInspectionSession(), "F1"), { id: "c1", target: { view: "V1", object: "alarm" }, text: "Belongs in element, not alarm." });

/** A fake gh and file system: answers per gh call (by the request's step name), and a record of every file touched. */
function world(over = {}) {
  const files = new Map(), calls = [], removed = [];
  const posted = [];
  const exec = async (cmd, args) => {
    assert.equal(cmd, "gh");
    const input = args.includes("--input") ? JSON.parse(files.get(args[args.indexOf("--input") + 1])) : null;
    const name = args[0] === "repo" ? "repo" : args[args.indexOf("--input") + 1].split("/").pop().replace(/^412-|\.json$/g, "");
    calls.push(name);
    if (over[name]) return over[name](input);
    if (name === "repo") return ok(REPO);
    if (name === "context") return { code: 0, stdout: fixture("publish/context.json"), stderr: "" };
    if (name === "start") return ok({ data: { addPullRequestReview: { pullRequestReview: { id: "PRR_new", state: "PENDING" } } } });
    if (name.startsWith("threads-")) {
      const data = {};
      for (const [alias, v] of Object.entries(input.variables)) { posted.push({ alias, ...v }); data[alias] = { thread: { id: `T_${alias}`, comments: { nodes: [{ url: `u/${alias}` }] } } }; }
      return ok({ data });
    }
    if (name === "submit") return ok({ data: { submitPullRequestReview: { pullRequestReview: { id: "PRR_new", state: "COMMENTED", url: "https://github.com/acme/alarms/pull/412#pullrequestreview-9" } } } });
    if (name.startsWith("read-back")) return ok({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] } } } } });
    if (name === "check-rollback") {
      const ctx = JSON.parse(fixture("publish/context.json"));
      ctx.data.repository.pullRequest.reviews = { nodes: [{ id: "PRR_new", createdAt: "x", comments: { totalCount: posted.length, nodes: posted.map((p) => ({ body: p.body, path: p.path })) } }] };
      return ok(ctx);
    }
    if (name === "rollback") return ok({ data: { deletePullRequestReview: { pullRequestReview: { id: "PRR_new" } } } });
    if (name === "check-submit") return ok({ data: { node: { id: "PRR_new", state: "PENDING" } } });
    throw new Error("unexpected gh call " + name);
  };
  const io = {
    exec,
    readFile: async (path) => files.get(path) ?? null,
    writeFile: async (path, text) => { files.set(path, text); },
    removeFile: async (path) => { removed.push(path); files.delete(path); },
  };
  return { io, files, calls, removed };
}

async function prepared(w) {
  const run = await runProgram(preparePublish({ pr: 412, ghDir: "/gh" }), w.io);
  assert.equal(run.result.status, "ready");
  return run.result;
}

describe("the publish executor", () => {
  test("a round-1 publish posts, writes the published record and leaves no marker or request file behind", async () => {
    const w = world();
    const facts = (await prepared(w)).facts;
    const confirm = confirmWith({ inspection, diff, session, facts }).model;
    assert.equal(confirm.outcome, "review");
    const steps = [];
    const run = await runProgram(startPublish({ confirm, facts, inspection, files: publishFiles(".architect/inspect-412.md"), ghDir: "/gh" }), w.io, { onStep: (s) => steps.push(s.label) });
    assert.equal(run.result.status, "published");
    assert.match(run.result.url, /pullrequestreview-9/);
    assert.ok(w.files.get(".architect/inspect-412.published.md"), "the record round 2 reads");
    assert.equal(w.files.has(".architect/inspect-412.publishing"), false, "the crash marker is gone after success");
    assert.deepEqual([...w.files.keys()].filter((p) => p.startsWith("/gh/")), [], "request files are deleted after each gh call");
    assert.ok(steps.length > 3 && steps.every(Boolean), "every step has a label the tab can show");
  });

  test("when the submit fails the pending review is rolled back and the failure is in words", async () => {
    const w = world({ submit: () => ({ code: 1, stdout: "", stderr: "gh: Something went wrong" }) });
    const facts = (await prepared(w)).facts;
    const confirm = confirmWith({ inspection, diff, session, facts }).model;
    const run = await runProgram(startPublish({ confirm, facts, inspection, files: publishFiles(".architect/inspect-412.md"), ghDir: "/gh" }), w.io);
    assert.equal(run.result.status, "failed");
    assert.ok(w.calls.includes("rollback"), "nothing half-posted stays on the PR");
    assert.ok(run.result.failure.title && run.result.failure.message);
    assert.equal(w.files.has(".architect/inspect-412.published.md"), false);
  });

  test("gh not installed reads as its own failure, with the command to fix it", async () => {
    const w = world();
    w.io.exec = async () => { throw new Error("No such file or directory (os error 2)"); };
    const run = await runProgram(preparePublish({ pr: 412, ghDir: "/gh" }), w.io);
    assert.equal(run.result.status, "failed");
    assert.equal(run.result.failure.kind, "gh-missing");
    assert.equal(run.result.failure.command, "brew install gh");
  });

  test("an exec that times out is a timeout, not a missing gh", () => {
    assert.deepEqual(outcomeOfError(new Error("command timed out after 60000 ms")), { timedOut: true });
    assert.ok(outcomeOfError(new Error("spawn failed")).spawnError);
  });
});

describe("the confirm's choices", () => {
  test("the verdict picked in the dialog is what the confirm shows, without touching the saved draft", () => {
    const base = { inspection, diff, session, facts: null };
    assert.equal(confirmWith(base, { verdict: "request-changes" }).model.verdict, "request-changes");
    assert.equal(base.session.verdict, null);
  });
});

describe("publishing twice", () => {
  test("a second press while one runs, or the same confirm again, is refused", () => {
    const gate = new PublishGate();
    assert.equal(gate.begin("a"), true);
    assert.equal(gate.begin("b"), false, "one publish at a time");
    gate.end();
    assert.equal(gate.begin("a"), false, "a confirm is used once, even after its run ended");
    assert.equal(gate.begin("b"), true);
    assert.equal(gate.begin(null), false);
  });
});

describe("what is posted is what the confirm showed", () => {
  test("S3: Publish goes ahead only while a fresh confirm has the fingerprint the person saw", () => {
    const base = { inspection, diff, session, facts: null };
    const choices = { verdict: "comment", summary: "Thanks!", resolves: {} };
    const seen = confirmWith(base, choices).model.fingerprint;
    assert.equal(stillAsConfirmed(base, choices, seen), true);
    const changed = { ...base, session: upsertComment(session, { id: "c1", target: { view: "V1", object: "alarm" }, text: "Rewritten while the confirm was open." }) };
    assert.equal(stillAsConfirmed(changed, choices, seen), false, "a comment changed in the file or a popup since the confirm was drawn");
    assert.equal(stillAsConfirmed(base, { ...choices, summary: "Other" }, seen), false, "the summary is part of what is posted");
    assert.equal(stillAsConfirmed(base, choices, null), false, "no fingerprint, no publish");
  });

  test("S4: the executor saves the draft before it removes the in-progress marker", async () => {
    const w = world();
    const order = [];
    w.io.saveSession = async () => { order.push("session"); };
    const remove = w.io.removeFile;
    w.io.removeFile = async (path) => { if (path.endsWith(".publishing")) order.push("marker"); return remove(path); };
    const facts = (await prepared(w)).facts;
    const confirm = confirmWith({ inspection, diff, session, facts }).model;
    const run = await runProgram(startPublish({ confirm, facts, inspection, files: publishFiles(".architect/inspect-412.md"), ghDir: "/gh" }), w.io);
    assert.equal(run.result.status, "published");
    assert.deepEqual(order, ["session", "marker"]);
  });

  test("S4: a draft that can't be saved keeps the marker, so the next Publish records the review instead of posting it again", async () => {
    const w = world();
    w.io.saveSession = async () => { throw new Error("disk full"); };
    const facts = (await prepared(w)).facts;
    const confirm = confirmWith({ inspection, diff, session, facts }).model;
    const run = await runProgram(startPublish({ confirm, facts, inspection, files: publishFiles(".architect/inspect-412.md"), ghDir: "/gh" }), w.io);
    assert.equal(run.result.status, "published");
    assert.ok(w.files.has(".architect/inspect-412.publishing"));
    assert.match(run.result.toast.message, /The review is on GitHub, but couldn't save the tab's draft \(disk full\)/);
  });
});

describe("long texts in the confirm", () => {
  test("S2: a short text shows whole; a long one folds to its start and says how much is hidden", () => {
    assert.deepEqual(foldText("One line.\nTwo lines."), { lines: ["One line.", "Two lines."], more: null });
    const long = Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`).join("\n");
    assert.deepEqual(foldText(long), { lines: long.split("\n").slice(0, 8), more: "12 more lines" });
    const wall = "x".repeat(2000);
    const folded = foldText(wall);
    assert.equal(folded.lines.length, 1);
    assert.match(folded.more, /^\d+ more characters$/, "one very long line still says how much is hidden");
  });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlan } from "../mods/architect/core/plan.js";
import { composeReview, composeApproval, describeTarget, primaryAction, answeredDecisions } from "../mods/architect/core/review.js";
import { fixture } from "./helpers.mjs";

const plan = parsePlan(fixture("csv-export/plan.md"));

test("the review lists chosen decisions, quotes each comment under its target, and ends with what to do", () => {
  const text = composeReview({
    plan,
    version: 2,
    chosen: { D1: 0, D2: 1 },
    comments: [
      { target: { view: "V1", object: "backend.worker", label: "Export worker" }, text: "Cap it at one export per installation." },
      { target: { view: "V1", object: "backend.(api -> jobs)[0]", label: "enqueues export" }, text: "Is this idempotent?\nA retry must not queue twice." },
      { target: { step: 5 }, text: "Keep the mail one more release." },
    ],
  });
  assert.equal(text, [
    '# Review of "CSV export of installation events" (v2)',
    "",
    "The person reviewed v2 of .architect/plan.md: 2 of 2 decisions answered, 3 comments.",
    "",
    "## Decisions",
    "",
    "- D1 Where should the export run? **In a background job that writes the file to object storage** (your recommendation)",
    "- D2 How long do we keep finished export files? **30 days** (instead of your recommendation: 7 days)",
    "",
    "## Comments",
    "",
    '1. On V1 "What changes: Exports run as jobs beside the event pipeline, not inside it", node `backend.worker` "Export worker":',
    "",
    "> Cap it at one export per installation.",
    "",
    '2. On V1 "What changes: Exports run as jobs beside the event pipeline, not inside it", arrow `backend.api -> backend.jobs` "enqueues export":',
    "",
    "> Is this idempotent?",
    "> A retry must not queue twice.",
    "",
    '3. On step 5 "Remove the nightly CSV mail":',
    "",
    "> Keep the mail one more release.",
    "",
    "## What to do",
    "",
    "Revise .architect/plan.md to settle the decisions and address every comment, then run `architect check` and fix what it reports. Keep the view, step and decision ids stable where their meaning did not change.",
    "",
  ].join("\n"));
});

test("an unanswered decision is listed as open, so the agent does not read silence as consent", () => {
  const text = composeReview({ plan, version: 1, chosen: { D1: 1 }, comments: [] });
  assert.match(text, /- D2 How long do we keep finished export files\? Not answered yet: keep it open\./);
  assert.match(text, /1 of 2 decisions answered, 0 comments\./);
  assert.doesNotMatch(text, /## Comments/);
});

test("blank comments are left out of the review and of the count", () => {
  const text = composeReview({ plan, version: 1, chosen: {}, comments: [{ target: { step: 1 }, text: "   " }] });
  assert.match(text, /0 comments/);
  assert.doesNotMatch(text, /On step 1/);
});

test("an option index that does not exist counts as unanswered instead of crashing the composer", () => {
  assert.deepEqual(answeredDecisions(plan, { D1: 9, D9: 0 }), []);
});

test("targets read as words for every kind: view, node, arrow, step, decision, whole plan, and ids that are gone", () => {
  assert.equal(describeTarget(plan, { view: "V2" }), 'V2 "How it flows: The operator polls for a ready file instead of waiting on one request"');
  assert.equal(describeTarget(plan, { decision: "D2" }), 'D2 "How long do we keep finished export files?"');
  assert.equal(describeTarget(plan, {}), "the plan as a whole");
  assert.equal(describeTarget(plan, { step: 42 }), "step 42");
  assert.equal(describeTarget(plan, { view: "V9", object: "x" }), "V9, node `x`");
});

test("approval names the plan and the version being approved", () => {
  assert.equal(composeApproval({ plan, version: 3 }), 'Plan "CSV export of installation events" v3 (.architect/plan.md) is approved. Go ahead and implement it, step by step.');
});

test("the primary button sends when there are decisions or comments, and approves otherwise", () => {
  assert.deepEqual(primaryAction({ plan }), { kind: "approve", label: "Approve plan" });
  assert.deepEqual(primaryAction({ plan, chosen: { D1: 0 } }), { kind: "send", label: "Send review · 1 decision, 0 comments" });
  assert.deepEqual(primaryAction({ plan, chosen: { D1: 0, D2: 0 }, comments: [{ text: "a" }, { text: "b" }] }), { kind: "send", label: "Send review · 2 decisions, 2 comments" });
});

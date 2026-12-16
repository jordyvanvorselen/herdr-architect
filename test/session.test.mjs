import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  emptySession, parseSession, bumpVersion, baseVersion, chooseOption, upsertComment, removeComment, pruneDraft,
  recordSend, sendState, liveTarget, planPathForAgent, ago, checksWarning, sendBlocker,
} from "../mods/architect/core/session.js";
import { parsePlan } from "../mods/architect/core/plan.js";
import { primaryAction } from "../mods/architect/core/review.js";
import { planText } from "./helpers.mjs";

const plan = parsePlan(planText());

describe("versions", () => {
  test("a plan stays v1 while the agent drafts it: nothing was sent yet, so there is nothing to compare with", () => {
    assert.equal(bumpVersion(emptySession(), "aaaa").version, 1);
  });

  test("the first change after a send makes the next version, and later edits stay in it", () => {
    const sent = recordSend(emptySession(), { kind: "review", hash: "aaaa", terminal: "t1" });
    const v2 = bumpVersion(sent, "bbbb");
    assert.equal(v2.version, 2);
    assert.equal(bumpVersion(v2, "cccc").version, 2, "v2 is not yet sent, so further edits are still v2");
    assert.equal(baseVersion(v2), 1, "v2 is compared with v1, the version the person reviewed");
  });

  test("a revision saved while the send was still finishing counts once the send is recorded, and only once", () => {
    const sending = bumpVersion(emptySession(), "bbbb");
    assert.equal(sending.version, 1, "nothing was sent yet");
    const v2 = bumpVersion(recordSend(sending, { kind: "review", hash: "aaaa", terminal: "t1" }), "bbbb");
    assert.equal(v2.version, 2);
    assert.equal(bumpVersion(v2, "bbbb"), v2, "loading the same text again changes nothing");
  });

  test("an unchanged plan after a send keeps its version and shows no diff", () => {
    const sent = recordSend(emptySession(), { kind: "approval", hash: "aaaa", terminal: "t1" });
    assert.equal(bumpVersion(sent, "aaaa"), sent);
    assert.equal(baseVersion(sent), null);
  });

  test("state.json that cannot be read starts a fresh session instead of breaking the tab", () => {
    assert.deepEqual(parseSession("{nope"), emptySession());
    assert.deepEqual(parseSession(null), emptySession());
    assert.equal(parseSession('{"version": 3}').version, 3);
  });
});

describe("the draft", () => {
  test("choosing an option twice clears it, so a decision can be left open again", () => {
    const once = chooseOption(emptySession(), "D1", 1);
    assert.deepEqual(once.chosen, { D1: 1 });
    assert.deepEqual(chooseOption(once, "D1", 1).chosen, {});
    assert.deepEqual(chooseOption(once, "D1", 0).chosen, { D1: 0 });
  });

  test("saving a comment again replaces it in place, and saving it empty removes it", () => {
    let s = upsertComment(emptySession(), { id: "c1", target: { view: "V1", object: "api" }, text: " first ", at: 1 });
    s = upsertComment(s, { id: "c2", target: { step: 1 }, text: "second", at: 2 });
    s = upsertComment(s, { id: "c1", target: { view: "V1", object: "api" }, text: "edited", at: 3 });
    assert.deepEqual(s.comments.map((c) => [c.id, c.text]), [["c1", "edited"], ["c2", "second"]]);
    assert.deepEqual(upsertComment(s, { id: "c2", text: "  " }).comments.map((c) => c.id), ["c1"]);
    assert.deepEqual(removeComment(s, "c1").comments.map((c) => c.id), ["c2"]);
  });

  test("an answer to a decision the plan no longer has is dropped, so it is never sent", () => {
    const s = { ...emptySession(), chosen: { D1: 0, D7: 1 } };
    assert.deepEqual(pruneDraft(s, plan).chosen, { D1: 0 });
    const ok = { ...emptySession(), chosen: { D1: 1 } };
    assert.equal(pruneDraft(ok, plan), ok);
  });
});

describe("sending", () => {
  test("a send records the version and clears the draft", () => {
    let s = chooseOption(emptySession(), "D1", 0);
    s = upsertComment(s, { id: "c1", target: {}, text: "x" });
    const after = recordSend(s, { kind: "review", hash: "h", terminal: "t9", at: 5, decisions: 1, comments: 1 });
    assert.deepEqual(after.chosen, {});
    assert.deepEqual(after.comments, []);
    assert.deepEqual(after.sent, { version: 1, hash: "h", kind: "review", at: 5, terminal: "t9", decisions: 1, comments: 1 });
    assert.equal(after.history.length, 1);
  });

  test("once a version is sent and nothing new is drafted, the button says what happened instead of sending again", () => {
    const reviewed = recordSend(emptySession(), { kind: "review", hash: "h", terminal: "t" });
    assert.deepEqual(sendState(reviewed, primaryAction({ plan })), { enabled: false, label: "Review of v1 sent" });
    const approved = recordSend(emptySession(), { kind: "approval", hash: "h", terminal: "t" });
    assert.deepEqual(sendState(approved, primaryAction({ plan })), { enabled: false, label: "v1 approved" });
  });

  test("a new comment on a version already reviewed can still be sent", () => {
    const reviewed = recordSend(emptySession(), { kind: "review", hash: "h", terminal: "t" });
    const action = primaryAction({ plan, comments: [{ text: "one more" }] });
    assert.equal(sendState(reviewed, action).enabled, true);
  });

  test("the review goes to the first candidate terminal that is still alive", () => {
    assert.equal(liveTarget(["t1", null, "t3"], (t) => t === "t3"), "t3");
    assert.equal(liveTarget([null, "t2"], () => false), null);
  });

  test("the plan path in the review is relative to the worktree the agent works in", () => {
    assert.equal(planPathForAgent("/w/repo/.architect/plan.md", "/w/repo"), ".architect/plan.md");
    assert.equal(planPathForAgent("/w/repo/.architect/plan.md", "/w/repo/"), ".architect/plan.md");
    assert.equal(planPathForAgent("/x/plan.md", "/w/repo"), "/x/plan.md");
  });

  test("ago reads as a person would say it", () => {
    assert.equal(ago(0, 10_000), "just now");
    assert.equal(ago(0, 3 * 60_000), "3 min ago");
    assert.equal(ago(0, 2 * 3600_000), "2 h ago");
    assert.equal(ago(0, 3 * 86400_000), "3 d ago");
  });
});

describe("what a send asks first", () => {
  const review = { kind: "send" }, approve = { kind: "approve" };
  const agent = { address: "t1", agent: { status: "idle" } }, shell = { address: "t1" };

  test("a review to a running agent goes out without a question, even with errors in the checks", () => {
    assert.equal(sendBlocker({ origin: agent, action: review, errors: 2 }), null);
  });

  test("a terminal without an agent is asked about first, because a shell would run the review as commands", () => {
    assert.equal(sendBlocker({ origin: shell, action: review }), "terminal");
    assert.equal(sendBlocker({ origin: shell, action: approve }), "terminal");
    assert.equal(sendBlocker({ origin: shell, action: review, confirmed: ["terminal"] }), null);
  });

  test("approving over errors asks once", () => {
    assert.equal(sendBlocker({ origin: agent, action: approve, errors: 1 }), "errors");
    assert.equal(sendBlocker({ origin: agent, action: approve, errors: 1, confirmed: ["errors"] }), null);
  });

  test("confirming one risk does not confirm the other", () => {
    assert.equal(sendBlocker({ origin: shell, action: approve, errors: 1, confirmed: ["terminal"] }), "errors");
    assert.equal(sendBlocker({ origin: shell, action: approve, errors: 1, confirmed: ["errors"] }), "terminal");
  });

  test("with no terminal at all there is nothing to confirm: the agent picker opens instead", () => {
    assert.equal(sendBlocker({ origin: { address: null }, action: review }), null);
  });
});

test("errors in the checks only add a warning next to the button: the review can still be sent and the plan approved", () => {
  const issues = [{ severity: "error" }, { severity: "warn" }];
  assert.equal(checksWarning(issues), "1 error in checks");
  assert.equal(checksWarning([...issues, { severity: "error" }]), "2 errors in checks");
  assert.equal(checksWarning([{ severity: "warn" }]), null, "warnings alone need no note");
  assert.equal(sendState(emptySession(), primaryAction({ plan })).enabled, true, "sendState does not look at the checks at all");
});

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { formatPublishedRecord, parsePublishedRecord, parsePublishingMarker, formatPublishingMarker, publishingPath, nextEntryId } from "../mods/architect/core/published-record.js";
import { nextPublishedRecord } from "../mods/architect/core/publish.js";
import { parseInspection } from "../mods/architect/core/inspection.js";
import { fixture } from "./helpers.mjs";

const round1 = parsePublishedRecord(fixture("publish/published-round1.md"));

describe("the published record", () => {
  test("reads every comment as posted, with its thread, author, placement and round", () => {
    assert.equal(round1.pr, 412);
    assert.equal(round1.repo, "acme/alarms");
    assert.deepEqual(round1.reviews, [{ round: 1, verdict: "comment", commit: "a3f9c1d", url: "https://github.com/acme/alarms/pull/412#pullrequestreview-1", at: "2026-12-19T10:00:00Z" }]);
    const c3 = round1.entries[2];
    assert.deepEqual([c3.id, c3.thread, c3.author, c3.round, c3.placement, c3.source], ["C3", "PRRT_kwDOK8n1Ac5mQ1aC", "AI", 1, "line notify/MomentHandler.kt:12", "F3, edited"]);
    assert.match(c3.text, /^`on` sends the mail/);
  });

  test("writing and reading it again gives the same record", () => {
    assert.deepEqual(parsePublishedRecord(formatPublishedRecord(round1)), round1);
  });

  test("its comment entries use the fields of the inspection's Published section, so the agent can carry them over", () => {
    const text = formatPublishedRecord(round1).replace(/^# .*$/m, "# PR #412: Add status moments").replace("## Comments", "## Published");
    const published = parseInspection(text).published;
    assert.deepEqual(published.map((c) => c.thread), round1.entries.map((e) => e.thread));
    assert.equal(published[0].anchor.text, "module alarm/moment/StatusMoment.kt");
  });

  test("an entry copied verbatim into the inspection keeps the record's fields as data, so none of them turns into note text", () => {
    const comments = fixture("publish/published-round1.md").split("## Comments")[1];
    const withVerdicts = comments.replace(/^(- source: .*)$/gm, "$1\n- verdict: not fixed\n- reply: Done in a3f9c1\n- actual: still in alarm/");
    const text = "# PR #412: Add status moments\n\n> base main · head moments · commit b4e2f00 · round 2\n\n## Published\n" + withVerdicts;
    const published = parseInspection(text).published;
    assert.deepEqual(published.map((c) => c.note || null), [null, null, null], "the record's round, author, placement and source lines are fields, not note text");
    assert.deepEqual(published.map((c) => [c.id, c.thread, c.object, c.verdict?.verdict, c.reply, c.actual]), round1.entries.map((e) => [e.id, e.thread, e.object, "not fixed", "Done in a3f9c1", "still in alarm/"]));
    assert.deepEqual(published.map((c) => c.quote), round1.entries.map((e) => e.text), "the quote is the comment exactly as posted");
    assert.deepEqual(published[2].record, { round: "1", author: "AI", placement: "line notify/MomentHandler.kt:12", source: "F3, edited" });
  });

  test("the record's reply-to and resolved fields are read as fields too, whichever order the agent writes them in", () => {
    const text = "# PR #412: x\n\n## Published\n\n### C1: module alarm\n- verdict: fixed as stated\n- url: https://github.com/acme/alarms/pull/412#discussion_r1\n- reply-to: C1\n- thread: PRRT_a\n- resolved: round 2\n> Belongs in element.\n";
    const [c1] = parseInspection(text).published;
    assert.deepEqual([c1.thread, c1.verdict.verdict, c1.quote, c1.note || null], ["PRRT_a", "fixed as stated", "Belongs in element.", null]);
    assert.deepEqual(c1.record, { url: "https://github.com/acme/alarms/pull/412#discussion_r1", "reply-to": "C1", resolved: "round 2" });
  });

  test("the next round keeps earlier entries, numbers new ones on, and marks resolved threads with their round", () => {
    const next = nextPublishedRecord({
      previous: round1, pr: 412, round: 2, verdict: "approve", commit: "b4e2f00aa", url: "u2", at: "t2",
      comments: [{ anchor: "file alarm/listener/RetryPolicy.kt", placement: { kind: "file", path: "alarm/listener/RetryPolicy.kt" }, author: "AI", source: "finding", id: "F1", body: "Off by one?", thread: "PRRT_new" }],
      replies: [{ publishedId: "C1", thread: "PRRT_kwDOK8n1Ac5mQ1aA", body: "Still in alarm/.", url: "u3" }],
      resolved: ["PRRT_kwDOK8n1Ac5mQ1aB"],
      listed: [{ id: "C4", target: "file alarm/moment/StatusMomentRecorder.kt", thread: "PRRT_kwDOK8n1Ac5mQ1aD", quote: "One transaction." }],
    });
    assert.deepEqual(next.entries.map((e) => e.id), ["C1", "C2", "C3", "C4", "C5", "R1"]);
    assert.equal(next.entries[3].source, "github", "a thread the person started on github.com is tracked like the others");
    assert.deepEqual([next.entries[4].round, next.entries[4].placement, next.entries[4].source], [2, "file alarm/listener/RetryPolicy.kt", "F1"]);
    assert.deepEqual([next.entries[5].replyTo, next.entries[5].text], ["C1", "Still in alarm/."]);
    assert.equal(next.entries[1].resolved, 2);
    assert.deepEqual(next.reviews.map((r) => [r.round, r.verdict, r.commit]), [[1, "comment", "a3f9c1d"], [2, "approve", "b4e2f00"]]);
    assert.equal(round1.entries[1].resolved, null, "the earlier record is not changed in place");
  });

  test("a round with only resolves is recorded as such", () => {
    const next = nextPublishedRecord({ previous: round1, pr: 412, round: 2, verdict: null, resolved: ["PRRT_kwDOK8n1Ac5mQ1aB"] });
    assert.equal(next.reviews[1].verdict, "resolves only");
    assert.equal(nextEntryId(next, "R"), "R1");
  });

  test("an empty or foreign text is an empty record, never an error", () => {
    assert.deepEqual(parsePublishedRecord(""), { pr: null, repo: null, reviews: [], entries: [] });
    assert.deepEqual(parsePublishedRecord("random notes\n### C1: x").entries, []);
  });
});

describe("the publishing marker", () => {
  test("sits next to the inspection and holds the pending review's id", () => {
    assert.equal(publishingPath(".architect/inspect-412.md"), ".architect/inspect-412.publishing");
    assert.equal(parsePublishingMarker(formatPublishingMarker({ reviewId: "PRR_1", comments: [] })).reviewId, "PRR_1");
  });

  test("a bare review id is read too; anything else names no review", () => {
    assert.deepEqual(parsePublishingMarker("PRR_kwDOabc\n"), { reviewId: "PRR_kwDOabc" });
    for (const junk of ["", "  ", "{}", "hello", '{"reviewId": 3}']) assert.equal(parsePublishingMarker(junk), null, junk);
  });
});

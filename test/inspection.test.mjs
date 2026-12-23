import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  parseInspection, documentType, parseVerdict, parseReal, fixLines, verdictKindOf, prFromPath, inspectionPath, storedDiffPath,
  publishedRecordPath, objectAnchor, objectFiles, filesByObject, findingsByObject, verdictTags, commentPlacement, findingPlacement, VERDICTS,
} from "../mods/architect/core/inspection.js";
import { parsePlan } from "../mods/architect/core/plan.js";
import { parseDiff } from "../mods/architect/core/diffmap.js";
import { fixture, planText } from "./helpers.mjs";

const small = parseInspection(fixture("inspect-small/inspect-412.md"));
const smallDiff = parseDiff(fixture("inspect-small/inspect-412.diff"));
const round2 = parseInspection(fixture("inspect-round2/inspect-412.md"));
const pva = parseInspection(fixture("inspect-plan-vs-actual/inspect-377.md"));
const large = parseInspection(fixture("inspect-large/inspect-518.md"));
const largeDiff = parseDiff(fixture("inspect-large/inspect-518.diff"));

describe("header", () => {
  test("reads the PR number, title, branches, size and round", () => {
    assert.deepEqual(
      [small.pr, small.prTitle, small.base, small.head, small.fileCount, small.round],
      [412, "Add status moments", "main", "feature/status-moments", 5, 1],
    );
    assert.equal(round2.round, 2);
  });

  test("other quote lines are the opening summary, where the agent says which reviewer it ran", () => {
    assert.equal(small.summary, "Findings by the review-pr skill, triaged by the agent.");
  });
});

describe("views", () => {
  test("share the plan's view parser: kind, claim, one d2 block", () => {
    assert.deepEqual(small.views.map((v) => [v.id, v.kind, v.d2BlockCount]), [["V1", "Module map", 1], ["V2", "How it flows", 1]]);
    assert.equal(small.views[0].title, "Status changes become recorded moments inside alarm");
  });

  test("anchor lines are not d2 and not prose: d2 would read anchor: as a child shape", () => {
    const v = small.views[0];
    assert.doesNotMatch(v.source, /anchor/);
    assert.doesNotMatch(v.prose, /anchor/);
    assert.deepEqual(v.anchors.map((a) => [a.objectId, a.anchor.level, a.anchor.path, a.anchor.symbol]).slice(0, 2), [
      ["alarm", "module", "alarm/moment/StatusMoment.kt", null],
      ["alarm.listener", "symbol", "alarm/listener/StatusListener.kt", "onStatus"],
    ]);
  });

  test("files and aside lines give objects their changed files", () => {
    assert.deepEqual(large.views[0].files.map((f) => [f.objectId, f.patterns]), [
      ["alarm", ["alarm/**", "test/alarm/**"]], ["element", ["element/**"]], ["notify", ["notify/**", "test/notify/**"]],
    ]);
    assert.deepEqual(large.views[0].aside.map((f) => [f.objectId, f.patterns]), [["aside", ["generated/**", "db/migrations/**"]]]);
  });

  test("verdicts follow the kind of their view, with an optional note", () => {
    const [, planView] = pva.views;
    assert.equal(planView.verdictKind, "plan");
    assert.deepEqual(planView.verdicts.map((v) => [v.objectId, v.verdict, v.symbol]), [
      ["backend.api", "as planned", "✓"], ["backend.jobs", "as planned", "✓"], ["backend.worker", "built differently", "~"],
      ["backend.retry", "missing", "✗"], ["audit", "unplanned", "+"], ["(backend.api -> backend.jobs)[0]", "as planned", "✓"],
    ]);
    assert.equal(planView.verdicts[2].note, "polls every 5 s instead of being pushed jobs");
    assert.equal(round2.views[0].verdictKind, "review");
  });

  test("verdictTags keys verdicts by canonical object id, as hit regions name connections", () => {
    const tags = verdictTags(pva.views[1]);
    assert.equal(tags.get("backend.(api -> jobs)[0]").verdict, "as planned");
    assert.equal(tags.get("backend.retry").symbol, "✗");
  });
});

describe("findings", () => {
  test("carry the anchor, the object and the three triage fields, and the comment text as published", () => {
    const [f1] = small.findings;
    assert.deepEqual([f1.id, f1.title, f1.object, f1.anchor.level, f1.anchor.line], ["F1", "Listener drops the change after the last retry", "alarm.listener", "line", 41]);
    assert.deepEqual([f1.real.answer, f1.real.evidence], ["yes", "the early return skips both the retry and any dead-letter handling"]);
    assert.equal(f1.unfixed, "a status change is lost for good after maxRetries failed deliveries");
    assert.deepEqual([f1.fix, f1.fixLines], ["~15 lines", 15]);
    assert.match(f1.body, /^When the last retry fails/);
    assert.doesNotMatch(f1.body, /- real:/, "fields are not part of the published text");
  });

  test("drift findings carry a verdict in place of the triage fields", () => {
    const [f1, , , f4] = pva.findings;
    assert.deepEqual([f1.drift, f1.verdict.verdict, f1.verdict.note, f1.real], [true, "missing", "planned in step 3 and not in this PR", null]);
    assert.equal(f4.drift, false);
  });

  test("findingsByObject counts findings per object for badges", () => {
    assert.deepEqual([...findingsByObject(small)], [["alarm.listener", ["F1"]], ["alarm.moment", ["F2"]], ["notify.handler", ["F3"]]]);
  });

  test("ids are the ones the agent wrote; a finding without one gets its position", () => {
    const ins = parseInspection("# PR #1: x\n\n## Views\n\n## Findings\n\n### F7: Seventh\nText\n\n### Untitled problem\nText\n");
    assert.deepEqual(ins.findings.map((f) => [f.id, f.title]), [["F7", "Seventh"], ["F2", "Untitled problem"]]);
  });

  test("a list in the comment text after the fields stays in the text", () => {
    const ins = parseInspection("# PR #1: x\n\n## Findings\n\n### F1: y\n- real: yes, z\n- fix: 1 line\nTwo cases:\n- fix: this one\n- unfixed: that one\n");
    assert.equal(ins.findings[0].body, "Two cases:\n- fix: this one\n- unfixed: that one");
    assert.equal(ins.findings[0].unfixed, null);
  });
});

describe("published comments", () => {
  test("carry the thread, the verdict, the reply, what the code shows, and the comment as posted", () => {
    const [c1, , , c4] = round2.published;
    assert.deepEqual([c1.id, c1.target, c1.thread, c1.verdict.verdict, c1.verdict.symbol, c1.reply, c1.actual], [
      "C1", "module alarm", "PRRT_kwDOK8n1Ac5mQ1aA", "not fixed", "✗", "Done in a3f9c1", "still in alarm/, only the class was renamed",
    ]);
    assert.equal(c1.quote, "Belongs in element, not alarm. Status moments are a property of the element.");
    assert.equal(c4.verdict.verdict, "fixed differently");
    assert.equal(c4.note, "Written on GitHub directly, not from the tab.", "threads the person started on GitHub are listed too");
  });
});

describe("parseVerdict and parseReal", () => {
  test("accepts the text or the symbol of each verdict", () => {
    assert.equal(parseVerdict("✗", "review").verdict, "not fixed");
    assert.equal(parseVerdict("+", "plan").verdict, "unplanned");
    assert.equal(parseVerdict("Fixed As Stated").verdict, "fixed as stated");
  });

  test("a verdict of the other kind is not accepted for a view of this kind", () => {
    assert.equal(parseVerdict("missing", "review").verdict, null);
    assert.equal(parseVerdict("not fixed", "plan").verdict, null);
  });

  test("words that merely start like a verdict are not one", () => {
    assert.equal(parseVerdict("missingness", "plan").verdict, null);
  });

  test("the four verdicts of both kinds line up slot by slot, so the tab can colour them alike", () => {
    assert.deepEqual(VERDICTS.plan.map((v) => v.symbol).slice(0, 3), VERDICTS.review.map((v) => v.symbol).slice(0, 3));
  });

  test("real starts with yes, no or unsure; anything else has no answer", () => {
    assert.deepEqual(parseReal("Unsure: depends on the bus"), { answer: "unsure", evidence: "depends on the bus", raw: "Unsure: depends on the bus" });
    assert.equal(parseReal("maybe").answer, null);
    assert.equal(parseReal("yesterday it broke").answer, null);
    assert.equal(fixLines("about 3"), 3);
  });

  test("only Plan vs actual and Review vs actual views carry verdicts", () => {
    assert.equal(verdictKindOf({ kind: "plan  vs Actual" }), "plan");
    assert.equal(verdictKindOf({ kind: "Module map" }), null);
  });
});

describe("documentType", () => {
  test("tells an inspection from a plan by its title", () => {
    assert.equal(documentType(fixture("inspect-small/inspect-412.md")), "inspection");
    assert.equal(documentType(fixture("csv-export/plan.md")), "plan");
    assert.equal(documentType(planText()), "plan");
  });

  test("an inspection with a mistyped title is still recognised by its sections, so check can say what is wrong", () => {
    assert.equal(documentType(fixture("inspect-broken/inspect-9.md")), "inspection");
  });

  test("a plan with steps stays a plan even if it has an unknown Findings section", () => {
    assert.equal(documentType("# Plan\n\n## Views\n\n## Findings\n\n## Steps\n1. x\n"), "plan");
  });

  test("S7: a plan titled after its PR (\"PR #45 …\") stays a plan, because its Steps or Decisions make it one", () => {
    assert.equal(documentType(planText({ title: "# PR #45: Export events as CSV" })), "plan", "with Steps and Decisions");
    assert.equal(documentType(planText({ title: "# PR #45: Export events as CSV", steps: null })), "plan", "with Decisions only");
    assert.equal(documentType(planText({ title: "# PR #45: Export events as CSV", decisions: null })), "plan", "with Steps only");
    assert.equal(documentType("# PR #45: Export events as CSV\n\n## Views\n"), "inspection", "without a plan's sections the title still decides");
  });

  test("plans parse exactly as before: anchor-like lines in a plan view stay prose", () => {
    const plan = parsePlan(planText({ views: "## Views\n\n### What changes: Exports run as jobs beside the pipeline\n```d2\napi: API\n```\n- anchor api: file x.kt\n" }));
    assert.equal(plan.views[0].prose, "- anchor api: file x.kt");
  });
});

describe("paths", () => {
  test("an inspection's number, diff and published record live next to it", () => {
    assert.equal(prFromPath("/w/.architect/inspect-412.md"), 412);
    assert.equal(prFromPath("/w/.architect/plan.md"), null);
    assert.equal(inspectionPath(412), ".architect/inspect-412.md");
    assert.equal(storedDiffPath("/w/.architect/inspect-412.md"), "/w/.architect/inspect-412.diff");
    assert.equal(publishedRecordPath("/w/.architect/inspect-412.md"), "/w/.architect/inspect-412.published.md");
  });
});

describe("objects and their files", () => {
  test("an object's anchor comes from the view it is clicked in first", () => {
    assert.equal(objectAnchor(small, "listener", "V2").path, "alarm/listener/StatusListener.kt");
    assert.equal(objectAnchor(large, "moment", "V2").level, "module");
    assert.equal(objectAnchor(small, "nobody"), null);
  });

  test("a module's files include those of the objects inside it, so the popup can offer each as a place to land", () => {
    assert.deepEqual(objectFiles(small, "alarm", smallDiff), [
      "alarm/listener/StatusListener.kt", "alarm/moment/StatusMoment.kt", "alarm/moment/StatusMomentRecorder.kt", "test/alarm/StatusListenerTest.kt",
    ]);
  });

  test("the overview lists files by module, set-aside groups included and marked", () => {
    const groups = filesByObject(large, largeDiff, "V1");
    assert.deepEqual(groups.map((g) => [g.objectId, g.files.length, g.aside]), [["alarm", 23], ["element", 9], ["notify", 9], ["aside", 15]].map(([id, n]) => [id, n, id === "aside"]));
  });

  test("a click on an object without an anchor lands on its first file, never nowhere", () => {
    const p = commentPlacement(large, largeDiff, { objectId: "listener", viewId: "V2" });
    assert.deepEqual([p.path, p.kind, p.guessed], ["alarm/listener/StatusListener.kt", "file", true]);
  });

  test("a finding lands by its own anchor", () => {
    const p = findingPlacement(small, smallDiff, small.findings[2]);
    assert.deepEqual([p.path, p.kind, p.line], ["notify/MomentHandler.kt", "line", 5]);
  });
});

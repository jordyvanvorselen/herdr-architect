import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlan, planKey } from "../mods/architect/core/plan.js";
import { fixture, planText } from "./helpers.mjs";

const sample = parsePlan(fixture("csv-export/plan.md"));

test("the sample plan yields its title and the goal without the 'Goal:' prefix", () => {
  assert.equal(sample.title, "CSV export of installation events");
  assert.match(sample.goal, /^Let an operator download/, "the goal drops its 'Goal:' label so the mod shows only the sentence");
});

test("decisions get ids D1, D2 by order, with the recommended option marked and the paragraph kept as context", () => {
  assert.deepEqual(sample.decisions.map((d) => d.id), ["D1", "D2"]);
  const [d1] = sample.decisions;
  assert.equal(d1.question, "Where should the export run?", "the D1: prefix is an id, not part of the question");
  assert.deepEqual(d1.options.map((o) => [o.text, o.recommended]), [
    ["In a background job that writes the file to object storage", true],
    ["Inline in the API request, streaming rows as they are read", false],
  ]);
  assert.match(d1.context, /^The background job keeps long exports/);
});

test("views get ids V1..V4 by order and split their heading into kind and claim", () => {
  assert.deepEqual(sample.views.map((v) => [v.id, v.kind]), [
    ["V1", "What changes"], ["V2", "How it flows"], ["V3", "What order"], ["V4", "What data"],
  ]);
  assert.equal(sample.views[0].title, "Exports run as jobs beside the event pipeline, not inside it");
  assert.equal(sample.views[0].prose, "The API only accepts the request; a new worker produces the file.");
});

test("a view's d2 source keeps its exact text and remembers the plan line it starts on, so d2 errors can point into plan.md", () => {
  const v2 = sample.views[1];
  const lines = fixture("csv-export/plan.md").split("\n");
  assert.equal(lines[v2.sourceLine - 1], "shape: sequence-diagram");
  assert.ok(v2.source.endsWith("api -> operator: download link\n"));
  assert.equal(v2.d2BlockCount, 1);
});

test("steps keep their written number as id, with depends, touches, pr and indented detail", () => {
  const s2 = sample.steps.find((s) => s.id === 2);
  assert.deepEqual(s2.depends, [1, 3]);
  assert.deepEqual(s2.touches, ["backend.worker", "backend.jobs"]);
  assert.equal(s2.pr, "A");
  assert.equal(s2.detail, "Reads events in pages of 1000 so the event store stays responsive.");
  assert.equal(sample.steps.find((s) => s.id === 3).detail, "", "a step without detail lines has an empty detail");
});

test("risks are the bullet items of the Risks section", () => {
  assert.equal(sample.risks.length, 2);
  assert.match(sample.risks[1].text, /^Operators who relied on the nightly mail/);
});

test("headings inside a code fence are not sections or views, so a d2 comment starting with # cannot break the plan", () => {
  const plan = parsePlan(planText({
    views: "## Views\n\n### What changes: Code fences hide markdown headings\n```d2\n## not a section\n### not a view\na -> b: x {class: new}\n```\n",
  }));
  assert.deepEqual(plan.sections.map((s) => s.canonical), ["Decisions", "Views", "Steps", "Risks"]);
  assert.equal(plan.views.length, 1);
  assert.match(plan.views[0].source, /## not a section/);
});

test("a view without a d2 block, and one with two, are parsed and counted for lint to report", () => {
  const plan = parsePlan(planText({
    views: "## Views\n\n### What changes: Nothing drawn here at all\nJust prose.\n\n### How it flows: Two diagrams crammed into one view\n```d2\na -> b: one\n```\n```d2\nc -> d: two\n```\n",
  }));
  assert.deepEqual(plan.views.map((v) => v.d2BlockCount), [0, 2]);
  assert.equal(plan.views[0].source, "");
  assert.equal(plan.views[1].source, "a -> b: one\n", "the first block is the view's diagram");
});

test("a non-d2 code block in a view stays in the prose instead of becoming the diagram", () => {
  const plan = parsePlan(planText({
    views: "## Views\n\n### What changes: Prose may quote code beside the diagram\n```sql\nselect 1;\n```\n```d2\na -> b: x\n```\n",
  }));
  assert.equal(plan.views[0].d2BlockCount, 1);
  assert.match(plan.views[0].prose, /select 1;/);
});

test("a heading without a colon is all kind and no claim, which lint then warns about", () => {
  const plan = parsePlan(planText({ views: "## Views\n\n### Overview\n```d2\na -> b: x\n```\n" }));
  assert.equal(plan.views[0].kind, "Overview");
  assert.equal(plan.views[0].title, "");
});

test("section names match case-insensitively and unknown sections are kept so lint can name them", () => {
  const plan = parsePlan("# T\n\n## views\n\n### What changes: a b c d\n```d2\na\n```\n\n## Notes\nhi\n\n## STEPS\n1. One\n");
  assert.deepEqual(plan.sections.map((s) => [s.name, s.canonical]), [["views", "Views"], ["Notes", null], ["STEPS", "Steps"]]);
  assert.equal(plan.steps.length, 1);
});

test("depends accepts 'step 2' and comma or semicolon lists, and keeps tokens that are not numbers for lint", () => {
  const plan = parsePlan(planText({ steps: "## Steps\n1. A\n2. B\n3. C\n   - depends: step 1; 2, later\n" }));
  const s3 = plan.steps[2];
  assert.deepEqual(s3.depends, [1, 2]);
  assert.deepEqual(s3.dependsInvalid, ["later"]);
});

test("touches strips backticks so authors may write ids as code", () => {
  const plan = parsePlan(planText({ steps: "## Steps\n1. A\n   - touches: `backend.api`, (a -> b)[0]\n" }));
  assert.deepEqual(plan.steps[0].touches, ["backend.api", "(a -> b)[0]"]);
});

test("CRLF line endings parse the same as LF", () => {
  const lf = parsePlan(fixture("csv-export/plan.md"));
  const crlf = parsePlan(fixture("csv-export/plan.md").replace(/\n/g, "\r\n"));
  assert.deepEqual(crlf, lf);
});

test("an empty file parses to an empty plan instead of throwing, so the mod can show lint for a half-written file", () => {
  const plan = parsePlan("");
  assert.equal(plan.title, null);
  assert.deepEqual([plan.decisions, plan.views, plan.steps, plan.risks, plan.sections], [[], [], [], [], []]);
});

test("the plan key is a short stable hash of the plan path", () => {
  assert.match(planKey("/a/b/.architect/plan.md"), /^[0-9a-f]{8}$/);
  assert.equal(planKey("/a/plan.md"), planKey("/a/plan.md"));
  assert.notEqual(planKey("/a/plan.md"), planKey("/b/plan.md"));
  assert.notEqual(planKey("/a/plan.md", "work"), planKey("/a/plan.md"), "the same path on another machine is another plan");
  assert.equal(planKey("/a/plan.md", null), planKey("/a/plan.md"));
});

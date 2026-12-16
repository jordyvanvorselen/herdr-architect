import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parsePlan } from "../mods/architect/core/plan.js";
import { lintPlan, formatIssues, lintSummary, hasErrors, findCycles, classUsages, forbiddenStyles, nearTextShapeIds } from "../mods/architect/core/lint.js";
import { parseD2Output } from "../mods/architect/core/render.js";
import { planText, hitsOf, fixture } from "./helpers.mjs";

const validHits = hitsOf(
  { id: "api", classes: ["service", "changed"] },
  { id: "worker", classes: ["service", "new"] },
  { id: "(api -> worker)[0]", kind: "connection", classes: ["new"], label: "enqueues export" },
);

function lint(sections = {}, facts = { V1: { diagnostics: [], hits: validHits } }) {
  return lintPlan(parsePlan(planText(sections)), facts);
}

function messagesOf(issues, rule) {
  return issues.filter((i) => i.rule === rule).map((i) => `${i.severity}: ${i.message}`);
}

const oneView = (title, d2) => `## Views\n\n### ${title}\n\`\`\`d2\n${d2}\n\`\`\`\n`;

test("the minimal plan passes every rule, so each failing case below differs from it by one thing", () => {
  assert.deepEqual(lint(), []);
});

describe("structure", () => {
  test("a missing title is an error that says how to start the file", () => {
    assert.deepEqual(messagesOf(lint({ title: null }), "title"), ['error: The plan has no title. Start the file with "# <plan title>".']);
  });

  test("a missing goal only warns: the plan still reads without it", () => {
    assert.deepEqual(messagesOf(lint({ goal: null }), "goal"), ['warn: The plan has no goal. Add "> Goal: <one sentence>" under the title.']);
  });

  test("Decisions and Risks are optional", () => {
    assert.deepEqual(lint({ decisions: null, risks: null }), []);
  });

  test("a missing Views section is an error naming where it goes", () => {
    const issues = lint({ views: null }, {});
    assert.deepEqual(messagesOf(issues, "missing-section"), ['error: The plan has no "## Views" section. Add it after Decisions.']);
  });

  test("a missing Steps section is an error naming where it goes", () => {
    assert.deepEqual(messagesOf(lint({ steps: null }), "missing-section"), ['error: The plan has no "## Steps" section. Add it after Views.']);
  });

  test("an empty Views or Steps section is an error, because the mod has nothing to show", () => {
    const issues = lint({ views: "## Views\n", steps: "## Steps\nNothing yet.\n" }, {});
    assert.deepEqual(messagesOf(issues, "missing-section"), [
      'error: "## Views" has no views. Add at least one "### What changes: <claim>" view with a d2 block.',
      'error: "## Steps" has no steps. Add numbered steps such as "1. <step title>".',
    ]);
  });

  test("sections out of the fixed order are an error", () => {
    const text = planText().replace(/## Risks[\s\S]*$/, "") ;
    const reordered = text.replace(/(## Views[\s\S]*?)(## Steps[\s\S]*)$/, "$2\n$1");
    const issues = lintPlan(parsePlan(reordered), { V1: { hits: validHits } });
    assert.deepEqual(messagesOf(issues, "section-order"), ['error: "## Views" comes after "## Steps". Keep the sections in the order Decisions, Views, Steps, Risks.']);
  });

  test("a section written twice is an error asking to merge them", () => {
    const issues = lint({ risks: "## Risks\n- one\n\n## Risks\n- two\n" });
    assert.deepEqual(messagesOf(issues, "section-order"), ['error: "## Risks" appears twice. Merge them into one section.']);
  });

  test("an unknown section only warns and names the real sections", () => {
    const issues = lint({ risks: "## Risks\n- one\n\n## Notes\nmisc\n" });
    assert.deepEqual(messagesOf(issues, "unknown-section"), ['warn: "## Notes" is not a plan section. Move its content into a view, a step or Risks; the sections are Decisions, Views, Steps, Risks.']);
  });
});

describe("decisions", () => {
  test("two to four options pass", () => {
    const four = "## Decisions\n\n### D1: Which store fits best?\n- (recommended) A\n- B\n- C\n- D\n";
    assert.deepEqual(messagesOf(lint({ decisions: four }), "decision-options"), []);
  });

  test("one option is not a decision", () => {
    const issues = lint({ decisions: "## Decisions\n\n### D1: Which store fits best?\n- (recommended) A\n" });
    assert.deepEqual(messagesOf(issues, "decision-options"), ['error: D1 "Which store fits best?" has 1 option; a decision needs 2 to 4. Add the alternatives the person can choose from, or drop the decision.']);
  });

  test("five options are too many to weigh", () => {
    const issues = lint({ decisions: "## Decisions\n\n### D1: Which store fits best?\n- A\n- B\n- C\n- D\n- E\n" });
    assert.deepEqual(messagesOf(issues, "decision-options"), ['error: D1 "Which store fits best?" has 5 options; a decision needs 2 to 4. Keep the 4 strongest options.']);
  });

  test("no recommended option passes: the agent may have no preference", () => {
    assert.deepEqual(messagesOf(lint({ decisions: "## Decisions\n\n### D1: Which store?\n- A\n- B\n" }), "decision-recommended"), []);
  });

  test("two recommended options are an error", () => {
    const issues = lint({ decisions: "## Decisions\n\n### D1: Which store fits best?\n- (recommended) A\n- (recommended) B\n" });
    assert.deepEqual(messagesOf(issues, "decision-recommended"), ['error: D1 "Which store fits best?" marks 2 options as recommended. Mark at most one with "(recommended)".']);
  });
});

describe("views", () => {
  test("a view without a d2 block is an error", () => {
    const issues = lint({ views: "## Views\n\n### What changes: Exports run as jobs beside the pipeline\nOnly prose.\n" }, {});
    assert.deepEqual(messagesOf(issues, "d2-block"), ['error: V1 "Exports run as jobs beside the pipeline" has no d2 block. Add exactly one ```d2 block with the diagram.']);
  });

  test("a view with two d2 blocks is an error: one diagram per view keeps hit regions and diffs unambiguous", () => {
    const views = "## Views\n\n### What changes: Exports run as jobs beside the pipeline\n```d2\na -> b: x {class: new}\n```\n```d2\nc\n```\n";
    assert.deepEqual(messagesOf(lint({ views }, {}), "d2-block"), ['error: V1 "Exports run as jobs beside the pipeline" has 2 d2 blocks. Keep one diagram per view and move the others into views of their own.']);
  });

  test("a title of four words passes the claim rule", () => {
    assert.deepEqual(messagesOf(lint({ views: oneView("What changes: Exports become background jobs", "a: A {class: new}") }, {}), "view-title"), []);
  });

  test("a heading without a claim warns with an example", () => {
    assert.deepEqual(messagesOf(lint({ views: oneView("What changes", "a: A {class: new}") }, {}), "view-title"), [
      'warn: V1 "What changes" has no claim in its title. Write "### <Kind>: <claim>", for example "How it flows: Exports never block the event pipeline".',
    ]);
  });

  test("a title that repeats the kind warns", () => {
    assert.deepEqual(messagesOf(lint({ views: oneView("What changes: What changes", "a: A {class: new}") }, {}), "view-title"), [
      'warn: V1 "What changes" repeats its kind as the title. State the claim the diagram makes, such as "Exports run beside the event pipeline".',
    ]);
  });

  test("a title of fewer than four words warns that it is not a claim", () => {
    assert.deepEqual(messagesOf(lint({ views: oneView("What changes: The export flow", "a: A {class: new}") }, {}), "view-title"), [
      'warn: V1 "The export flow" has 3 words in its title; a claim needs at least four. State what the diagram shows as a sentence.',
    ]);
  });

  test("the first view not being a What changes view warns", () => {
    const issues = lint({ views: oneView("How it flows: Jobs leave the request thread early", "a: A {class: new}") }, {});
    assert.deepEqual(messagesOf(issues, "first-view"), ['warn: The first view V1 is "How it flows", not "What changes". Put a "What changes" view first, so the reviewer sees the change before the details.']);
  });

  test("a plan where nothing carries a status class warns that it shows no change", () => {
    const issues = lint({ views: oneView("What changes: Exports run as jobs beside the pipeline", "a: A {class: service}") }, {});
    assert.deepEqual(messagesOf(issues, "no-change"), ['warn: No object in any view carries new, changed or removed, so the plan shows nothing changing. Apply status classes in the "What changes" view.']);
  });
});

describe("d2 source rules", () => {
  const view = (d2) => oneView("What changes: Exports run as jobs beside the pipeline", d2);

  test("every vocabulary class passes", () => {
    const d2 = "a: {class: [service; new]}\nb: {class: [store; changed]}\nc: {class: [queue; removed]}\nd: {class: person}\ne: {class: external}";
    assert.deepEqual(messagesOf(lint({ views: view(d2) }, {}), "unknown-class"), []);
  });

  test("an unknown class in the source is an error that lists the vocabulary and the line", () => {
    const views = view("a: A {class: new}\nb: B {class: [service; database]}");
    const issues = lint({ views }, {});
    assert.deepEqual(messagesOf(issues, "unknown-class"), ['error: V1 "Exports run as jobs beside the pipeline" uses the unknown class "database" (line 2 of its d2 block). Use one of service, store, queue, person, external, new, changed, removed.']);
    const planLine = planText({ views }).split("\n").indexOf("b: B {class: [service; database]}") + 1;
    assert.equal(issues.find((i) => i.rule === "unknown-class").line, planLine, "the issue line points into plan.md, not into the d2 block");
  });

  test("an unknown class only visible in the rendered SVG (for example applied by a glob) is an error too", () => {
    const facts = { V1: { hits: hitsOf({ id: "a", classes: ["new"] }, { id: "b", classes: ["fancy"] }) } };
    const issues = lint({ views: view("a: A {class: new}\nb: B") }, facts);
    assert.deepEqual(messagesOf(issues, "unknown-class"), ['error: V1 "Exports run as jobs beside the pipeline" uses the unknown class "fancy". Use one of service, store, queue, person, external, new, changed, removed.']);
  });

  test("style keys that are not colours or fonts pass, and an sql column named fill is not a style", () => {
    const d2 = "a: A {class: new; style.stroke-dash: 4; style: {border-radius: 2; multiple: true}}\nt: {\n  shape: sql-table\n  fill: int\n}";
    assert.deepEqual(messagesOf(lint({ views: view(d2) }, {}), "inline-style"), []);
  });

  test("inline colour and font styling is an error, dotted or inside a style map, on one line or several", () => {
    const d2 = "a: A {class: new; style.fill: red}\nb: B {style: {font-color: blue; stroke-width: 2}}\nc: C {\n  style: {\n    font-size: 30\n  }\n}";
    assert.deepEqual(messagesOf(lint({ views: view(d2) }, {}), "inline-style"), [
      'error: V1 "Exports run as jobs beside the pipeline" sets style.fill (line 1 of its d2 block). Remove it and apply a class instead; colours and fonts come from the theme.',
      'error: V1 "Exports run as jobs beside the pipeline" sets style.font-color (line 2 of its d2 block). Remove it and apply a class instead; colours and fonts come from the theme.',
      'error: V1 "Exports run as jobs beside the pipeline" sets style.font-size (line 5 of its d2 block). Remove it and apply a class instead; colours and fonts come from the theme.',
    ]);
  });

  test("theme overrides inside a view are inline colour too", () => {
    const d2 = "vars: {\n  d2-config: {\n    theme-overrides: {B1: \"#000\"}\n  }\n}\na: A {class: new}";
    assert.deepEqual(messagesOf(lint({ views: view(d2) }, {}), "inline-style"), [
      'error: V1 "Exports run as jobs beside the pipeline" sets theme-overrides (line 3 of its d2 block). Remove it and apply a class instead; colours and fonts come from the theme.',
    ]);
  });

  test("a layout engine choice in vars passes", () => {
    const d2 = "vars: {\n  d2-config: {layout-engine: elk}\n}\na: A {class: new}";
    assert.deepEqual(lint({ views: view(d2) }, {}).filter((i) => i.severity === "error"), []);
  });

  test("a d2-legend is an error because it ignores the theme (SPIKE.md G)", () => {
    const d2 = "vars: {\n  d2-legend: {\n    a: A\n  }\n}\na: A {class: new}";
    assert.deepEqual(messagesOf(lint({ views: view(d2) }, {}), "legend"), ['error: V1 "Exports run as jobs beside the pipeline" defines a d2-legend (line 2 of its d2 block). Remove it; the Plan tab draws its own legend and d2\'s ignores the theme.']);
  });

  test("a local icon passes and a remote one is an error", () => {
    assert.deepEqual(messagesOf(lint({ views: view("a: A {class: new; icon: ./icons/a.svg}") }, {}), "remote-icon"), []);
    assert.deepEqual(messagesOf(lint({ views: view("a: A {class: new; icon: https://icons.example/a.svg}") }, {}), "remote-icon"), [
      'error: V1 "Exports run as jobs beside the pipeline" loads a remote icon https://icons.example/a.svg (line 1 of its d2 block). Use a local file or no icon; remote icons need the network at render time.',
    ]);
  });
});

describe("facts from d2", () => {
  test("a compile error names the view and the line inside its d2 block", () => {
    const plan = parsePlan(fixture("csv-export/plan.md"));
    const diagnostics = parseD2Output(fixture("d2-stderr/compile-error.txt"), { sourceStartLine: 83, planLine: plan.views[0].sourceLine });
    const issues = lintPlan(plan, { V1: { diagnostics } });
    assert.deepEqual(messagesOf(issues, "d2-compile"), ['error: V1 "Exports run as jobs beside the event pipeline, not inside it" does not compile: unknown shape "hexagonnn" (line 3 of its d2 block). Fix the d2 source.']);
    assert.equal(issues.find((i) => i.rule === "d2-compile").line, plan.views[0].sourceLine + 2);
  });

  test("a d2 warning such as a deprecation is passed on as a warning", () => {
    const plan = parsePlan(fixture("csv-export/plan.md"));
    const diagnostics = parseD2Output(fixture("d2-stderr/deprecation-warning.txt"), { sourceStartLine: 83 });
    const issues = lintPlan(plan, { V4: { diagnostics } });
    assert.deepEqual(messagesOf(issues, "d2-warning"), ['warn: V4 "One export row tracks each request from queued to downloadable": d2 warns: shape "sql_table" is deprecated and will be removed in D2 1.0. Use "sql-table" instead. (line 1 of its d2 block). Change the source so d2 stops warning.']);
  });

  const shapes = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, classes: ["new"] }));
  const budgetIssues = (regions) => messagesOf(lint({}, { V1: { hits: hitsOf(...regions) } }), "budget");

  test("nine leaf shapes are within budget, and a container does not count as a shape", () => {
    assert.deepEqual(budgetIssues([{ id: "group" }, ...shapes(9).map((s) => ({ ...s, id: "group." + s.id }))]), []);
  });

  test("ten leaf shapes warn", () => {
    assert.deepEqual(budgetIssues(shapes(10)), ['warn: V1 "Exports run as jobs beside the pipeline" has 10 shapes; the budget is 9. Split it into an overview and a detail view.']);
  });

  test("thirteen leaf shapes are an error", () => {
    assert.deepEqual(budgetIssues(shapes(13)), ['error: V1 "Exports run as jobs beside the pipeline" has 13 shapes; the limit is 12. Split it into an overview and a detail view.']);
  });

  const sequence = (actors, messages) => [
    ...Array.from({ length: actors }, (_, i) => ({ id: `a${i}` })),
    ...Array.from({ length: actors }, (_, i) => ({ id: `(a${i} -- )[0]`, kind: "lifeline", label: null })),
    ...Array.from({ length: messages }, (_, i) => ({ id: `(a0 -> a1)[${i}]`, kind: "connection", label: "m" + i })),
  ];

  test("in a sequence diagram actors count and messages do not, up to ten messages", () => {
    assert.deepEqual(budgetIssues(sequence(4, 10)), []);
  });

  test("a sequence diagram with eleven messages warns", () => {
    assert.deepEqual(budgetIssues(sequence(4, 11)), ['warn: V1 "Exports run as jobs beside the pipeline" has 11 messages; the budget is 10. Split the flow into two sequence views.']);
  });

  test("a sequence diagram with too many actors warns, then errors", () => {
    assert.deepEqual(budgetIssues(sequence(10, 2)), ['warn: V1 "Exports run as jobs beside the pipeline" has 10 actors; the budget is 9. Split it into two sequence views.']);
    assert.deepEqual(budgetIssues(sequence(13, 2)), ['error: V1 "Exports run as jobs beside the pipeline" has 13 actors; the limit is 12. Split it into two sequence views.']);
  });

  test("an unlabelled connection is an error naming its ends; lifelines need no label", () => {
    const hits = hitsOf({ id: "api", classes: ["new"] }, { id: "backend.(api -> db)[0]", kind: "connection", label: null }, { id: "(api -- )[0]", kind: "lifeline", label: null });
    assert.deepEqual(messagesOf(lint({}, { V1: { hits } }), "connection-label"), ['error: V1 "Exports run as jobs beside the pipeline" has an unlabelled connection backend.api -> backend.db. Label every connection with what flows or why.']);
  });

  test("rules that need d2 facts are skipped when the caller passes none", () => {
    const issues = lint({ steps: "## Steps\n1. A\n   - touches: nowhere\n" }, {});
    assert.deepEqual(issues.filter((i) => ["budget", "connection-label", "step-touches"].includes(i.rule)), []);
  });
});

describe("steps", () => {
  test("a step numbered twice is an error", () => {
    assert.deepEqual(messagesOf(lint({ steps: "## Steps\n1. A\n1. B\n" }), "step-number"), ["error: Step 1 is numbered twice. Number the steps 1, 2, 3 in order."]);
  });

  test("depends on a step that does not exist is an error", () => {
    assert.deepEqual(messagesOf(lint({ steps: "## Steps\n1. A\n   - depends: 7\n" }), "step-depends"), ["error: Step 1 depends on step 7, which does not exist. Refer to an existing step number."]);
  });

  test("depends with something that is not a number is an error", () => {
    assert.deepEqual(messagesOf(lint({ steps: "## Steps\n1. A\n2. B\n   - depends: soon\n" }), "step-depends"), ['error: Step 2 has "depends: soon", which is not a step number. List step numbers separated by commas.']);
  });

  test("a dependency cycle is an error that spells out the cycle once", () => {
    const steps = "## Steps\n1. A\n   - depends: 3\n2. B\n   - depends: 1\n3. C\n   - depends: 2\n";
    assert.deepEqual(messagesOf(lint({ steps }), "step-cycle"), ["error: Steps 1 -> 3 -> 2 -> 1 depend on each other in a cycle. Remove one of these dependencies."]);
  });

  test("a step that depends on itself is a cycle of one", () => {
    assert.deepEqual(findCycles([{ id: 1, depends: [1] }]), [[1]]);
  });

  test("a diamond of dependencies is not a cycle", () => {
    assert.deepEqual(findCycles([{ id: 1, depends: [] }, { id: 2, depends: [1] }, { id: 3, depends: [1] }, { id: 4, depends: [2, 3] }]), []);
  });

  test("touches may name a shape or a connection of any view", () => {
    const steps = "## Steps\n1. A\n   - touches: api, (api -> worker)[0]\n";
    assert.deepEqual(messagesOf(lint({ steps }), "step-touches"), []);
  });

  test("touching an object no view has is an error with an example id", () => {
    assert.deepEqual(messagesOf(lint({ steps: "## Steps\n1. A\n   - touches: wrker\n" }), "step-touches"), ['error: Step 1 touches "wrker", which is not an object in any view. Use the d2 id of a shape, such as api.']);
  });
});

describe("helpers", () => {
  test("classUsages reads single classes and class lists with their lines", () => {
    assert.deepEqual(classUsages("a: {class: new}\nb: {class: [service; changed]}\nclasses: {x: {}}"), [
      { name: "new", line: 1 }, { name: "service", line: 2 }, { name: "changed", line: 2 },
    ]);
  });

  test("forbiddenStyles ignores keys after a style map closes", () => {
    assert.deepEqual(forbiddenStyles("a: {style: {opacity: 1}; fill: x}"), []);
  });

  test("issues format as file:line: severity: message, sorted by line, with a summary", () => {
    const issues = [
      { severity: "warn", rule: "x", where: "plan", line: 9, message: "Later." },
      { severity: "error", rule: "y", where: "V1", line: 3, message: "Earlier." },
      { severity: "error", rule: "z", where: "plan", line: null, message: "Plan-wide." },
    ];
    assert.deepEqual(formatIssues(issues, ".architect/plan.md"), [
      ".architect/plan.md: error: Plan-wide.",
      ".architect/plan.md:3: error: Earlier.",
      ".architect/plan.md:9: warning: Later.",
    ]);
    assert.equal(lintSummary(issues), "2 errors, 1 warning.");
    assert.equal(lintSummary([]), "No problems.");
    assert.equal(hasErrors(issues), true);
    assert.equal(hasErrors([issues[0]]), false, "warnings alone do not fail check");
  });
});

describe("ids an agent writes after a review", () => {
  const gatewayHits = hitsOf(
    { id: "gateway" },
    { id: "gateway.limiter", classes: ["service", "new"] },
    { id: "gateway.router", classes: ["service"] },
    { id: "gateway.(limiter -> router)[0]", kind: "connection", classes: ["new"], label: "passes" },
  );
  const gatewayFacts = { V1: { diagnostics: [], hits: gatewayHits } };
  const touching = (t) => messagesOf(lint({ steps: `## Steps\n1. A\n   - touches: ${t}\n` }, gatewayFacts), "step-touches");

  test("touches accepts a connection inside a container in the form d2 records it, filed under the shared container", () => {
    assert.deepEqual(touching("gateway.(limiter -> router)[0]"), []);
  });

  test("touches also accepts that connection written from the root or without its index, because both name the same arrow", () => {
    assert.deepEqual(touching("(gateway.limiter -> gateway.router)[0]"), []);
    assert.deepEqual(touching("gateway.limiter -> gateway.router"), []);
  });

  test("an arrow that is not in the diagram is still an error", () => {
    assert.equal(touching("gateway.router -> gateway.limiter").length, 1);
  });

  test("decision ids may skip numbers, because an answered decision is removed without renumbering the rest", () => {
    const decisions = "## Decisions\n\n### D1: Where should the export run?\n- (recommended) A\n- B\n\n### D3: How long do we keep files?\n- 7 days\n- 30 days\n";
    const plan = parsePlan(planText({ decisions }));
    assert.deepEqual(plan.decisions.map((d) => d.id), ["D1", "D3"], "the ids are the ones the agent wrote, so the review names them the same way");
    assert.deepEqual(lintPlan(plan, { V1: { diagnostics: [], hits: validHits } }), []);
  });

  test("two decisions with the same id are an error, since the review could not tell them apart", () => {
    const decisions = "## Decisions\n\n### D2: One?\n- A\n- B\n\n### D2: Two?\n- A\n- B\n";
    assert.deepEqual(messagesOf(lint({ decisions }), "decision-id"), ["error: Two decisions are called D2. Give each decision its own number; an answered decision keeps its number free, so take the next unused one."]);
  });
});

describe("annotations do not count against the shape budget", () => {
  const nine = Array.from({ length: 9 }, (_, i) => `n${i}: Node ${i} {class: service}`).join("\n");
  const source = `title: |md # Exports leave the request path| {near: top-center}
note: Shown only to admins {shape: text; near: bottom-right}
${nine}`;
  const regions = [{ id: "title" }, { id: "note" }, ...Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, classes: ["service", "new"] }))];

  test("a near-positioned title and note next to nine shapes stay within the budget of nine", () => {
    const views = oneView("What changes: Exports run as jobs beside the pipeline", source);
    const issues = lintPlan(parsePlan(planText({ views, steps: "## Steps\n1. A\n" })), { V1: { diagnostics: [], hits: hitsOf(...regions) } });
    assert.deepEqual(messagesOf(issues, "budget"), []);
  });

  test("nearTextShapeIds finds root text and Markdown shapes with a constant near, in block or dotted form", () => {
    const src = `${source}
legend.shape: text
legend.near: bottom-left
box: A real shape {near: top-left}
group: {
  inner: |md nested | {near: top-center}
  label.near: top-left
}`;
    assert.deepEqual(nearTextShapeIds(src).sort(), ["legend", "note", "title"]);
  });
});

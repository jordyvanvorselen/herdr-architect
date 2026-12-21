import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseInspection } from "../mods/architect/core/inspection.js";
import { lintInspection } from "../mods/architect/core/inspection-lint.js";
import { parseDiff } from "../mods/architect/core/diffmap.js";
import { hitsOf } from "./helpers.mjs";

const DIFF = parseDiff(`diff --git a/src/Api.kt b/src/Api.kt
index 1111111..2222222 100644
--- a/src/Api.kt
+++ b/src/Api.kt
@@ -10,3 +10,4 @@ class Api(
     fun handle() {
-        old()
+        enqueue()
+        log()
     }
diff --git a/src/Worker.kt b/src/Worker.kt
new file mode 100644
--- /dev/null
+++ b/src/Worker.kt
@@ -0,0 +1,3 @@
+class Worker {
+    fun run() = Unit
+}
`);

const VIEW = `### Module map: The worker takes jobs off the API
\`\`\`d2
api: Api {class: [service; changed]}
worker: Worker {class: [service; new]}
api -> worker: enqueues jobs {class: new}
\`\`\`
- anchor api: symbol src/Api.kt#handle
- anchor worker: file src/Worker.kt
`;

const FINDING = `### F1: The log line runs twice
- anchor: line src/Api.kt:12
- object: api
- real: yes, log() is also called by the caller
- unfixed: every request logs twice
- fix: ~1 line
Drop this log(): the caller already logs.
`;

function inspection({
  title = "# PR #7: Move work to a worker",
  header = "> Base: main · Head: feature/worker · 2 files · round 1",
  views = "## Views\n\n" + VIEW,
  findings = "## Findings\n\n" + FINDING,
  published = null,
} = {}) {
  return [title, header, views, findings, published].filter((s) => s !== null).join("\n\n") + "\n";
}

const validHits = hitsOf(
  { id: "api", classes: ["service", "changed"] },
  { id: "worker", classes: ["service", "new"] },
  { id: "(api -> worker)[0]", kind: "connection", classes: ["new"], label: "enqueues jobs" },
);

function lint(sections = {}, { facts = { V1: { diagnostics: [], hits: validHits } }, diff = DIFF, ...opts } = {}) {
  return lintInspection(parseInspection(inspection(sections)), facts, { diff, ...opts });
}

function messagesOf(issues, rule) {
  return issues.filter((i) => i.rule === rule).map((i) => `${i.severity}: ${i.message}`);
}

test("the minimal inspection passes every rule, so each failing case below differs from it by one thing", () => {
  assert.deepEqual(lint(), []);
});

describe("structure", () => {
  test("a title that does not name the PR is an error that shows the form", () => {
    assert.deepEqual(messagesOf(lint({ title: "# Move work to a worker" }), "title"), ['error: The title "Move work to a worker" does not name the pull request. Write it as "# PR #412: <PR title>".']);
  });

  test("a title naming another PR than the file name warns", () => {
    assert.deepEqual(messagesOf(lint({}, { expectedPr: 8 }), "title"), ["warn: The title names PR #7, but the file is inspect-8.md. Make them match: the tab and round 2 find an inspection by its number."]);
  });

  test("a missing or partial header line warns with the full form", () => {
    assert.deepEqual(messagesOf(lint({ header: null }), "header"), ['warn: The inspection has no header line. Add "> Base: <branch> · Head: <branch> · <n> files · round <n>" under the title.']);
    assert.deepEqual(messagesOf(lint({ header: "> Base: main · round 1" }), "header"), ['warn: The header line lacks Head: <branch>, <n> files. Write it as "> Base: <branch> · Head: <branch> · <n> files · round <n>".']);
  });

  test("Views is required; Findings is optional because a PR can be clean", () => {
    assert.deepEqual(messagesOf(lint({ views: null }, { facts: {} }), "missing-section"), ['error: The inspection has no "## Views" section. Add it after the header, with a "### Module map: <claim>" view first.']);
    assert.deepEqual(lint({ findings: null }), []);
  });

  test("sections keep the order Views, Findings, Published", () => {
    const issues = lint({ views: null, findings: "## Findings\n\n" + FINDING + "\n## Views\n\n" + VIEW });
    assert.deepEqual(messagesOf(issues, "section-order"), ['error: "## Views" comes after "## Findings". Keep the sections in the order Views, Findings, Published.']);
  });

  test("an unknown section warns and names the sections", () => {
    assert.deepEqual(messagesOf(lint({ published: "## Notes\nsomething" }), "unknown-section"), ['warn: "## Notes" is not an inspection section. Move its content into a view or a finding; the sections are Views, Findings, Published.']);
  });

  test("Published in round 1, or round 2 without Published, warns", () => {
    const published = "## Published\n\n### C1: file src/Api.kt\n- thread: T1\n- verdict: fixed as stated\n> Quote\n";
    assert.equal(messagesOf(lint({ published }), "round").length, 1);
    assert.deepEqual(messagesOf(lint({ header: "> Base: main · Head: f · 2 files · round 2" }), "round"), ['warn: The header says round 2, but there is no "## Published" section. List the comments published so far under "## Published", each with its verdict.']);
  });
});

describe("shared view rules", () => {
  test("views follow the plan rules: a claim in the title, known classes, labelled arrows", () => {
    const view = "## Views\n\n### Module map\n```d2\napi: Api {class: database}\n```\n- anchor api: file src/Api.kt\n";
    const issues = lint({ views: view, findings: null }, { facts: {} });
    assert.equal(messagesOf(issues, "view-title").length, 1);
    assert.equal(messagesOf(issues, "unknown-class").length, 1);
  });
});

describe("anchors", () => {
  const withAnchor = (line) => ({ views: "## Views\n\n" + VIEW.replace("- anchor worker: file src/Worker.kt", line) });

  test("an unknown level is an error that lists the four", () => {
    assert.deepEqual(messagesOf(lint(withAnchor("- anchor worker: function src/Worker.kt")), "anchor"), ['error: V1 "The worker takes jobs off the API" object worker has the anchor level "function". Use one of module, file, symbol, line.']);
  });

  test("a line anchor without a line, and a symbol anchor without a symbol, say how to write them", () => {
    assert.match(messagesOf(lint(withAnchor("- anchor worker: line src/Worker.kt")), "anchor")[0], /names no line\. Write "line src\/Worker\.kt:<line>"/);
    assert.match(messagesOf(lint(withAnchor("- anchor worker: symbol src/Worker.kt")), "anchor")[0], /names none\. Write "symbol src\/Worker\.kt#<class or method>"/);
  });

  test("a path the PR does not change is an error", () => {
    assert.deepEqual(messagesOf(lint(withAnchor("- anchor worker: file src/Other.kt")), "anchor-path"), ['error: V1 "The worker takes jobs off the API" object worker is anchored to src/Other.kt, which this PR does not change. Anchor it to one of the PR\'s 2 changed files, as listed in the stored diff.']);
  });

  test("a module anchor may name a folder of the PR; other levels need a file", () => {
    assert.deepEqual(lint(withAnchor("- anchor worker: module src")), []);
    assert.equal(messagesOf(lint(withAnchor("- anchor worker: file src")), "anchor-path").length, 1);
  });

  test("a line outside the diff is an error that names the lines the diff shows", () => {
    assert.deepEqual(messagesOf(lint({ findings: "## Findings\n\n" + FINDING.replace("src/Api.kt:12", "src/Api.kt:30") }), "anchor-line"), ['error: F1 "The log line runs twice" is anchored to line 30 of src/Api.kt, which is not in the diff, so GitHub would only take it as a file-level comment. Use a line the diff shows (10-13) or anchor the file.']);
  });

  test("a line before the change is checked against the old side", () => {
    assert.deepEqual(lint({ findings: "## Findings\n\n" + FINDING.replace("src/Api.kt:12", "src/Api.kt:L11") }), []);
    assert.equal(messagesOf(lint({ findings: "## Findings\n\n" + FINDING.replace("src/Api.kt:12", "src/Api.kt:L13") }), "anchor-line").length, 1);
  });

  test("a symbol the diff never mentions only warns: it still lands file-level, naming the symbol", () => {
    assert.deepEqual(messagesOf(lint(withAnchor("- anchor worker: symbol src/Worker.kt#stop")), "anchor-symbol"), ['warn: V1 "The worker takes jobs off the API" object worker is anchored to stop, which the diff of src/Worker.kt never mentions, so it lands as a file-level comment naming stop. Check the spelling, or add its declaration line: "symbol src/Worker.kt#stop:<line>".']);
  });

  test("an anchor on an object the view does not have is an error", () => {
    assert.match(messagesOf(lint(withAnchor("- anchor wrker: file src/Worker.kt")), "anchor-object")[0], /anchors "wrker", which is not an object of this view\. Use the d2 id of one of its shapes, such as api\./);
  });

  test("two anchors for one object are an error that points to files for the rest", () => {
    assert.match(messagesOf(lint(withAnchor("- anchor api: file src/Worker.kt")), "anchor-object")[0], /anchors api twice \(also on line \d+\)\. Keep one anchor per object; list its other files with "- files api: <paths>"\./);
  });

  test("without hits the object rules are skipped, as for plans when d2 did not run", () => {
    assert.deepEqual(lint(withAnchor("- anchor wrker: file src/Worker.kt"), { facts: {} }), []);
  });
});

describe("changed files", () => {
  test("a changed file in no anchor and no set-aside group warns once, listing the files", () => {
    const issues = lint({ views: "## Views\n\n" + VIEW.replace("- anchor worker: file src/Worker.kt\n", "") });
    assert.deepEqual(messagesOf(issues, "coverage"), ['warn: 1 changed file of PR #7 appears in no anchor and no set-aside group: src/Worker.kt. Give it to an object with "- files <d2 id>: <path or glob>" under a view, or set it aside with "- aside <d2 id>: <glob>".']);
  });

  test("files and aside groups cover files, and a group that matches nothing warns", () => {
    const view = VIEW.replace("- anchor worker: file src/Worker.kt", "- aside worker: src/Worker.kt, gen/**");
    assert.deepEqual(messagesOf(lint({ views: "## Views\n\n" + view }), "files-match"), ['warn: V1 "The worker takes jobs off the API" lists gen/** for worker, which matches none of the PR\'s changed files. Fix the path or drop it.']);
    assert.deepEqual(messagesOf(lint({ views: "## Views\n\n" + view }), "coverage"), []);
  });

  test("a header file count that disagrees with the stored diff warns", () => {
    assert.deepEqual(messagesOf(lint({ header: "> Base: main · Head: f · 3 files · round 1" }), "header"), ["warn: The header says 3 files, but the stored diff changes 2. Correct the count, or store the PR's current diff again."]);
  });

  test("without a stored diff the check says how to store it, and skips the rules that need it", () => {
    const issues = lint({}, { diff: null, diffPath: ".architect/inspect-7.diff" });
    assert.deepEqual(issues.map((i) => `${i.severity}: ${i.message}`), ['warn: There is no stored diff at .architect/inspect-7.diff, so anchors and changed files were not checked. Store it with "gh pr diff 7 > .architect/inspect-7.diff".']);
  });

  test("an empty stored diff warns instead of reporting every anchor", () => {
    assert.deepEqual(lint({}, { diff: parseDiff("") }).map((i) => i.rule), ["diff"]);
  });
});

describe("findings", () => {
  const withFinding = (text) => ({ findings: "## Findings\n\n" + text });

  test("a finding without real, unfixed or fix is an error that shows the triage", () => {
    const text = FINDING.replace(/- unfixed:.*\n- fix:.*\n/, "");
    assert.deepEqual(messagesOf(lint(withFinding(text)), "finding-fields"), ['error: F1 "The log line runs twice" lacks "unfixed", "fix". Triage every finding: "- real: yes|no|unsure, <evidence>", "- unfixed: <what happens if it stays>", "- fix: ~<n> lines".']);
  });

  test("real must start with yes, no or unsure", () => {
    assert.deepEqual(messagesOf(lint(withFinding(FINDING.replace("real: yes,", "real: probably,"))), "finding-real"), ['error: F1 "The log line runs twice" has "real: probably, log() is also called by the caller". Start it with yes, no, unsure, then one line of evidence.']);
  });

  test("a finding about an object no view has is an error", () => {
    assert.match(messagesOf(lint(withFinding(FINDING.replace("object: api", "object: queue"))), "finding-object")[0], /is about "queue", which is not an object in any view/);
  });

  test("a finding with nowhere to land is an error; one that relies on an unanchored object warns", () => {
    const bare = FINDING.replace(/- anchor:.*\n/, "").replace(/- object:.*\n/, "");
    assert.equal(messagesOf(lint(withFinding(bare)), "finding-anchor")[0].startsWith("error:"), true);
    const view = VIEW.replace("- anchor api: symbol src/Api.kt#handle\n", "- files worker: src/**\n");
    assert.equal(messagesOf(lint({ views: "## Views\n\n" + view, findings: "## Findings\n\n" + FINDING.replace(/- anchor:.*\n/, "") }), "finding-anchor")[0].startsWith("warn:"), true);
    assert.deepEqual(messagesOf(lint(withFinding(FINDING.replace(/- anchor:.*\n/, ""))), "finding-anchor"), [], "the object's anchor is enough");
  });

  test("a finding without comment text is an error: there would be nothing to publish", () => {
    assert.equal(messagesOf(lint(withFinding(FINDING.replace("Drop this log(): the caller already logs.\n", ""))), "finding-body").length, 1);
  });

  test("two findings with one id are an error", () => {
    assert.equal(messagesOf(lint(withFinding(FINDING + "\n" + FINDING)), "finding-id").length, 1);
  });

  test("a drift finding needs a Plan vs actual verdict instead of the triage fields", () => {
    const drift = "### F1: Retries are missing\n- anchor: file src/Worker.kt\n- verdict: missing, planned in step 3\nNo retries yet.\n";
    assert.deepEqual(lint(withFinding(drift)), []);
    assert.deepEqual(messagesOf(lint(withFinding(drift.replace("missing, planned", "absent, planned"))), "finding-verdict"), ['error: F1 "Retries are missing" has the verdict "absent, planned in step 3". A drift finding\'s verdict is one of as planned, built differently, missing, unplanned.']);
  });
});

describe("verdicts", () => {
  const planView = (verdict) => "## Views\n\n" + VIEW + "\n### Plan vs actual: Built as planned apart from the retries\n```d2\nworker: Worker {class: [service; new]}\n```\n" + verdict + "\n";
  const facts = { V1: { diagnostics: [], hits: validHits }, V2: { diagnostics: [], hits: hitsOf({ id: "worker" }) } };

  test("a verdict must be one of the four of its view's kind", () => {
    assert.deepEqual(lint({ views: planView("- verdict worker: built differently, polls") }, { facts }), []);
    assert.deepEqual(messagesOf(lint({ views: planView("- verdict worker: fixed as stated") }, { facts }), "verdict"), ['error: V2 "Built as planned apart from the retries" gives worker the verdict "fixed as stated". A Plan vs actual verdict is one of as planned, built differently, missing, unplanned.']);
  });

  test("a verdict on an object the view does not have is an error", () => {
    assert.match(messagesOf(lint({ views: planView("- verdict retry: missing") }, { facts }), "verdict")[0], /gives a verdict to "retry", which is not an object of this view/);
  });

  test("verdicts in a view that is not a claim-vs-actual view are an error", () => {
    const view = "## Views\n\n" + VIEW + "- verdict api: as planned\n";
    assert.deepEqual(messagesOf(lint({ views: view }), "verdict"), ['error: V1 "The worker takes jobs off the API" gives verdicts, but only "Plan vs actual" and "Review vs actual" views carry them. Remove the verdict lines or make the view one of those kinds.']);
  });
});

describe("published comments (round 2)", () => {
  const header = "> Base: main · Head: f · 2 files · round 2";
  const c1 = "### C1: file src/Api.kt\n- thread: PRRT_1\n- verdict: not fixed\n- reply: Done\n- actual: still there\n> Move this out.\n";

  test("a complete published comment passes", () => {
    assert.deepEqual(lint({ header, published: "## Published\n\n" + c1 }), []);
  });

  test("a published comment without a verdict warns, one with an unknown verdict is an error", () => {
    assert.deepEqual(messagesOf(lint({ header, published: "## Published\n\n" + c1.replace("- verdict: not fixed\n", "") }), "published-verdict"), ['warn: C1 "file src/Api.kt" has no verdict. Add "- verdict: <fixed as stated|fixed differently|not fixed|disputed>" after checking the new commits.']);
    assert.equal(messagesOf(lint({ header, published: "## Published\n\n" + c1.replace("not fixed", "missing") }), "published-verdict")[0].startsWith("error:"), true);
  });

  test("a published comment without its thread or its quote warns: the tab cannot reply to it or show what was asked", () => {
    const issues = lint({ header, published: "## Published\n\n" + c1.replace("- thread: PRRT_1\n", "").replace("> Move this out.\n", "") });
    assert.equal(messagesOf(issues, "published-thread").length, 1);
    assert.equal(messagesOf(issues, "published-quote").length, 1);
  });
});

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseLocation, parseAnchor, formatAnchor, resolvePlacement, describePlacement } from "../mods/architect/core/placement.js";
import { parseDiff } from "../mods/architect/core/diffmap.js";
import { fixture } from "./helpers.mjs";

const diff = parseDiff(fixture("inspect-small/inspect-412.diff"));
const pva = parseDiff(fixture("inspect-plan-vs-actual/inspect-377.diff"));
const place = (text, d = diff, opts) => resolvePlacement(parseAnchor(text), d, opts);
const where = (p) => [p.path, p.kind, p.side, p.line, p.downgraded];

describe("anchor syntax", () => {
  test("reads path, symbol and line, with GitHub's L/R for the side and ranges for several lines", () => {
    assert.deepEqual(parseLocation("src/A.kt"), { path: "src/A.kt", symbol: null, line: null, startLine: null, side: null });
    assert.deepEqual(parseLocation("src/A.kt#onStatus"), { path: "src/A.kt", symbol: "onStatus", line: null, startLine: null, side: null });
    assert.deepEqual(parseLocation("src/A.kt:42"), { path: "src/A.kt", symbol: null, line: 42, startLine: null, side: null });
    assert.deepEqual(parseLocation("src/A.kt:L23"), { path: "src/A.kt", symbol: null, line: 23, startLine: null, side: "LEFT" });
    assert.deepEqual(parseLocation("src/A.kt:R40-42"), { path: "src/A.kt", symbol: null, line: 42, startLine: 40, side: "RIGHT" });
    assert.deepEqual(parseLocation("`./src/A.kt#run:7`"), { path: "src/A.kt", symbol: "run", line: 7, startLine: null, side: null });
  });

  test("keeps an unknown level as written, so lint can name it", () => {
    assert.equal(parseAnchor("function src/A.kt").level, "function");
  });

  test("formatAnchor writes back what parseAnchor read", () => {
    for (const text of ["line src/A.kt:42", "symbol src/A.kt#run", "file src/A.kt", "line src/A.kt:L3", "line src/A.kt:40-42"]) {
      assert.equal(formatAnchor(parseAnchor(text)), text);
    }
  });
});

describe("resolvePlacement", () => {
  test("a line in the diff lands inline on the side after the change", () => {
    assert.deepEqual(where(place("line alarm/listener/StatusListener.kt:41")), ["alarm/listener/StatusListener.kt", "line", "RIGHT", 41, false]);
  });

  test("a removed line lands inline before the change when written with L", () => {
    assert.deepEqual(where(place("line src/export/ExportApi.kt:L23", pva)), ["src/export/ExportApi.kt", "line", "LEFT", 23, false]);
  });

  test("a range lands inline only when every line of it is in the diff", () => {
    const p = place("line alarm/listener/StatusListener.kt:37-41");
    assert.deepEqual([p.kind, p.startLine, p.line], ["line", 37, 41]);
    assert.equal(place("line alarm/listener/StatusListener.kt:30-41").kind, "file");
  });

  test("a line outside the diff is downgraded to the file, with the reason, never dropped", () => {
    const p = place("line alarm/listener/StatusListener.kt:12");
    assert.deepEqual(where(p), ["alarm/listener/StatusListener.kt", "file", null, null, true]);
    assert.equal(p.reason, "line 12 is not in the diff (it shows 36-49)");
  });

  test("a symbol lands inline on its declaration when the diff shows it", () => {
    assert.deepEqual(where(place("symbol alarm/listener/StatusListener.kt#onStatus")), ["alarm/listener/StatusListener.kt", "line", "RIGHT", 36, false]);
  });

  test("a symbol whose declaration is not in the diff lands file-level and keeps the symbol to name it", () => {
    const p = place("symbol alarm/listener/StatusListener.kt#maxRetries");
    assert.deepEqual([p.kind, p.symbol, p.downgraded], ["file", "maxRetries", true]);
    assert.equal(describePlacement(p), "file, about maxRetries");
  });

  test("a symbol with its line written lands on that line", () => {
    assert.equal(place("symbol alarm/listener/StatusListener.kt#retry:46").line, 46);
  });

  test("file and module anchors land file-level without counting as a downgrade", () => {
    assert.deepEqual(where(place("file notify/MomentHandler.kt")), ["notify/MomentHandler.kt", "file", null, null, false]);
    assert.deepEqual(where(place("module alarm/moment/StatusMoment.kt")), ["alarm/moment/StatusMoment.kt", "file", null, null, false]);
  });

  test("a module anchor may name its folder: it lands on the folder's first changed file", () => {
    assert.deepEqual(where(place("module alarm/moment")), ["alarm/moment/StatusMoment.kt", "file", null, null, false]);
  });

  test("a path the PR does not change lands on the object's files first, then the PR's first file, and says so", () => {
    const own = place("file src/Gone.kt", diff, { fallbackPaths: ["notify/MomentHandler.kt"] });
    assert.deepEqual([own.path, own.kind, own.guessed, own.reason], ["notify/MomentHandler.kt", "file", true, "src/Gone.kt is not changed by this PR"]);
    assert.equal(place("file src/Gone.kt").path, "alarm/listener/StatusListener.kt");
  });

  test("a comment without an anchor still lands somewhere", () => {
    const p = resolvePlacement(null, diff);
    assert.deepEqual([p.path, p.kind, p.reason], ["alarm/listener/StatusListener.kt", "file", "it has no anchor"]);
  });

  test("a removed file's line without a side means the line it had", () => {
    const d = parseDiff("diff --git a/gone.py b/gone.py\ndeleted file mode 100644\n--- a/gone.py\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-def gone():\n-    pass\n");
    assert.deepEqual(where(resolvePlacement(parseAnchor("line gone.py:2"), d)), ["gone.py", "line", "LEFT", 2, false]);
  });
});

describe("describePlacement", () => {
  test("names lines, ranges, the side before the change and file-level comments as the confirm shows them", () => {
    assert.equal(describePlacement(place("line alarm/listener/StatusListener.kt:41")), "line 41");
    assert.equal(describePlacement(place("line alarm/listener/StatusListener.kt:37-41")), "lines 37-41");
    assert.equal(describePlacement(place("line src/export/ExportApi.kt:L23", pva)), "line 23 (before the change)");
    assert.equal(describePlacement(place("file notify/MomentHandler.kt")), "file");
  });
});

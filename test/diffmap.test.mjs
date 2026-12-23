import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  parseDiff, diffFile, changedPaths, isCommentable, hunkRanges, formatRanges, findDeclaration, declares, mentionsSymbol,
  linesAround, pathMatcher, filesMatching, diffStats, unquotePath,
} from "../mods/architect/core/diffmap.js";
import { fixture } from "./helpers.mjs";

const small = parseDiff(fixture("inspect-small/inspect-412.diff"));
const large = parseDiff(fixture("inspect-large/inspect-518.diff"));
const listener = diffFile(small, "alarm/listener/StatusListener.kt");

const removedAndRenamed = parseDiff(`diff --git a/old/B.java b/new/B.java
similarity index 100%
rename from old/B.java
rename to new/B.java
diff --git a/gone.py b/gone.py
deleted file mode 100644
index 1234567..0000000
--- a/gone.py
+++ /dev/null
@@ -1,2 +0,0 @@
-def gone():
-    pass
diff --git a/logo.png b/logo.png
index 1111111..2222222 100644
Binary files a/logo.png and b/logo.png differ
diff --git a/notes.txt b/notes.txt
index 1111111..2222222 100644
--- a/notes.txt
+++ b/notes.txt
@@ -1 +1 @@
-old last line
\\ No newline at end of file
+new last line
\\ No newline at end of file
`);

describe("parseDiff", () => {
  test("reads every file of a PR with its status, so check knows the PR's file list offline", () => {
    assert.deepEqual(small.files.map((f) => [f.path, f.status]), [
      ["alarm/listener/StatusListener.kt", "changed"],
      ["alarm/moment/StatusMoment.kt", "new"],
      ["alarm/moment/StatusMomentRecorder.kt", "new"],
      ["notify/MomentHandler.kt", "new"],
      ["test/alarm/StatusListenerTest.kt", "changed"],
    ]);
    assert.equal(large.files.length, 56, "the large fixture's 56 files, renames and removals included");
  });

  test("renames keep both paths, removed files keep the path they had, binaries are marked", () => {
    const [renamed, removed, binary, notes] = removedAndRenamed.files;
    assert.deepEqual([renamed.path, renamed.oldPath, renamed.status, renamed.hunks.length], ["new/B.java", "old/B.java", "renamed", 0]);
    assert.deepEqual([removed.path, removed.status, removed.deletions], ["gone.py", "removed", 2]);
    assert.deepEqual([binary.path, binary.binary], ["logo.png", true]);
    assert.deepEqual([notes.additions, notes.deletions], [1, 1], "the no-newline marker is not a line of the file");
  });

  test("a new file has no old path, so nothing matches it by a name it never had", () => {
    assert.equal(diffFile(small, "alarm/moment/StatusMoment.kt").oldPath, null);
  });

  test("counts additions and deletions per file and in total", () => {
    assert.deepEqual([listener.additions, listener.deletions], [8, 2]);
    assert.deepEqual(diffStats(small), { files: 5, additions: 8 + 9 + 8 + 8 + 2, deletions: 2 + 2 });
    assert.deepEqual(diffStats(small, ["alarm/listener/StatusListener.kt"]), { files: 1, additions: 8, deletions: 2 });
  });

  test("C-quoted paths with spaces and UTF-8 bytes come back as the real file name", () => {
    assert.equal(unquotePath('"a/caf\\303\\251 menu.txt"'), "a/café menu.txt");
    const d = parseDiff('diff --git "a/caf\\303\\251 menu.txt" "b/caf\\303\\251 menu.txt"\nnew file mode 100644\n--- /dev/null\n+++ "b/caf\\303\\251 menu.txt"\n@@ -0,0 +1 @@\n+hi\n');
    assert.deepEqual(changedPaths(d), ["café menu.txt"]);
  });

  test("paths with spaces but no quoting are split where the two halves agree", () => {
    const d = parseDiff("diff --git a/docs/my notes.md b/docs/my notes.md\nindex 1..2 100644\n");
    assert.equal(d.files[0].path, "docs/my notes.md");
  });

  test("text that is not a diff gives no files rather than an error", () => {
    assert.deepEqual(parseDiff("hello\nworld").files, []);
    assert.deepEqual(parseDiff(undefined).files, []);
  });
});

describe("commentable lines", () => {
  test("GitHub takes comments on added and context lines after the change, and on removed lines before it (SPIKE-INSPECT.md 3)", () => {
    assert.equal(isCommentable(listener, "RIGHT", 41), true, "an added line");
    assert.equal(isCommentable(listener, "RIGHT", 36), true, "a context line, after the change");
    assert.equal(isCommentable(listener, "LEFT", 36), false, "a context line is commented on the side after the change, not before it");
    assert.equal(isCommentable(listener, "LEFT", 37), true, "a removed line");
    assert.equal(isCommentable(listener, "RIGHT", 35), false, "a line above the hunk is not in the diff");
    assert.equal(isCommentable(listener, "RIGHT", 50), false, "a line below the hunk is not in the diff");
  });

  test("a binary file and a pure rename have no commentable lines", () => {
    const [renamed, , binary] = removedAndRenamed.files;
    assert.equal(isCommentable(renamed, "RIGHT", 1), false);
    assert.equal(isCommentable(binary, "RIGHT", 1), false);
  });

  test("hunk ranges name the lines a side shows, for messages that say where a comment can go", () => {
    assert.equal(formatRanges(hunkRanges(listener, "RIGHT")), "36-49");
    assert.equal(formatRanges(hunkRanges(listener, "LEFT")), "37, 41", "only the removed lines");
    assert.deepEqual(hunkRanges(diffFile(removedAndRenamed, "gone.py"), "RIGHT"), [], "a removed file shows nothing after the change");
  });
});

describe("declarations", () => {
  test("finds a Kotlin function declared on a context line", () => {
    assert.deepEqual(findDeclaration(listener, "onStatus"), { side: "RIGHT", line: 36 });
  });

  test("finds a method in a new file, also when written as Class#method", () => {
    assert.deepEqual(findDeclaration(diffFile(small, "alarm/moment/StatusMomentRecorder.kt"), "StatusMomentRecorder.record"), { side: "RIGHT", line: 4 });
  });

  test("a removed file is searched on its old side", () => {
    assert.deepEqual(findDeclaration(diffFile(removedAndRenamed, "gone.py"), "gone"), { side: "LEFT", line: 1 });
  });

  test("returns null when the declaration is not among the lines the diff shows", () => {
    assert.equal(findDeclaration(listener, "maxRetries"), null);
  });

  test("tells declarations from calls across languages", () => {
    assert.equal(declares("    public void onStatus(Status s) {", "onStatus"), true, "Java method header");
    assert.equal(declares("  async onStatus(change) {", "onStatus"), true, "JavaScript class method");
    assert.equal(declares("def on_status(self, change):", "on_status"), true, "Python def");
    assert.equal(declares("class StatusListener(", "StatusListener"), true, "class header");
    assert.equal(declares("        onStatus(change);", "onStatus"), false, "a call with a semicolon");
    assert.equal(declares("        listener.onStatus(change)", "onStatus"), false, "a call on an object");
    assert.equal(declares("        return onStatus(change) {", "onStatus"), false, "a call after return");
    assert.equal(declares("    fun onStatusChanged() {", "onStatus"), false, "a longer name is another symbol");
  });

  test("mentionsSymbol also reads hunk headers, where git names the enclosing class", () => {
    assert.equal(mentionsSymbol(listener, "StatusListener"), true);
    assert.equal(mentionsSymbol(listener, "Nowhere"), false);
  });
});

describe("linesAround", () => {
  test("gives a few lines after the change around a line, for the comment popup's preview", () => {
    assert.deepEqual(linesAround(listener, { line: 41 }).map((l) => l.line), [40, 41, 42]);
    assert.deepEqual(linesAround(listener, { line: 41 }).map((l) => l.type), ["+", "+", "+"]);
  });

  test("without a line it shows the top of the file, as for a file-level comment", () => {
    assert.deepEqual(linesAround(diffFile(small, "alarm/moment/StatusMoment.kt"), { count: 3 }).map((l) => l.text), ["package nl.example.alarm.moment", "", "import java.time.Instant"]);
  });

  test("removed lines do not show in the preview of the file after the change", () => {
    assert.ok(linesAround(listener, { line: 36, count: 20 }).every((l) => l.type !== "-"));
  });
});

describe("path patterns", () => {
  test("a plain path matches that file and everything below it, so a folder names a module", () => {
    const m = pathMatcher("alarm/moment");
    assert.equal(m("alarm/moment/StatusMoment.kt"), true);
    assert.equal(m("alarm/momentum/X.kt"), false, "a sibling with a longer name is not below the folder");
  });

  test("* stays within a segment, ** crosses segments", () => {
    assert.equal(pathMatcher("src/*.kt")("src/a/B.kt"), false);
    assert.equal(pathMatcher("src/**/*.kt")("src/a/b/C.kt"), true);
    assert.equal(pathMatcher("**/generated/**")("web/generated/api/model.ts"), true);
    assert.equal(pathMatcher("db/migrations/V4?__*.sql")("db/migrations/V41__status_moment.sql"), true);
  });

  test("filesMatching lists the PR's files in diff order; a moved file belongs where it went", () => {
    assert.deepEqual(filesMatching(small, ["notify/**", "alarm/moment"]), ["alarm/moment/StatusMoment.kt", "alarm/moment/StatusMomentRecorder.kt", "notify/MomentHandler.kt"]);
    assert.deepEqual(filesMatching(removedAndRenamed, ["old/**"]), []);
    assert.deepEqual(filesMatching(removedAndRenamed, ["new/**", "gone.py"]), ["new/B.java", "gone.py"]);
  });
});

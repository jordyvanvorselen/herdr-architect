import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, MOD, FIXTURES } from "./helpers.mjs";

const CLI = join(MOD, "bin/architect.mjs");
const OUT = join(ROOT, "out/test-cli-inspect");
const hasD2 = spawnSync("d2", ["--version"]).status === 0 || existsSync("/opt/homebrew/bin/d2");
const INSPECTIONS = ["inspect-small/inspect-412.md", "inspect-large/inspect-518.md", "inspect-round2/inspect-412.md", "inspect-plan-vs-actual/inspect-377.md"];

function architect(args, { cwd = ROOT, env = {} } = {}) {
  const run = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  return { code: run.status, stdout: run.stdout, stderr: run.stderr };
}

before(() => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
});

describe("check on inspections", { skip: !hasD2 && "d2 is not installed" }, () => {
  for (const path of INSPECTIONS) {
    test(`${path} uses the inspection grammar correctly and passes with no errors and no warnings`, () => {
      const r = architect(["check", join(FIXTURES, path)]);
      assert.equal(r.stdout, "No problems.\n");
      assert.equal(r.code, 0);
    });
  }

  test("a broken inspection exits 1 and reports each problem with its line", () => {
    const r = architect(["check", join(FIXTURES, "inspect-broken/inspect-9.md")]);
    assert.equal(r.code, 1);
    assert.deepEqual(r.stdout.trim().split("\n"), [
      "test/fixtures/inspect-broken/inspect-9.md:1: error: The title \"Review of the A and B change\" does not name the pull request. Write it as \"# PR #9: <PR title>\".",
      "test/fixtures/inspect-broken/inspect-9.md:3: warning: The header line lacks Head: <branch>, <n> files. Write it as \"> Base: <branch> · Head: <branch> · <n> files · round <n>\".",
      "test/fixtures/inspect-broken/inspect-9.md:5: warning: 2 changed files of the PR appear in no anchor and no set-aside group: src/B.kt, docs/notes.md. Give them to an object with \"- files <d2 id>: <path or glob>\" under a view, or set them aside with \"- aside <d2 id>: <glob>\".",
      "test/fixtures/inspect-broken/inspect-9.md:7: warning: V1 \"A and B\" has 3 words in its title; a claim needs at least four. State what the diagram shows as a sentence.",
      "test/fixtures/inspect-broken/inspect-9.md:7: error: V1 \"A and B\" has an unlabelled connection a -> b. Label every connection with what flows or why.",
      "test/fixtures/inspect-broken/inspect-9.md:10: error: V1 \"A and B\" uses the unknown class \"database\" (line 2 of its d2 block). Use one of service, store, queue, person, external, new, changed, removed.",
      "test/fixtures/inspect-broken/inspect-9.md:13: error: V1 \"A and B\" object a has the anchor level \"function\". Use one of module, file, symbol, line.",
      "test/fixtures/inspect-broken/inspect-9.md:14: error: V1 \"A and B\" object b is anchored to src/C.kt, which this PR does not change. Anchor it to one of the PR's 3 changed files, as listed in the stored diff.",
      "test/fixtures/inspect-broken/inspect-9.md:15: error: V1 \"A and B\" gives verdicts, but only \"Plan vs actual\" and \"Review vs actual\" views carry them. Remove the verdict lines or make the view one of those kinds.",
      "test/fixtures/inspect-broken/inspect-9.md:16: error: V1 \"A and B\" lists files for \"ghost\", which is not an object of this view. Use the d2 id of the box that stands for them.",
      "test/fixtures/inspect-broken/inspect-9.md:16: warning: V1 \"A and B\" lists src/nothing/** for ghost, which matches none of the PR's changed files. Fix the path or drop it.",
      "test/fixtures/inspect-broken/inspect-9.md:20: error: F1 \"Run returns a constant\" lacks \"unfixed\", \"fix\". Triage every finding: \"- real: yes|no|unsure, <evidence>\", \"- unfixed: <what happens if it stays>\", \"- fix: ~<n> lines\".",
      "test/fixtures/inspect-broken/inspect-9.md:21: error: F1 \"Run returns a constant\" is anchored to line 40 of src/A.kt, which is not in the diff, so GitHub would only take it as a file-level comment. Use a line the diff shows (1-5) or anchor the file.",
      "test/fixtures/inspect-broken/inspect-9.md:22: error: F1 \"Run returns a constant\" is about \"a.run\", which is not an object in any view. Use the d2 id of a shape, such as a.",
      "test/fixtures/inspect-broken/inspect-9.md:23: error: F1 \"Run returns a constant\" has \"real: maybe, it looks odd\". Start it with yes, no, unsure, then one line of evidence.",
      "test/fixtures/inspect-broken/inspect-9.md:26: error: F2 \"Something about B\" has no comment text. Write the comment as it would be published, below its fields.",
      "test/fixtures/inspect-broken/inspect-9.md:26: error: F2 \"Something about B\" has no anchor and no object, so it has nowhere to land on GitHub. Add \"- anchor: line <path>:<line>\" (or file, symbol, module).",
      "test/fixtures/inspect-broken/inspect-9.md:31: warning: \"## Published\" belongs to round 2 and later, but the header says round 1. Set \"round 2\" in the header, or remove the section.",
      "test/fixtures/inspect-broken/inspect-9.md:33: warning: C1 \"module a\" has no verdict. Add \"- verdict: <fixed as stated|fixed differently|not fixed|disputed>\" after checking the new commits.",
      "test/fixtures/inspect-broken/inspect-9.md:33: warning: C1 \"module a\" names no thread, so the tab cannot reply to it or resolve it. Add \"- thread: <GitHub thread id>\" from the published record.",
      "13 errors, 7 warnings."
    ]);
  });

  test("without the stored diff the check still runs and says how to store it", () => {
    const dir = join(OUT, "no-diff/.architect");
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(FIXTURES, "inspect-small/inspect-412.md"), join(dir, "inspect-412.md"));
    const r = architect(["check", "--inspect", "412"], { cwd: join(OUT, "no-diff") });
    assert.equal(r.code, 0);
    assert.equal(r.stdout, '.architect/inspect-412.md: warning: There is no stored diff at .architect/inspect-412.diff, so anchors and changed files were not checked. Store it with "gh pr diff 412 > .architect/inspect-412.diff".\n0 errors, 1 warning.\n');
  });

  test("--json names the issues for tools", () => {
    const r = architect(["check", join(FIXTURES, "inspect-broken/inspect-9.md"), "--json"]);
    assert.equal(JSON.parse(r.stdout).issues.filter((i) => i.severity === "error").length, 13);
  });

  test("render writes a PNG per view of an inspection, as for plans", () => {
    const dir = join(OUT, "render");
    const r = architect(["render", join(FIXTURES, "inspect-small/inspect-412.md"), "--out", dir]);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(r.stdout.trim().split("\n").map((l) => l.split(" ")[0]), ["V1", "V2"]);
  });
});

describe("init --inspect", () => {
  test("writes a skeleton inspection at .architect/inspect-<pr>.md and says to store the diff next to it", () => {
    const cwd = join(OUT, "init");
    mkdirSync(cwd, { recursive: true });
    const r = architect(["init", "--inspect", "412"], { cwd });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, "Wrote .architect/inspect-412.md. Store the PR's diff next to it (gh pr diff 412 > .architect/inspect-412.diff), read the guide (architect guide), fill it in, then run architect check .architect/inspect-412.md.\n");
    assert.match(readFileSync(join(cwd, ".architect/inspect-412.md"), "utf8"), /^# PR #412: PR title\n/);
  });

  test("refuses to overwrite without --force", () => {
    const cwd = join(OUT, "init-twice");
    mkdirSync(cwd, { recursive: true });
    architect(["init", "--inspect", "7"], { cwd });
    const r = architect(["init", "--inspect", "7"], { cwd });
    assert.equal(r.code, 2);
    assert.match(r.stderr, /already exists\. Pass --force to overwrite it\./);
  });

  test("a PR number that is not a number is a usage error", () => {
    const r = architect(["init", "--inspect", "abc"]);
    assert.equal(r.code, 2);
    assert.equal(r.stderr, "--inspect needs a pull request number, such as --inspect 412.\n");
  });

  test("the skeleton compiles, and only lacks the diff the agent stores next to it", { skip: !hasD2 && "d2 is not installed" }, () => {
    const cwd = join(OUT, "init-check");
    mkdirSync(cwd, { recursive: true });
    architect(["init", "--inspect", "5"], { cwd });
    const r = architect(["check", "--inspect", "5"], { cwd });
    assert.equal(r.code, 0, r.stdout);
    const lines = r.stdout.trim().split("\n");
    assert.equal(lines.length, 2, r.stdout);
    assert.match(lines[0], /^\.architect\/inspect-5\.md: warning: There is no stored diff at \.architect\/inspect-5\.diff/);
    assert.equal(lines[1], "0 errors, 1 warning.");
  });
});

describe("open and help", () => {
  test("open names the tab after the PR and passes the inspection path like a plan's", () => {
    const r = architect(["open", join(FIXTURES, "inspect-small/inspect-412.md"), "--dry-run"], { env: { HC_TERMINAL_ID: "t9" } });
    assert.equal(r.code, 0, r.stderr);
    const argv = JSON.parse(r.stdout);
    assert.deepEqual(argv.slice(0, 7), ["herdr-app", "do", "tab.new", "--name", "PR #412", "--mod", "architect"]);
    assert.deepEqual(JSON.parse(argv[8]), { plan: join(FIXTURES, "inspect-small/inspect-412.md"), terminal: "t9", cwd: ROOT });
  });

  test("open of a missing inspection says how to write one", () => {
    const r = architect(["open", "--inspect", "999", "--dry-run"], { cwd: OUT });
    assert.equal(r.code, 2);
    assert.match(r.stderr, /^No inspection at .*\.architect\/inspect-999\.md\. Write one with "architect init --inspect 999" or pass its path\.\n$/);
  });

  test("help lists init --inspect and the stored diff", () => {
    const r = architect(["--help"]);
    assert.match(r.stdout, /init --inspect <pr> {7}write a skeleton inspection of a pull request/);
    assert.match(r.stdout, /inspect-<pr>\.diff, from "gh pr diff <pr>"/);
  });
});

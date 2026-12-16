import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, MOD, FIXTURES } from "./helpers.mjs";
import { parseArgs } from "../mods/architect/bin/architect.mjs";

const CLI = join(MOD, "bin/architect.mjs");
const OUT = join(ROOT, "out/test-cli");
const SAMPLE = join(FIXTURES, "csv-export/plan.md");
const hasD2 = spawnSync("d2", ["--version"]).status === 0 || existsSync("/opt/homebrew/bin/d2");
const PNG_MAGIC = "89504e470d0a1a0a";

function architect(args, { cwd = ROOT, env = {} } = {}) {
  const run = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  return { code: run.status, stdout: run.stdout, stderr: run.stderr };
}

before(() => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
});

describe("check", { skip: !hasD2 && "d2 is not installed" }, () => {
  test("the sample plan, which uses the whole grammar, passes with no errors and no warnings", () => {
    const r = architect(["check", SAMPLE]);
    assert.equal(r.stdout, "No problems.\n");
    assert.equal(r.code, 0);
  });

  test("a broken plan exits 1 and reports each problem with its plan.md line", () => {
    const r = architect(["check", join(FIXTURES, "broken/plan.md")]);
    assert.equal(r.code, 1);
    const lines = r.stdout.trim().split("\n");
    assert.deepEqual(lines, [
      "test/fixtures/broken/plan.md: warning: No object in any view carries new, changed or removed, so the plan shows nothing changing. Apply status classes in the \"What changes\" view.",
      'test/fixtures/broken/plan.md:1: warning: The plan has no goal. Add "> Goal: <one sentence>" under the title.',
      'test/fixtures/broken/plan.md:5: warning: V1 "Overview" has no claim in its title. Write "### <Kind>: <claim>", for example "How it flows: Exports never block the event pipeline".',
      'test/fixtures/broken/plan.md:5: error: V1 "Overview" has an unlabelled connection a -> b. Label every connection with what flows or why.',
      'test/fixtures/broken/plan.md:5: warning: The first view V1 is "Overview", not "What changes". Put a "What changes" view first, so the reviewer sees the change before the details.',
      'test/fixtures/broken/plan.md:7: error: V1 "Overview" uses the unknown class "database" (line 1 of its d2 block). Use one of service, store, queue, person, external, new, changed, removed.',
      'test/fixtures/broken/plan.md:7: error: V1 "Overview" sets style.fill (line 1 of its d2 block). Remove it and apply a class instead; colours and fonts come from the theme.',
      "test/fixtures/broken/plan.md:13: error: Step 1 depends on step 2, which does not exist. Refer to an existing step number.",
      'test/fixtures/broken/plan.md:13: error: Step 1 touches "nowhere", which is not an object in any view. Use the d2 id of a shape, such as a.',
      "5 errors, 4 warnings.",
    ], "plan-wide issues come first, then the rest by plan.md line");
  });

  test("a d2 compile error is reported against the view, at its line in plan.md", () => {
    const plan = join(OUT, "compile-error.md");
    writeFileSync(plan, readFileSync(SAMPLE, "utf8").replace("db: Event store {class: store}", "db: Event store {class: store; shape: hexagonnn}"));
    const r = architect(["check", plan]);
    assert.equal(r.code, 1);
    const line = readFileSync(plan, "utf8").split("\n").findIndex((l) => l.includes("hexagonnn")) + 1;
    assert.match(r.stdout, new RegExp(`compile-error\\.md:${line}: error: V1 "Exports run as jobs beside the event pipeline, not inside it" does not compile: unknown shape "hexagonnn" \\(line 6 of its d2 block\\)\\. Fix the d2 source\\.`));
  });

  test("--json prints the issues for tools", () => {
    const r = architect(["check", join(FIXTURES, "broken/plan.md"), "--json"]);
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.issues.filter((i) => i.severity === "error").length, 5);
  });

  test("without d2 the check stops with an install hint instead of a stack trace", () => {
    const r = architect(["check", SAMPLE], { env: { ARCHITECT_D2: "/nonexistent/d2", PATH: "/nonexistent" } });
    assert.equal(r.code, 2);
    assert.equal(r.stderr, "d2 is not installed. Install it (brew install d2) and run the command again.\n");
  });
});

describe("render", { skip: !hasD2 && "d2 is not installed" }, () => {
  test("writes a PNG and an SVG per view, with fonts rewritten so they draw correctly", () => {
    const dir = join(OUT, "render");
    const r = architect(["render", SAMPLE, "--out", dir]);
    assert.equal(r.code, 0, r.stderr);
    for (const id of ["V1", "V2", "V3", "V4"]) {
      assert.equal(readFileSync(join(dir, `${id}.png`)).subarray(0, 8).toString("hex"), PNG_MAGIC, `${id}.png is a PNG`);
      const svg = readFileSync(join(dir, `${id}.svg`), "utf8");
      assert.doesNotMatch(svg, /@font-face/, `${id}.svg has no embedded fonts (SPIKE.md B)`);
    }
    assert.match(r.stdout, /^V1 .*V1\.png$/m);
  });

  test("without rsvg-convert it degrades to SVG only and says how to get PNGs", () => {
    const dir = join(OUT, "render-svg-only");
    const r = architect(["render", SAMPLE, "--out", dir], { env: { ARCHITECT_RSVG: "/nonexistent/rsvg-convert", PATH: "/opt/homebrew/bin:/usr/bin:/bin".split(":").filter((p) => !existsSync(join(p, "rsvg-convert"))).join(":") || "/nonexistent" } });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /rsvg-convert is not installed: writing SVG only/);
    assert.ok(existsSync(join(dir, "V1.svg")));
    assert.ok(!existsSync(join(dir, "V1.png")));
  });

  test("a view that does not compile is skipped with its error, the others still render, and the exit code says so", () => {
    const plan = join(OUT, "render-broken.md");
    writeFileSync(plan, readFileSync(SAMPLE, "utf8").replace("shape: sequence-diagram", "shape: nonsense"));
    const dir = join(OUT, "render-broken");
    const r = architect(["render", plan, "--out", dir]);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /^V2 "The operator polls for a ready file instead of waiting on one request" was not rendered: unknown shape "nonsense"/m);
    assert.ok(existsSync(join(dir, "V1.png")) && existsSync(join(dir, "V3.png")));
  });

  test("--light renders against the built-in light theme", () => {
    const dir = join(OUT, "render-light");
    const r = architect(["render", SAMPLE, "--out", dir, "--light", "--scale", "1"]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(readFileSync(join(dir, "V1.svg"), "utf8"), /#ffffff/i, "the light background reaches the SVG");
  });

  test("render without --out refuses instead of guessing where to write", () => {
    const r = architect(["render", SAMPLE]);
    assert.equal(r.code, 2);
    assert.equal(r.stderr, "render needs --out <dir>, the folder to write the images to.\n");
  });
});

describe("open", () => {
  test("builds the herdr-app tab.new command with the plan, the agent's terminal and the worktree as props (SPIKE.md 2)", () => {
    const r = architect(["open", SAMPLE, "--dry-run"], { env: { HC_TERMINAL_ID: "t1kc" } });
    assert.equal(r.code, 0);
    assert.deepEqual(JSON.parse(r.stdout), [
      "herdr-app", "do", "tab.new", "--name", "Plan", "--mod", "architect",
      "--props", JSON.stringify({ plan: SAMPLE, terminal: "t1kc", cwd: ROOT }),
    ]);
  });

  test("outside an hc terminal the terminal prop is null, so the mod lets the person pick an agent", () => {
    const env = { ...process.env };
    delete env.HC_TERMINAL_ID;
    const run = spawnSync(process.execPath, [CLI, "open", SAMPLE, "--dry-run"], { cwd: ROOT, encoding: "utf8", env });
    assert.equal(JSON.parse(JSON.parse(run.stdout).at(-1)).terminal, null);
  });

  test("runs the herdr-app it finds and passes its output through", () => {
    const fake = join(OUT, "fake-herdr-app");
    writeFileSync(fake, "#!/bin/sh\necho \"$@\"\n", { mode: 0o755 });
    const r = architect(["open", SAMPLE], { env: { ARCHITECT_HERDR_APP: fake, HC_TERMINAL_ID: "t9" } });
    assert.equal(r.code, 0);
    assert.match(r.stdout, /^do tab\.new --name Plan --mod architect --props \{"plan":/);
  });

  test("refuses to open a plan that does not exist", () => {
    const r = architect(["open", join(OUT, "missing.md"), "--dry-run"]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /^No plan at .*missing\.md\. Write one with "architect init" or pass its path\.$/m);
  });
});

describe("init", () => {
  test("writes a skeleton to ./.architect/plan.md that already passes check", { skip: !hasD2 && "d2 is not installed" }, () => {
    const cwd = join(OUT, "init");
    mkdirSync(cwd, { recursive: true });
    const r = architect(["init"], { cwd });
    assert.equal(r.code, 0);
    assert.ok(existsSync(join(cwd, ".architect/plan.md")));
    const check = architect(["check"], { cwd });
    assert.equal(check.code, 0, check.stdout);
    assert.doesNotMatch(check.stdout, /error/);
  });

  test("never overwrites an existing plan without --force", () => {
    const cwd = join(OUT, "init-twice");
    mkdirSync(join(cwd, ".architect"), { recursive: true });
    writeFileSync(join(cwd, ".architect/plan.md"), "mine");
    const r = architect(["init"], { cwd });
    assert.equal(r.code, 2);
    assert.equal(readFileSync(join(cwd, ".architect/plan.md"), "utf8"), "mine");
    assert.equal(architect(["init", "--force"], { cwd }).code, 0);
    assert.notEqual(readFileSync(join(cwd, ".architect/plan.md"), "utf8"), "mine");
  });
});

describe("guide and usage", () => {
  test("guide prints the path of AGENTS.md next to the CLI's mod folder", () => {
    const r = architect(["guide"]);
    assert.equal(r.code, 0);
    assert.equal(r.stdout, join(MOD, "AGENTS.md") + "\n");
  });

  test("no command prints usage and exits 2; --help exits 0; an unknown command or option is a usage error", () => {
    assert.equal(architect([]).code, 2);
    assert.match(architect(["--help"]).stdout, /^Usage: architect <command>/);
    assert.equal(architect(["--help"]).code, 0);
    assert.match(architect(["frobnicate"]).stderr, /^Unknown command "frobnicate"\./);
    assert.equal(architect(["check", "--bogus"]).stderr, "Unknown option --bogus.\n");
  });

  test("options parse in both --out dir and --out=dir forms", () => {
    assert.deepEqual(parseArgs(["render", "p.md", "--out=x", "--scale", "4", "--light"]), { _: ["render", "p.md"], out: "x", scale: "4", light: true });
  });
});

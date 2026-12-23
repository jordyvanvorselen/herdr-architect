import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assembleD2Input, d2Args } from "../mods/architect/core/render.js";
import { themeFileText, themeRoles } from "../mods/architect/core/theme.js";
import { MOD, locate } from "./helpers.mjs";
import { INSPECTION_SECTIONS, REAL_ANSWERS, VERDICTS, parseInspection } from "../mods/architect/core/inspection.js";
import { ANCHOR_LEVELS } from "../mods/architect/core/placement.js";
import { driftColumn, planReference } from "../mods/architect/core/claims.js";
import { emptyInspectionSession } from "../mods/architect/core/session.js";

const { d2 } = locate();

function compile(source) {
  const input = assembleD2Input({ theme: themeFileText(), classes: readFileSync(join(MOD, "d2/classes.d2"), "utf8"), source });
  const run = spawnSync(d2, d2Args({ input: "-", output: "-", fonts: null }), { input: input.text, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

const table = (status) => `jobs: export_jobs {
  shape: sql-table
  class: ${status}
  id: uuid {constraint: primary-key}
  status: text
}`;

for (const status of ["new", "changed", "removed"]) {
  test(`a table with the ${status} class keeps its rows readable: the status colour goes on the header, not behind the columns`, { skip: !d2 && "d2 is not installed" }, () => {
    const roles = themeRoles();
    const svg = compile(table(status));
    const body = /<rect [^>]*fill="(#[0-9a-f]{6})" class="shape"/.exec(svg);
    const header = /<rect [^>]*fill="(#[0-9a-f]{6})" class="class_header"/.exec(svg);
    assert.equal(body?.[1], roles.raised, "the rows sit on the surface colour, as on an unchanged table");
    assert.equal(header?.[1], roles[status], "the header carries the status colour");
    const title = /class="class_header"\/><text [^>]*fill="(#[0-9a-f]{6})"/.exec(svg);
    assert.equal(title?.[1], roles.background, "the table name is drawn in the canvas colour on the coloured header");
  });
}

test("a status class given in a list, as on any other shape, colours a table the same way", { skip: !d2 && "d2 is not installed" }, () => {
  const svg = compile(table("[new]"));
  assert.match(svg, new RegExp(`fill="${themeRoles().new}" class="class_header"`));
});

const guide = readFileSync(join(MOD, "AGENTS.md"), "utf8");
const examples = readdirSync(join(MOD, "examples")).filter((d) => d.startsWith("inspect-"));

test("the guide names every verdict an inspection accepts, so agents never write one the check rejects", () => {
  for (const v of [...VERDICTS.plan, ...VERDICTS.review]) {
    const page = VERDICTS.plan.includes(v) ? "plan-vs-actual.md" : "review-vs-actual.md";
    assert.ok(readFileSync(join(MOD, "reference", page), "utf8").includes(`\`${v.text}\``), `${page} documents "${v.text}"`);
  }
});

test("the guide documents the anchor levels, triage answers, sections and list lines as the parser reads them", () => {
  for (const level of ANCHOR_LEVELS) assert.match(guide, new RegExp(`\\| \\\`${level}\\\` \\|`), `anchor level ${level} has a row in the anchor table`);
  for (const answer of REAL_ANSWERS) assert.ok(guide.includes(`\`${answer}\``), `triage answer ${answer}`);
  for (const section of INSPECTION_SECTIONS) assert.ok(guide.includes(`## ${section}`), `section ${section} in the file format`);
  for (const key of ["anchor", "verdict", "files", "aside"]) assert.ok(guide.includes(`- ${key} <d2 id>:`), `list line "- ${key} <d2 id>:"`);
  assert.ok(guide.includes("commit <head sha>"), "the header carries the commit the comments are placed on");
});

test("every reference page the guide points to exists", () => {
  for (const [, page] of guide.matchAll(/`reference\/([a-z-]+\.md)`/g)) assert.ok(existsSync(join(MOD, "reference", page)), page);
});

test("every example inspection has its stored diff and pins the full head commit", () => {
  assert.ok(examples.length >= 3, "three example inspections");
  for (const dir of examples) {
    const md = readdirSync(join(MOD, "examples", dir)).find((f) => /^inspect-\d+\.md$/.test(f));
    assert.ok(md, `${dir} has an inspect-<pr>.md`);
    assert.ok(existsSync(join(MOD, "examples", dir, md.replace(/\.md$/, ".diff"))), `${dir} has the PR's diff next to it`);
    const ins = parseInspection(readFileSync(join(MOD, "examples", dir, md), "utf8"));
    assert.match(ins.commit ?? "", /^[0-9a-f]{40}$/, `${dir} writes the full headRefOid, so a moved head never blocks publishing`);
  }
});

for (const dir of examples) {
  test(`the example ${dir} passes architect check with no problems, as the guide promises`, { skip: !d2 && "d2 is not installed" }, () => {
    const md = readdirSync(join(MOD, "examples", dir)).find((f) => /^inspect-\d+\.md$/.test(f));
    const run = spawnSync(process.execPath, [join(MOD, "bin/architect.mjs"), "check", md], { cwd: join(MOD, "examples", dir), encoding: "utf8", env: { ...process.env, ARCHITECT_D2: d2 } });
    assert.equal(run.stdout.trim(), "No problems.", run.stdout + run.stderr);
  });
}

test("the rate-limiter example names its plan on the Plan vs actual view and shows each drift once, with the finding on the verdict it is about", () => {
  const ins = parseInspection(readFileSync(join(MOD, "examples/inspect-rate-limiter/inspect-214.md"), "utf8"));
  const view = ins.views.find((v) => v.verdictKind === "plan");
  assert.ok(view.plan, "the view carries a \"- plan:\" line, as the guide asks");
  assert.deepEqual(planReference(ins, view, { now: Date.parse("2026-12-21") }), { title: "Rate limits move to the gateway", version: 2, approved: "12 Dec", steps: [1], stepsText: "step 1 of 3", of: 3 });
  const col = driftColumn(ins, emptyInspectionSession(), view);
  const pairs = col.groups.flatMap((g) => g.items.map((x) => [x.objectId, x.finding?.id ?? null]));
  assert.deepEqual(pairs, [["gateway.limiter", "F3"], ["(gateway.limiter -> counters)[0]", "F2"], ["gateway.overrides", "F5"]], "per path and per log line are two drifts, each shown once");
});

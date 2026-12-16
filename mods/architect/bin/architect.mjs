#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parsePlan } from "../core/plan.js";
import { lintPlan, formatIssues, lintSummary, hasErrors } from "../core/lint.js";
import { themeFileText } from "../core/theme.js";
import { ARIAL_FONTS, assembleD2Input, d2Args, parseD2Output, postProcessSvg, rsvgArgs } from "../core/render.js";
import { parseHits } from "../core/hits.js";
import { openTabArgs } from "../core/open.js";
import { skeletonPlan } from "../core/skeleton.js";

const MOD_DIR = resolve(dirname(realpathSync(fileURLToPath(import.meta.url))), "..");
const DEFAULT_PLAN = ".architect/plan.md";

const USAGE = `Usage: architect <command> [plan] [options]

Commands:
  check [plan]              lint the plan (exit 1 on errors) [--json]
  render [plan] --out <dir> write V1.svg/.png… per view so you can look at your diagrams [--light] [--scale N]
  open [plan]               open the plan in Herdr's Plan tab [--dry-run]
  init [plan]               write a skeleton plan [--force]
  guide                     print the path of the authoring guide (AGENTS.md)
  setup                     link ~/.local/bin/architect and install the Claude Code skill

The plan defaults to ./${DEFAULT_PLAN}.`;

export function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out" || a === "--scale") opts[a.slice(2)] = argv[++i];
    else if (a.startsWith("--out=") || a.startsWith("--scale=")) { const [k, v] = a.slice(2).split("="); opts[k] = v; }
    else if (a === "--json" || a === "--light" || a === "--dry-run" || a === "--force" || a === "--help" || a === "-h") opts[a.replace(/^-+/, "")] = true;
    else if (a.startsWith("-")) throw new UsageError(`Unknown option ${a}.`);
    else opts._.push(a);
  }
  return opts;
}

class UsageError extends Error {}

function findTool(envName, name, fallbacks) {
  if (process.env[envName]) return existsSync(process.env[envName]) ? process.env[envName] : null;
  for (const dir of (process.env.PATH ?? "").split(":").filter(Boolean)) if (existsSync(join(dir, name))) return join(dir, name);
  return fallbacks.find((p) => existsSync(p)) ?? null;
}

const tools = {
  d2: () => findTool("ARCHITECT_D2", "d2", ["/opt/homebrew/bin/d2", "/usr/local/bin/d2"]),
  rsvg: () => findTool("ARCHITECT_RSVG", "rsvg-convert", ["/opt/homebrew/bin/rsvg-convert", "/usr/local/bin/rsvg-convert"]),
  herdrApp: () => findTool("ARCHITECT_HERDR_APP", "herdr-app", [join(process.env.HOME ?? "", ".local/bin/herdr-app")]),
};

function availableFonts() {
  return [ARIAL_FONTS.regular, ARIAL_FONTS.bold, ARIAL_FONTS.italic, ARIAL_FONTS.semibold].every((p) => existsSync(p))
    ? { ...ARIAL_FONTS, mono: existsSync(ARIAL_FONTS.mono) ? ARIAL_FONTS.mono : null }
    : null;
}

function readPlan(planPath) {
  if (!existsSync(planPath)) throw new UsageError(`No plan at ${planPath}. Write one with "architect init" or pass its path.`);
  return parsePlan(readFileSync(planPath, "utf8"));
}

/** Compiles every view with d2. Returns {facts, svgs} keyed by view id. */
export function compileViews(plan, { d2, dark = true, fonts = availableFonts() } = {}) {
  const theme = themeFileText({}, { dark });
  const classes = readFileSync(join(MOD_DIR, "d2/classes.d2"), "utf8");
  const facts = {}, svgs = {};
  for (const view of plan.views) {
    if (!view.d2BlockCount) continue;
    const input = assembleD2Input({ theme, classes, source: view.source });
    const run = spawnSync(d2, d2Args({ input: "-", output: "-", fonts }), { input: input.text, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (run.error) throw run.error;
    const diagnostics = parseD2Output(run.stderr, { sourceStartLine: input.sourceStartLine, planLine: view.sourceLine });
    if (run.status === 0) {
      svgs[view.id] = postProcessSvg(run.stdout, { fonts });
      facts[view.id] = { diagnostics, hits: parseHits(svgs[view.id]) };
    } else {
      if (!diagnostics.some((d) => d.severity === "error")) diagnostics.push({ severity: "error", line: null, planLine: null, message: `d2 exited with code ${run.status}` });
      facts[view.id] = { diagnostics };
    }
  }
  return { facts, svgs };
}

function requireD2() {
  const d2 = tools.d2();
  if (!d2) throw new UsageError("d2 is not installed. Install it (brew install d2) and run the command again.");
  return d2;
}

function check(planPath, opts, out) {
  const plan = readPlan(planPath);
  const { facts } = compileViews(plan, { d2: requireD2() });
  const issues = lintPlan(plan, facts);
  if (opts.json) out.log(JSON.stringify({ plan: planPath, issues }, null, 2));
  else {
    for (const line of formatIssues(issues, relative(process.cwd(), planPath) || planPath)) out.log(line);
    out.log(lintSummary(issues));
  }
  return hasErrors(issues) ? 1 : 0;
}

function render(planPath, opts, out) {
  if (!opts.out) throw new UsageError("render needs --out <dir>, the folder to write the images to.");
  const plan = readPlan(planPath);
  const fonts = availableFonts();
  const { facts, svgs } = compileViews(plan, { d2: requireD2(), dark: !opts.light, fonts });
  const dir = resolve(opts.out);
  mkdirSync(dir, { recursive: true });
  const rsvg = tools.rsvg();
  const scale = Number(opts.scale ?? 2);
  let failed = 0;
  if (!rsvg) out.err("rsvg-convert is not installed: writing SVG only. Install librsvg for PNGs.");
  for (const view of plan.views) {
    const svg = svgs[view.id];
    if (!svg) {
      failed++;
      const msgs = (facts[view.id]?.diagnostics ?? []).filter((d) => d.severity === "error").map((d) => d.message);
      out.err(`${view.id} "${view.title}" was not rendered: ${msgs.join("; ") || "no d2 block"}`);
      continue;
    }
    const svgPath = join(dir, `${view.id}.svg`);
    writeFileSync(svgPath, svg);
    let written = svgPath;
    if (rsvg) {
      const pngPath = join(dir, `${view.id}.png`);
      const run = spawnSync(rsvg, rsvgArgs({ input: "-", output: pngPath, scale }), { input: postProcessSvg(svg, { fonts: null, stripMasks: true }), encoding: "utf8" });
      if (run.status === 0) written = pngPath;
      else out.err(`${view.id}: rsvg-convert failed: ${(run.stderr || run.error?.message || "").trim()}`);
    }
    out.log(`${view.id} ${written}`);
  }
  return failed ? 1 : 0;
}

function open(planPath, opts, out) {
  if (!existsSync(planPath)) throw new UsageError(`No plan at ${planPath}. Write one with "architect init" or pass its path.`);
  const args = openTabArgs({ plan: planPath, terminal: process.env.HC_TERMINAL_ID ?? null, cwd: process.cwd() });
  if (opts["dry-run"]) { out.log(JSON.stringify(["herdr-app", ...args])); return 0; }
  const app = tools.herdrApp();
  if (!app) throw new UsageError("herdr-app is not installed or not on PATH.");
  const run = spawnSync(app, args, { encoding: "utf8" });
  if (run.stdout) out.log(run.stdout.trim());
  if (run.status !== 0) out.err((run.stderr || run.error?.message || `herdr-app exited with code ${run.status}`).trim());
  return run.status === 0 ? 0 : 1;
}

function init(planPath, opts, out) {
  if (existsSync(planPath) && !opts.force) throw new UsageError(`${planPath} already exists. Pass --force to overwrite it.`);
  mkdirSync(dirname(planPath), { recursive: true });
  writeFileSync(planPath, skeletonPlan());
  out.log(`Wrote ${planPath}. Read the guide (architect guide), fill it in, then run architect check.`);
  return 0;
}

function guide(_planPath, _opts, out) {
  const path = join(MOD_DIR, "AGENTS.md");
  out.log(path);
  if (!existsSync(path)) out.err("The guide is not there yet: this install has no AGENTS.md.");
  return 0;
}

function statOrNull(path) {
  try { return lstatSync(path); } catch { return null; }
}

/** Finishes an install of which only the mod folder was copied. Leaves files of the same name alone when they are not ours. */
function setup(_planPath, _opts, out) {
  const home = process.env.HOME;
  if (!home) throw new UsageError("HOME is not set.");
  const bin = join(MOD_DIR, "bin/architect.mjs");
  const binDir = join(home, ".local/bin"), link = join(binDir, "architect");
  const current = statOrNull(link);
  if (current && !(current.isSymbolicLink() && readlinkSync(link).endsWith("/architect/bin/architect.mjs"))) {
    out.log(`note: ${link} is another program, left as it is. Run architect as: node ${bin}`);
  } else {
    chmodSync(bin, 0o755);
    mkdirSync(binDir, { recursive: true });
    if (current) rmSync(link);
    symlinkSync(bin, link);
    out.log(`linked ${link} -> ${bin}`);
  }

  const claude = process.env.CLAUDE_CONFIG_DIR || join(home, ".claude");
  const skillDir = join(claude, "skills/architect"), skill = join(skillDir, "SKILL.md");
  const there = statOrNull(skillDir);
  if (!existsSync(claude)) out.log(`note: no Claude Code folder at ${claude}, so the /architect skill was not installed`);
  else if (there?.isSymbolicLink()) out.log(`note: ${skillDir} is a link, left as it is`);
  else if (there && !(existsSync(skill) && readFileSync(skill, "utf8").includes("architect guide"))) out.log(`note: ${skillDir} is another skill, left as it is`);
  else {
    mkdirSync(skillDir, { recursive: true });
    copyFileSync(join(MOD_DIR, "skill/SKILL.md"), skill);
    out.log(`installed the /architect skill in ${skillDir}`);
  }

  if (!tools.d2()) out.log("note: d2 is not installed; diagrams need it (brew install d2)");
  if (!tools.rsvg()) out.log("note: rsvg-convert is not installed; PNG output and sharp zoom need it (brew install librsvg)");
  if (!(process.env.PATH ?? "").split(":").includes(binDir)) out.log(`note: ${binDir} is not on your PATH, so the architect command will not be found`);
  return 0;
}

const COMMANDS = { check, render, open, init, guide, setup };

/** Runs the CLI and returns the exit code. `out` collects output: {log(line), err(line)}. */
export function main(argv, out = { log: (s) => console.log(s), err: (s) => console.error(s) }) {
  try {
    const opts = parseArgs(argv);
    const [command, plan] = opts._;
    if (!command || opts.help || opts.h) { out.log(USAGE); return command || opts.help || opts.h ? 0 : 2; }
    const fn = COMMANDS[command];
    if (!fn) throw new UsageError(`Unknown command "${command}".\n${USAGE}`);
    return fn(resolve(plan ?? DEFAULT_PLAN), opts, out);
  } catch (e) {
    if (e instanceof UsageError) { out.err(e.message); return 2; }
    throw e;
  }
}

const invokedDirectly = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) process.exitCode = main(process.argv.slice(2));

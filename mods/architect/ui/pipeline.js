// Runs d2 and rsvg-convert for the Plan tab. Everything that is not a process spawn or file IO lives in core/.
import { exec } from "herdr";
import { assembleD2Input, d2Args, parseD2Output, postProcessSvg, rsvgArgs, shortHash } from "../core/render.js";
import { parseHits } from "../core/hits.js";
import { readText, writeText, exists, appRelative } from "./files.js";

const CANDIDATES = {
  d2: ["d2", "/opt/homebrew/bin/d2", "/usr/local/bin/d2"],
  rsvg: ["rsvg-convert", "/opt/homebrew/bin/rsvg-convert", "/usr/local/bin/rsvg-convert"],
};

async function findTool(names) {
  for (const name of names) {
    try {
      const r = await exec(name, ["--version"], { timeout: 10000 });
      if (r.code === 0) return name;
    } catch { /* not installed under this name */ }
  }
  return null;
}

/** Which renderers are installed: {d2: command|null, rsvg: command|null}. */
export async function probeTools() {
  const [d2, rsvg] = await Promise.all([findTool(CANDIDATES.d2), findTool(CANDIDATES.rsvg)]);
  return { d2, rsvg };
}

/** Whether agents can run `architect`: false after an install that only copied the mod folder. */
export async function hasCommand() {
  try {
    return (await exec("sh", ["-c", 'command -v architect >/dev/null 2>&1 || test -x "$HOME/.local/bin/architect"'], { timeout: 10000 })).code === 0;
  } catch { return true; }
}

/** Where a view's renders go: one content-hashed name per input, because image() caches by path (SPIKE.md 4). */
function baseFor(rendersDir, inputText) {
  return rendersDir + "/" + shortHash(inputText);
}

/**
 * Compiles one view with d2, or reuses the earlier render of the same input.
 * Returns {ok, hash, diagnostics, svgPath (app-relative), hits} or {ok: false, diagnostics} when d2 failed.
 */
export async function compileView({ view, theme, classes, rendersDir, d2 }) {
  const input = assembleD2Input({ theme, classes, source: view.source });
  const base = baseFor(rendersDir, input.text);
  const hash = base.slice(base.lastIndexOf("/") + 1);
  const where = { sourceStartLine: input.sourceStartLine, planLine: view.sourceLine };
  let meta = null;
  const metaText = await readText(base + ".json");
  if (metaText) { try { meta = JSON.parse(metaText); } catch { meta = null; } }
  let svg = meta?.ok ? await readText(base + ".svg") : null;
  if (!meta || (meta.ok && !svg)) {
    await writeText(base + ".d2", input.text);
    let run;
    try {
      run = await exec(d2, d2Args({ input: base + ".d2", output: "-" }), { timeout: 60000 });
    } catch (e) {
      return { ok: false, hash, diagnostics: [{ severity: "error", line: null, planLine: null, message: "d2 could not run: " + String(e?.message ?? e) }] };
    }
    meta = { ok: run.code === 0, stderr: run.stderr ?? "", code: run.code };
    if (meta.ok) {
      svg = postProcessSvg(run.stdout);
      await writeText(base + ".svg", svg);
    }
    await writeText(base + ".json", JSON.stringify(meta));
  }
  const diagnostics = parseD2Output(meta.stderr, where);
  if (!meta.ok) {
    if (!diagnostics.some((d) => d.severity === "error")) diagnostics.push({ severity: "error", line: null, planLine: null, message: `d2 exited with code ${meta.code}` });
    return { ok: false, hash, diagnostics };
  }
  const hits = parseHits(svg);
  return { ok: true, hash, diagnostics, svgPath: appRelative(base + ".svg"), hits, base };
}

/** The largest PNG side we let rsvg-convert produce; big boards stay sharp enough without 17k-pixel PNGs (SPIKE.md F). */
const MAX_PNG_SIDE = 9000;

export function pngScale(wanted, viewBox) {
  if (!viewBox) return wanted;
  const side = Math.max(viewBox.w, viewBox.h);
  return Math.max(1, Math.min(wanted, Math.floor(MAX_PNG_SIDE / side)));
}

/** Rasterises a compiled view at a scale; returns the app-relative PNG path or null when rsvg failed. */
export async function rasterise({ compiled, scale, rsvg }) {
  const png = `${compiled.base}@${scale}x.png`;
  if (await exists(png)) return appRelative(png);
  const flat = compiled.base + ".flat.svg";
  if (!(await exists(flat))) {
    const svg = await readText(compiled.base + ".svg");
    if (!svg) return null;
    await writeText(flat, postProcessSvg(svg, { fonts: null, stripMasks: true }));
  }
  try {
    const run = await exec(rsvg, rsvgArgs({ input: flat, output: png, scale }), { timeout: 120000 });
    return run.code === 0 ? appRelative(png) : null;
  } catch {
    return null;
  }
}

/** Removes renders nobody looked at for a week, so the data folder does not grow without end. */
export async function pruneRenders(rendersDir) {
  try { await exec("find", [rendersDir, "-type", "f", "-mtime", "+7", "-delete"]); } catch { /* best effort */ }
}

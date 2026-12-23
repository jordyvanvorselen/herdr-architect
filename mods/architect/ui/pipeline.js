// Runs d2 and rsvg-convert for the Plan tab. Everything that is not a process spawn or file IO lives in core/.
import { exec } from "herdr";
import { assembleD2Input, d2Args, parseD2Output, postProcessSvg, rsvgArgs, shortHash } from "../core/render.js";
import { locateFonts, locateTools, runSearch } from "../core/tools.js";
import { parseHits } from "../core/hits.js";
import { readText, writeText, exists, appRelative } from "./files.js";

const run = ({ command, args, timeout }) => exec(command, args, { timeout });

const memory = {};
let probed = null; // one probe per source version, shared by copies

/** What this machine draws with: {d2: path|null, rsvg: path|null, fonts: font set|null}. */
export async function probeTools() {
  const tools = await (probed ??= probe());
  // Look again on the next open, so installing a missing tool and reopening the tab is enough.
  if (!tools.d2 || !tools.rsvg) probed = null;
  return tools;
}

async function probe() {
  const { d2, rsvg, fcMatch } = await runSearch(locateTools({ loginShell: true, memory }), run);
  return { d2, rsvg, fonts: d2 ? await runSearch(locateFonts({ fcMatch }), run) : null };
}

/** Runs d2. When it is gone, as after a version manager's upgrade, finds the new one and tries once more. */
async function runD2(d2, args) {
  const options = { timeout: 60000 };
  try {
    return await exec(d2, args, options);
  } catch (e) {
    if ((await probed)?.d2 === d2) probed = null;
    const now = (await probeTools()).d2;
    if (!now || now === d2) throw e;
    return await exec(now, args, options);
  }
}

/** Whether agents can run `architect`: false after an install that only copied the mod folder. */
export async function hasCommand() {
  try {
    return (await exec("sh", ["-c", 'command -v architect >/dev/null 2>&1 || test -x "$HOME/.local/bin/architect"'], { timeout: 10000 })).code === 0;
  } catch { return true; }
}

/** Where a view's renders go: one content-hashed name per input and font set, because image() caches by path (SPIKE.md 4). */
function baseFor(rendersDir, inputText, fonts) {
  return rendersDir + "/" + shortHash(inputText, JSON.stringify(fonts));
}

/**
 * Compiles one view with d2, or reuses the earlier render of the same input.
 * Returns {ok, hash, diagnostics, svgPath (app-relative), hits} or {ok: false, diagnostics} when d2 failed.
 */
export async function compileView({ view, theme, classes, rendersDir, d2, fonts }) {
  const input = assembleD2Input({ theme, classes, source: view.source });
  const base = baseFor(rendersDir, input.text, fonts);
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
      run = await runD2(d2, d2Args({ input: base + ".d2", output: "-", fonts }));
    } catch (e) {
      return { ok: false, hash, diagnostics: [{ severity: "error", line: null, planLine: null, message: "d2 could not run: " + String(e?.message ?? e) }] };
    }
    meta = { ok: run.code === 0, stderr: run.stderr ?? "", code: run.code };
    if (meta.ok) {
      svg = postProcessSvg(run.stdout, { fonts });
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
    probed = null; // it may have moved: the next open looks again, and until then the SVG is shown
    return null;
  }
}

/** Removes renders nobody looked at for a week, so the data folder does not grow without end. */
export async function pruneRenders(rendersDir) {
  try { await exec("find", [rendersDir, "-type", "f", "-mtime", "+7", "-delete"]); } catch { /* best effort */ }
}

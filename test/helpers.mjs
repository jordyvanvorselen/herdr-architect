import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../mods/architect/bin/architect.mjs";
import { locateTools, runSearchSync } from "../mods/architect/core/tools.js";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const MOD = join(ROOT, "mods/architect");
export const FIXTURES = join(ROOT, "test/fixtures");

export { run };

/** The tools installed on this machine. */
export const locate = () => runSearchSync(locateTools(), (r) => run(r));

export function fixture(path) {
  return readFileSync(join(FIXTURES, path), "utf8");
}

export function planText({
  title = "# Export events as CSV",
  goal = "> Goal: Operators download event history without slowing the pipeline.",
  decisions = "## Decisions\n\n### D1: Where should the export run?\n- (recommended) In a background job\n- Inline in the request\n",
  views = "## Views\n\n### What changes: Exports run as jobs beside the pipeline\n\`\`\`d2\napi: API {class: [service; changed]}\nworker: Worker {class: [service; new]}\napi -> worker: enqueues export {class: new}\n\`\`\`\n",
  steps = "## Steps\n\n1. Build the worker\n   - touches: worker\n   - pr: A\n2. Expose the endpoint\n   - depends: 1\n   - touches: api\n",
  risks = "## Risks\n- Large installations have millions of events.\n",
} = {}) {
  return [title, goal, decisions, views, steps, risks].filter((s) => s !== null).join("\n\n") + "\n";
}

export function hitsOf(...regions) {
  return {
    viewBox: { x: 0, y: 0, w: 100, h: 100 },
    regions: regions.map((r) => ({ kind: "shape", classes: [], label: r.id, box: { x: 0, y: 0, w: 10, h: 10 }, labelBox: null, ...r })),
  };
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assembleD2Input, d2Args } from "../mods/architect/core/render.js";
import { themeFileText, themeRoles } from "../mods/architect/core/theme.js";
import { MOD } from "./helpers.mjs";

const d2 = ["/opt/homebrew/bin/d2", "/usr/local/bin/d2"].find((p) => existsSync(p));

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

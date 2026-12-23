import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fakeGhWanted } from "../mods/architect/ui/fake-gh.js";
import { openProps } from "../mods/architect/core/open.js";
import { MOD } from "./helpers.mjs";

test("the fake gh is only ever used by a tab opened through the test route", () => {
  assert.equal(fakeGhWanted({ debug: true, simulate: "fake-gh" }), true);
  assert.equal(fakeGhWanted({ simulate: "fake-gh" }), false, "simulate alone is not enough");
  assert.equal(fakeGhWanted({ debug: "true", simulate: "fake-gh" }), false, "debug must be the boolean true, not text that looks like it");
  assert.equal(fakeGhWanted({ debug: true, simulate: "fake-gh" }, false), false, "the tab's own reading of debug must agree");
  assert.equal(fakeGhWanted(null), false);
});

test("nothing a person can open passes debug: not architect open, not the palette", () => {
  const props = openProps({ plan: "/w/.architect/inspect-412.md", terminal: "t1", cwd: "/w" });
  assert.equal(fakeGhWanted({ ...props }), false);
  assert.equal("debug" in props, false, "architect open must never open a tab in test mode");
  const mod = JSON.parse(readFileSync(join(MOD, "mod.json"), "utf8"));
  for (const entry of mod.palette ?? []) {
    assert.equal(fakeGhWanted(entry.args?.props ?? {}), false, `palette entry "${entry.title}" must not open a tab in test mode`);
    assert.equal("debug" in (entry.args?.props ?? {}), false);
  }
});

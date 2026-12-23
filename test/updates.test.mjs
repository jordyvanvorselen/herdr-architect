import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CHECK_EVERY_MS, UPDATING_FOR_MS, availableUpdate, changelogSections, checkDue, installedVersion, noteBlocks, notesBetween, parseUpdateState, releaseVersion,
  updateTask, whatsNew,
} from "../mods/architect/core/updates.js";
import { readableOn } from "../mods/architect/core/theme.js";
import { Updater } from "../mods/architect/ui/updater.js";
import { MOD, ROOT } from "./helpers.mjs";

const CHANGELOG = "# Changelog\n\n## 0.10.0 (2027-01-02)\n\n- Ten\n\n## 0.9.0 (2027-01-01)\n\n- Nine\n\n### Fixed\n- A bug\n\n## 0.8.0\n\n- Eight\n";
const NOW = 1_800_000_000_000;
const state = (s = {}) => ({ ...parseUpdateState(null), ...s });

describe("the shipped changelog", () => {
  test("starts with the version in package.json, because the installed mod reads its own version and notes from it", () => {
    const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    const changelog = readFileSync(join(MOD, "CHANGELOG.md"), "utf8");
    assert.equal(installedVersion(changelog), version, "add a \"## " + version + " (date)\" section at the top of mods/architect/CHANGELOG.md");
    assert.ok(changelogSections(changelog)[0].body, "the What's New tab would be empty");
  });
});

describe("release notes", () => {
  test("cover every version the person skipped, compared as numbers so 0.10 comes after 0.9", () => {
    assert.deepEqual(notesBetween(CHANGELOG, { from: "0.8.0", to: "0.10.0" }).map((s) => s.version), ["0.10.0", "0.9.0"]);
  });

  test("cover only the new version when the previous one is unknown", () => {
    assert.deepEqual(notesBetween(CHANGELOG, { to: "0.10.0" }), [{ version: "0.10.0", date: "2027-01-02", body: "- Ten" }]);
  });

  test("keep subheadings inside their version", () => {
    assert.match(notesBetween(CHANGELOG, { to: "0.9.0" })[0].body, /### Fixed\n- A bug$/);
  });
});

test("a headline is told apart from its detail, because bold alone does not show in every interface font", () => {
  assert.deepEqual(noteBlocks("Intro.\n\n- **Big thing.** It does `x`.\n- **Small thing.**\n- Fixed: a\n- Fixed: b"), [
    { text: "Intro.\n" },
    { headline: "Big thing", detail: "It does `x`." },
    { headline: "Small thing", detail: "" },
    { text: "- Fixed: a\n- Fixed: b" },
  ]);
});

test("bold words that start a sentence stay in it, or the detail would begin halfway", () => {
  assert.deepEqual(noteBlocks("- **Large pull requests** get an overview."), [{ text: "- **Large pull requests** get an overview." }]);
});

describe("the version GitHub names", () => {
  test("must be plain numbers, because it ends up in a shell command an agent runs", () => {
    assert.equal(releaseVersion({ tag_name: "v0.3.0" }), "0.3.0");
    for (const tag_name of ["v0.3.0; rm -rf ~", "v0.3.0-beta", "latest", undefined]) assert.equal(releaseVersion({ tag_name }), null);
    assert.equal(releaseVersion(null), null);
  });

  test("is only offered when it is newer than the installed one", () => {
    assert.equal(availableUpdate(state({ latest: "0.9.0" }), "0.10.0", NOW), null);
    assert.equal(availableUpdate(state({ latest: "0.10.0" }), "0.10.0", NOW), null);
    assert.deepEqual(availableUpdate(state({ latest: "0.10.0" }), "0.9.0", NOW), { version: "0.10.0", updating: false });
  });

  test("is asked for once a day, and again after the clock was set back", () => {
    assert.ok(checkDue(state(), NOW));
    assert.ok(!checkDue(state({ checkedAt: NOW - CHECK_EVERY_MS + 1 }), NOW));
    assert.ok(checkDue(state({ checkedAt: NOW - CHECK_EVERY_MS }), NOW));
    assert.ok(checkDue(state({ checkedAt: NOW + 1000 }), NOW));
  });
});

test("an update that never arrives is offered again, so a closed agent tab does not leave the label on Updating", () => {
  const s = state({ latest: "0.10.0", updating: { version: "0.10.0", at: NOW } });
  assert.equal(availableUpdate(s, "0.9.0", NOW + UPDATING_FOR_MS - 1).updating, true);
  assert.equal(availableUpdate(s, "0.9.0", NOW + UPDATING_FOR_MS).updating, false);
});

test("a damaged state file reads as no state", () => {
  for (const text of [null, "", "{", "[]", '{"seen":"$(x)","checkedAt":"soon","updating":{"version":"1"}}']) {
    assert.deepEqual(parseUpdateState(text), { seen: null, latest: null, checkedAt: null, updating: null });
  }
});

describe("What's New", () => {
  const at = { usedBefore: true, now: NOW };

  test("takes the front only right after the person pressed the update label; any other update must not cover a plan", () => {
    const asked = state({ seen: "0.9.0", updating: { version: "0.10.0", at: NOW - 60_000 } });
    assert.deepEqual(whatsNew(asked, "0.10.0", at).show, { from: "0.9.0", to: "0.10.0", focus: true });
    assert.equal(whatsNew(state({ seen: "0.9.0" }), "0.10.0", at).show.focus, false);
  });

  test("greets someone who used a version from before it existed, but not a new install", () => {
    assert.deepEqual(whatsNew(state(), "0.10.0", at).show, { from: null, to: "0.10.0", focus: false });
    const fresh = whatsNew(state(), "0.10.0", { usedBefore: false, now: NOW });
    assert.equal(fresh.show, null);
    assert.equal(fresh.state.seen, "0.10.0", "or the next tab would take them for an old user");
  });

  test("stays away after going back to an older version", () => {
    assert.equal(whatsNew(state({ seen: "0.10.0" }), "0.9.0", at), null);
  });
});

describe("the update task", () => {
  test("names the exact release, so the agent does not install unreleased work from main", () => {
    const task = updateTask({ from: "0.9.0", to: "0.10.0" });
    assert.match(task, /git clone --depth 1 --branch v0\.10\.0 https:\/\/github\.com\/jordyvanvorselen\/herdr-architect\.git/);
    assert.doesNotMatch(task, /HERDR_APP_HOME/);
  });

  test("updates the Herdr that asked when its folder is not the usual one", () => {
    assert.match(updateTask({ from: "0.9.0", to: "0.10.0", home: "/it's here" }), /HERDR_APP_HOME='\/it'\\''s here' \.\/scripts\/install\.sh/);
  });
});

test("the label's text is readable on the yellow of dark and light themes", () => {
  assert.equal(readableOn("#f9e2af"), "#000000");
  assert.equal(readableOn("#7a5000"), "#ffffff");
});

/** One computer with a state file that, like Herdr's writeTextFile, refuses a write based on an old text. */
function computer({ installed = "0.9.0", saved = null, usedBefore = true, latest = "v0.10.0" } = {}) {
  const c = { installed, text: saved && JSON.stringify(saved), now: NOW, asked: 0, allowed: true, opened: [], tasks: [], latest };
  const io = {
    home: null, now: () => c.now,
    readChangelog: async () => CHANGELOG.slice(CHANGELOG.indexOf("## " + c.installed)),
    readState: async () => c.text,
    writeState: async (text, expected) => { if (expected !== c.text) throw new Error("stale"); c.text = text; },
    checksAllowed: () => c.allowed,
    latestRelease: async () => { c.asked++; if (!c.latest) throw new Error("offline"); return { tag_name: c.latest }; },
    usedBefore: async () => usedBefore,
    openWhatsNew: async (n) => { c.opened.push(n); },
    startAgent: async (task) => { if (c.broken) throw new Error("no agent"); c.tasks.push(task); },
  };
  c.tab = async () => { const u = new Updater(io); await u.showNews(); await u.check(); return u; };
  return c;
}

describe("tabs following updates", () => {
  test("the whole round: offered, updated from the label, then the notes once and no label", async () => {
    const c = computer({ saved: { seen: "0.9.0" } });
    const before = await c.tab();
    assert.deepEqual(before.offer(), { version: "0.10.0", updating: false });
    await before.update();
    assert.equal(before.offer().updating, true);
    assert.equal(c.tasks.length, 1);

    c.installed = "0.10.0";
    const after = await c.tab();
    assert.deepEqual(c.opened, [{ from: "0.9.0", to: "0.10.0", focus: true }]);
    assert.equal(after.offer(), null);
    await c.tab();
    assert.equal(c.opened.length, 1);
  });

  test("two tabs reloaded by the same update open the notes once", async () => {
    const c = computer({ installed: "0.10.0", saved: { seen: "0.9.0" } });
    await Promise.all([c.tab(), c.tab()]);
    assert.equal(c.opened.length, 1);
  });

  test("pressing the label in two tabs starts one agent", async () => {
    const c = computer({ saved: { seen: "0.9.0" } });
    const [a, b] = [await c.tab(), await c.tab()];
    await Promise.all([a.update(), b.update()]);
    assert.equal(c.tasks.length, 1);
  });

  test("when no agent can start, the label comes back instead of claiming to update", async () => {
    const c = computer({ saved: { seen: "0.9.0" } });
    const tab = await c.tab();
    c.broken = true;
    await assert.rejects(tab.update(), /no agent/);
    assert.equal(tab.offer().updating, false);
  });

  test("a second tab the same day does not ask GitHub again", async () => {
    const c = computer();
    await c.tab();
    assert.ok((await c.tab()).offer());
    assert.equal(c.asked, 1);
  });

  test("offline shows nothing and does not use up the day's check", async () => {
    const c = computer({ latest: null });
    assert.equal((await c.tab()).offer(), null);
    c.latest = "v0.10.0";
    assert.ok((await c.tab()).offer());
  });

  test("nothing goes online when Herdr's own update checks are off", async () => {
    const c = computer();
    c.allowed = false;
    await c.tab();
    assert.equal(c.asked, 0);
  });
});

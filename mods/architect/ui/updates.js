// The update notice, wired to Herdr.
import { appHome, exec, home, knownAgents, notify, run, spaces, updates, writeTextFile } from "herdr";
import { LATEST_RELEASE_URL, REPO_URL } from "../core/updates.js";
import { readableOn } from "../core/theme.js";
import { MOD_NAME } from "../core/open.js";
import { DATA_ROOT, MOD_DIR, ensureDir, readText } from "./files.js";
import { Updater } from "./updater.js";
import { div, h_flex, dot } from "./style.js";

// An install copies many files and each one reloads the tab, which ends the wait of the copy before it.
const SETTLE_MS = 2500;
const LOOK_AGAIN_MS = 60 * 60 * 1000;

function herdrIo({ agent, simulate }) {
  const path = DATA_ROOT() + (simulate ? "/updates-debug.json" : "/updates.json");
  const usual = home() + "/.config/herdr-app";
  return {
    home: appHome() === usual ? null : appHome(),
    now: () => Date.now(),
    readChangelog: () => readText(MOD_DIR() + "/CHANGELOG.md"),
    readState: () => readText(path),
    writeState: async (text, expected) => { await ensureDir(DATA_ROOT()); await writeTextFile(path, text, expected); },
    checksAllowed: () => simulate || updates()?.mode !== "off",
    async latestRelease() {
      if (simulate) return { tag_name: "v99.0.0" };
      const r = await fetch(LATEST_RELEASE_URL, { headers: { Accept: "application/vnd.github+json", "User-Agent": "herdr-architect" } });
      return r.ok ? await r.json() : null;
    },
    async usedBefore() {
      const r = await exec("find", [DATA_ROOT(), "-mindepth", "1", "-maxdepth", "1", "-type", "d", "-mmin", "+10"]);
      return r.stdout.trim() !== "";
    },
    openWhatsNew: ({ from, to, focus }) => run("tab.new", { name: "What's New", mod: MOD_NAME, props: { open: "whats-new", from, to }, focus }),
    async startAgent(task) {
      if (simulate) { notify({ title: "Test mode: no agent started", body: task }); return; }
      const installed = (await knownAgents()).filter((a) => a.installed);
      const chosen = installed.find((a) => a.key === agent()) ?? installed[0];
      if (!chosen) throw new Error(`No agent was found to do it. Follow "Update" in ${REPO_URL}/blob/main/docs/install.md`);
      const tab = { name: "Update architect", argv: chosen.run, task };
      const here = spaces().filter((s) => !s.machine);
      const space = here.find((s) => s.active) ?? here[0];
      if (space) run("tab.new", { ...tab, space: space.id });
      else run("space.new", { ...tab, machine: "" });
    },
  };
}

/** Follows updates for as long as `tab` is open. */
export function followUpdates(tab, cx, { simulate = false } = {}) {
  const updater = new Updater(herdrIo({ agent: () => tab.originState().agent?.program?.key, simulate }));
  cx.spawn(async (cx) => {
    await cx.sleep(SETTLE_MS);
    if (tab.closed) return;
    try { await updater.showNews(); } catch { /* the next tab shows it */ }
    while (!tab.closed) {
      try { await updater.check(); } catch { /* an update notice is never worth an error */ }
      cx.notify();
      await cx.sleep(LOOK_AGAIN_MS);
    }
  });
  return updater;
}

export function startUpdate(updater, cx) {
  cx.spawn(async (cx) => {
    try { await updater.update(); } catch (e) { notify({ title: "Update not started", body: String(e?.message ?? e), level: "error" }); }
    cx.notify();
  });
}

/** "0.3.0 available", or null when there is nothing to update to. */
export function updatePill(tab, t) {
  const offer = tab.updates?.offer();
  if (!offer) return null;
  const ink = readableOn(t.ansi3);
  const base = h_flex().id("update").flex_none().h(26).px(11).gap(7).items_center().rounded_full().bg(t.ansi3)
    .text_size(12).font_semibold().text_color(ink);
  if (offer.updating) return base.child(dot(ink, 6).loop("opacity", { from: 0.25, to: 1, period: 1000 })).child("Updating…");
  return base.cursor_pointer().hover((s) => s.opacity(0.88))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => startUpdate(tab.updates, cx))
    .child(`${offer.version} available`).child(div().opacity(0.75).child("Update"));
}

/** The same pill for screens without a footer. */
export function floatingUpdatePill(tab, t) {
  const pill = updatePill(tab, t);
  return pill && div().absolute().right(20).bottom(17).child(pill);
}

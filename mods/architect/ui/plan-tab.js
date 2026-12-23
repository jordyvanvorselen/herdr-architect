// The Plan tab: loads .architect/plan.md, renders its views, and keeps the review session.
import {
  props, theme, settings, agents, terminals, spaces, panes, hc, exec, notify, openOverlay, watchFolder,
  nextCommand, checking, readTextFile, window as appWindow,
} from "herdr";
import { parsePlan, planKey } from "../core/plan.js";
import { documentType } from "../core/inspection.js";
import { lintPlan } from "../core/lint.js";
import { themeFileText } from "../core/theme.js";
import { renderScaleForZoom, shortHash } from "../core/render.js";
import { composeReview, composeApproval, primaryAction, describeTarget } from "../core/review.js";
import { diffPlans } from "../core/diff.js";
import { canonicalObjectId } from "../core/hits.js";
import {
  parseSession, bumpVersion, baseVersion, chooseOption, upsertComment, removeComment, pruneDraft, recordSend,
  liveTarget, planPathForAgent, sendBlocker,
} from "../core/session.js";
import { zoomAt } from "../core/viewport.js";
import { addressOn, locateMachine } from "../core/machine.js";
import { MOD_NAME } from "../core/open.js";
import { ScrollHandle } from "gpui-base";
import { DATA_ROOT, MOD_DIR, ensureDir, readText, writeText, writeOutside, exists, dirname } from "./files.js";
import { probeTools, hasCommand, compileView, rasterise, pngScale, pruneRenders } from "./pipeline.js";
import { subscribe } from "./bus.js";
import { renderTab } from "./layout.js";
import { followUpdates, startUpdate } from "./updates.js";

const INBOX_MS = 100;

export class PlanTab {
  /** `path` and `machine` come from a tab that found this document and handed it over; otherwise the props name it. */
  init(view, cx, path = null, machine = undefined) {
    this.view = view;
    const p = props() ?? {};
    const docPath = path ?? p.plan ?? null;
    this.debug = p.debug === true;
    this.terminal = p.terminal || null;
    this.cwd = p.cwd || null;
    this.machine = null; // where the plan and its agent are; null: this computer
    this.readError = null;
    this.status = "init";
    this.compiled = {};
    this.png = {};
    this.zoom = {};
    this.hover = null;
    this.selectedStep = null;
    this.viewIndex = 0;
    this.showIssues = false;
    this.busy = null;
    this.gen = 0;
    this.size = null;
    this.handle = cx.focus_handle();
    this.sideScroll = ScrollHandle.new();
    this.candidates = null;
    if (docPath) this.usePlan(docPath);
    else this.status = "noplan";
    if (checking()) return;
    this.updates = followUpdates(this, cx, { simulate: this.debug && p.simulate === "update" });
    if (path && machine !== undefined) {
      this.usePlan(path, machine);
      this.terminal = addressOn(machine, this.terminal);
      this.start(cx);
    } else if (this.planPath) this.locate(cx);
    else this.discover(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        // After the tab was handed to the other document type, commands go to the face that took over.
        const face = this.closed ? this.view.face : this;
        if (face === this && this.closed) continue;
        await face?.command?.(c, cx);
        cx.notify();
      }
    });
  }

  usePlan(path, machine = null) {
    this.planPath = path;
    this.machine = machine;
    this.planDir = dirname(path);
    if (!this.cwd) this.cwd = dirname(this.planDir);
    this.key = planKey(path, machine);
    this.dataDir = DATA_ROOT() + "/" + this.key;
    this.rendersDir = this.dataDir + "/renders";
    this.restoreUi();
  }

  restoreUi() {
    try {
      const ui = JSON.parse(localStorage.getItem("ui:" + this.key) ?? "null");
      if (ui) { this.viewIndex = ui.view ?? 0; this.selectedStep = ui.step ?? null; }
    } catch { /* first open */ }
  }

  saveUi() {
    try { localStorage.setItem("ui:" + this.key, JSON.stringify({ view: this.viewIndex, step: this.selectedStep })); } catch { /* not fatal */ }
  }

  // ---------- startup, watching, loading ----------

  /** Finds the plan's machine before anything is read: the same path can hold another plan here. */
  locate(cx) {
    cx.spawn(async (cx) => {
      const look = () => locateMachine({ mod: MOD_NAME, terminal: this.terminal, cwd: this.cwd, spaces: spaces(), panes: panes(), terminals: terminals() });
      let found = look();
      // Just after Herdr starts, another machine's terminals can still be on their way.
      for (let i = 0; i < 12 && !found.sure; i++) { await cx.sleep(250); found = look(); }
      this.usePlan(this.planPath, found.machine);
      this.terminal = addressOn(found.machine, this.terminal);
      this.start(cx);
      cx.notify();
    });
  }

  start(cx) {
    this.status = "loading";
    this.inbox = subscribe(this.key);
    cx.timer.every(INBOX_MS, (cx) => {
      for (const msg of this.inbox.take()) this.accept(msg, cx);
    });
    cx.spawn(async (cx) => {
      await ensureDir(this.rendersDir);
      await ensureDir(this.dataDir + "/snapshots");
      this.session = this.readSession(await this.readSessionText());
      this.classes = await readText(MOD_DIR() + "/d2/classes.d2");
      this.tools = await probeTools();
      // Test hook: props {debug: true, simulate: "no-d2" | "no-rsvg"} stands in for an uninstalled tool.
      const sim = this.debug ? props()?.simulate : null;
      if (sim === "no-d2") this.tools = { ...this.tools, d2: null };
      if (sim === "no-rsvg") this.tools = { ...this.tools, rsvg: null };
      await this.load(cx, true);
      pruneRenders(this.rendersDir);
      this.watch(cx);
    });
  }

  /** The plan's text, null when there is no file, undefined when it could not be read (`readError` says why). */
  async readPlan() {
    if (!this.machine) return await readText(this.planPath);
    try {
      const text = await readTextFile(this.planPath, { on: this.machine });
      this.readError = null;
      return text;
    } catch (e) {
      this.readError = String(e?.message ?? e);
      return undefined;
    }
  }

  /** Whether the machine now holds something else than what was loaded; false when it can't be reached. */
  async hasNews() {
    const text = await this.readPlan();
    return text !== undefined && text !== this.text;
  }

  /** watchFolder only sees this computer, so a plan on another machine is read again every few seconds. */
  poll(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        await cx.sleep(appWindow()?.visible === false ? 10000 : 2500);
        if (this.closed) return;
        const before = this.readError;
        // load() cancels a render that is still running, so only call it for a new text.
        if (await this.hasNews()) await this.load(cx);
        else if (this.readError !== before) cx.notify();
      }
    });
  }

  async accept(msg, cx) {
    try { await this.receive(msg, cx); } catch { /* one bad message must not stop the tab listening */ }
    cx.notify();
  }

  readSession(text) {
    return parseSession(text);
  }

  /** The text of this tab's session file (the Inspection tab keeps its own file). */
  async readSessionText() {
    return readText(this.dataDir + "/" + this.sessionFile());
  }

  sessionFile() {
    return "state.json";
  }

  watch(cx) {
    if (this.machine) return this.poll(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        if (this.closed) return;
        try {
          this.pending = watchFolder(this.planDir);
          const paths = await this.pending;
          if (!paths.length) continue;
          // One write fires twice ~150 ms apart (SPIKE.md 5): wait for the second before reading.
          await cx.sleep(160);
        } catch {
          // No .architect folder yet: look again in a while, gently and only while the window shows.
          await cx.sleep(appWindow()?.visible === false ? 10000 : 2500);
        }
        await this.load(cx);
      }
    });
  }

  themeText() {
    return themeFileText(theme(), { dark: settings().dark !== false });
  }

  async load(cx, force = false) {
    const gen = ++this.gen;
    // A machine that can't be reached for a moment must not take away the plan someone is reviewing.
    const text = (await this.readPlan()) ?? (this.readError ? this.text : null);
    if (gen !== this.gen) return;
    if (text == null) {
      this.status = "missing";
      this.text = null;
      this.plan = null;
      cx.notify();
      return;
    }
    if (documentType(text) === "inspection" && this.view.adopt) { this.view.adopt("inspection", this.planPath, cx, this.machine); return; }
    const themeText = this.themeText();
    if (!force && text === this.text && themeText === this.lastTheme) return;
    this.text = text;
    this.lastTheme = themeText;
    this.plan = parsePlan(text);
    this.status = "ready";
    this.viewIndex = Math.max(0, Math.min(this.viewIndex, this.plan.views.length - 1));
    const next = pruneDraft(bumpVersion(this.session, shortHash(text)), this.plan);
    if (next !== this.session) { this.session = next; await this.saveSession(); }
    cx.notify();
    await this.compileAll(gen, themeText, cx);
    if (gen !== this.gen) return;
    this.lint();
    await this.computeDiff(gen, themeText);
    if (gen !== this.gen) return;
    cx.notify();
    await this.rasteriseAll(gen, cx);
  }

  async compileAll(gen, themeText, cx) {
    const views = this.plan.views;
    const active = views[this.viewIndex];
    const order = active ? [active, ...views.filter((v) => v !== active)] : views;
    const keep = new Set(views.map((v) => v.id));
    for (const id of Object.keys(this.compiled)) if (!keep.has(id)) delete this.compiled[id];
    for (const v of order) {
      let result;
      if (!v.d2BlockCount) result = { ok: false, noBlock: true, diagnostics: [] };
      else if (!this.tools?.d2) result = { ok: false, noD2: true, diagnostics: [] };
      else result = await compileView({ view: v, theme: themeText, classes: this.classes ?? "", rendersDir: this.rendersDir, d2: this.tools.d2, fonts: this.tools.fonts });
      if (gen !== this.gen) return;
      this.compiled[v.id] = { ...result, source: v.source };
      cx.notify();
      if (v === active) this.ensurePng(cx);
    }
  }

  lint() {
    const facts = {};
    for (const v of this.plan.views) {
      const c = this.compiled[v.id];
      if (!c || c.noD2 || c.noBlock) continue;
      facts[v.id] = { diagnostics: c.diagnostics, ...(c.ok ? { hits: c.hits } : {}) };
    }
    this.issues = lintPlan(this.plan, facts);
  }

  async computeDiff(gen, themeText) {
    const base = baseVersion(this.session);
    this.diff = null;
    this.baseVersion = base;
    if (base == null) return;
    const snap = await readText(`${this.dataDir}/snapshots/v${base}.md`);
    if (!snap || gen !== this.gen) return;
    const before = parsePlan(snap);
    const beforeHits = {}, afterHits = {};
    if (this.tools?.d2) {
      for (const v of before.views) {
        if (!v.d2BlockCount) continue;
        const r = await compileView({ view: v, theme: themeText, classes: this.classes ?? "", rendersDir: this.rendersDir, d2: this.tools.d2, fonts: this.tools.fonts });
        if (gen !== this.gen) return;
        if (r.ok) beforeHits[v.id] = r.hits;
      }
    }
    for (const v of this.plan.views) if (this.compiled[v.id]?.ok) afterHits[v.id] = this.compiled[v.id].hits;
    this.before = before;
    this.diff = diffPlans(before, this.plan, { beforeHits, afterHits });
  }

  // ---------- PNGs (sharper than image() of the SVG; SPIKE.md F) ----------

  wantedScale(view) {
    const c = this.compiled[view.id];
    if (!c?.ok) return 2;
    const shown = this.lastLayout?.[view.id]?.scale ?? 1;
    return pngScale(renderScaleForZoom(shown), c.hits.viewBox);
  }

  ensurePng(cx, view = this.plan?.views[this.viewIndex]) {
    if (!view || !this.tools?.rsvg) return;
    const c = this.compiled[view.id];
    if (!c?.ok) return;
    const scale = this.wantedScale(view);
    const have = this.png[c.hash] ?? {};
    if (have[scale] || have["busy" + scale]) return;
    have["busy" + scale] = true;
    this.png[c.hash] = have;
    cx.spawn(async (cx) => {
      const path = await rasterise({ compiled: c, scale, rsvg: this.tools.rsvg });
      delete have["busy" + scale];
      if (path) { have[scale] = path; cx.notify(); }
    });
  }

  async rasteriseAll(gen, cx) {
    if (!this.tools?.rsvg) return;
    for (const v of this.plan.views) {
      if (gen !== this.gen) return;
      const c = this.compiled[v.id];
      if (!c?.ok || this.png[c.hash]?.[2]) continue;
      const path = await rasterise({ compiled: c, scale: pngScale(2, c.hits.viewBox), rsvg: this.tools.rsvg });
      if (path) { (this.png[c.hash] ??= {})[pngScale(2, c.hits.viewBox)] = path; cx.notify(); }
      else { (this.png[c.hash] ??= {}).failed = true; cx.notify(); }
    }
  }

  /** The best picture for a compiled view: the sharpest PNG at or below the wanted scale, else the SVG. */
  pictureFor(view) {
    const c = this.compiled[view.id];
    if (!c?.ok) return null;
    const have = this.png[c.hash] ?? {};
    const wanted = this.wantedScale(view);
    const scales = Object.keys(have).filter((k) => /^\d+$/.test(k)).map(Number).sort((a, b) => b - a);
    const best = scales.find((s) => s <= wanted) ?? scales[scales.length - 1];
    return best ? { path: have[best], kind: "png", scale: best } : { path: c.svgPath, kind: "svg" };
  }

  // ---------- the session ----------

  /** Saves one at a time: two writes racing on the same file would make the second fail. */
  saveSession() {
    const write = () => writeText(this.dataDir + "/" + this.sessionFile(), JSON.stringify(this.session, null, 2) + "\n");
    const next = (this.saving ?? Promise.resolve()).then(write, write);
    this.saving = next.catch(() => {});
    return next;
  }

  update(cx, next) {
    this.session = next;
    cx.spawn(async () => { await this.saveSession(); });
    cx.notify();
  }

  choose(decisionId, index, cx) {
    this.update(cx, chooseOption(this.session, decisionId, index));
  }

  removeComment(id, cx) {
    this.update(cx, removeComment(this.session, id));
  }

  async receive(msg, cx) {
    if (!msg || !this.session) return;
    if (msg.type === "confirm-send") this.send(cx, { confirmed: msg.confirmed });
    else if (msg.type === "pick-instead") this.pickAgent(this.primary().kind);
    else if (msg.type === "comment") this.update(cx, upsertComment(this.session, msg));
    else if (msg.type === "delete") this.update(cx, removeComment(this.session, msg.id));
    else if (msg.type === "pick") {
      this.update(cx, { ...this.session, target: msg.address });
      await this.deliver(msg.purpose, msg.address, cx);
    }
  }

  describe(target) {
    return this.plan ? describeTarget(this.plan, target) : "";
  }

  /** Opens the comment popup for a target, at the pointer. `comment` edits an existing one. */
  openComment(target, _cx, comment = null) {
    const id = comment?.id ?? "c" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
    openOverlay({
      mod: "architect",
      kind: "popup",
      width: 380,
      height: 248,
      props: { kind: "comment", key: this.key, id, target, about: this.describe(target), text: comment?.text ?? "", editing: !!comment },
    });
  }

  // ---------- the origin agent and delivery ----------

  isAlive(address) {
    return agents().some((a) => a.address === address) || terminals().some((t) => t.address === address && t.state !== "exited");
  }

  originState() {
    const address = liveTarget([this.session?.target, this.terminal], (a) => this.isAlive(a));
    if (!address) return { address: null, known: !!this.terminal };
    const agent = agents().find((a) => a.address === address);
    if (agent) return { address, agent, label: agent.program?.name ?? agent.app ?? "Agent", status: agent.status, where: agent.tab_name };
    const term = terminals().find((t) => t.address === address);
    return { address, label: term?.program?.name ?? term?.name ?? address, status: null, where: null };
  }

  primary() {
    return primaryAction({ plan: this.plan, chosen: this.session?.chosen ?? {}, comments: this.session?.comments ?? [] });
  }

  send(cx, { confirmed = [] } = {}) {
    if (!this.plan || !this.session || this.busy) return;
    const action = this.primary();
    const errors = this.errorCount();
    const origin = this.originState();
    const blocker = sendBlocker({ origin, action, errors, confirmed });
    if (blocker === "terminal") {
      openOverlay({ mod: "architect", kind: "dialog", width: 460, height: 220, props: { kind: "confirm-terminal", key: this.key, confirmed, label: origin.label, purpose: action.kind } });
      return;
    }
    // The checks advise the agent; they never block the person. Approving over errors asks once.
    if (blocker === "errors") {
      openOverlay({ mod: "architect", kind: "dialog", width: 420, height: 210, props: { kind: "confirm-approve", key: this.key, confirmed, errors, version: this.session.version } });
      return;
    }
    const address = origin.address;
    if (!address) { this.pickAgent(action.kind); return; }
    cx.spawn(async (cx) => { await this.deliver(action.kind, address, cx); cx.notify(); });
  }

  pickAgent(purpose) {
    const space = spaces().find((s) => s.active)?.id ?? null;
    const shown = agents().filter((a) => a.space === space).length || agents().length;
    const height = Math.min(460, 196 + Math.max(1, shown) * 58);
    openOverlay({ mod: "architect", kind: "dialog", width: 440, height, props: { kind: "pick-agent", key: this.key, purpose, space, gone: !!this.terminal && !this.isAlive(this.terminal) } });
  }

  async deliver(kind, address, cx) {
    if (this.busy) return;
    const plan = this.plan, session = this.session, text = this.text;
    const planPath = planPathForAgent(this.planPath, this.cwd);
    const hash = shortHash(text);
    this.busy = kind === "approve" ? "Approving…" : "Sending…";
    cx.notify();
    try {
      let message;
      if (kind === "approve") {
        message = composeApproval({ plan, version: session.version, planPath });
      } else {
        message = composeReview({ plan, version: session.version, chosen: session.chosen, comments: session.comments, planPath });
        await writeText(this.dataDir + "/review.md", message);
        try { await writeOutside(this.planDir + "/review.md", message, this.machine); }
        catch (e) { throw new Error("Could not write .architect/review.md: " + String(e?.message ?? e)); }
      }
      await writeText(`${this.dataDir}/snapshots/v${session.version}.md`, text);
      const r = await hc(["send", address, message]);
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || "hc send failed").trim());
      const decisions = Object.keys(session.chosen).length, comments = session.comments.length;
      this.session = recordSend(this.session, { kind: kind === "approve" ? "approval" : "review", hash, terminal: address, decisions, comments });
      await this.saveSession();
      // A revision saved while the send was still finishing was loaded before there was a version to compare it with.
      if (this.text !== text) await this.load(cx, true);
      const who = this.originState().label ?? address;
      notify({ title: kind === "approve" ? `Approved v${session.version}` : `Review of v${session.version} sent`, body: `Sent to ${who}.`, level: "success", timeout: 4000 });
    } catch (e) {
      notify({ title: kind === "approve" ? "Approval not sent" : "Review not sent", body: String(e?.message ?? e), level: "error" });
    } finally {
      this.busy = null;
      cx.notify();
    }
  }

  // ---------- navigation, zoom ----------

  selectView(i, cx) {
    if (!this.plan) return;
    this.viewIndex = Math.max(0, Math.min(this.plan.views.length - 1, i));
    this.hover = null;
    this.saveUi();
    this.ensurePng(cx);
    cx.notify();
  }

  selectStep(id, cx) {
    this.selectedStep = this.selectedStep === id ? null : id;
    this.saveUi();
    this.revealStep();
    cx.notify();
  }

  /** Scrolls the right column so the selected step and its detail are in view (its rows are direct children). */
  revealStep() {
    const i = this.plan?.steps.findIndex((s) => s.id === this.selectedStep) ?? -1;
    if (i < 0) return;
    const before = (this.plan.decisions.length ? 1 : 0) + 1 + 1; // decisions, comments, the steps heading
    this.sideScroll.scroll_to_item(before + i);
  }

  errorCount() {
    return (this.issues ?? []).filter((i) => i.severity === "error").length;
  }

  touchedIds() {
    const step = this.plan?.steps.find((s) => s.id === this.selectedStep);
    return step ? new Set(step.touches.map(canonicalObjectId)) : new Set();
  }

  zoomState(view) {
    return this.zoom[view.id] ?? { zoom: 1, pan: { x: 0, y: 0 } };
  }

  setZoom(view, z, cx) {
    this.zoom[view.id] = z;
    cx.timer.after(300, (cx) => this.ensurePng(cx, view));
    cx.notify();
  }

  zoomBy(view, factor, point, cx) {
    const L = this.lastLayout?.[view.id];
    const frame = L?.frame;
    const at = point ?? (frame ? { x: frame.w / 2, y: frame.h / 2 } : null);
    const state = this.zoomState(view);
    // zoomAt works on the pan of the picture as drawn, which the layout may have clamped or centred.
    const pan = L ? { x: L.image.x, y: L.image.y } : state.pan;
    this.setZoom(view, zoomAt({ zoom: state.zoom, pan }, factor, at, { min: Math.min(1, L?.minZoom ?? 1) }), cx);
  }

  // ---------- discovery (opened without a plan, e.g. from the palette) ----------

  discover(cx) {
    const space = spaces().find((s) => s.active);
    const on = space?.machine ?? null;
    // On another machine the agent uses the command over there, so a missing one here says nothing.
    if (!on) cx.spawn(async (cx) => { this.needsSetup = !(await hasCommand()); cx.notify(); });
    cx.spawn(async (cx) => {
      const folders = new Set();
      for (const p of panes()) if (p.cwd && space?.tabs.some((t) => t.id === p.tab)) folders.add(p.cwd);
      if (space?.folder) folders.add(space.folder);
      const found = [];
      for (const f of folders) {
        let root = f;
        try {
          const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: f, on });
          if (top.code === 0) root = top.stdout.trim();
        } catch { /* not a repo */ }
        for (const dir of new Set([f, root])) {
          const plan = dir + "/.architect/plan.md";
          if (!found.includes(plan) && (await exists(plan, on))) found.push(plan);
        }
      }
      this.candidates = found;
      this.candidatesOn = on;
      if (found.length === 1) { this.usePlan(found[0], on); this.start(cx); }
      cx.notify();
    });
  }

  openCandidate(path, cx) {
    this.usePlan(path, this.candidatesOn);
    this.start(cx);
    cx.notify();
  }

  // ---------- commands and keys ----------

  async command(c, cx) {
    if (c === "focus") { this.handle.focus(); return; }
    if (c === "next-view") return this.selectView(this.viewIndex + 1, cx);
    if (c === "prev-view") return this.selectView(this.viewIndex - 1, cx);
    if (c === "reload") return this.load(cx, true);
    if (this.debug && c === "debug") return this.runDebug(cx);
  }

  key(e, cx) {
    const view = this.plan?.views[this.viewIndex];
    const k = e.keystroke;
    if (k === "down" || k === "j" || k === "]") this.selectView(this.viewIndex + 1, cx);
    else if (k === "up" || k === "k" || k === "[") this.selectView(this.viewIndex - 1, cx);
    else if (view && (k === "=" || k === "+" || k === "shift-=" || k === "cmd-=")) this.zoomBy(view, 1.4, null, cx);
    else if (view && (k === "-" || k === "cmd--")) this.zoomBy(view, 1 / 1.4, null, cx);
    else if (view && (k === "0" || k === "cmd-0")) this.setZoom(view, { zoom: 1, pan: { x: 0, y: 0 } }, cx);
    else if (k === "escape") { this.selectedStep = null; this.hover = null; this.showIssues = false; cx.notify(); }
    else return;
    cx.stop_propagation();
  }

  /**
   * Test hook, only for tabs opened with props.debug: reads data/architect/debug.json and applies
   * its actions, standing in for the clicks and typing a script cannot do on the person's screen.
   */
  async runDebug(cx) {
    const text = await readText(DATA_ROOT() + "/debug.json");
    if (!text) return;
    let actions;
    try { actions = JSON.parse(text); } catch { return; }
    for (const a of [].concat(actions)) {
      if (a.view != null) this.selectView(a.view, cx);
      if (a.step !== undefined) { this.selectedStep = a.step; this.revealStep(); }
      if (a.primary) this.send(cx, { confirmed: a.confirmed ?? [] });
      if (a.hover !== undefined) this.hover = a.hover;
      if (a.zoom) { const v = this.plan.views[this.viewIndex]; this.setZoom(v, { zoom: a.zoom, pan: a.pan ?? { x: 0, y: 0 } }, cx); }
      if (a.choose) for (const [id, i] of Object.entries(a.choose)) this.session = chooseOption(this.session, id, i);
      if (a.comment) this.session = upsertComment(this.session, { id: a.comment.id ?? "d" + Date.now(), target: a.comment.target, text: a.comment.text });
      if (a.openComment) this.openComment(a.openComment, cx);
      if (a.issues !== undefined) this.showIssues = a.issues;
      if (a.send) await this.deliver(a.send, a.address ?? this.originState().address, cx);
      if (a.pickAgent) this.pickAgent("send");
      if (a.update) startUpdate(this.updates, cx);
    }
    await this.saveSession();
    cx.notify();
  }

  close() {
    this.closed = true;
    this.pending?.cancel?.();
    this.inbox?.close();
  }

  render(cx) {
    if (this.status === "ready" && this.lastTheme && this.themeText() !== this.lastTheme && !this.reloadingTheme) {
      this.reloadingTheme = true;
      cx.spawn(async (cx) => { await this.load(cx); this.reloadingTheme = false; });
    }
    return this.draw(theme(), cx);
  }

  draw(t, cx) {
    return renderTab(this, t, cx);
  }
}

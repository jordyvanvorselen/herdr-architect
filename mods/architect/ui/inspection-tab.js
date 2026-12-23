// The Inspection tab: a pull request as diagrams, the agent's findings to keep or dismiss, the person's own comments,
// and one button that publishes them as a GitHub review. Built on the Plan tab: the same loading, rendering, zoom
// and watching; what differs is the document, the session, the right column, the footer and publishing.
import { props, theme, exec, notify, openOverlay, closeOverlay, spaces, panes, readTextFile } from "herdr";
import { PlanTab } from "./plan-tab.js";
import { parseInspection, documentType, storedDiffPath, prFromPath, verdictTags, VERDICTS } from "../core/inspection.js";
import { planKey } from "../core/plan.js";
import { parseDiff } from "../core/diffmap.js";
import { lintInspection } from "../core/inspection-lint.js";
import { diffInspections, viewBanner } from "../core/diff.js";
import { canonicalObjectId } from "../core/hits.js";
import { shortHash } from "../core/render.js";
import {
  parseInspectionSession, parseSession, bumpRound, baseRound, pruneInspectionDraft, findingDecision, keepFinding, dismissFinding, editFinding,
  upsertComment, removeComment, toggleSeen, publishState, recordPublish, defaultVerdict, setResolve, threadDecision, followUp, acceptThread, letGo,
  clearThread, adoptRound, sessionKind, markAlreadyPosted, REVIEW_VERDICTS,
} from "../core/session.js";
import { driftColumn, publishedColumn, publishedObject, planApproval } from "../core/claims.js";
import { objectBadges, findingsColumn, stepFinding, viewIndexForObject, landing } from "../core/inspection-view.js";
import { preparePublish, startPublish, foldText } from "../core/publish.js";
import { failure } from "../core/github.js";
import { parsePublishingMarker, parsePublishedRecord, publishedRecordIsComplete } from "../core/published-record.js";
import { DATA_ROOT, ensureDir, readText, writeText, modKey } from "./files.js";
import { createWorktree } from "./worktree.js";
import { compileView } from "./pipeline.js";
import { stash, post } from "./bus.js";
import { runProgram, publishFiles, confirmWith, confirmBaseFrom, stillAsConfirmed, PublishGate } from "./publisher.js";
import { renderInspectionTab } from "./inspection-layout.js";
import { fakeGh, fakeGhWanted } from "./fake-gh.js";
import { VERDICT_TONES } from "./cards.js";
import { startUpdate } from "./updates.js";

export class InspectionTab extends PlanTab {
  init(view, cx, path = null, machine = undefined) {
    this.selectedFinding = null;
    this.selectedObject = null;
    this.focusKey = null; // a selected card that is not a finding: "obj:<id>" (a verdict without a finding) or "thread:<C id>"
    this.showNotReal = false;
    this.showAsPlanned = false;
    this.showFixed = false;
    this.knownThreads = null; // the review threads last read from GitHub (quietly when round 2 opens, or by Publish), for "can't resolve" reasons
    this.threadsAsked = null; // the round whose threads were read quietly, so it happens once per round
    this.leftover = false; // a marker of an earlier publish is still next to the inspection
    this.record = null; // the parsed .published.md
    this.planApproval = null;
    this.verdictMenu = false;
    this.phase = null; // "preparing" | "confirming" | "publishing"
    this.progress = null;
    this.notice = null; // {kind: "error"|"success"|"warning", title, message, command?, url?}
    this.gate = new PublishGate();
    this.facts = null;
    this.diffMap = null;
    this.noViewsText = "The inspection has no views yet. Each view is a \"### Kind: claim\" heading under \"## Views\" with one d2 block.";
    this.legendHint = `Click a box to comment  ·  n p step through the column  ·  ${modKey()}scroll to zoom`;
    super.init(view, cx, path, machine);
  }

  get inspection() {
    return this.plan;
  }

  usePlan(path, machine = null) {
    super.usePlan(path, machine);
    this.onDisk = null; // the files as last read: {text, diffText, recordText, markerText}
    this.worktree = createWorktree({ machine, cwd: this.cwd, appDir: this.dataDir, exec, readTextFile, readLocal: readText, writeLocal: writeText });
    this.diffPath = storedDiffPath(path);
    this.files = publishFiles(path);
    // Test hook: a fake gh writes its record under the app folder, never into the worktree.
    if (this.fakeGh()) this.files = publishFiles(this.dataDir + "/fake/" + path.split("/").pop());
    this.pr = prFromPath(path);
  }

  restoreUi() {
    try {
      const ui = JSON.parse(localStorage.getItem("ui:" + this.key) ?? "null");
      if (ui) { this.viewIndex = ui.view ?? 0; this.selectedFinding = ui.finding ?? null; this.focusKey = ui.focus ?? null; this.showNotReal = !!ui.notReal; }
    } catch { /* first open */ }
  }

  saveUi() {
    try { localStorage.setItem("ui:" + this.key, JSON.stringify({ view: this.viewIndex, finding: this.selectedFinding, focus: this.focusKey, notReal: this.showNotReal })); } catch { /* not fatal */ }
  }

  readSession(text) {
    return parseInspectionSession(text);
  }

  /** Its own file, so a plan's state.json under the same key is never read or overwritten. */
  sessionFile() {
    return "inspection.json";
  }

  /** inspection.json; a draft an earlier build kept in state.json is picked up once, only when it is an inspection's. */
  async readSessionText() {
    const own = await readText(this.dataDir + "/inspection.json");
    if (own != null) return own;
    const old = await readText(this.dataDir + "/state.json");
    try { return sessionKind(JSON.parse(old ?? "null")) === "inspection" ? old : null; } catch { return null; }
  }

  // ---------- loading ----------

  /** The inspection and the files next to it, read together; null when their machine can't be reached (`readError` says why). */
  async readFiles() {
    const read = (path) => this.worktree.read(path);
    try {
      const [text, diffText, recordText, markerText] = await Promise.all([read(this.planPath), read(this.diffPath), read(this.files.published), read(this.files.publishing)]);
      this.readError = null;
      return { text, diffText, recordText, markerText };
    } catch (e) {
      this.readError = String(e?.message ?? e);
      return null;
    }
  }

  async hasNews() {
    const now = await this.readFiles();
    return !!now && Object.keys(now).some((k) => now[k] !== this.onDisk?.[k]);
  }

  async load(cx, force = false) {
    const gen = ++this.gen;
    const read = await this.readFiles();
    if (gen !== this.gen) return;
    if (read) {
      const { recordText, markerText } = read;
      this.onDisk = read;
      this.leftover = !!parsePublishingMarker(markerText);
      this.useRecord(recordText);
    }
    // A machine that can't be reached for a moment must not take away the inspection someone is reviewing.
    const { text, diffText } = this.onDisk ?? { text: null, diffText: null };
    if (text == null) {
      this.status = "missing";
      this.text = null;
      this.plan = null;
      cx.notify();
      return;
    }
    if (documentType(text) === "plan" && this.view.adopt) { this.view.adopt("plan", this.planPath, cx, this.machine); return; }
    const themeText = this.themeText();
    if (!force && text === this.text && diffText === this.diffText && themeText === this.lastTheme) return;
    const sameDoc = text === this.text && themeText === this.lastTheme;
    this.text = text;
    this.diffText = diffText;
    this.lastTheme = themeText;
    this.plan = parseInspection(text);
    this.pr = this.plan.pr ?? prFromPath(this.planPath);
    this.diffMap = diffText ? parseDiff(diffText) : null;
    this.status = "ready";
    this.viewIndex = Math.max(0, Math.min(this.viewIndex, this.plan.views.length - 1));
    if (this.selectedFinding && !this.plan.findings.some((f) => f.id === this.selectedFinding)) this.selectedFinding = null;
    const roundBefore = this.session.round;
    const next = pruneInspectionDraft(adoptRound(bumpRound(this.session, shortHash(text)), this.plan.round), this.plan);
    if (next !== this.session) { this.session = next; await this.saveSession(); }
    if (this.session.round !== roundBefore) this.enterRound(this.session.round);
    if (this.plan.views.some((v) => v.verdictKind === "plan")) await this.readPlanApproval(gen);
    if (gen !== this.gen) return;
    this.readThreadsQuietly(cx);
    cx.notify();
    if (!sameDoc || force) await this.compileAll(gen, themeText, cx);
    if (gen !== this.gen) return;
    this.lint();
    await this.computeDiff(gen, themeText);
    if (gen !== this.gen) return;
    cx.notify();
    await this.rasteriseAll(gen, cx);
  }

  useRecord(text) {
    this.record = text ? parsePublishedRecord(text) : null;
    this.recordDamaged = !publishedRecordIsComplete(text);
  }

  /**
   * The agent rewrote the inspection after a publish: a new round. Nothing of the old round's selection stays, and the tab
   * lands on Review vs actual, where the round starts.
   */
  enterRound(round) {
    if (this.phase === "confirming") { this.phase = null; this.confirmToken = null; stash(this.key, null); }
    this.closeOverlays();
    this.selectedFinding = null;
    this.selectedObject = null;
    this.focusKey = null;
    this.showNotReal = false;
    this.showFixed = false;
    this.knownThreads = null;
    this.threadsAsked = null;
    this.prepared = null;
    this.verdictMenu = false;
    const review = this.plan.views.findIndex((v) => v.verdictKind === "review");
    this.viewIndex = review >= 0 ? review : 0;
    this.notice = { kind: "info", title: `Round ${round} is here`, message: review >= 0
      ? "The agent checked what the author did with your review. Settle each published comment, then publish round " + round + "."
      : "The agent rewrote the inspection after your review." };
    this.saveUi();
  }

  /** The approval of the plan a Plan vs actual view judges, from the Plan tab's own state of .architect/plan.md, when there is one. */
  async readPlanApproval(gen) {
    const planPath = this.planPath.replace(/[^/]+$/, "plan.md");
    const [planText, stateText] = await Promise.all([this.worktree.read(planPath).catch(() => null), readText(DATA_ROOT() + "/" + planKey(planPath, this.machine) + "/state.json")]);
    if (gen !== this.gen) return;
    this.planApproval = planText && stateText ? planApproval(parseSession(stateText)) : null;
  }

  lint() {
    const facts = {};
    for (const v of this.plan.views) {
      const c = this.compiled[v.id];
      if (!c || c.noD2 || c.noBlock) continue;
      facts[v.id] = { diagnostics: c.diagnostics, ...(c.ok ? { hits: c.hits } : {}) };
    }
    const pr = this.pr ?? "<pr>";
    this.issues = lintInspection(this.plan, facts, { diff: this.diffMap, diffPath: `.architect/inspect-${pr}.diff`, expectedPr: prFromPath(this.planPath) });
  }

  async computeDiff(gen, themeText) {
    const base = baseRound(this.session);
    this.diff = null;
    this.baseVersion = base;
    if (base == null) return;
    const snap = await readText(`${this.dataDir}/snapshots/round${base}.md`);
    if (!snap || gen !== this.gen) return;
    const before = parseInspection(snap);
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
    this.diff = diffInspections(before, this.plan, { beforeHits, afterHits });
  }

  /** A view that is new this round says so in its banner; tagging each of its objects "new" as well would only be noise. */
  wholeViewIsNew(viewDiff) {
    return viewDiff?.status === "new";
  }

  viewBannerText(viewDiff) {
    return viewBanner(viewDiff, this.baseVersion, { unit: "round" });
  }

  // ---------- what the diagram draws ----------

  objectsByView() {
    const out = new Map();
    for (const v of this.plan?.views ?? []) {
      const c = this.compiled[v.id];
      if (c?.ok) out.set(v.id, new Set(c.hits.regions.map((r) => canonicalObjectId(r.id))));
    }
    return out;
  }

  selectedFindingObject() {
    return this.plan?.findings.find((f) => f.id === this.selectedFinding)?.object ?? null;
  }

  /** The object of the selected card that is not a finding: a verdict without a finding, or a published comment. */
  focusObject() {
    const k = this.focusKey;
    if (!k || !this.plan) return null;
    if (k.startsWith("obj:")) return k.slice(4);
    const c = this.plan.published.find((x) => "thread:" + x.id === k);
    return c ? publishedObject(c, this.reviewView()) : null;
  }

  touchedIds() {
    const id = this.selectedFindingObject() ?? this.focusObject() ?? this.selectedObject;
    return id ? new Set([canonicalObjectId(id)]) : new Set();
  }

  reviewView() {
    return this.plan?.views.find((v) => v.verdictKind === "review") ?? null;
  }

  /** Published comments whose thread can't be resolved from here (known after a Publish press, or no thread id). */
  refusedThreads() {
    if (!this.plan?.published.length) return [];
    return publishedColumn(this.plan, this.session, { threads: this.knownThreads, record: this.record }).items.filter((x) => x.refusal).map((x) => x.published.id);
  }

  publishState() {
    return publishState(this.plan, this.session, { refused: this.refusedThreads(), leftover: this.leftover });
  }

  /**
   * Round 2: reads the review threads once when the round opens (read-only gh, no progress shown), so every card says from
   * the start whether its thread can be resolved. Without gh, offline or signed out nothing changes: the reasons then come
   * with the first Publish press, which says what is wrong.
   */
  readThreadsQuietly(cx) {
    if (!this.plan?.published.length || this.knownThreads || this.phase || this.threadsAsked === this.session?.round) return;
    this.threadsAsked = this.session.round;
    const round = this.session.round;
    cx.spawn(async (cx) => {
      try {
        const run = await this.worktree.withRequests((ghDir) => runProgram(preparePublish({ pr: this.pr, round2: true, marker: null, ghDir }), this.io()));
        if (this.closed || this.phase || this.session?.round !== round || run.result.status !== "ready") return;
        this.knownThreads = run.result.threads ?? null;
        this.facts ??= run.result.facts;
        cx.notify();
      } catch { /* quiet by design: the Publish press reports problems */ }
    });
  }

  /** Which right column the current view gets: "drift" (Plan vs actual), "published" (Review vs actual in round 2) or "findings". */
  columnKind() {
    const v = this.plan?.views[this.viewIndex];
    if (v?.verdictKind === "plan") return "drift";
    if (v?.verdictKind === "review" && this.plan.published.length) return "published";
    return "findings";
  }

  objectLabels(view) {
    const out = new Map();
    for (const r of this.compiled[view?.id]?.hits?.regions ?? []) if (r.label) out.set(canonicalObjectId(r.id), String(r.label).split("\n")[0]);
    return out;
  }

  driftColumn(view = this.plan.views[this.viewIndex]) {
    return driftColumn(this.plan, this.session, view, { object: this.selectedObject, labels: this.objectLabels(view), approval: this.planApproval });
  }

  publishedColumn() {
    return publishedColumn(this.plan, this.session, { view: this.reviewView(), object: this.selectedObject, threads: this.knownThreads, record: this.record, showFixed: this.showFixed });
  }

  /** The keys n and p step through: what the current column shows, top to bottom. */
  columnOrder() {
    const kind = this.columnKind();
    const findings = this.column().order;
    if (kind === "drift") return [...this.driftColumn().order, ...findings.filter((id) => !this.plan.findings.find((f) => f.id === id)?.drift)];
    if (kind === "published") return [...this.publishedColumn().order, ...findings];
    return findings;
  }

  /** How many cards the column shows for the selected object, for "Showing alarm · 2 findings". */
  columnCount() {
    const kind = this.columnKind();
    if (kind === "drift") { const d = this.driftColumn(); return d.groups.reduce((n, g) => n + g.items.length, 0) + d.asPlanned.length; }
    if (kind === "published") return this.publishedColumn().groups.reduce((n, g) => n + g.items.length, 0);
    const c = this.column();
    return c.review.length + c.notReal.length + c.drift.length;
  }

  /**
   * Whether a view's picture is the one it keeps: the sharp PNG, or the SVG when there is no rsvg-convert or the PNG
   * failed. Badges and verdict tags are drawn only then.
   */
  pictureReady(view, pic) {
    const c = this.compiled[view.id];
    return pic?.kind === "png" || !this.tools?.rsvg || !!(c && this.png?.[c.hash]?.failed);
  }

  objectBadgesFor() {
    const t = theme();
    const out = new Map();
    for (const [id, b] of objectBadges(this.plan, this.session)) out.set(id, { count: b.count, color: b.undecided ? t.ansi3 : t.accent });
    return out;
  }

  /** Verdict tags on a claim-vs-actual view; in Plan vs actual a missing part is outlined dashed and an unplanned one heavy. */
  verdictTagsFor(view) {
    const t = theme();
    const out = new Map();
    for (const [id, v] of verdictTags(view)) {
      const outline = view.verdictKind === "plan" ? (v.slot === 2 ? "dashed" : v.slot === 3 ? "heavy" : null) : null;
      out.set(id, { text: v.symbol, color: t[VERDICT_TONES[v.slot]] ?? t.muted, outline });
    }
    return out;
  }

  /** The verdicts of a claim-vs-actual view in words, for the legend under the diagram. */
  verdictLegend(view) {
    if (!view?.verdictKind) return null;
    const t = theme();
    return VERDICTS[view.verdictKind].map((v, slot) => ({ symbol: v.symbol, text: v.text, color: t[VERDICT_TONES[slot]] ?? t.muted }));
  }

  column() {
    return findingsColumn(this.plan, this.session, { object: this.selectedObject, showNotReal: this.showNotReal });
  }

  // ---------- selecting ----------

  selectFinding(id, cx, { reveal = true } = {}) {
    const f = this.plan?.findings.find((x) => x.id === id);
    if (!f) return;
    this.selectedFinding = id;
    this.focusKey = null;
    if (f.real?.answer === "no") this.showNotReal = true;
    if (this.selectedObject && f.object && canonicalObjectId(f.object) !== canonicalObjectId(this.selectedObject)) this.selectedObject = null;
    const i = viewIndexForObject(this.plan.views, f.object, { objectsByView: this.objectsByView(), current: this.viewIndex });
    if (i != null && i !== this.viewIndex) this.selectView(i, cx);
    if (reveal) this.revealFinding();
    this.saveUi();
    cx.notify();
  }

  /** Scrolls the right column to the selected card; the column records each card's child index as it draws. */
  revealFinding() {
    const i = this.sideRows?.get(this.focusKey ?? this.selectedFinding);
    if (i != null) this.sideScroll.scroll_to_item(i);
  }

  /**
   * Selects any card of the right column by its key: a finding id, "obj:<id>" (a verdict without a finding) or
   * "thread:<C id>" (a published comment). The view that holds its object comes to the front and the object is outlined.
   */
  selectItem(key, cx, { reveal = true } = {}) {
    if (!key || !this.plan) return;
    if (!key.startsWith("obj:") && !key.startsWith("thread:")) return this.selectFinding(key, cx, { reveal });
    this.selectedFinding = null;
    this.focusKey = key;
    const object = this.focusObject();
    if (this.selectedObject && object && canonicalObjectId(object) !== canonicalObjectId(this.selectedObject)) this.selectedObject = null;
    if (key.startsWith("thread:")) {
      const review = this.plan.views.findIndex((v) => v.verdictKind === "review");
      if (review >= 0 && this.plan.views[this.viewIndex]?.verdictKind !== "review") this.selectView(review, cx);
      const c = this.plan.published.find((x) => "thread:" + x.id === key);
      if (c?.verdict?.verdict === "fixed as stated") this.showFixed = true;
    } else if (object) {
      const i = viewIndexForObject(this.plan.views, object, { objectsByView: this.objectsByView(), current: this.viewIndex });
      if (i != null && i !== this.viewIndex) this.selectView(i, cx);
      if (this.driftColumn().asPlanned.some((x) => x.key === key)) this.showAsPlanned = true;
    }
    if (reveal) this.revealFinding();
    this.saveUi();
    cx.notify();
  }

  revealStep() {}

  selectObject(id, cx) {
    this.selectedObject = id;
    if (id && this.selectedFinding) {
      const f = this.plan.findings.find((x) => x.id === this.selectedFinding);
      if (!f?.object || canonicalObjectId(f.object) !== canonicalObjectId(id)) this.selectedFinding = null;
    }
    const focus = this.focusObject();
    if (id && focus && canonicalObjectId(focus) !== canonicalObjectId(id)) this.focusKey = null;
    cx.notify();
  }

  /** A click on a box or an arrow: it becomes the selected object (its findings show) and its comment popup opens. */
  clickObject(view, region, cx) {
    this.selectObject(region.id, cx);
    this.openComment({ view: view.id, object: region.id, label: region.label ?? undefined }, cx);
  }

  clearSelection(cx) {
    this.selectedFinding = null;
    this.selectedObject = null;
    this.focusKey = null;
    this.hover = null;
    this.verdictMenu = false;
    this.showIssues = false;
    this.saveUi();
    cx.notify();
  }

  // ---------- findings ----------

  /** Keep or dismiss (a second press undoes); true when something changed. A published finding is settled: nothing happens. */
  decide(id, action, cx) {
    const f = this.plan?.findings.find((x) => x.id === id);
    if (!f || !this.session) return false;
    const state = findingDecision(this.session, f).state;
    if (state === "published") return false;
    let next;
    if (action === "keep") next = state === "kept" ? undecide(this.session, id) : keepFinding(this.session, id);
    else if (action === "dismiss") next = state === "dismissed" ? undecide(this.session, id) : dismissFinding(this.session, id);
    else return false;
    this.update(cx, next);
    return true;
  }

  openFindingEditor(id, _cx) {
    const f = this.plan?.findings.find((x) => x.id === id);
    if (!f) return;
    const d = findingDecision(this.session, f);
    if (d.state === "published") return;
    const land = landing(this.plan, this.diffMap, { finding: f });
    this.overlay({
      mod: "architect", kind: "popup", width: 460, height: land ? (land.reason ? 416 : 400) : 300,
      props: { kind: "comment", mode: "finding", key: this.key, id: f.id, about: `${f.id}: ${f.title}`, text: d.text, original: f.body, editing: true, landing: land, noDiff: !this.diffMap },
    });
  }

  // ---------- published comments (round 2) ----------

  publishedById(id) {
    return this.plan?.published.find((c) => c.id === id) ?? null;
  }

  /** Follow up: a reply in the same thread, written in the comment popup. */
  openFollowUp(id, cx) {
    const c = this.publishedById(id);
    if (!c || !c.thread || !this.session) return;
    const d = threadDecision(this.session, c);
    if (d.done) return;
    this.focusKey = "thread:" + id;
    this.overlay({
      mod: "architect", kind: "popup", width: 460, height: 360,
      props: { kind: "comment", mode: "follow-up", key: this.key, id, about: `${c.id}: ${c.target}`, text: d.action === "follow-up" ? d.text : "",
        editing: d.action === "follow-up", asked: c.quote ?? "", reply: c.reply ?? null },
    });
    cx.notify();
  }

  /** Accept (fixed differently) or Let it go: the matter is settled and the thread is resolved on publish. A second press undoes it. */
  settleThread(id, cx) {
    const c = this.publishedById(id);
    if (!c || !this.session) return;
    const d = threadDecision(this.session, c);
    if (d.done) return;
    if (d.action === "accept" || d.action === "let-go") return this.update(cx, clearThread(this.session, id));
    this.update(cx, c.verdict?.verdict === "fixed differently" ? acceptThread(this.session, id) : letGo(this.session, id));
  }

  /** Ticks or unticks resolving a settled thread (fixed as stated is pre-ticked). */
  toggleResolve(id, cx) {
    const c = this.publishedById(id);
    if (!c || !this.session) return;
    const d = threadDecision(this.session, c);
    if (d.done || d.action === "follow-up") return;
    if (!d.settled && c.verdict?.verdict !== "fixed as stated") return;
    this.update(cx, setResolve(this.session, id, !d.resolve));
  }

  /** "Comment" on a drift item without a finding: the person's own comment on that object. */
  commentOnObject(objectId, cx) {
    const view = this.plan?.views[this.viewIndex];
    if (!view) return;
    this.openComment({ view: view.id, object: objectId, label: this.objectLabels(view).get(canonicalObjectId(objectId)) ?? undefined }, cx);
  }

  // ---------- the person's comments ----------

  describe(target = {}) {
    if (target.object) return target.label && target.label !== target.object ? `${target.label.split("\n")[0]} (${target.object})` : target.object;
    if (target.view) {
      const i = this.plan?.views.findIndex((v) => v.id === target.view) ?? -1;
      const v = this.plan?.views[i];
      return v ? `View ${i + 1}: ${v.kind}` : target.view;
    }
    return `PR #${this.pr ?? "?"} as a whole`;
  }

  openComment(target, _cx, comment = null) {
    const id = comment?.id ?? "c" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
    const land = landing(this.plan, this.diffMap, { objectId: target.object ?? null, viewId: target.view ?? null, chosen: comment?.placement ?? null });
    this.overlay({
      mod: "architect", kind: "popup", width: 460, height: land ? (land.reason ? 426 : 410) : 290,
      props: {
        kind: "comment", mode: "inspection", key: this.key, id, target, about: this.describe(target), text: comment?.text ?? "",
        editing: !!comment, landing: land, noDiff: !this.diffMap, pr: this.pr,
      },
    });
  }

  toggleSeen(objectId, cx) {
    this.update(cx, toggleSeen(this.session, objectId));
  }

  async receive(msg, cx) {
    if (!msg || !this.session) return;
    if (msg.type === "comment") this.update(cx, upsertComment(this.session, { id: msg.id, target: msg.target, text: msg.text, placement: msg.placement ?? null }));
    else if (msg.type === "delete") this.update(cx, removeComment(this.session, msg.id));
    else if (msg.type === "finding-edit") this.update(cx, editFinding(this.session, msg.id, msg.text));
    else if (msg.type === "follow-up") this.update(cx, followUp(this.session, msg.id, msg.text));
    else if (msg.type === "verdict") this.chooseVerdict(msg.verdict, cx);
    else if (msg.type === "publish") await this.publish(msg, cx);
    // Only the confirm that is open now can cancel: a replaced one closing late must not take the new one down.
    else if (msg.type === "confirm-cancel" && this.phase === "confirming" && msg.token === this.confirmToken) { this.phase = null; this.confirmToken = null; stash(this.key, null); }
  }

  chooseVerdict(verdict, cx) {
    if (!REVIEW_VERDICTS.includes(verdict)) return;
    const auto = defaultVerdict(this.plan, this.session);
    this.update(cx, { ...this.session, verdict: verdict === auto ? null : verdict });
  }

  // ---------- publishing ----------

  /** True only in a tab opened by the test route (props debug + simulate "fake-gh"); never from the palette or the CLI. */
  fakeGh() {
    return fakeGhWanted(props(), this.debug);
  }

  io() {
    const wt = this.worktree;
    const p = props() ?? {};
    const fake = this.fakeGh() ? fakeGh({ pr: this.pr, commit: this.plan?.commit, own: !!p.own, fail: p.fail ?? null, published: this.plan?.published ?? [], others: p.others ?? [] }) : null;
    const readInput = async (args) => JSON.parse((await wt.read(args[args.indexOf("--input") + 1])) ?? "null");
    return {
      exec: fake ? (cmd, args) => fake(cmd, args, { readInput }) : (_gh, args, options) => wt.gh(args, options),
      readFile: (path) => wt.read(path),
      writeFile: (path, text) => wt.write(path, text),
      removeFile: (path) => wt.remove(path),
    };
  }

  confirmBase() {
    const p = this.prepared ?? {};
    return {
      inspection: this.plan, diff: this.diffMap, session: this.session, facts: p.facts ?? null, threads: p.threads ?? null, marker: p.marker ?? null,
      markerReview: p.markerReview ?? null, record: this.record, recordDamaged: !!this.recordDamaged, backup: p.backup ?? null,
    };
  }

  /** The inspection, stored diff, published record and draft as the files hold them now. */
  async readFromDisk() {
    const read = (path) => this.worktree.read(path);
    const [inspection, diff, record, session] = await Promise.all([read(this.planPath), read(this.diffPath), read(this.files.published), this.readSessionText()]);
    return { inspection, diff, record, session };
  }

  /**
   * A published record that doesn't read back whole is never rewritten: a copy is kept next to it (once per content) for the
   * message to point at. Returns that copy's path, or null.
   */
  async backUpDamagedRecord(text) {
    if (text == null || publishedRecordIsComplete(text)) return null;
    const io = this.io();
    for (const path of [this.files.published + ".bak", `${this.files.published}.${Date.now()}.bak`]) {
      const existing = await this.worktree.read(path);
      if (existing === text) return path;
      if (existing != null) continue;
      try { await io.writeFile(path, text); return path; } catch { return null; }
    }
    return null;
  }

  /**
   * Kept findings and comments the published record shows already went out this round are marked published, once, with
   * a strip saying so, instead of a warning on every confirm.
   */
  async settleAlreadyPosted() {
    const model = confirmWith(this.confirmBase()).model;
    if (!model.alreadyPosted?.length) return;
    const findings = model.alreadyPosted.filter((c) => c.source === "finding").map((c) => c.id);
    const commentIds = model.alreadyPosted.filter((c) => c.source === "comment").map((c) => c.id);
    this.session = markAlreadyPosted(this.session, { findings, commentIds, hash: shortHash(this.text) });
    try { await this.saveSession(); } catch { /* the next publish records them again */ }
    const n = model.alreadyPosted.length;
    this.notice = { kind: "warning", title: "Already on GitHub", message: `${n === 1 ? "1 comment was" : `${n} comments were`} already posted in round ${model.round} (see the published record), so ${n === 1 ? "it is" : "they are"} marked published and not posted again.` };
  }

  fail(f, cx) {
    this.notice = { kind: "error", title: f?.title ?? "Publishing failed", message: (f?.message ?? "") + (this.machine && f?.command ? ` Do this on ${this.machine}.` : ""), command: f?.command ?? null, url: f?.url ?? null };
    notify({ title: this.notice.title, body: this.notice.message, level: "error" });
    cx?.notify();
  }

  /** What went wrong before anything was posted. */
  nothingSent(e = null) {
    const detail = e ? String(e?.message ?? e) : null;
    return failure(this.worktree.dropped ? "unreachable" : "github", { pr: this.pr, machine: this.machine, detail });
  }

  /** The footer's button: reads what GitHub knows, then opens the confirm. Nothing is posted here. */
  pressPublish(cx, { initial = null } = {}) {
    if (this.phase || !this.plan || !this.session) return;
    if (!this.publishState().enabled) return;
    this.phase = "preparing";
    this.progress = "Reading the pull request…";
    if (!initial) this.notice = null;
    this.verdictMenu = false;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.worktree.resetConnection();
        if (this.debug) await ensureDir(this.dataDir + "/fake");
        const marker = parsePublishingMarker(await this.worktree.read(this.files.publishing));
        this.leftover = !!marker;
        const run = await this.worktree.withRequests((ghDir) => runProgram(
          preparePublish({ pr: this.pr, round2: this.plan.published.length > 0, marker, ghDir }),
          this.io(), { onStep: (s) => { this.progress = s.label + "…"; cx.notify(); } }));
        if (run.result.status !== "ready") { this.phase = null; this.fail(this.worktree.dropped ? this.nothingSent() : run.result.failure, cx); return; }
        this.facts = run.result.facts;
        this.knownThreads = run.result.threads ?? null;
        const recordText = await this.worktree.read(this.files.published);
        this.recordDamaged = !publishedRecordIsComplete(recordText);
        const backup = await this.backUpDamagedRecord(recordText);
        this.prepared = { facts: run.result.facts, threads: run.result.threads, markerReview: run.result.markerReview, marker, backup };
        await this.settleAlreadyPosted();
        this.openConfirm(initial);
      } catch (e) {
        this.phase = null;
        this.fail(this.nothingSent(e), cx);
      } finally {
        this.progress = null;
        cx.notify();
      }
    });
  }

  /** Opens the confirm on what was read; `initial` carries the person's verdict, summary and ticks into a reopened one. */
  openConfirm(initial = null) {
    this.confirmToken = "c" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    stash(this.key, { token: this.confirmToken, base: () => this.confirmBase(), initial });
    const model = confirmWith(this.confirmBase(), initial ?? {}).model;
    // Each card is about 50 px plus its text, folded as the confirm folds it; very long lists scroll inside the dialog.
    const textLines = (text) => Math.max(1, foldText(text).lines.reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 90)), 0) + (foldText(text).more ? 1 : 0));
    const cards = [...model.comments, ...model.replies].reduce((h, c) => h + 50 + 19 * textLines(c.body) + (c.note ? 18 : 0), 0);
    const height = Math.max(340, Math.min(720, 280 + cards + model.resolves.length * 40 + (model.resolves.length ? 30 : 0) + (model.verdicts.some((v) => !v.enabled) ? 46 : 0) + model.warnings.length * 46 + model.blockers.length * 84));
    this.phase = "confirming";
    this.overlay({ mod: "architect", kind: "dialog", width: 600, height, props: { kind: "confirm-publish", key: this.key, token: this.confirmToken } });
  }

  async publish(msg, cx) {
    if (msg.token !== this.confirmToken || !this.gate.begin(msg.token)) return;
    this.confirmToken = null;
    stash(this.key, null);
    let session = msg.verdict ? { ...this.session, verdict: msg.verdict === defaultVerdict(this.plan, this.session) ? null : msg.verdict } : this.session;
    for (const [id, on] of Object.entries(msg.resolves ?? {})) session = setResolve(session, id, on);
    this.session = session;
    let saved = true;
    try { await this.saveSession(); } catch { saved = false; /* the run saves the draft again once the review is out */ }
    const choices = { verdict: msg.verdict ?? null, summary: msg.summary ?? "", resolves: msg.resolves ?? {} };
    // What is posted must be what the person saw, compared with the files as they are now: the tab's watcher reloads a
    // moment after a write, so its memory can lag. Anything that changed (the file, the diff, the record, the draft, a popup,
    // a tick) sends them back.
    this.worktree.resetConnection();
    let disk;
    try { disk = await this.readFromDisk(); } catch (e) {
      this.phase = null;
      this.gate.end();
      this.fail(this.nothingSent(e), cx);
      return;
    }
    const base = confirmBaseFrom(saved ? disk : { ...disk, session: null }, this.prepared, { fallbackSession: this.session });
    const text = disk.inspection;
    const { model } = confirmWith(base, choices);
    if (!base.inspection || !stillAsConfirmed(base, choices, msg.fingerprint)) {
      this.gate.end();
      this.phase = null;
      this.useRecord(disk.record);
      const f = failure("inspection-changed");
      this.notice = { kind: "warning", title: f.title, message: f.message };
      this.openConfirm(choices);
      cx.notify();
      return;
    }
    if (!["review", "resolve-only", "recover"].includes(model.outcome) || !model.button.enabled) {
      this.phase = null;
      this.gate.end();
      this.fail(model.blockers[0] ?? failure("github", { pr: this.pr, detail: "there is nothing to publish" }), cx);
      return;
    }
    this.phase = "publishing";
    this.progress = "Publishing…";
    cx.notify();
    const round = this.session.round;
    let started = false;
    try {
      const io = this.io();
      // The run saves the draft itself, after the record and before the marker goes, so a crash never posts twice.
      io.saveSession = async (outcome) => {
        this.session = recordPublish(this.session, { ...outcome, hash: shortHash(text) });
        await this.saveSession();
      };
      const run = await this.worktree.withRequests((ghDir) => {
        started = true;
        return runProgram(
          startPublish({ confirm: model, facts: this.prepared.facts, inspection: base.inspection, files: this.files, previous: base.record, recordDamaged: base.recordDamaged, ghDir }),
          io, { onStep: (s) => { this.progress = s.label + "…"; cx.notify(); } });
      });
      const r = run.result;
      if (r.status === "failed") {
        const cut = this.worktree.lost || (this.worktree.dropped && r.failure?.kind === "timeout");
        this.fail(cut ? failure("connection-lost", { pr: this.pr, machine: this.machine, url: r.failure?.url }) : r.failure, cx);
        return;
      }
      try { await writeText(`${this.dataDir}/snapshots/round${round}.md`, text); } catch { /* only the "since round" marks need it */ }
      try {
        this.record = parsePublishedRecord(await this.worktree.read(this.files.published)) ?? this.record;
        this.leftover = !!parsePublishingMarker(await this.worktree.read(this.files.publishing));
      } catch { /* the review is out; the next poll reads both files again */ }
      this.selectedFinding = null;
      this.focusKey = null;
      this.notice = { kind: r.toast?.kind === "warning" ? "warning" : "success", title: r.toast?.title ?? "Review published", message: r.toast?.message ?? "", url: r.url ?? null };
      notify({ title: this.notice.title, body: this.notice.message, level: r.toast?.kind === "warning" ? "warning" : "success", timeout: 5000 });
    } catch (e) {
      this.fail(started ? failure("github", { pr: this.pr, detail: String(e?.message ?? e) }) : this.nothingSent(e), cx);
    } finally {
      this.phase = null;
      this.progress = null;
      this.gate.end();
      cx.notify();
    }
  }

  openUrl(url) {
    if (url) exec("open", [url]).catch(() => {});
  }

  // ---------- discovery (opened from the palette) ----------

  discover(cx) {
    cx.spawn(async (cx) => {
      const space = spaces().find((s) => s.active);
      const on = space?.machine ?? null;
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
          let list = "";
          try { list = (await exec("ls", ["-1", dir + "/.architect"], { on })).stdout ?? ""; } catch { /* no folder */ }
          for (const name of list.split("\n").map((s) => s.trim())) {
            if (!/^inspect-\d+\.md$/.test(name)) continue;
            const path = dir + "/.architect/" + name;
            if (found.some((c) => c.path === path)) continue;
            let text = null;
            try { text = on ? await readTextFile(path, { on }) : await readText(path); } catch { /* listed without its title */ }
            const first = (text ?? "").split("\n").find((l) => l.trim()) ?? "";
            found.push({ path, pr: prFromPath(path), title: first.replace(/^#\s*/, "").replace(/^PR\s*#\d+\s*[:\-–—]?\s*/i, "") || null, folder: dir });
          }
        }
      }
      found.sort((a, b) => b.pr - a.pr);
      this.candidates = found;
      this.candidatesOn = on;
      if (found.length === 1) { this.usePlan(found[0].path, on); this.start(cx); }
      cx.notify();
    });
  }

  /**
   * Test hook, only for tabs opened with props.debug: applies data/architect/debug.json, standing in for the clicks and
   * keys a script can't do on the person's screen.
   */
  async runDebug(cx) {
    const text = await readText(DATA_ROOT() + "/debug.json");
    if (!text) return;
    let actions;
    try { actions = JSON.parse(text); } catch { return; }
    for (const a of [].concat(actions)) {
      if (a.view != null) this.selectView(a.view, cx);
      if (a.finding !== undefined) { if (a.finding) this.selectFinding(a.finding, cx); else this.selectedFinding = null; }
      if (a.item) this.selectItem(a.item, cx);
      if (a.followUp) this.session = followUp(this.session, a.followUp.id, a.followUp.text);
      for (const id of a.settle ?? []) this.session = threadDecision(this.session, this.publishedById(id)).settled ? clearThread(this.session, id) : (this.publishedById(id)?.verdict?.verdict === "fixed differently" ? acceptThread(this.session, id) : letGo(this.session, id));
      for (const id of a.untick ?? []) this.session = setResolve(this.session, id, false);
      if (a.showFixed !== undefined) this.showFixed = a.showFixed;
      if (a.showAsPlanned !== undefined) this.showAsPlanned = a.showAsPlanned;
      if (a.openFollowUp) this.openFollowUp(a.openFollowUp, cx);
      if (a.reload) await this.load(cx, true);
      if (a.update) startUpdate(this.updates, cx);
      if (a.object !== undefined) this.selectObject(a.object, cx);
      for (const id of a.keep ?? []) this.session = keepFinding(this.session, id);
      for (const id of a.dismiss ?? []) this.session = dismissFinding(this.session, id);
      if (a.edit) this.session = editFinding(this.session, a.edit.id, a.edit.text);
      if (a.comment) this.session = upsertComment(this.session, { id: a.comment.id ?? "d" + Date.now(), target: a.comment.target, text: a.comment.text, placement: a.comment.placement ?? null });
      if (a.seen) this.session = toggleSeen(this.session, a.seen);
      if (a.notReal !== undefined) this.showNotReal = a.notReal;
      if (a.verdictMenu !== undefined) this.verdictMenu = a.verdictMenu;
      if (a.issues !== undefined) this.showIssues = a.issues;
      if (a.notice !== undefined) this.notice = a.notice;
      if (a.reset) this.session = parseInspectionSession(null);
      if (a.openComment) this.openComment(a.openComment, cx);
      if (a.openFinding) this.openFindingEditor(a.openFinding, cx);
      if (a.publish) this.pressPublish(cx);
      if (a.closeOverlays) { this.closeOverlays(); this.phase = null; this.confirmToken = null; stash(this.key, null); }
      if (a.probe) await writeText(this.dataDir + "/probe.json", JSON.stringify({ phase: this.phase, token: this.confirmToken, notice: this.notice, overlays: [...(this.overlays ?? [])], confirmOverlay: this.confirmOverlay ?? null, leftover: this.leftover }, null, 2));
      if (a.confirm) {
        const choices = { verdict: a.confirm.verdict ?? null, summary: a.confirm.summary ?? "", resolves: {} };
        // stale: true stands in for a confirm whose inspection changed while it was open.
        const fingerprint = a.confirm.stale ? "stale" : confirmWith(this.confirmBase(), choices).model.fingerprint;
        post(this.key, { type: "publish", token: this.confirmToken, ...choices, fingerprint });
        if (this.confirmOverlay != null) { try { closeOverlay(this.confirmOverlay); } catch { /* closed */ } this.overlays?.delete(this.confirmOverlay); this.confirmOverlay = null; }
      }
    }
    await this.saveSession();
    cx.notify();
  }

  // ---------- keys ----------

  key(e, cx) {
    const k = e.keystroke;
    const id = this.selectedFinding;
    const ready = !!(this.plan && this.session);
    const order = ready ? this.columnOrder() : [];
    const current = this.focusKey ?? id;
    const thread = this.focusKey?.startsWith("thread:") ? this.focusKey.slice(7) : null;
    const advance = () => { const next = stepFinding(order, current, 1); if (next && next !== current) this.selectItem(next, cx); };
    if (ready && (k === "n" || k === "p")) { const next = stepFinding(order, current, k === "n" ? 1 : -1); if (next) this.selectItem(next, cx); }
    else if (ready && id && (k === "y" || k === "x")) { if (this.decide(id, k === "y" ? "keep" : "dismiss", cx)) advance(); }
    else if (id && (k === "e" || k === "enter")) this.openFindingEditor(id, cx);
    else if (thread && (k === "f" || k === "enter")) this.openFollowUp(thread, cx);
    else if (thread && k === "a") { this.settleThread(thread, cx); advance(); }
    else if (thread && k === "r") this.toggleResolve(thread, cx);
    else if (k === "c" && this.plan?.views[this.viewIndex]) {
      const obj = this.selectedFindingObject() ?? this.focusObject() ?? this.selectedObject;
      this.openComment(obj ? { view: this.plan.views[this.viewIndex].id, object: obj } : { view: this.plan.views[this.viewIndex].id }, cx);
    }
    else if (k === "escape") this.clearSelection(cx);
    else return super.key(e, cx);
    cx.stop_propagation();
  }

  /** Opens a popup or dialog that belongs to this tab, so closing the tab (or a new round) can close it too. */
  overlay(spec) {
    const id = openOverlay(spec);
    if (id != null) (this.overlays ??= new Set()).add(id);
    if (spec.props?.kind === "confirm-publish") this.confirmOverlay = id;
    return id;
  }

  closeOverlays() {
    for (const id of this.overlays ?? []) { try { closeOverlay(id); } catch { /* already closed */ } }
    this.overlays?.clear();
    this.confirmOverlay = null;
  }

  close() {
    super.close();
    if (this.phase === "confirming") stash(this.key, null);
    this.closeOverlays();
  }

  draw(t, cx) {
    return renderInspectionTab(this, t, cx);
  }
}

/** Back to undecided: neither kept nor dismissed, whatever the agent's triage said. */
function undecide(session, id) {
  const own = session.findings[id] ?? {};
  return { ...session, findings: { ...session.findings, [id]: { ...own, state: "open" } } };
}

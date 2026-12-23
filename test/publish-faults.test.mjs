import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { simWorld, FILES, INSPECTION_TEXT, DIFF_TEXT } from "./publish-sim.mjs";
import { emptyInspectionSession, keepFinding, upsertComment, markAlreadyPosted, findingDecision } from "../mods/architect/core/session.js";
import { confirmWith, confirmBaseFrom, stillAsConfirmed } from "../mods/architect/ui/publisher.js";
import { parseInspection } from "../mods/architect/core/inspection.js";
import { PUBLISH_LEASE_MS } from "../mods/architect/core/published-record.js";

const TYPED = "    indented code first\n\nsecond para   \n";
const draft = () => upsertComment(keepFinding(emptyInspectionSession(), "F1"), { id: "c1", target: { view: "V1", object: "alarm" }, text: TYPED });
const AFTER_A_CRASH = PUBLISH_LEASE_MS + 60000;

function counts(bodies) {
  const n = new Map();
  for (const b of bodies) n.set(b, (n.get(b) ?? 0) + 1);
  return n;
}

/** Presses Publish until there is nothing left to publish (or `max` presses), checking after each that nothing is on GitHub twice. */
async function pressUntilDone(world, max = 4) {
  const trail = [];
  for (let i = 0; i < max; i++) {
    const r = await world.publish();
    trail.push(r.stage === "run" ? `${r.result.status}${r.result.failure ? ":" + r.result.failure.kind : ""}` : r.stage === "confirm" ? r.model.outcome : `${r.stage}:${r.failure?.kind}`);
    for (const [body, n] of counts(world.visible())) assert.ok(n === 1, `posted ${n} times after ${trail.join(" > ")}: ${JSON.stringify(body)}`);
    if (r.stage === "confirm" && r.model.outcome === "nothing") break;
  }
  return trail;
}

async function cleanRun(setup) {
  const world = await setup();
  const r = await world.publish();
  assert.equal(r.result.status, "published");
  return { names: r.names, bodies: world.visible() };
}

const SCENARIOS = {
  "round 1": async () => simWorld(draft()),
  "round 1 after a crash left a pending review": async () => {
    const world = simWorld(draft());
    const r = await world.publish({ fault: { at: 5, mode: "kill" } });
    assert.deepEqual(r.names.at(-1), "submit", "killed right before the submit, with every comment in the pending review");
    world.wait(AFTER_A_CRASH);
    return world;
  },
};

const GH_MODES = ["kill", "fail-before", "fail-after", "timeout-after"];
const FILE_MODES = ["kill", "error"];

describe("G4: no comment body is ever posted twice, whatever stops a publish", () => {
  for (const [scenario, setup] of Object.entries(SCENARIOS)) {
    test(`${scenario}: a kill or a transient failure between any two steps, then Publish again until done, posts each comment exactly once`, async () => {
      const clean = await cleanRun(setup);
      assert.equal(clean.bodies.length, 2);
      assert.ok(clean.bodies.includes(TYPED), "G1: the person's text reached GitHub as typed");
      const rows = [];
      for (let at = 0; at < clean.names.length; at++) {
        const kind = ["read-lock", "claim", "write-marker", "write-record", "save-session", "remove-marker"].includes(clean.names[at]) ? "file" : "gh";
        for (const mode of kind === "gh" ? GH_MODES : FILE_MODES) {
          const world = await setup();
          const first = await world.publish({ fault: { at, mode } });
          if (first.stage === "killed") world.wait(AFTER_A_CRASH);
          const trail = await pressUntilDone(world);
          rows.push(`${clean.names[at]} ${mode}: ${first.stage === "run" ? first.result.status : first.stage} > ${trail.join(" > ")}`);
          assert.deepEqual([...counts(world.visible()).entries()].sort(), [...counts(clean.bodies).entries()].sort(), `each comment on GitHub exactly once after ${rows.at(-1)}`);
          assert.equal(world.pending(), null, `no pending review left after ${rows.at(-1)}`);
          assert.equal(world.files.has(FILES.publishing), false, `no marker left after ${rows.at(-1)}`);
        }
      }
      assert.ok(rows.length >= clean.names.length * 2);
    });
  }

  test("killed after the submit, then a 502 reading the earlier review: blocked calmly, and the next press records it", async () => {
    const world = simWorld(draft());
    const killed = await world.publish({ fault: { at: 6, mode: "kill" } });
    assert.equal(killed.names.at(-1), "read-back");
    assert.equal(world.visible().length, 2);
    world.wait(AFTER_A_CRASH);
    world.flaky.add("review-state");
    const blocked = await world.publish();
    assert.deepEqual([blocked.stage, blocked.failure.kind], ["prepare", "marker-unread"]);
    assert.equal(world.visible().length, 2, "nothing was posted again");
    world.flaky.clear();
    const recorded = await world.publish();
    assert.equal(recorded.result.status, "recorded");
    assert.equal(world.visible().length, 2);
  });

  test("right after a crash the marker still looks alive: Publish says one is running, and works once the lease has run out", async () => {
    const world = simWorld(draft());
    await world.publish({ fault: { at: 6, mode: "kill" } });
    const early = await world.publish();
    assert.deepEqual([early.stage, early.failure.kind], ["prepare", "publish-running"]);
    assert.match(early.failure.message, /clears by itself within 3 minutes/);
    world.wait(AFTER_A_CRASH);
    assert.equal((await world.publish()).result.status, "recorded");
  });

  test("a failed publish doesn't lock the person out: the very next press goes ahead", async () => {
    const world = simWorld(draft());
    const failed = await world.publish({ fault: { at: 4, mode: "fail-before" } });
    assert.equal(failed.result.status, "failed");
    assert.equal((await world.publish()).result.status, "published");
  });
});

describe("a comment GitHub can't place", () => {
  test("takes the whole review back and names the comment, instead of going out as a review that silently lacks it", async () => {
    const world = simWorld(draft());
    const [first] = confirmWith(confirmBaseFrom({ inspection: INSPECTION_TEXT, diff: DIFF_TEXT, record: null, session: JSON.stringify(draft()) }, {})).model.comments;
    world.unplaceable.add(first.placement.path);
    const { result } = await world.publish();
    assert.equal(result.status, "failed");
    assert.equal(result.failure.kind, "line-not-in-diff");
    assert.ok(result.failure.message.includes(first.placement.path), result.failure.message);
    assert.doesNotMatch(result.failure.message, /GitHub said|null/, "GitHub gave no message to quote");
    assert.deepEqual(world.visible(), [], "nothing is on the pull request");
    assert.equal(world.pending(), null, "and no unsubmitted review is left behind");
    assert.equal(world.files.has(FILES.published), false, "the record doesn't claim it was posted");
    world.unplaceable.clear();
    assert.equal((await world.publish()).result.status, "published", "the draft is kept, so the next press can still post it");
  });
});

describe("G3: Publish compares the confirm with the files, not with the tab's memory", () => {
  test("an inspection saved after the confirm opened, before the watcher reloaded, is caught", () => {
    const texts = { inspection: INSPECTION_TEXT, diff: DIFF_TEXT, record: null, session: JSON.stringify(draft()) };
    const seen = confirmWith(confirmBaseFrom(texts, {})).model.fingerprint;
    assert.equal(stillAsConfirmed(confirmBaseFrom(texts, {}), {}, seen), true);
    const edited = { ...texts, inspection: INSPECTION_TEXT.replace("Could this go to a dead-letter store", "Could this go to a retry queue") };
    assert.equal(stillAsConfirmed(confirmBaseFrom(edited, {}), {}, seen), false, "the finding's text on disk changed");
    const otherDraft = { ...texts, session: JSON.stringify(upsertComment(draft(), { id: "c2", target: {}, text: "Written in another tab" })) };
    assert.equal(stillAsConfirmed(confirmBaseFrom(otherDraft, {}), {}, seen), false, "the saved draft changed");
    const damaged = { ...texts, record: "# Published review of PR #412\n\n## Reviews\n\n- round 1: comm" };
    assert.equal(stillAsConfirmed(confirmBaseFrom(damaged, {}), {}, seen), false, "the record was cut off");
  });

  test("a draft that couldn't be read falls back to the tab's own", () => {
    const base = confirmBaseFrom({ inspection: INSPECTION_TEXT, diff: DIFF_TEXT, record: null, session: null }, {}, { fallbackSession: draft() });
    assert.equal(base.session.comments[0].text, TYPED);
    assert.deepEqual(base.inspection.findings.map((f) => f.id), parseInspection(INSPECTION_TEXT).findings.map((f) => f.id));
  });
});

describe("a kept finding the record shows already went out", () => {
  test("is marked published, so it stops being offered and the warning doesn't repeat on every confirm", () => {
    const inspection = parseInspection(INSPECTION_TEXT);
    const s = markAlreadyPosted(draft(), { findings: ["F1"], commentIds: ["c1"], hash: "h" });
    assert.equal(findingDecision(s, inspection.findings.find((f) => f.id === "F1")).state, "published");
    assert.deepEqual(s.comments, []);
    assert.equal(s.published.hash, "h", "the round's hash, so the next load doesn't take it for a new round");
    assert.equal(markAlreadyPosted(s, { hash: "h" }), s, "nothing to mark leaves the draft as it is");
  });
});

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  readGh, readRepo, readContext, readThreadsPage, readAliased, aliasedMutation, aliasIndex, chunk, graphqlStep, repoStep,
  classifyGhFailure, failure, FAILURE_KINDS, looksLikeLineRefusal, ALIASES_PER_CALL,
} from "../mods/architect/core/github.js";
import { fixture } from "./helpers.mjs";

const ok = (data) => ({ code: 0, stdout: JSON.stringify(data), stderr: "" });
const json = (name) => JSON.parse(fixture(`publish/${name}`));

describe("reading what gh returns", () => {
  test("exit 4 is the not-logged-in case gh prints for an empty login, and reads as signed-out", () => {
    const read = readGh({ code: 4, stdout: "", stderr: fixture("publish/not-logged-in.txt") });
    assert.equal(read.ok, false);
    assert.equal(read.failure, "signed-out");
  });

  test("gh that can't start (exec rejects) is gh-missing; a result without an exit code is a timeout", () => {
    assert.equal(readGh({ spawnError: "spawn gh ENOENT" }).failure, "gh-missing");
    assert.equal(readGh({ code: null, stdout: "", stderr: "" }).failure, "timeout");
    assert.equal(readGh({ timedOut: true }).failure, "timeout");
  });

  test("exit 1 with one failing alias keeps the data of the aliases that did happen, and the error names its alias", () => {
    const read = readGh({ code: 1, stdout: fixture("publish/threads-partial-failure.json"), stderr: "gh: pull_request_review_thread.line must be part of the diff" });
    assert.equal(read.ok, false);
    assert.equal(read.data.t0.thread.id, "PRRT_new0", "aliases before the failing one were applied on GitHub, so they must not be lost");
    assert.deepEqual(read.errors.map((e) => [e.alias, e.index]), [["t1", 1]]);
    const { done, failed } = readAliased(read, "thread", 0, 2);
    assert.deepEqual([...done.keys()], [0]);
    assert.equal(failed[0].index, 1);
    assert.ok(looksLikeLineRefusal(failed[0].message));
  });

  test("a payload left null without an error of its own still counts as failed", () => {
    const read = readGh({ code: 1, stdout: JSON.stringify({ data: { a0: { thread: { id: "x" } }, a1: null }, errors: [{ message: "Something went wrong", path: ["a0"] }] }) });
    assert.deepEqual(readAliased(read, "resolve", 0, 2).failed.map((f) => f.index), [0, 1]);
  });

  test("an answer without the thread or comment it should have made failed: GitHub refuses a line or path it can't place without any error", () => {
    // As github.com answered on 2026-12-22 for a line outside the diff, a line past the end of the file and an unknown path.
    const threads = readGh({ code: 0, stdout: JSON.stringify({ data: { t0: { thread: { id: "PRRT_1" } }, t1: { thread: null } } }) });
    assert.equal(threads.ok, true, "gh itself reports success");
    const { done, failed } = readAliased(threads, "thread", 0, 2);
    assert.deepEqual([...done.keys()], [0]);
    assert.deepEqual(failed.map((f) => [f.index, f.refusedSilently, f.message]), [[1, true, null]]);
    const reply = readGh({ code: 0, stdout: JSON.stringify({ data: { r0: { comment: null } } }) });
    assert.equal(readAliased(reply, "reply", 0, 1).failed.length, 1);
    const resolve = readGh({ code: 0, stdout: JSON.stringify({ data: { a0: { thread: null } } }) });
    assert.equal(readAliased(resolve, "resolve", 0, 1).failed.length, 1);
  });

  test("GitHub's messages map to the failures a person can act on", () => {
    const kind = (stderr, code = 1) => readGh({ code, stdout: "", stderr }).failure;
    assert.equal(kind("gh: Not Found (HTTP 404)"), "no-repo");
    assert.equal(kind("none of the git remotes configured for this repository point to a known GitHub host"), "no-repo");
    assert.equal(kind("gh: Could not resolve to a PullRequest with the number of 9999."), "no-pr");
    assert.equal(kind("gh: Resource not accessible by integration (HTTP 403)"), "no-access");
    assert.equal(kind("gh: Bad credentials (HTTP 401)"), "signed-out");
    assert.equal(kind("error connecting to api.github.com"), "offline");
    assert.equal(kind("gh: API rate limit exceeded for user ID 1."), "rate-limited");
    assert.equal(kind("gh: Resource protected by organization SAML enforcement."), "sso");
    for (const verdict of ["approve", "request changes on"]) {
      assert.equal(classifyGhFailure({ message: `Review Can not ${verdict} your own pull request`, errors: [{ type: "UNPROCESSABLE" }] }), "own-pr-verdict", `github.com's words for ${verdict}`);
    }
  });

  test("repo view and the context query read into plain facts", () => {
    assert.deepEqual(readRepo(readGh(ok({ nameWithOwner: "acme/alarms", url: "https://github.com/acme/alarms" }))), { owner: "acme", name: "alarms", nameWithOwner: "acme/alarms", url: "https://github.com/acme/alarms" });
    const facts = readContext(readGh(ok(json("context.json"))));
    assert.equal(facts.pr.id, "PR_kwDOK8n1Ac5x");
    assert.equal(facts.pr.viewerDidAuthor, false);
    assert.equal(facts.pending, null);
  });

  test("threads read back skip the viewer's own unsubmitted comments and know who started them", () => {
    const page = readThreadsPage(readGh(ok(json("threads-page-1.json"))));
    assert.equal(page.hasNextPage, true);
    const [first] = page.threads;
    assert.deepEqual(first.comments.map((c) => c.id), ["PRRC_1", "PRRC_2"], "a PENDING comment is only ever the viewer's own draft");
    assert.equal(first.startedByViewer, true);
    assert.equal(first.reviewId, "PRR_round1");
  });
});

describe("invocations as data", () => {
  test("GraphQL goes through an input file, because exec has no stdin and -f would move the variables to the query string", () => {
    const step = graphqlStep({ name: "start", label: "Starting", query: "q", variables: { a: 1 }, pr: 412, dir: "/home/x/data/architect/gh/" });
    assert.deepEqual(step.args, ["api", "graphql", "--input", "/home/x/data/architect/gh/412-start.json"]);
    assert.deepEqual(step.input, { query: "q", variables: { a: 1 } });
    assert.ok(!step.args.includes("-f") && !step.args.includes("-F"));
    assert.deepEqual(repoStep().args, ["repo", "view", "--json", "nameWithOwner,url"]);
  });

  test("aliases are numbered globally, so an error in the second call still names the right comment", () => {
    const { query, variables } = aliasedMutation("thread", [{ body: "a" }, { body: "b" }], 50);
    assert.deepEqual(Object.keys(variables), ["t50", "t51"]);
    assert.match(query, /t51: addPullRequestReviewThread\(input: \$t51\)/);
    assert.equal(aliasIndex("t51"), 51);
    assert.deepEqual(chunk([...Array(ALIASES_PER_CALL + 1).keys()]).map((c) => c.length), [ALIASES_PER_CALL, 1]);
  });
});

describe("failures in words", () => {
  test("every failure has a title and a message that says what to do, with no gaps from missing context", () => {
    for (const kind of FAILURE_KINDS) {
      const f = failure(kind, { pr: 412, repo: "acme/alarms", inspected: "a3f9c1d", current: "b4e2f00", comment: "the comment on x.kt", cause: "It broke." });
      assert.ok(f.title && f.message, kind);
      assert.doesNotMatch(f.message, /undefined|null|\[object/, kind);
      assert.match(f.message, /\.$/, `${kind} ends as a sentence`);
    }
    assert.doesNotMatch(failure("no-pr").message + failure("head-moved").message, /undefined/, "context is optional");
  });

  test("the not-logged-in and head-moved messages name the command that fixes them", () => {
    assert.match(failure("signed-out").message, /gh auth login/);
    assert.match(failure("head-moved", { pr: 412, inspected: "a3f9c1d", current: "b4e2f00" }).message, /\/inspect 412/);
  });
});

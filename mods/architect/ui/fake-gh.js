// Test hook only (props {debug: true, simulate: "fake-gh"}): a stand-in for gh that answers like GitHub does when all
// goes well, so the confirm, the progress and the success state can be looked at without touching a real pull request.
const ok = (data) => ({ code: 0, stdout: JSON.stringify(data), stderr: "" });

/**
 * Whether a tab publishes against this fake instead of gh. Only a tab opened with props {debug: true, simulate: "fake-gh"}
 * does: the palette entries (mod.json) and `architect open` (core/open.js openProps) never pass debug, and test/fake-gh.test.mjs
 * keeps it that way. `debug` is the tab's own reading of props.debug, passed so both must agree.
 */
export function fakeGhWanted(p, debug = p?.debug === true) {
  return debug === true && p?.debug === true && p?.simulate === "fake-gh";
}

/** Review threads as GitHub returns them, one per published comment; `others` lists the comment ids someone else started. */
function threadNodes(published, others) {
  return published.filter((c) => c.thread).map((c) => {
    const mine = !others.includes(c.id);
    return {
      id: c.thread, isResolved: false, isOutdated: false, subjectType: "FILE", path: c.anchor?.path ?? null, line: null, originalLine: null, diffSide: "RIGHT",
      viewerCanResolve: true, viewerCanReply: true, resolvedBy: null,
      comments: { totalCount: 1, nodes: [{ id: "IC_" + c.id, url: null, body: c.quote ?? "", viewerDidAuthor: mine, author: { login: mine ? "you" : "maria" }, replyTo: null, pullRequestReview: { id: "PRR_round1", state: "COMMENTED" } }] },
    };
  });
}

export function fakeGh({ pr, commit = null, own = false, fail = null, published = [], others = [] }) {
  const posted = [];
  return async (_cmd, args, { readInput }) => {
    await new Promise((r) => r());
    const name = args[0] === "repo" ? "repo" : String(args[args.indexOf("--input") + 1]).split("/").pop().replace(/^\d+-|\.json$/g, "");
    if (fail === name) return { code: 1, stdout: "", stderr: "gh: Something went wrong (HTTP 502)" };
    if (fail === "signed-out" && name === "repo") return { code: 4, stdout: "", stderr: "To get started with GitHub CLI, please run:  gh auth login" };
    const input = readInput ? await readInput(args) : null;
    if (name === "repo") return ok({ nameWithOwner: "acme/example", url: "https://github.com/acme/example" });
    if (name === "context" || name === "find-started" || name === "check-started" || name === "check-cleanup" || name === "check-rollback") {
      // After a failed step its own pending review is still there, holding what was added so far, so it can be taken back.
      const pending = name === "check-rollback" ? [{ id: "PRR_fake", createdAt: new Date().toISOString(), comments: { totalCount: posted.length, nodes: posted.filter((v) => v.body).map((v) => ({ body: v.body, path: v.path ?? null })) } }] : [];
      return ok({ data: { viewer: { login: "you" }, repository: { pullRequest: {
        id: "PR_1", number: pr, url: `https://github.com/acme/example/pull/${pr}`, state: "OPEN", isDraft: false,
        headRefOid: commit ?? "0".repeat(40), baseRefOid: "1".repeat(40), viewerDidAuthor: own, author: { login: "author" }, reviews: { nodes: pending },
      } } } });
    }
    if (name.startsWith("threads-read") || name.startsWith("read-back")) return ok({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: threadNodes(published, others) } } } } });
    if (name === "start") return ok({ data: { addPullRequestReview: { pullRequestReview: { id: "PRR_fake", state: "PENDING" } } } });
    if (name.startsWith("threads-") || name.startsWith("replies-") || name.startsWith("resolve-")) {
      const data = {};
      for (const [alias, v] of Object.entries(input?.variables ?? {})) {
        posted.push(v);
        if (alias.startsWith("t")) data[alias] = { thread: { id: `T_${alias}`, comments: { nodes: [{ url: `https://github.com/acme/example/pull/${pr}#${alias}` }] } } };
        if (alias.startsWith("r")) data[alias] = { comment: { id: `C_${alias}`, url: null } };
        if (alias.startsWith("a")) data[alias] = { thread: { id: v.threadId, isResolved: true } };
      }
      return ok({ data });
    }
    if (name === "submit") return ok({ data: { submitPullRequestReview: { pullRequestReview: { id: "PRR_fake", state: "COMMENTED", url: `https://github.com/acme/example/pull/${pr}#pullrequestreview-1` } } } });
    if (name === "check-submit") return ok({ data: { node: { id: "PRR_fake", state: "PENDING" } } });
    return ok({ data: {} });
  };
}

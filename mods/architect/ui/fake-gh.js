// Test hook only (props {debug: true, simulate: "fake-gh"}): a stand-in for gh that answers like GitHub does when all
// goes well, so the confirm, the progress and the success state can be looked at without touching a real pull request.
const ok = (data) => ({ code: 0, stdout: JSON.stringify(data), stderr: "" });

export function fakeGh({ pr, commit = null, own = false, fail = null }) {
  const posted = [];
  return async (_cmd, args, { readInput }) => {
    await new Promise((r) => r());
    const name = args[0] === "repo" ? "repo" : String(args[args.indexOf("--input") + 1]).split("/").pop().replace(/^\d+-|\.json$/g, "");
    if (fail === name) return { code: 1, stdout: "", stderr: "gh: Something went wrong (HTTP 502)" };
    if (fail === "signed-out" && name === "repo") return { code: 4, stdout: "", stderr: "To get started with GitHub CLI, please run:  gh auth login" };
    const input = readInput ? await readInput(args) : null;
    if (name === "repo") return ok({ nameWithOwner: "acme/example", url: "https://github.com/acme/example" });
    if (name === "context") {
      return ok({ data: { viewer: { login: "you" }, repository: { pullRequest: {
        id: "PR_1", number: pr, url: `https://github.com/acme/example/pull/${pr}`, state: "OPEN", isDraft: false,
        headRefOid: commit ?? "0".repeat(40), baseRefOid: "1".repeat(40), viewerDidAuthor: own, author: { login: "author" }, reviews: { nodes: [] },
      } } } });
    }
    if (name.startsWith("threads-read") || name.startsWith("read-back")) return ok({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] } } } } });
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

// Messages from this mod's popups and dialogs to the Plan tab that opened them.
// Module scope is shared by every copy of the mod (AGENTS.md "A mod"), so a popup copy can hand
// its result to the tab copy, whose task wakes on the promise and redraws with its own cx.

const subscribers = new Map(); // key -> Set<subscriber>

export function subscribe(key) {
  const sub = { queue: [], wake: null, closed: false };
  if (!subscribers.has(key)) subscribers.set(key, new Set());
  subscribers.get(key).add(sub);
  return {
    next() {
      if (sub.queue.length) return Promise.resolve(sub.queue.shift());
      return new Promise((resolve) => { sub.wake = resolve; });
    },
    close() {
      sub.closed = true;
      subscribers.get(key)?.delete(sub);
    },
  };
}

export function post(key, message) {
  for (const sub of subscribers.get(key) ?? []) {
    if (sub.wake) { const wake = sub.wake; sub.wake = null; wake(message); } else sub.queue.push(message);
  }
}

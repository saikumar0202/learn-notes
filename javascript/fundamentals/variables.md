---
title: Promises
subject: Javascript
path: Javascript / Fundamentals
prerequisites: []
checked: general knowledge of the ECMAScript specification and MDN Promise documentation (not re-verified against live pages) | 2026-12-03 | https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise | core states, then/catch/finally semantics, microtask timing, combinators (all, allSettled, race, any, withResolvers)
approved: 2026-12-03
---
## Quick recall
1. Q: What are the three states of a Promise? | A: Pending, fulfilled (resolved with a value) and rejected (failed with a reason). Once fulfilled or rejected it is settled and never changes again.
2. Q: What does `.then()` return? | A: A new Promise. Its outcome depends on what the handler returns or throws, which is what makes chaining work.
3. Q: When do `.then` callbacks run? | A: Always asynchronously, as microtasks, after the current synchronous code finishes, even if the promise is already settled.
4. Q: What is the difference between `Promise.all` and `Promise.allSettled`? | A: `all` rejects as soon as any input rejects; `allSettled` waits for every input and reports each outcome as `{status, value|reason}`.
5. Q: What does `await` do? | A: It pauses the enclosing async function until the promise settles, then returns the value or throws the rejection reason. It does not block the thread.
6. Q: Why does a promise without a `.catch` matter? | A: An unhandled rejection is reported as an error (in Node.js it can terminate the process by default), so rejections should always be handled.

## Explanation
A Promise is an object that stands in for a value that is not available yet, typically the result of I/O such as a network request. Instead of passing a callback into a function, the function returns a promise and you attach handlers to it.

```javascript
const p = fetch("/api/user");      // returns a Promise immediately
p.then(res => res.json())          // runs later, when the response arrives
 .then(user => console.log(user))
 .catch(err => console.error(err)) // handles a rejection from any step above
 .finally(() => console.log("done"));
```

### Creating a promise
Most of the time you consume promises returned by APIs. To wrap a callback-style API, use the constructor:

```javascript
function delay(ms) {
  return new Promise((resolve, reject) => {
    if (ms < 0) return reject(new RangeError("ms must be >= 0"));
    setTimeout(resolve, ms);
  });
}
```

### async / await
`async` functions always return a promise, and `await` is syntax over `.then`:

```javascript
async function loadUser(id) {
  try {
    const res = await fetch(`/api/users/${id}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.error("failed", err);
    throw err;
  }
}
```

### Combinators
| Method | Fulfills when | Rejects when |
|---|---|---|
| `Promise.all` | all fulfill (array of values) | any rejects (first reason) |
| `Promise.allSettled` | all settle (never rejects) | never |
| `Promise.race` | first to settle fulfills | first to settle rejects |
| `Promise.any` | first to fulfill | all reject (`AggregateError`) |

## How it works inside
A promise holds an internal state and, while pending, a list of reactions (the handlers you registered). When it settles, each reaction is queued as a microtask. The microtask queue is drained after the current script or task finishes and before the event loop moves on to timers or rendering. That is why promise callbacks run before a `setTimeout(..., 0)` callback.

```javascript
console.log("1 sync");
setTimeout(() => console.log("4 timeout"), 0);
Promise.resolve().then(() => console.log("3 microtask"));
console.log("2 sync");
// order: 1, 2, 3, 4
```

Chaining works because `.then(onFulfilled, onRejected)` returns a new promise:
- If the handler returns a plain value, the new promise fulfills with it.
- If the handler returns a promise (or thenable), the new promise adopts its eventual outcome.
- If the handler throws, the new promise rejects with the thrown value.
- If no handler exists for the outcome (for example no `onRejected`), the outcome passes through to the next promise.

```mermaid
flowchart TD
  A[Pending] -->|resolve value| B[Fulfilled]
  A -->|reject or throw| C[Rejected]
  B --> D[then handlers queued as microtasks]
  C --> E[catch handlers queued as microtasks]
```

## Best practices and real examples
- Always handle rejections: end chains with `.catch`, or use `try/catch` around `await`.
- Run independent work in parallel, not sequentially:

```javascript
// Slow: sequential, total time = a + b
const a = await getA();
const b = await getB();

// Faster: parallel, total time = max(a, b)
const [a2, b2] = await Promise.all([getA(), getB()]);
```

- Use `Promise.allSettled` when partial failure is acceptable (for example loading several optional widgets).
- Check `res.ok` after `fetch`: it only rejects on network failure, not on HTTP 404 or 500.
- Reject with `Error` objects so you get stack traces.
- For timeouts or cancellation, combine with `AbortController` (for example `fetch(url, { signal })`). Promises themselves cannot be cancelled.
- `Promise.withResolvers()` is a newer helper that returns `{ promise, resolve, reject }`. Check current browser and Node support before relying on it.

## Gotchas
- **Forgetting `return` in a chain.** A `.then` handler that starts async work but does not return it breaks the chain; the next step runs too early.
- **`await` inside `forEach`.** `forEach` ignores returned promises. Use a `for...of` loop (sequential) or `Promise.all(items.map(...))` (parallel).
- **Executor errors.** A synchronous throw inside `new Promise(executor)` becomes a rejection, but errors in a later callback (such as inside `setTimeout`) are not caught by the promise.
- **Calling `resolve` twice.** Only the first call counts; later calls are silently ignored.
- **Promise "anti-pattern" wrapping.** Do not wrap something that already returns a promise in `new Promise`.
- **`Promise.all` does not cancel the others** when one rejects; the remaining operations keep running.
- **Unhandled rejections** behave differently across environments (browser console event vs Node.js process behavior). I am not certain of every version-specific default, so check the docs for your runtime.

## Related
(No other pages in the library cover JavaScript topics yet, so there are no links.)

## Sources
- [MDN: Promise](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise)
- [MDN: Using promises](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Using_promises)
- [MDN: async function](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/async_function)
- [ECMAScript specification: Promise objects](https://tc39.es/ecma262/#sec-promise-objects)

## My notes

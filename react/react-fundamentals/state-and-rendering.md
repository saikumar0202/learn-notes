---
title: State, batching and the render cycle
subject: React
path: React / React fundamentals
prerequisites: []
checked: React 18+ behaviour, react.dev | 2026-12-03 | https://react.dev/learn/queueing-a-series-of-state-updates | state snapshots, update queue order, automatic batching, render and commit phases, flushSync, imported from the old Learn app
---
## Quick recall
1. Q: Why does `count` not change inside the handler that calls `setCount`? | A: Each render is a snapshot; the setter only queues an update and schedules a new render, it never changes the current variable.
2. Q: How does React apply `setCount(count + 5); setCount(c => c + 1); setCount(c => c * 2)` from 0? | A: In order: values replace the pending state, updater functions transform it, so 5 → 6 → 12.
3. Q: What is automatic batching? | A: Updates from the same event are processed in one re-render; since React 18 with `createRoot` this also applies in timeouts, promises and native handlers.
4. Q: When should you use an updater function, and what must it never do? | A: Whenever the next state depends on the previous one (repeated updates, stale closures in timers); it must stay pure, with no side effects.

## Explanation
`useState` gives you two things: the **current value** for this render, and a **setter**. Calling the setter does **not** change the variable you already have. Instead it tells React “the next render should use a new value”.

React waits until your event handler finishes, then re-runs your component (a *render*). In that new render, `useState` returns the new value, your component returns new JSX, and React updates the screen.

So inside one click handler, `count` stays the same no matter how many times you call `setCount`.

### Analogy: Ordering at a restaurant
Imagine you are at a restaurant looking at a **photo of the menu** taken when you sat down. You tell the waiter “one more lemonade” three times. The waiter writes each request on a **ticket** — nothing arrives at your table yet.

When you finish talking, the waiter takes the whole ticket to the kitchen **once** (that is batching). The kitchen reads the ticket top to bottom and prepares your order. Then the waiter brings everything to your table **in one trip** (that is the commit).

If your ticket said “make it *two* lemonades in total” three times, you still get two. If it said “*add* one more” three times, you get three. That is the difference between `setCount(count + 1)` and `setCount(c => c + 1)`.

*Where the analogy breaks down:* React is not a separate kitchen running in parallel: rendering is ordinary JavaScript running on the main thread. And unlike a waiter, React may render a component more than once (for example in Strict Mode or when concurrent rendering restarts work), so rendering must be free of side effects.

### In more depth
Every render is a **snapshot**: props, state and the event handlers created during that render all see the same values. A setter call appends an *update* to the hook's queue and schedules a re-render. It never mutates the snapshot.

Updates triggered in the same event are **batched**: React processes them in a single re-render after the handler returns (since React 18 this also applies inside promises, timeouts and native handlers when using `createRoot`).

During the next render, `useState` replays the queue in order starting from the current state:
- a **value** (`setCount(5)`, `setCount(count + 1)`) *replaces* the pending state — note that `count + 1` was already evaluated using the snapshot;
- an **updater function** (`setCount(c => c + 1)`) is *called with* the pending state.

Then React reconciles the new output with the previous one and commits only the differences to the DOM.

### Key terms
- **State (useState)** — Data owned by a component instance that persists between renders. `useState(initial)` returns `[value, setValue]` where `value` is the state for *this* render.
- **Render** — React calling a component function to compute the elements it should display. Rendering must be pure: same inputs, same output, no side effects.
- **Commit** — The phase in which React applies the minimum necessary changes to the DOM, then runs layout effects and schedules passive effects.
- **Automatic batching** — Grouping several state updates into one re-render. Since React 18 (with `createRoot`), updates are batched regardless of where they originate.

### Key takeaways
- State is a **snapshot** per render; setters request a new render, they do not change the current variable.
- Updates in the same event are **batched** into a single render (React 18+: everywhere).
- React applies queued updates **in order**: values replace, updater functions transform the pending state.
- Render and reconcile **compute**; only the **commit** changes the DOM.
- Use **updater functions** when the next state depends on the previous one; keep them **pure**.

## How it works inside
```mermaid
flowchart TD
  A[Event handler calls setCount] --> B[Update added to the hook queue]
  B --> C[Handler returns: one batched render scheduled]
  C --> D[Render: component runs, useState replays the queue]
  D --> E[Reconcile: compare new elements with previous]
  E --> F[Commit: apply DOM changes, run layout effects]
  F --> G[Browser paints, passive effects run]
```

### From click to pixels
1. **The event fires.** React calls the `onClick` handler that was created during the *current* render. Its closure captured `count` from that render.
2. **Setters enqueue updates.** Each `setCount(...)` call adds an entry to the hook’s queue and schedules a re-render. `count` in the handler does not change.
3. **The handler returns — batching.** Because all updates came from the same event, React schedules **one** render, not one per call.
4. **Render.** React calls `Counter()` again. `useState` starts from the stored state and applies queued updates in order. The function returns new JSX.
5. **Reconcile.** React compares the new elements with the previous ones. A `<button>` in the same position is the same button, so only its text needs to change.
6. **Commit.** React mutates the one text node, runs `useLayoutEffect` callbacks, lets the browser paint, and runs `useEffect` callbacks.

### useState update queue
*In the old app this was an interactive visualization.* Choose a handler, predict the result, then click the preview button. Step through the event, the queued updates, the single batched render, reconciliation and commit. The inspector shows the snapshot the handler sees, the queue, the pending state React computes, and the real DOM text.

> **Try all four handlers.** Predict each before you click. The “replace with N” entries are values that were computed *from the snapshot when setCount was called* — that is why three of them collapse into one increment.

### Under the hood
Internally each `useState` hook owns a circular queue of update objects. `dispatchSetState` creates an update with a *lane* (priority), enqueues it, and schedules work on the root. Discrete events such as clicks get a synchronous lane, so the batched render happens right after the event handler returns (in a microtask), not on the next frame.

In the render phase, `updateReducer` walks the queue: updates whose lanes are included in the current render are applied in order; lower-priority updates are skipped but kept (together with every update after them) so the final result is the same as applying all updates in order — just possibly over several renders. Value updates are treated as a reducer `(_, action) => action`; functions as `(state, fn) => fn(state)`.

After render, reconciliation produces a list of effects (placement, update, deletion) on the work-in-progress Fiber tree; the commit phase applies DOM mutations, swaps the current tree pointer, runs layout effects synchronously, then schedules passive effects (`useEffect`).

### Expert detail
Two subtleties matter in production. **Eager state computation**: when a fiber has no pending work, React may compute the next state *inside* the setter call and, if `Object.is` equal to the current state, bail out without scheduling a render — which is why you cannot rely on a component rendering after a "no-op" set. Even when a render does happen, React bails out of children if the hook's state is unchanged.

**Purity and replay**: because concurrent rendering can discard and restart work, and Strict Mode intentionally double-invokes updater functions and component bodies in development, updaters must be pure. An updater that pushes to an external array or logs analytics will misbehave. Side effects belong in event handlers (before calling the setter) or in effects.

Finally, `flushSync` (react-dom) forces the queue to be processed synchronously — useful for measuring the DOM immediately after an update, but it defeats batching and should be rare.

### Lanes, skipped updates and why the result is still deterministic
When a low-priority update (for example inside `startTransition`) is queued before a high-priority one, React may render the high-priority update first. To keep the final state identical to "apply everything in order", React keeps the skipped update **and every update after it** in the queue, rebasing them on top of the state at the skip point. The intermediate screen may show a partial result; the final committed state always equals in-order application.

This is why updaters must be pure and why the old app's simulation — which applies updates strictly in order — gives the same *final* answer as real React for any single-priority batch.

## Best practices and real examples
### Practical example: a quantity stepper
**QuantityStepper.tsx**

```tsx
import { useState } from 'react';

export function QuantityStepper({ max = 10 }: { max?: number }) {
  const [quantity, setQuantity] = useState(1);

  // Derives from the *pending* value, so rapid or batched calls stay correct.
  const change = (delta: number) =>
    setQuantity((q) => Math.min(max, Math.max(1, q + delta)));

  return (
    <div role="group" aria-label="Quantity">
      <button onClick={() => change(-1)} disabled={quantity <= 1}>−</button>
      <output aria-live="polite">{quantity}</output>
      <button onClick={() => change(+1)} disabled={quantity >= max}>+</button>
    </div>
  );
}
```

The updater clamps against the *pending* quantity. If the same handler ever calls `change` twice (or another component batches an update in the same event), the result is still correct.

### Where this matters
- **Shopping carts and steppers** — quantities updated by several controls in one event.
- **Optimistic UI** — incrementing a like count immediately while a request is in flight, then reconciling with the server.
- **Timers, polling and WebSockets** — callbacks that outlive the render that created them must not read stale state.
- **Form wizards** — moving between steps based on the previous step (`setStep(s => s + 1)`).

### Performance implications
> **Batching saves renders.** Three updates in one event cost one render and one commit, not three. Before React 18, updates inside `setTimeout` or promise callbacks were *not* batched; with `createRoot` they are. If you genuinely need the DOM updated synchronously (for example to measure it), use `flushSync` — sparingly, as it bypasses batching.

### Debugging: A stopwatch that stops at 1

**Symptom.** The stopwatch shows 0, then 1, and then stays at 1 forever — even though the interval keeps firing (a `console.log` inside it prints every second).

```tsx
function Stopwatch() {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setSeconds(seconds + 1);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  return <p>{seconds}s</p>;
}
```

**Investigation.**
1. Log `seconds` inside the interval callback. It prints `0` every time.
2. Notice the effect has an empty dependency array, so it runs once — after the *first* render.
3. The interval callback is a closure created in that first render, where `seconds` is `0`.

**Root cause.** A **stale closure**: the interval keeps calling `setSeconds(0 + 1)`. React receives the same value (1) every second, so nothing changes after the first tick. The linter rule `react-hooks/exhaustive-deps` would flag the missing dependency.

**Fix.** Use an updater so the callback never needs to read `seconds`: `setSeconds(s => s + 1)`. The effect can safely keep its empty dependency array. (Adding `seconds` as a dependency also works, but recreates the interval every second.)

### Scenario: The double-counted “like”

A social feed has a like button. The code is:

`setLikes(l => { analytics.track('like'); return l + 1; })`

In development, the analytics dashboard shows **two** events per click, and QA reports that rapidly double-clicking sometimes shows the right count but the event count is inconsistent.

- **What is the most likely reason for two analytics events per click in development?** Strict Mode double-invokes updater functions to surface impure code — In development, Strict Mode calls updaters twice; the side effect inside it fires twice.
- **How should you fix it?** Call `analytics.track` in the click handler and keep the updater pure: `setLikes(l => l + 1)` — side effects belong in event handlers, updaters stay pure.
- **How do you verify the fix?** Write a test that clicks twice and asserts two tracked events and a count of 2 — assert observable behaviour (events and UI), in Strict Mode.

Updater functions and component bodies must be pure because React may call them more than once. Side effects belong in event handlers or effects, and tests should assert user-observable outcomes.

### Lab: Fix the “Add 3” counter
*In the old app this was a hands-on lab where you edited code in a sandbox and automated checks graded it.*

## Gotchas
- **Reading state right after setting it.** `setCount(5); console.log(count)` logs the *old* value, because `count` belongs to the current render’s snapshot. Fix: Compute the next value in a variable (`const next = count + 1; setCount(next); use(next)`) or react to the change in an effect.
- **Using `count + 1` repeatedly in one event.** Every expression reads the same snapshot, so multiple calls produce the same value. Fix: Use an updater function whenever the next state depends on the previous state.
- **Mutating state objects.** `user.name = "Ada"; setUser(user)` passes the same object, so `Object.is` sees no change and React may skip the render. Fix: Create a new object: `setUser({ ...user, name: "Ada" })`.
- **Side effects inside updater functions.** Updaters can be called more than once (Strict Mode, concurrent re-renders). Side effects would run twice. Fix: Keep updaters pure; perform effects in the handler or in `useEffect`.

## Related
- Scope and closures (in the old React curriculum, not imported) (prerequisite) — Closures explain stale state.
- [Reconciliation, keys and state identity](react/react-internals/keys-and-identity.md) (next) — What React does with the output of a render.
- Closures and stale state in effects (in the old React curriculum, not imported)
- Reducers and useReducer (in the old React curriculum, not imported) — useReducer generalises the update queue.
- Practice project in the old app: banking onboarding wizard — Step navigation in the wizard relies on correct state updates.

## Sources
- [State as a Snapshot](https://react.dev/learn/state-as-a-snapshot) — react.dev
- [Queueing a Series of State Updates](https://react.dev/learn/queueing-a-series-of-state-updates) — react.dev
- [Render and Commit](https://react.dev/learn/render-and-commit) — react.dev
- [useState reference](https://react.dev/reference/react/useState) — react.dev
- [React 18: Automatic batching](https://react.dev/blog/2022/03/29/react-v18#new-feature-automatic-batching) — react.dev
- [flushSync reference](https://react.dev/reference/react-dom/flushSync) — react.dev

## My notes

---
title: useEffect
subject: React
path: React / Hooks
prerequisites: [react/hooks/use-state.md]
checked: React 19 docs (react.dev), from general knowledge, not re-verified live | 2026-12-03 | general knowledge | useEffect signature, dependency array behavior, cleanup timing, Strict Mode double-invocation in development, effects vs event handlers, race-condition handling in fetch effects
approved: 2026-12-03
---
## Quick recall
1. Q: What is useEffect for? | A: Synchronizing a component with an external system (network, browser APIs, timers, non-React widgets) after React has rendered and committed to the DOM.
2. Q: What does the dependency array control? | A: When the effect re-runs. `[a, b]` re-runs after renders where `a` or `b` changed (compared with `Object.is`), `[]` runs after mount only (plus cleanup on unmount), and omitting it runs after every render.
3. Q: When does the cleanup function run? | A: Before the effect re-runs with new dependencies, and when the component unmounts. It undoes whatever the previous run set up.
4. Q: Why does my effect run twice in development? | A: In Strict Mode, React deliberately mounts, unmounts, and re-mounts a component once to check that your effect has proper cleanup. This does not happen in production.
5. Q: Should I use an effect to compute a value from props or state? | A: No. Compute it during render (or with `useMemo` if it is expensive). Effects are for syncing with external systems, not for deriving data or reacting to user events.
6. Q: Can the effect function itself be `async`? | A: No, because it must return nothing or a cleanup function, not a Promise. Define an async function inside the effect and call it.

## Explanation
`useEffect` lets a component run code after it has rendered, in order to keep something outside React in sync with the component's current props and state. Typical uses are connecting to a chat server, subscribing to a browser event, starting a timer, or fetching data.

```jsx
import { useState, useEffect } from 'react';

function ChatRoom({ roomId }) {
  const [status, setStatus] = useState('connecting');

  useEffect(() => {
    const connection = createConnection(roomId); // hypothetical helper
    connection.connect();
    setStatus('connected');
    return () => connection.disconnect(); // cleanup
  }, [roomId]);

  return <p>{status}</p>;
}
```

The signature is `useEffect(setup, dependencies?)`. `setup` is a function that may return a cleanup function. `dependencies` is an optional array of every reactive value (props, state, and variables derived from them) that the setup code reads.

A useful mental model: think of an effect as "start synchronizing" and its cleanup as "stop synchronizing", rather than as "on mount" and "on unmount". The component may start and stop synchronizing several times during its life, for example whenever `roomId` changes.

Not everything belongs in an effect:
- Responding to a click or form submit belongs in the event handler.
- Values derivable from props or state belong in the render body.
- Resetting state when a prop changes is usually better done with a `key` (see the useState page).

## How it works inside
### Timing
React renders the component, commits the result to the DOM, and then (normally after the browser has had a chance to paint) runs effects. Effects therefore do not block the browser from showing the updated screen. If you need to measure layout and adjust before paint, `useLayoutEffect` exists for that purpose; I am only noting it here and not covering it in detail.

### Order of operations on an update
1. The component re-renders with new props or state.
2. React compares each dependency to its previous value using `Object.is`.
3. If any differ, React runs the previous effect's cleanup (which still sees the old render's values), then runs the new setup (which sees the new values).
4. If none differ, the effect is skipped.

On unmount, React runs the last cleanup.

### Closures and snapshots
Like event handlers, each effect closes over the props and state of the render that created it. This is why the dependency array matters: it tells React when the closure has become outdated and needs to be replaced. It follows directly from the snapshot behavior described on the useState page.

### Strict Mode
In development, Strict Mode runs an extra setup, cleanup, setup cycle on mount. If your effect is correct, this is invisible. If it is not, the double run exposes a missing or broken cleanup.

### Dependency comparison
Dependencies are compared by reference for objects, arrays, and functions. An object or function created inside the component body is new on every render, so listing it as a dependency causes the effect to run every time.

## Best practices and real examples
### Always clean up what you start
```jsx
useEffect(() => {
  function onResize() {
    setWidth(window.innerWidth);
  }
  window.addEventListener('resize', onResize);
  return () => window.removeEventListener('resize', onResize);
}, []);
```

### Fetching data without a race condition
If `userId` changes quickly, an older request can finish after a newer one. Use a flag (or `AbortController`) in cleanup to ignore stale results.
```jsx
useEffect(() => {
  let ignore = false;

  async function load() {
    const res = await fetch(`/api/users/${userId}`);
    const data = await res.json();
    if (!ignore) setUser(data);
  }
  load();

  return () => {
    ignore = true;
  };
}, [userId]);
```
For production apps, the React docs suggest preferring a framework's data fetching or a dedicated library, since hand-written effects lack caching, deduplication, and similar features.

### Timers with an updater function
```jsx
useEffect(() => {
  const id = setInterval(() => setSeconds(s => s + 1), 1000);
  return () => clearInterval(id);
}, []);
```
Using `s => s + 1` means the effect does not need `seconds` as a dependency.

### Let the linter manage dependencies
Use the `react-hooks/exhaustive-deps` lint rule. Do not silence it to avoid re-runs. Instead, change the code: move values inside the effect, move constants outside the component, or restructure.

### Move non-reactive logic out
If a function or object is only needed inside the effect, define it inside the effect so it is not a dependency.
```jsx
useEffect(() => {
  const options = { serverUrl, roomId };
  const connection = createConnection(options);
  connection.connect();
  return () => connection.disconnect();
}, [serverUrl, roomId]);
```

### Prefer derivation over effect-driven state
```jsx
// Avoid: extra render and extra state
const [fullName, setFullName] = useState('');
useEffect(() => {
  setFullName(first + ' ' + last);
}, [first, last]);

// Prefer: compute during render
const fullName = first + ' ' + last;
```

## Gotchas
- **Missing dependencies:** leaving out a value the effect reads gives stale data, because the effect keeps using the closure from an older render.
- **Infinite loops:** an effect that sets state which is also in its dependency list (or has no dependency array) can re-trigger itself endlessly.
- **Object and function dependencies:** objects, arrays, and functions created during render change identity every time, so the effect re-runs each render. Move them inside the effect, outside the component, or memoize them if appropriate.
- **`async` effect callback:** `useEffect(async () => {...})` returns a Promise, which React does not accept as a cleanup. Use an inner async function.
- **Double run in development:** this is intentional Strict Mode behavior, not a bug. Fix the missing cleanup rather than trying to prevent the second run (for example with a ref flag).
- **Missing cleanup:** forgotten listeners, intervals, and subscriptions leak and can fire after unmount.
- **Effects for user actions:** logic like "send the form on submit" belongs in the submit handler. Putting it in an effect can cause it to run at the wrong time or twice.
- **Chains of effects:** effects that set state to trigger other effects are fragile and cause extra renders. Usually the logic can be computed during render or done in one event handler.
- **Server rendering:** effects do not run during server rendering, so do not rely on them for content that must appear in the initial HTML.
- **Dependency array value comparison:** because comparison uses `Object.is`, mutating an object in place does not trigger the effect.

## Related
- [useState](react/hooks/use-state.md)

## Sources
- [React docs: useEffect](https://react.dev/reference/react/useEffect)
- [React docs: Synchronizing with Effects](https://react.dev/learn/synchronizing-with-effects)
- [React docs: You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)
- [React docs: Lifecycle of Reactive Effects](https://react.dev/learn/lifecycle-of-reactive-effects)

## My notes

---
title: useMemo
subject: React
path: React / Hooks
prerequisites: [react/hooks/use-state.md, react/hooks/use-effect.md]
checked: React 19 docs (react.dev), from general knowledge, not re-verified live | 2026-12-03 | general knowledge | useMemo signature, dependency comparison with Object.is, caching as a performance hint not a guarantee, Strict Mode double calls in development, use with React.memo, relationship to React Compiler
approved: 2026-12-03
---
## Quick recall
1. Q: What does useMemo do? | A: It caches the result of a calculation between renders. React re-runs your function only when a dependency has changed since the last render; otherwise it returns the cached value.
2. Q: What is the signature? | A: `const value = useMemo(calculateValue, dependencies)`. `calculateValue` must be pure, take no arguments, and return a value; `dependencies` lists every reactive value it reads.
3. Q: Is useMemo a semantic guarantee that the value is never recalculated? | A: No. It is a performance optimization. React may discard cached values (for example, in some development scenarios or future features), so your code must still be correct if the function re-runs.
4. Q: When is useMemo actually worth using? | A: When a calculation is noticeably slow, or when you need a stable object or array reference to pass to a component wrapped in `memo` or to use as a dependency of another hook.
5. Q: How are dependencies compared? | A: With `Object.is`, so objects, arrays, and functions are compared by reference. A new object created each render counts as changed.
6. Q: How does useMemo differ from useEffect? | A: `useMemo` computes a value during render and must be pure. `useEffect` runs after render to synchronize with something outside React and does not return a value to render with.

## Explanation
`useMemo` lets you skip repeating an expensive calculation on every render. You give it a function and a list of dependencies. On the first render, React calls the function and stores the result. On later renders, if every dependency is unchanged, React returns the stored result instead of calling the function again.

```jsx
import { useMemo, useState } from 'react';

function TodoList({ todos, filter }) {
  const [theme, setTheme] = useState('light');

  const visibleTodos = useMemo(
    () => todos.filter(t => filter === 'all' || t.status === filter),
    [todos, filter]
  );

  return (
    <div className={theme}>
      <button onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
        Toggle theme
      </button>
      <ul>
        {visibleTodos.map(t => <li key={t.id}>{t.text}</li>)}
      </ul>
    </div>
  );
}
```

Toggling the theme re-renders the component, but because `todos` and `filter` did not change, the filtering is skipped and the previous array is reused.

There are two main reasons to use it:

- **Skipping expensive recalculation.** Filtering, sorting, or transforming a large data set on every render can be slow.
- **Keeping a stable reference.** If you pass an object or array as a prop to a child wrapped in `memo`, or use it as a dependency of `useEffect`, a new object each render defeats the optimization. Memoizing it keeps the same reference while its inputs are unchanged.

Most calculations are fast, and memoizing everything adds code and a small cost of its own. A reasonable approach is to write the code without `useMemo`, then add it where you have measured or clearly observed a problem. The page on the React Compiler covers a build-time tool that can add this kind of memoization automatically.

## How it works inside
### Caching per component instance
React stores the last result and the last dependency array in the same kind of slot that `useState` uses, matched to the hook by call order. That is why `useMemo` must follow the same rules as other hooks: top level of a component or custom hook, never inside conditions or loops.

### Dependency check
On each render React compares the new dependencies to the stored ones item by item using `Object.is`. If all are equal, it returns the cached value without calling your function. If any differ, it calls the function, stores the new result and the new dependencies, and returns the result.

### Purity and Strict Mode
The calculation function runs during render, so it must be pure: no side effects, no mutation of props or state, and the same output for the same inputs. In development, Strict Mode calls the function twice to help catch impurities. One of the results is used. This extra call does not happen in production.

### The cache is not a promise
The React docs describe `useMemo` as a performance hint. React may throw away cached values and recalculate. I am not certain of every circumstance where this happens, so treat the cache as something that usually holds but must never be relied on for correctness. If a feature breaks when the function re-runs, `useMemo` is the wrong tool for it.

### Relationship to useCallback
`useCallback(fn, deps)` is conceptually similar to `useMemo(() => fn, deps)`: it caches a function definition instead of a computed value. This page does not cover `useCallback` in detail.

## Best practices and real examples
### Memoize genuinely slow work
```jsx
const sorted = useMemo(
  () => [...items].sort((a, b) => a.price - b.price),
  [items]
);
```
Copy before sorting (`[...items]`) so you do not mutate a prop. To judge whether it matters, measure with the browser's performance tools or React DevTools Profiler rather than guessing.

### Pair with memo for a stable prop
```jsx
import { memo, useMemo } from 'react';

const Chart = memo(function Chart({ options }) {
  // expensive rendering
  return <canvas />;
});

function Dashboard({ color, size }) {
  const options = useMemo(() => ({ color, size }), [color, size]);
  return <Chart options={options} />;
}
```
Without `useMemo`, `options` would be a new object each render, so `memo` could never skip re-rendering `Chart`. Note that `memo` is not covered in this library yet.

### Stabilize an object used as an effect dependency
```jsx
const connectionOptions = useMemo(
  () => ({ serverUrl, roomId }),
  [serverUrl, roomId]
);

useEffect(() => {
  const connection = createConnection(connectionOptions); // hypothetical helper
  connection.connect();
  return () => connection.disconnect();
}, [connectionOptions]);
```
This works, but as the useEffect page suggests, often a simpler fix is to create the object inside the effect and depend on the primitive values directly.

### Prefer simpler fixes first
- Move constant data outside the component so it is never recreated.
- Keep state as close as possible to where it is used, so fewer components re-render.
- Compute derived values directly during render instead of storing them in state (see the useState page).

### Do not use it to cache side effects
If you need to run something in response to a change, use an event handler or `useEffect`, not `useMemo`.

## Gotchas
- **Missing or wrong dependencies:** leaving out a value the function reads returns stale results. Use the `react-hooks/exhaustive-deps` lint rule, as with `useEffect`.
- **Inline object or function dependencies:** if a dependency is created during render (for example `{}` or `() => {}` passed in), it changes every render and the cache never hits.
- **Mutating dependencies:** because comparison is by reference, mutating an array or object in place does not invalidate the cache. Create new values, as with state.
- **Impure calculations:** side effects, random values, or reading mutable external data inside the function lead to inconsistent output, and Strict Mode's double call may reveal this.
- **Premature optimization:** wrapping every value adds noise and has its own cost, and can hide the real cause of slowness.
- **Memoizing with no consumer benefit:** a stable reference only helps if something downstream (a `memo` component, an effect dependency, another memo) actually compares it. Otherwise the memo gains nothing.
- **Calling inside conditions or loops:** breaks hook ordering. To memoize per item in a list, extract a child component and call `useMemo` inside it.
- **Function returning a function:** `useMemo(() => () => {...}, deps)` works but is awkward; `useCallback` exists for that case.
- **Relying on it for correctness:** the cache may be dropped, so never depend on `useMemo` to run something only once.
- **React Compiler:** if the compiler is enabled in a project, it can memoize automatically, and manual `useMemo` is needed less often. I have not re-verified the compiler's current rules for existing manual memoization; see its page and the official docs.

## Related
- [useState](react/hooks/use-state.md)
- [useEffect](react/hooks/use-effect.md)
- [React Compiler](react/compiler/react-compiler.md)

## Sources
- [React docs: useMemo](https://react.dev/reference/react/useMemo)
- [React docs: memo](https://react.dev/reference/react/memo)
- [React docs: useCallback](https://react.dev/reference/react/useCallback)

## My notes

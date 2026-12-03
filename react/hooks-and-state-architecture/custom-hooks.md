---
title: Custom hooks
subject: React
path: React / Hooks and state architecture
prerequisites: []
checked: React 19 documentation (react.dev) and general knowledge, no live verification | 2026-12-03 | https://react.dev/learn/reusing-logic-with-custom-hooks | custom hook naming rule, state not shared between calls, Rules of Hooks, useSyncExternalStore signature, avoiding lifecycle-wrapper hooks
approved: 2026-12-03
---
## Quick recall
1. Q: What makes a function a custom hook? | A: It is a JavaScript function whose name starts with `use` and which calls other hooks (built-in or custom) inside it.
2. Q: Do two components calling the same custom hook share state? | A: No. Each call gets its own independent state and effects; the hook shares logic, not state.
3. Q: Why must a custom hook be named `use...`? | A: The naming convention lets linters and React's tooling recognise it so the Rules of Hooks can be enforced inside it.
4. Q: When should I extract a custom hook? | A: When the same stateful logic repeats, or when a component mixes several concerns and a named hook would make its intent clearer.
5. Q: How do I share actual state between components? | A: Lift state up, use context, or use an external store (for example via `useSyncExternalStore`); calling a custom hook twice will not do it.
6. Q: Can a custom hook return anything? | A: Yes: a value, an array, an object, a function, or nothing. You design its API like any other function.

## Explanation
A custom hook is a function you write that uses other hooks and packages up a piece of logic so several components can reuse it. React does not give it special treatment: it is an ordinary function that happens to call hooks, and the `use` prefix is the signal (to humans and tools) that it follows the Rules of Hooks.

A typical example is a hook that tracks whether the browser is online:

```jsx
import { useSyncExternalStore } from 'react';

function subscribe(callback) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

export function useOnlineStatus() {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine, // client snapshot
    () => true              // server snapshot
  );
}

function StatusBar() {
  const isOnline = useOnlineStatus();
  return <h1>{isOnline ? 'Online' : 'Disconnected'}</h1>;
}
```

Components read `useOnlineStatus()` and do not care how it works. That separation is the main benefit: the component describes what it needs, and the hook hides how it is obtained.

### Logic is shared, state is not
Every call to a custom hook creates its own state. If two components both call `useFormInput('')`, each gets its own value. Within one component, calling the hook twice also gives two independent states.

```jsx
function useFormInput(initial) {
  const [value, setValue] = useState(initial);
  return { value, onChange: e => setValue(e.target.value) };
}

function Form() {
  const first = useFormInput('');  // independent state
  const last = useFormInput('');   // independent state
  // ...
}
```

## How it works inside
React tracks hook state per component instance, by call order. It does not know a custom hook exists: when `Form` renders, the hooks called inside `useFormInput` are simply part of `Form`'s ordered list of hook calls. So a custom hook is effectively inlined into the calling component.

```mermaid
flowchart TD
  A[Form renders] --> B[useFormInput call 1]
  B --> B1[useState slot 1]
  A --> C[useFormInput call 2]
  C --> C1[useState slot 2]
  A --> D[other hooks in Form]
```

Consequences:
- Rules of Hooks apply: call hooks at the top level, in the same order on every render, never inside conditions or loops.
- Custom hooks re-run on every render of the component that calls them, so they should be fast and free of side effects during rendering.
- When a value passed in changes, the hook sees it on the next render like any other value. Because the hook runs during render, any function or object you pass in is new each render unless memoized, which matters if it ends up in an effect's dependency list (see [useEffect](react/hooks/use-effect.md)).

## Best practices and real examples
- **Name by what it does for the caller**, not by implementation: `useOnlineStatus`, `useDebouncedValue`, `useLocalStorage`.
- **Keep them focused.** A hook that does one thing composes better than one that does five.
- **Extract when it clarifies**, not just to avoid duplication. If a component has a `useState` plus an `useEffect` that together implement one idea, a named hook documents that idea.
- **Prefer hooks that wrap a real need.** React's docs advise against creating lifecycle-style wrappers like `useMount` that only repackage `useEffect`; they hide the dependency logic and fight the linter.
- **Use `useSyncExternalStore` for subscribing to external data** (browser APIs, outside stores) rather than hand-rolling `useState` plus `useEffect`.
- **Return a stable, simple API.** Return an object when there are several values (callers can pick names), or a tuple when it mirrors `useState`.
- **Pass event handlers in carefully.** If a hook accepts a callback that changes every render, avoid putting it directly in an effect's dependency array unless you intend to resubscribe. React documents `useEffectEvent` for this case, but check the current docs for its stability status in your React version.

### Example: debounced value
```jsx
import { useState, useEffect } from 'react';

export function useDebouncedValue(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);

  return debounced;
}
```

## Gotchas
- **Expecting shared state.** Two components using the same hook do not see each other's changes. Use context or an external store for that.
- **Forgetting the `use` prefix.** The code may still run, but the linter will not check it and readers will not recognise it as a hook.
- **Calling a hook conditionally** inside a custom hook, or calling the custom hook conditionally, breaks hook order.
- **Unstable dependencies.** Objects or functions created inline and passed to a hook can cause effects inside it to re-run every render.
- **Over-abstracting.** Wrapping a single `useState` in a custom hook with no added meaning just adds indirection.
- **Not a place for rendering.** Hooks return values; they do not return JSX (that is what components are for).
- **Manual memoization.** Whether you need `useMemo` or `useCallback` inside hooks depends on whether you use the [React Compiler](react/compiler/react-compiler.md); I have not verified the current compiler's exact behaviour here, so check its docs.

## Related
- [useState](react/hooks/use-state.md)
- [useEffect](react/hooks/use-effect.md)
- [useMemo](react/hooks/use-memo.md)
- [React Compiler](react/compiler/react-compiler.md)
- [State, batching and the render cycle](react/react-fundamentals/state-and-rendering.md)

## Sources
- [Reusing Logic with Custom Hooks, react.dev](https://react.dev/learn/reusing-logic-with-custom-hooks)
- [Rules of Hooks, react.dev](https://react.dev/reference/rules/rules-of-hooks)
- [useSyncExternalStore, react.dev](https://react.dev/reference/react/useSyncExternalStore)

## My notes

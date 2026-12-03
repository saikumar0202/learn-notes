---
title: useLayoutEffect
subject: React
path: React / Hooks
prerequisites: [react/hooks/use-state.md]
checked: React 19 docs (react.dev), from general knowledge, not re-verified live | 2026-12-03 | general knowledge | useLayoutEffect signature, timing relative to paint, cleanup behavior, server rendering warning, comparison with useEffect, Strict Mode behavior
approved: 2026-12-03
---
## Quick recall
1. Q: What does useLayoutEffect do? | A: It runs your setup function after React has updated the DOM but before the browser repaints the screen, so you can read layout and adjust before the user sees anything.
2. Q: How does it differ from useEffect? | A: useEffect usually runs after the browser has painted; useLayoutEffect runs earlier and blocks painting until it (and any state updates it triggers) finish.
3. Q: When should you reach for it? | A: When you must measure DOM layout (size, position) and then re-render or adjust based on it, and a post-paint effect would cause a visible flicker.
4. Q: What is the cost of using it? | A: It blocks the browser from painting, so slow work inside it makes the UI feel sluggish. Prefer useEffect unless you see a flicker.
5. Q: Does it run during server rendering? | A: No. Effects never run on the server, and React historically warned about useLayoutEffect in server rendering. Check the current docs for whether that warning still applies in your React version.
6. Q: What is its signature? | A: `useLayoutEffect(setup, dependencies?)`. Setup may return a cleanup function, and the dependency array works the same way as in useEffect.

## Explanation
`useLayoutEffect` is a version of `useEffect` that fires earlier: after React has committed changes to the DOM, but before the browser paints. Inside it you can read layout information such as `getBoundingClientRect()` or `offsetHeight`, and if you set state there, React re-renders synchronously before the browser paints. The user never sees the intermediate state.

The classic use case is a tooltip that must be positioned relative to its target, where the position depends on the tooltip's own measured size.

```jsx
import { useState, useRef, useLayoutEffect } from 'react';

function Tooltip({ children, targetRect }) {
  const ref = useRef(null);
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    setHeight(ref.current.getBoundingClientRect().height);
  }, [children]);

  const top = targetRect ? targetRect.top - height : 0;
  return (
    <div ref={ref} style={{ position: 'absolute', top }}>
      {children}
    </div>
  );
}
```

With `useEffect` here, the browser could paint the tooltip at the wrong position first, then jump to the corrected one. With `useLayoutEffect`, the correction happens before paint.

The `useState` hook is relevant because the usual pattern is: measure in the layout effect, store the result in state, and render with it.

## How it works inside
### Timing
The rough order for an update is:
1. React calls your component (render phase).
2. React applies changes to the DOM (commit phase).
3. Layout effects run (cleanups of the previous ones first, then new setups).
4. The browser paints.
5. Regular effects (`useEffect`) typically run.

Because layout effects run in step 3, any DOM reads there see the freshly updated DOM, and reading layout forces the browser to calculate it synchronously.

### State updates inside layout effects
If you call a setter inside a layout effect, React re-renders immediately and synchronously, before the browser paints. This is what removes the flicker, but it also means two render passes happen before the user sees a frame.

### Cleanup and dependencies
Like `useEffect`, setup may return a cleanup function. React runs cleanup before re-running the effect with changed dependencies and when the component unmounts. With no dependency array, the effect runs after every commit; with `[]`, only after mount.

### Strict Mode
In development, Strict Mode runs an extra setup and cleanup cycle on mount to help find missing cleanup logic. This does not happen in production.

### Server rendering
Effects do not run on the server. I recall React warning when `useLayoutEffect` was used in components rendered on the server, because the layout work cannot happen there. I am not certain whether this warning is still emitted in the latest React version, so verify against the current docs.

## Best practices and real examples
### Default to useEffect
Use `useEffect` for data fetching, subscriptions, logging, and most synchronization. Switch to `useLayoutEffect` only when you can observe a visual flicker or must measure before paint.

### Measure, then adjust
```jsx
function AutoGrow({ value }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }, [value]);

  return <textarea ref={ref} value={value} readOnly />;
}
```
Here the height is adjusted directly on the DOM node before paint, so no flicker appears as the content changes.

### Keep the work small
Layout effects block painting. Do only the measurement and the minimal adjustment, and avoid heavy computation or network calls.

### Clean up what you set up
```jsx
useLayoutEffect(() => {
  const observer = new ResizeObserver(() => { /* ... */ });
  observer.observe(ref.current);
  return () => observer.disconnect();
}, []);
```

### Server-rendered apps
If your component is server rendered and needs layout measurement, consider rendering a sensible default on the server and measuring after mount on the client. Check your framework's guidance, since the exact recommended approach varies.

## Gotchas
- **Performance:** slow code in a layout effect delays the first paint of that update. Measure before assuming you need it.
- **Layout thrashing:** interleaving DOM reads and writes forces repeated synchronous layouts. Batch reads first, then writes.
- **Double render:** setting state in a layout effect causes an extra synchronous render. If you can compute the value during render, do that instead.
- **Not for server output:** the effect does not run during server rendering, so the server HTML cannot reflect measured values.
- **Hydration mismatches:** if the first client render depends on measured values that differ from the server HTML, you may see mismatch warnings.
- **Same hook rules apply:** call it at the top level of the component, never conditionally.
- **Not a fix for logic bugs:** if the real problem is a stale closure or missing dependency, switching effect type will not solve it.
- **Unsure area:** exact behavior of the server warning and any changes in recent React versions are from memory, not re-verified.

## Related
- [useState](react/hooks/use-state.md)

## Sources
- [React docs: useLayoutEffect](https://react.dev/reference/react/useLayoutEffect)
- [React docs: useEffect](https://react.dev/reference/react/useEffect)

## My notes

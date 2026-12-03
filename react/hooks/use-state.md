---
title: useState
subject: React
path: React / Hooks
prerequisites: []
checked: React 19 docs (react.dev), from general knowledge, not re-verified live | 2026-12-03 | general knowledge | useState signature, updater functions, lazy initialization, state snapshot behavior, bailout on equal value, key-based reset
approved: 2026-12-03
---
## Quick recall
1. Q: What does useState return? | A: An array of exactly two items: the current state value and a setter function, usually destructured as `const [value, setValue] = useState(initial)`.
2. Q: When is the initial value used? | A: Only on the first render of that component instance; on later renders the argument is ignored and React returns the stored state.
3. Q: How do you update state based on the previous value? | A: Pass an updater function, e.g. `setCount(c => c + 1)`, so it works from the latest queued state rather than the value captured in the current render.
4. Q: Why does `setCount(count + 1)` called three times add only 1? | A: Each call uses the same `count` from the current render's snapshot, so all three queue "set to the same number".
5. Q: How do you avoid running an expensive initializer every render? | A: Pass a function: `useState(() => computeInitial())`. React calls it only on the initial render.
6. Q: Should you mutate objects or arrays held in state? | A: No. Create a new object or array (spread, map, filter) so React sees a changed reference and re-renders.

## Explanation
`useState` lets a function component remember information between renders. You call it at the top level of the component with an initial value, and it returns the current value and a setter function.

```jsx
import { useState } from 'react';

function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>Clicked {count} times</button>;
}
```

Calling the setter does not change the variable in the running function. It asks React to re-render the component with a new value, and that next render receives the updated state.

Use state for values that change over time and that should affect what is displayed. If a value can be computed from props or other state, compute it during render instead of storing it. If a value should persist but not trigger a re-render, a ref is usually more appropriate (see `useRef`, not yet in this library).

## How it works inside
React stores state outside your function, attached to the component's position in the tree. Each render, hooks are matched to their stored slots by call order, which is why hooks must be called in the same order every time (no conditions, loops, or early returns before them).

### Snapshots
State behaves like a snapshot for each render. Event handlers created in that render "see" that render's values. Setting state schedules a new render rather than altering the current one.

### Batching and updater functions
React batches multiple state updates in the same event (and, since React 18, in timeouts, promises, and other contexts too) into one re-render. Updates are queued. A plain value replaces the state; an updater function receives the pending state and returns the next one. The queue is processed in order during the next render.

### Bailout
If the new value is identical to the current one according to `Object.is`, React skips re-rendering children and effects. It may still call your component function once more before bailing out, so render must stay pure.

### Strict Mode
In development, Strict Mode calls initializer and updater functions twice to help detect impurities. Only one result is used.

## Best practices and real examples
### Use updater functions when the next value depends on the previous one
```jsx
function addThree() {
  setCount(c => c + 1);
  setCount(c => c + 1);
  setCount(c => c + 1); // count increases by 3
}
```

### Replace objects and arrays immutably
```jsx
const [user, setUser] = useState({ name: 'Ada', age: 36 });
setUser({ ...user, age: 37 });

const [todos, setTodos] = useState([]);
setTodos(prev => [...prev, { id: 1, text: 'Learn state' }]);
setTodos(prev => prev.filter(t => t.id !== 1));
```

### Lazy initialization
```jsx
const [data, setData] = useState(() => JSON.parse(localStorage.getItem('data') ?? 'null'));
```
Pass the function itself, not its result (`useState(compute())` runs `compute` every render, though only the first result is used).

### Keep state minimal
Avoid duplicating derived data in state.
```jsx
const [items, setItems] = useState([]);
const total = items.reduce((sum, i) => sum + i.price, 0); // derive, don't store
```

### Reset state with a key
Changing the `key` of a component makes React create a fresh instance with fresh state.
```jsx
<Profile key={userId} userId={userId} />
```

### Functions as state values
To store a function, wrap it so React doesn't treat it as an updater: `setFn(() => myFunction)`.

## Gotchas
- **Stale reads after setting:** `console.log(count)` right after `setCount(count + 1)` prints the old value.
- **Mutation doesn't re-render:** `user.age = 37; setUser(user)` keeps the same reference, so React bails out.
- **Setter doesn't merge:** unlike class `setState`, passing a partial object replaces the whole state. Spread the old object yourself.
- **Calling the setter during render** unconditionally causes an infinite loop. Setting state of the same component during render is allowed only in narrow patterns (guarded by a condition, for adjusting state from props), and usually derivation or a key is better.
- **Initial value ignored later:** `useState(props.initial)` doesn't follow later prop changes. Either lift state, derive, or reset with a key.
- **Conditional hooks:** calling `useState` inside `if`, loops, or nested functions breaks hook ordering.
- **Closures in async code:** a timeout or fetch callback uses the state from the render that created it. Use updater functions or refs when you need the latest value.
- **Object.is comparison:** `NaN` equals `NaN`, and `+0` differs from `-0`; rarely matters in practice.

## Related
(No other pages exist in the library yet.)

## Sources
- [React docs: useState](https://react.dev/reference/react/useState)
- [React docs: State as a Snapshot](https://react.dev/learn/state-a-components-memory)
- [React docs: Queueing a Series of State Updates](https://react.dev/learn/queueing-a-series-of-state-updates)

## My notes

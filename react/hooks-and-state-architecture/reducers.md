---
title: Reducers and useReducer
subject: React
path: React / Hooks and state architecture
prerequisites: [react/hooks-and-state-architecture/custom-hooks.md]
checked: React 19 documentation (react.dev) and general knowledge, no live verification | 2026-12-03 | https://react.dev/reference/react/useReducer | useReducer signature and return values, reducer purity, dispatch identity, Strict Mode double-invocation, lazy init argument, Extracting State Logic into a Reducer guide
approved: 2026-12-03
---
## Quick recall
1. Q: What does `useReducer(reducer, initialArg, init?)` return? | A: An array of two items: the current state and a `dispatch` function that sends an action to the reducer.
2. Q: What is a reducer? | A: A pure function `(state, action) => newState` that computes the next state from the current state and an action, without mutating or causing side effects.
3. Q: What does calling `dispatch(action)` do? | A: It queues an update; React calls your reducer with the latest queued state and the action during the next render, then re-renders with the result.
4. Q: When is useReducer a better fit than useState? | A: When state is an object with several related fields, when many events update it in different ways, or when the next state depends on complex logic you want to test and name in one place.
5. Q: Why must a reducer not mutate state? | A: React compares old and new state by identity (`Object.is`); mutating and returning the same object means React may skip the re-render, and it breaks purity (Strict Mode calls reducers twice to catch this).
6. Q: Does `dispatch` change between renders? | A: No. Its identity is stable, so it is safe to omit from dependency arrays and to pass to children or context without causing re-renders by itself.

## Explanation
`useReducer` is a hook for state that changes through named events rather than direct assignment. Instead of calling several setters scattered through event handlers, components describe *what happened* by dispatching an action, and one function, the reducer, decides how state changes in response.

```jsx
import { useReducer } from 'react';

function reducer(state, action) {
  switch (action.type) {
    case 'added':
      return [...state, { id: action.id, text: action.text, done: false }];
    case 'toggled':
      return state.map(t => (t.id === action.id ? { ...t, done: !t.done } : t));
    case 'deleted':
      return state.filter(t => t.id !== action.id);
    default:
      throw new Error('Unknown action: ' + action.type);
  }
}

let nextId = 0;

export function TodoApp() {
  const [todos, dispatch] = useReducer(reducer, []);

  return (
    <>
      <button onClick={() => dispatch({ type: 'added', id: nextId++, text: 'New task' })}>
        Add
      </button>
      <ul>
        {todos.map(t => (
          <li key={t.id}>
            <label>
              <input
                type="checkbox"
                checked={t.done}
                onChange={() => dispatch({ type: 'toggled', id: t.id })}
              />
              {t.text}
            </label>
            <button onClick={() => dispatch({ type: 'deleted', id: t.id })}>Delete</button>
          </li>
        ))}
      </ul>
    </>
  );
}
```

### useState versus useReducer
They are two interfaces to the same underlying mechanism. React's docs describe `useState` as essentially a special case of a reducer. Choose by readability:

- `useState`: less code up front, good when updates are simple and independent.
- `useReducer`: more code up front, but all transitions live in one place, so they are easier to read, test (the reducer is a plain function) and debug (you can log every action).

### Action shape
Actions can be any value. By convention they are objects with a `type` string describing what happened (past tense or event-like names such as `'added'` work well) plus any data needed. Describe the user's event, not the setter you want to run: `'reset_form_submitted'` rather than `'set_all_fields_empty'`.

### Lazy initialization
The third argument is an optional initializer function. React calls `init(initialArg)` once to compute the starting state, which avoids re-running expensive setup on every render.

```jsx
function init(initialName) {
  return { name: initialName, todos: loadTodos(initialName) };
}

const [state, dispatch] = useReducer(reducer, 'Taylor', init);
```

Pass the function itself (`init`), not its result (`init('Taylor')`), otherwise it runs on every render.

## How it works inside
Conceptually, React stores the current state and a queue of pending actions for each `useReducer` call in a component instance (tracked by hook call order, as with other hooks; see [Custom hooks](react/hooks-and-state-architecture/custom-hooks.md)). Calling `dispatch` adds an action to the queue and schedules a render. During the next render, React replays the queued actions through the reducer, in order, starting from the previous state, and hands the final state to your component.

```mermaid
sequenceDiagram
  participant UI as Event handler
  participant R as React
  participant Red as reducer
  participant C as Component
  UI->>R: dispatch(action)
  R->>R: queue action, schedule render
  R->>Red: reducer(prevState, action)
  Red-->>R: nextState
  R->>C: re-render with nextState
```

Points that follow from this (the details of batching and in-order replay are covered in [State, batching and the render cycle](react/react-fundamentals/state-and-rendering.md)):

- **State in a handler is a snapshot.** Calling `dispatch` does not change the `state` variable in the code that is already running; you see the new value on the next render.
- **Multiple dispatches in one event are batched** into one re-render, and each action is applied to the result of the previous one.
- **Bail-out.** If the reducer returns a value identical (`Object.is`) to the current state, React skips re-rendering children and does not fire effects for it. React may still call your component once more before bailing out, which is harmless if the reducer is pure.
- **Purity is enforced in development.** In Strict Mode React calls the reducer (and the initializer) twice and discards one result. If outputs differ, you have a hidden side effect or mutation.
- **Dispatch has a stable identity**, because it is bound to the hook's internal queue, not to a particular render.

## Best practices and real examples
- **Keep reducers pure.** No fetches, timers, random numbers, `Date.now()`, or DOM access inside. Put the data in the action instead (for example, generate the id in the event handler, as in the example above).
- **Never mutate.** Return new objects and arrays with spread, `map`, `filter`, or similar. Writing `state.push(x)` and returning `state` is the classic bug. Libraries such as Immer can let you write mutating-looking code safely; `useImmerReducer` comes from the `use-immer` package, not from React.
- **Throw on unknown action types** in the `default` branch, so typos surface immediately rather than silently doing nothing.
- **Model events, not setters.** One action should usually correspond to one user-visible thing that happened, and the reducer can update several fields at once so state never ends up half-updated.
- **Use a discriminated union in TypeScript** for actions so each `type` carries the right payload and `switch` is exhaustive.
- **Test the reducer directly.** Because it is a plain function, a test is just `expect(reducer(before, action)).toEqual(after)`.
- **Pair with context for deep trees.** A common pattern is to put `state` in one context and `dispatch` in another, so components that only dispatch do not re-render when state changes. Wrap it in a custom hook such as `useTasks()` and `useTasksDispatch()`.
- **Dispatch from effects when needed**, but prefer dispatching from event handlers; effects are for synchronizing with external systems (see [useEffect](react/hooks/use-effect.md)).

### Example: a form with related fields and a status
```jsx
const initial = { values: { email: '' }, status: 'idle', error: null };

function formReducer(state, action) {
  switch (action.type) {
    case 'field_changed':
      return { ...state, values: { ...state.values, [action.name]: action.value } };
    case 'submit_started':
      return { ...state, status: 'submitting', error: null };
    case 'submit_succeeded':
      return { ...initial, status: 'success' };
    case 'submit_failed':
      return { ...state, status: 'idle', error: action.error };
    default:
      throw new Error('Unknown action: ' + action.type);
  }
}
```

Here `status` and `error` always change together with the actions that cause them, which is awkward to guarantee with three separate `useState` calls.

## Gotchas
- **Mutating state.** Pushing into an array or assigning a property on `state` and returning it can cause missed updates and Strict Mode surprises.
- **Reading `state` right after `dispatch`.** It still holds the old value until the next render. If you need the result, compute it separately or use an effect that reacts to the new state.
- **Side effects in the reducer.** Because it may run twice in development (and React may re-run it during rendering), network calls or logging with consequences will be duplicated.
- **Forgetting to return state.** A branch with no `return` yields `undefined` as the new state. A `default` that throws helps catch this.
- **Calling the initializer instead of passing it.** `useReducer(reducer, init(arg))` runs `init` every render; use `useReducer(reducer, arg, init)`.
- **Async logic.** A reducer cannot be async and `dispatch` does not accept thunks. Do the async work in a handler or effect, then dispatch the outcome (`submit_succeeded` / `submit_failed`).
- **Stale or huge reducers.** A reducer that grows into dozens of cases may be a sign to split state into several reducers or to move to an external store; I have not given a specific threshold since it depends on the codebase.
- **Different from Redux.** `useReducer` state is local to a component (and its descendants if you pass it down). It is not a global store unless you place it in context yourself. Redux is a separate library that uses the same reducer idea.

## Related
- [useState](react/hooks/use-state.md)
- [useEffect](react/hooks/use-effect.md)
- [State, batching and the render cycle](react/react-fundamentals/state-and-rendering.md)
- [Custom hooks](react/hooks-and-state-architecture/custom-hooks.md)
- [useMemo](react/hooks/use-memo.md)

## Sources
- [useReducer, react.dev](https://react.dev/reference/react/useReducer)
- [Extracting State Logic into a Reducer, react.dev](https://react.dev/learn/extracting-state-logic-into-a-reducer)
- [Scaling Up with Reducer and Context, react.dev](https://react.dev/learn/scaling-up-with-reducer-and-context)

## My notes

---
title: React Compiler
subject: React
path: React / Compiler
prerequisites: [react/hooks/use-state.md]
checked: React Compiler 1.0 and React 19 docs (react.dev), from general knowledge, not re-verified live | 2026-12-03 | https://react.dev/learn/react-compiler | what the compiler does, Babel plugin setup, eslint-plugin-react-hooks rules, "use no memo" directive, compilationMode options, React 17/18 support via react-compiler-runtime
approved: 2026-12-03
---
## Quick recall
1. Q: What is React Compiler? | A: A build-time tool (a Babel plugin) that analyzes your components and hooks and automatically inserts memoization, so you rarely need to write `useMemo`, `useCallback`, or `React.memo` by hand.
2. Q: What does it assume about your code? | A: That it follows the Rules of React: components and hooks are pure during render, props and state are not mutated, and hooks are called unconditionally at the top level.
3. Q: What happens to code it cannot safely optimize? | A: The compiler skips that component or hook and leaves it as is; it does not break it. Skipped code simply runs without the automatic memoization.
4. Q: How do you opt a single component out? | A: Add the `"use no memo"` directive at the top of the function body, which is useful as a temporary escape hatch while debugging.
5. Q: Does it change how `useState` works? | A: No. State semantics are the same; the compiler only caches computed values, JSX, and functions between renders when their inputs have not changed.
6. Q: Which React versions does it work with? | A: It targets React 19 directly. React 17 and 18 are supported by adding the `react-compiler-runtime` package and setting a `target` in the config (check the current docs for exact details).

## Explanation
React re-renders a component whenever its state changes or its parent re-renders. Historically, avoiding wasted work meant memoizing by hand: `React.memo` for components, `useMemo` for values, and `useCallback` for functions. This is easy to forget, easy to get wrong (bad dependency arrays), and clutters code.

React Compiler moves that work to build time. It reads your component code, works out which values depend on which inputs, and rewrites the code so unchanged parts are reused between renders. You write plain code, and the compiled output behaves as if you had memoized carefully.

Relation to `useState`: state is still how a component remembers things between renders. The compiler does not replace it. It reduces unnecessary re-computation and re-rendering of the work that follows from state and props changing.

A minimal Babel setup looks like this (the plugin must run first in the plugin list):

```js
// babel.config.js
module.exports = {
  plugins: [
    'babel-plugin-react-compiler',
  ],
};
```

Most setups use a framework or bundler integration (Vite, Next.js, Expo, and others have documented ways to enable it). Check the current docs for your tool, since the exact option names have changed over time and I have not re-verified them live.

## How it works inside
### Analysis
The compiler converts your function into an intermediate representation and tracks data flow: which values come from props, state, or context, and which expressions depend on them. This is possible only because the Rules of React make render a pure function of its inputs.

### Memoization output
Compiled components keep a small cache for each instance. Each cached piece (a computed value, a JSX element, a callback) is stored along with the inputs it depended on. On the next render, if those inputs are identical (compared by reference, like `Object.is`), the cached result is reused; otherwise it is recomputed.

Conceptually this is finer-grained than hand-written memoization. It can cache parts of a component's output, and it can memoize after an early return, which `useMemo` cannot do because hooks cannot be called conditionally.

### Bailing out
If the compiler detects something it cannot reason about safely (for example, mutation of props or values in a way that breaks its assumptions), it skips that function. The rest of the file is still compiled.

### Compilation modes
By default it compiles every component and hook it can find. Configuration options exist to compile only annotated functions (opt-in) or to tune behavior. The option names should be checked against the current docs.

### Lint support
The `eslint-plugin-react-hooks` package includes rules that surface code the compiler cannot handle or that violates the Rules of React. Running it is the easiest way to find problems before enabling the compiler.

## Best practices and real examples
### Write plain components first
```jsx
function TodoList({ todos, filter }) {
  const visible = todos.filter(t => filter === 'all' || t.status === filter);
  return (
    <ul>
      {visible.map(t => <li key={t.id}>{t.text}</li>)}
    </ul>
  );
}
```
No `useMemo` is needed here. The compiler can cache `visible` and the list JSX when `todos` and `filter` are unchanged.

### Keep immutable state updates
The compiler relies on reference checks, so the immutable patterns from the `useState` page matter even more.
```jsx
setTodos(prev => [...prev, newTodo]); // good
todos.push(newTodo); setTodos(todos); // mutation: breaks assumptions
```

### Adopt incrementally
- Run the ESLint rules first and fix reported issues.
- Enable the compiler on part of the codebase (a directory or opt-in mode) and test.
- Use `"use no memo"` to exclude a component while you investigate a problem:
```jsx
function Legacy() {
  "use no memo";
  // ...
}
```

### Existing manual memoization
You do not need to delete existing `useMemo` and `useCallback` calls. For new code, prefer leaving them out. One case where keeping them can still matter: a memoized value used as an effect dependency, where you want precise control over when the effect re-runs. The docs discuss this; I'm summarizing from memory, so confirm there.

### Verify with React DevTools
Compiled components are marked in React DevTools (a "Memo" style badge), which helps confirm the compiler processed them.

## Gotchas
- **It is not a fix for impure code.** If render has side effects or mutates shared data, the compiler may skip the component or, in the worst case, expose existing bugs.
- **Skipped components are silent at runtime.** Use the lint rules or the compiler's diagnostics to find out what was skipped.
- **Mutating props, state, or values after render** (including module-level variables read during render) violates the Rules of React and can cause stale output.
- **Removing manual memoization from existing code** can change behavior in edge cases (for example effect dependencies). Test before deleting.
- **Older React versions** need the runtime package and a target setting. Version support details may have changed; check the docs.
- **Plugin order and build tool support** vary. The Babel plugin generally needs to run early; other tools (such as SWC) have had more limited or experimental support, so verify for your setup.
- **It does not remove the cost of expensive work itself.** It avoids repeating work, but a slow first render or a huge list still needs other fixes (virtualization, splitting work).
- **Version status:** I am describing the stable 1.0 behavior from general knowledge; features and options may have shifted since.

## Related
- [useState](react/hooks/use-state.md)

## Sources
- [React Compiler (react.dev)](https://react.dev/learn/react-compiler)
- [React Compiler: Installation](https://react.dev/learn/react-compiler/installation)
- [Rules of React](https://react.dev/reference/rules)
- [React Compiler Introduction (react.dev blog)](https://react.dev/blog/2025/10/07/react-compiler-1)

## My notes

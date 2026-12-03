---
title: Accessible React components
subject: React
path: React / Quality: accessibility, performance, security, testing
prerequisites: []
checked: React 18/19 and WAI-ARIA Authoring Practices, from general knowledge, no live lookup | 2026-12-03 | https://react.dev/learn/accessibility | React accessibility docs topics (semantic HTML, htmlFor, aria-* attributes, focus management, fragments), general WAI-ARIA practice; not re-verified against current page text
approved: 2026-12-03
---
## Quick recall
1. Q: What is the first rule of accessible React components? | A: Use the correct native HTML element (button, a, label, input, nav) before reaching for ARIA or custom div-based widgets.
2. Q: How do you associate a label with an input in JSX? | A: Use `htmlFor` (the JSX name for `for`) matching the input's `id`, or wrap the input inside the `<label>`. `useId` helps generate unique ids.
3. Q: How do ARIA attributes appear in JSX? | A: They stay hyphenated and lowercase, such as `aria-label` and `aria-expanded`, unlike most other DOM props, which are camelCase.
4. Q: How do you move focus programmatically in React? | A: Attach a ref to the element and call `ref.current.focus()`, usually in an event handler or an effect, and make sure the element is focusable.
5. Q: Why avoid `onClick` on a `div`? | A: A div is not focusable and has no button role or keyboard activation, so keyboard and screen reader users cannot use it. Use `<button>`.
6. Q: How can you announce dynamic updates to screen readers? | A: Render content into a live region (`aria-live="polite"` or `role="status"`) that already exists in the DOM, then change its text.

## Explanation
Accessibility means people can use your interface with a keyboard, screen reader, voice control, zoom, or other assistive technology. React renders ordinary DOM, so the web accessibility standards (WCAG, WAI-ARIA) apply unchanged. React's job is mostly to not get in the way, and yours is to emit good markup.

### Core habits
- **Semantic elements.** Use `button`, `a href`, `nav`, `main`, `header`, `ul/li`, `h1`-`h6`, `table`, `form`. They bring roles, focus behavior and keyboard handling for free.
- **Labels.** Every form control needs an accessible name.
- **Keyboard.** Everything clickable must be reachable with Tab and operable with Enter/Space (and arrow keys for composite widgets).
- **Focus.** Keep a visible focus indicator; move focus deliberately after route changes, dialogs and deletions.
- **Text alternatives.** Meaningful images get `alt`; decorative ones get `alt=""`.
- **Announcements.** Changes that happen without a page load (toasts, validation errors, results counts) need to be exposed to assistive tech.

### Labels example
```jsx
import { useId } from "react";

function EmailField() {
  const id = useId();
  return (
    <>
      <label htmlFor={id}>Email</label>
      <input id={id} type="email" autoComplete="email" />
    </>
  );
}
```

### Fragments
Returning extra wrapper `div`s can break valid HTML such as `ul > li`, `table > tr > td` or `dl > dt/dd`. Use `<>...</>` or `<Fragment key={...}>` to keep the structure valid.

## How it works inside
Browsers build an **accessibility tree** from the DOM. Each node gets a role, a name, a state and a value. Screen readers read this tree, not your pixels. Native elements map to roles automatically; ARIA attributes override or add information in that tree, but they do not add behavior (no focus, no key handling).

The accessible name is computed in a defined order, roughly: `aria-labelledby`, then `aria-label`, then native sources (label element, `alt`, text content), then `title` as a fallback.

React affects this only through the DOM it commits. Because React updates the DOM in place, existing nodes keep their focus and live-region identity across renders, as long as their type and key are stable (see [Reconciliation, keys and state identity](react/react-internals/keys-and-identity.md)). Remounting an element (for example by changing its `key`) drops focus and can make a live region stop announcing.

```mermaid
flowchart TD
  A[JSX] --> B[React commits DOM]
  B --> C[Browser builds accessibility tree]
  C --> D[Screen reader / voice control / keyboard]
```

## Best practices and real examples
### Prefer native over custom
```jsx
// Bad: no focus, no role, no keyboard
<div onClick={save}>Save</div>

// Good
<button type="button" onClick={save}>Save</button>
```

### Icon-only buttons need a name
```jsx
<button type="button" aria-label="Close dialog" onClick={onClose}>
  <CloseIcon aria-hidden="true" />
</button>
```

### Toggles expose state
```jsx
function Disclosure({ title, children }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(o => !o)}
      >
        {title}
      </button>
      <div id={panelId} hidden={!open}>{children}</div>
    </div>
  );
}
```
This uses [useState](react/hooks/use-state.md) for the open flag.

### Moving focus with a ref
```jsx
function Search({ results }) {
  const headingRef = useRef(null);
  useEffect(() => {
    if (results) headingRef.current?.focus();
  }, [results]);
  return <h2 tabIndex={-1} ref={headingRef}>{results?.length} results</h2>;
}
```
`tabIndex={-1}` makes a non-interactive element programmatically focusable without adding it to the Tab order. Effects are covered in [useEffect](react/hooks/use-effect.md).

### Live regions
```jsx
<div role="status" aria-live="polite">{message}</div>
```
Render the container on first load and only change its contents.

### Form errors
Tie the message to the field with `aria-describedby`, set `aria-invalid` when it fails, and consider moving focus to the first invalid field on submit.

### Dialogs
Prefer the native `<dialog>` element with `showModal()` where it fits, since it handles focus trapping and Escape. Otherwise use a well-tested library (for example Radix UI, React Aria, Headless UI) rather than hand-rolling focus traps.

### Tooling
- `eslint-plugin-jsx-a11y` catches many static mistakes.
- `axe-core` (or `jest-axe`, `@axe-core/react`, Playwright/Cypress axe integrations) catches runtime issues.
- Automated tools find only a portion of problems; also test with the keyboard and a screen reader.

## Gotchas
- **ARIA is not behavior.** `role="button"` on a div still needs `tabIndex`, Enter/Space handlers and focus styles. The first rule of ARIA is not to use it when a native element works.
- **`outline: none`** without a replacement removes the focus indicator.
- **Positive `tabIndex`** values scramble tab order; use only `0` or `-1`.
- **Placeholder is not a label.** It disappears and often has low contrast.
- **Single-page navigation** does not move focus or announce the new page by default. Manage focus to the new heading or update `document.title`, and check what your router does.
- **Conditionally rendered live regions** may not announce, because the region must exist before its content changes.
- **Duplicate ids** break label and ARIA associations; use `useId` rather than hard-coded ids in reusable components.
- **`aria-hidden="true"` on a focusable element** hides it from assistive tech while it stays reachable by keyboard.
- **Changing `key` or component type** remounts and loses focus.
- **Click-only handlers on non-buttons** and hover-only menus exclude keyboard users.
- Color contrast and target size are design concerns that code review can still catch.

## Related
- [useEffect](react/hooks/use-effect.md)
- [useState](react/hooks/use-state.md)
- [Reconciliation, keys and state identity](react/react-internals/keys-and-identity.md)
- [Custom hooks](react/hooks-and-state-architecture/custom-hooks.md)

## Sources
- [React docs: Accessibility](https://react.dev/learn/accessibility)
- [WAI-ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/)
- [WCAG 2.2 quick reference](https://www.w3.org/WAI/WCAG22/quickref/)
- [MDN: ARIA](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA)
- [eslint-plugin-jsx-a11y](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y)

## My notes

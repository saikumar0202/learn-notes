---
title: Reconciliation, keys and state identity
subject: React
path: React / React internals
prerequisites: [react/react-fundamentals/state-and-rendering.md]
checked: React 18+ behaviour, react.dev | 2026-12-03 | https://react.dev/learn/preserving-and-resetting-state | type + position + key matching, index vs stable keys, resetting state with a key, imported from the old Learn app
---
## Quick recall
1. Q: How does React identify a component instance between renders? | A: By its type plus its position and key among its siblings, not by its name or props.
2. Q: What happens to a matched instance? | A: It keeps its state and receives new props; unmatched elements are created and unmatched old instances are deleted.
3. Q: Why is `key={index}` risky in a list that can reorder? | A: An index identifies a position, so when items move, state stays with the position and ends up attached to the wrong item.
4. Q: How do you deliberately reset a component's state? | A: Give it a different `key`: React treats it as a new instance and recreates it with fresh state.

## Explanation
Every time a component renders, it returns a fresh description of the UI (elements). React compares it to the previous description. For each element it asks: **is this the same component as before?**

React treats an element as “the same” when it has the **same type** at the **same position** — or, inside lists, the **same key**. If it is the same, React keeps the existing instance and its state, and just gives it new props. If not, React throws the old one away (losing its state) and creates a new one.

When you write `key={index}`, the key describes a *position*, not an *item*. Insert an item at the top and every position now holds a different item — but React keeps each instance’s state at its old position.

### Analogy: The coat check
At a theatre coat check, every coat gets a **numbered ticket**. When you come back, the attendant hands over whatever hangs on *your number* — they do not look at your face.

If the tickets are **seat positions** (“first person in line gets hook 1”), then the moment someone cuts in line, everyone receives the coat of the person who used to stand there. If the tickets are **personal** (your name), it does not matter where you stand.

React keys are the tickets. Component state is the coat.

*Where the analogy breaks down:* React does not keep state forever like a coat check: when a keyed instance disappears from a render, React deletes it and its state immediately. Keys are only compared among siblings of the same parent, not globally.

### In more depth
React reconciles children with two heuristics:
1. Elements of **different types** produce different trees — the old subtree is unmounted, state included.
2. Among siblings, **keys** identify which element corresponds to which previous fiber.

For an array of children React matches new elements to old fibers by key (implicitly the index when no key is given). Matched fibers are **reused**: state is preserved and props are updated. If a reused fiber’s old position is before the last placed position, it is **moved**. Unmatched new elements are **created**; unmatched old fibers are **deleted**.

Therefore `key={index}` is only safe when the list is never reordered, filtered or inserted into, *and* rows hold no state or uncontrolled DOM state (input values, focus, scroll).

### Key terms
- **Reconciliation** — The algorithm React uses to compare the new element tree with the previous one and compute the minimal set of changes, deciding which component instances are kept, moved, created or deleted.
- **key** — A special prop that uniquely identifies an element among its siblings. It must be stable across renders and unique among siblings; it is not passed to the component as a prop.

### Key takeaways
- React identifies an instance by **type + position + key** among its siblings.
- Matched instances keep their **state** and receive **new props**; unmatched ones are created or deleted.
- `key={index}` identifies a **position**, so state follows positions when items move.
- Keys must be **stable and unique among siblings** — never generated during render.
- Changing a `key` is the idiomatic way to **reset** a component’s state.

## How it works inside
```mermaid
flowchart TD
  A[New element at a position among siblings] --> B{Same type and same key as an existing instance?}
  B -- Yes --> C[Keep instance: state preserved, new props]
  B -- No --> D[Create new instance with fresh state]
  D --> E[Old unmatched instance is deleted with its state]
```

### Why the note jumps
1. **Initial render.** Rows Apples(key 0), Bananas(key 1), Cherries(key 2). You type “ripe” into Apples — the state lives in instance #1 at key 0.
2. **Insert “Dates” at the top.** The new render produces Dates(key 0), Apples(key 1), Bananas(key 2), Cherries(key 3).
3. **Match by key.** Key 0 still exists → React reuses instance #1, keeps its state “ripe”, and passes it the label “Dates”.
4. **Create the leftover.** Key 3 is new → a fresh instance is created for Cherries with empty state.
5. **Result.** “ripe” now appears next to Dates. With `key={item.id}`, React would have created one instance for Dates and kept every note with its own fruit.

### Keyed reconciliation explorer
*In the old app this was an interactive visualization.* Type a different note into each row (that note is component state). Then add an item to the top, remove the first item or reverse the list. Step through each matching decision and compare `key={index}` with `key={item.id}`. Rows flagged “state mismatch” show state that followed a position instead of its item.

### Under the hood
`reconcileChildrenArray` first walks old fibers and new elements in lockstep while keys match (the common append case costs O(n) with no map). On the first mismatch it builds a `Map<key|index, Fiber>` of remaining old fibers and, for each new element, looks up a match. It tracks `lastPlacedIndex`: a reused fiber with `oldIndex < lastPlacedIndex` gets a `Placement` flag (moved); otherwise `lastPlacedIndex = oldIndex`. Remaining map entries are flagged for deletion.

Consequence: moving one item from the end to the start of a list of n items marks **n−1** items as moved, because the heuristic optimises for items moving *right*. This is rarely a performance problem, but it explains surprising DOM mutation counts in profilers.

### Expert detail
Keys participate in identity *together with type and position in the parent*. A key change is therefore the idiomatic way to **reset** a subtree (`<Profile key={userId} />`) — cheaper and more correct than an effect that clears state when a prop changes.

Pitfalls at scale: keys derived from array index after `filter`/`sort`; keys built from non-unique fields (names), which collide and make React reuse arbitrary siblings (React warns in development); `Math.random()` or `crypto.randomUUID()` generated during render, which remount every row every render, destroying focus, selection and performance. In virtualized lists, keys must be the item identity, not the visible slot index, or row state leaks between items as you scroll.

## Best practices and real examples
### Practical example: resetting a form with a key
**EditContact.tsx**

```tsx
export function ContactsPage({ selectedId, contacts }: Props) {
  const contact = contacts.find((c) => c.id === selectedId)!;
  // A new key for each contact gives the form a fresh instance and fresh state.
  return <EditContactForm key={contact.id} initial={contact} />;
}

function EditContactForm({ initial }: { initial: Contact }) {
  const [name, setName] = useState(initial.name); // initialised once per instance
  return <input value={name} onChange={(e) => setName(e.target.value)} />;
}
```

Without the key, switching contacts would reuse the same form instance and keep the previous contact’s draft name. With it, React deletes the old instance and creates a new one.

### Where identity matters
- **Editable tables and forms** — row-level draft state must follow the record, not the row number.
- **Chat and feeds** — prepending new messages with index keys re-renders and re-attaches state to every message.
- **Virtualized lists** — row components are recycled; keys must be item ids to avoid state leaking between items.
- **Resetting flows** — `key={step}` or `key={userId}` resets wizards and profile editors deliberately.

### Performance implications
> **Stable keys are also faster.** With stable keys, inserting at the top of a 1,000-row list creates one row and moves none of the existing DOM content. With index keys, React updates the props of every row (and re-renders each one). Unstable keys are the worst case: every row is destroyed and recreated.

### Debugging: Deleting a todo un-checks the wrong one

**Symptom.** In a todo list, the user ticks “Buy milk” (second item), then deletes the first item. Now “Buy milk” is unticked and the item below it is ticked.

```tsx
function TodoList({ todos, onDelete }) {
  return (
    <ul>
      {todos.map((todo, index) => (
        <TodoRow key={index} todo={todo} onDelete={onDelete} />
      ))}
    </ul>
  );
}

function TodoRow({ todo, onDelete }) {
  const [done, setDone] = useState(false);
  return (
    <li>
      <input type="checkbox" checked={done} onChange={() => setDone(!done)} />
      {todo.title} <button onClick={() => onDelete(todo.id)}>Delete</button>
    </li>
  );
}
```

**Investigation.**
1. Open React DevTools and note the instance holding `done = true` before deleting.
2. Delete the first item and inspect again: the same instance (same position) still holds `done = true` but now renders a different todo.
3. Check the `key`: it is the index, so after deletion key 1 refers to a different todo.

**Root cause.** Index keys tie the `done` state to the *row position*. Removing the first item shifts every todo up one position while the instances (and their state) stay in place; the last instance is deleted.

**Fix.** Use `key={todo.id}`. Better still, store `done` in the todo data itself (lifting state), so it cannot detach from the item.

### Scenario: The shuffled spreadsheet

An editable invoice grid keeps an unsaved draft amount in each row component’s state. When a user edits a row and then clicks a column header to sort, their unsaved draft appears on a different invoice. Rows are rendered with `invoices.map((inv, i) => <InvoiceRow key={i} invoice={inv} />)`.

- **What is the root cause?** Index keys keep draft state at the row position while invoices move — after sorting, position i holds a different invoice but the same instance.
- **What is the most robust fix?** Use `key={inv.id}` and lift drafts into a map keyed by invoice id owned by the grid — Best: identity is correct and drafts survive virtualization, filtering and re-mounts.

State belongs to instances, and instances are identified by keys. Use data identity as keys, and keep important draft data in a store keyed by that identity.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- With `key={index}`, type notes in all three rows, then add an item to the top. Which rows show a state mismatch?
- Still with index keys, remove the first item. Which instance was deleted — the one for the removed fruit?
- Switch to `key={item.id}` and repeat both operations. Confirm every note stays with its fruit.
- With id keys, reverse the list and count how many rows are “moved”. Can you explain it using lastPlacedIndex?

## Gotchas
- **Using the array index as key for dynamic lists.** The key identifies a position, so state, focus and uncontrolled input values stay at the position when items move. Fix: Use a stable identifier from the data (`item.id`). Generate ids when data is *created*, not during render.
- **Generating keys during render.** `key={Math.random()}` creates a new identity every render, so React deletes and recreates every row each time. Fix: Keys must be stable across renders — store an id with the data.
- **Non-unique keys.** Two siblings with the same key make matching ambiguous; React warns and may reuse the wrong instance. Fix: Ensure uniqueness among siblings (combine fields if necessary, e.g. `${orderId}-${lineNo}`).
- **Defining a component inside another component.** The inner component function is a new *type* on every render, so React unmounts and remounts it, losing state. Fix: Declare components at module top level.

## Related
- [State, batching and the render cycle](react/react-fundamentals/state-and-rendering.md) (prerequisite) — Where renders come from.
- Rendering lists (in the old React curriculum, not imported)
- Fiber architecture (in the old React curriculum, not imported) (next) — The data structure behind instances.
- Performance optimisation (in the old React curriculum, not imported)

## Sources
- [Preserving and Resetting State](https://react.dev/learn/preserving-and-resetting-state) — react.dev
- [Rendering Lists — keeping list items in order with key](https://react.dev/learn/rendering-lists#keeping-list-items-in-order-with-key) — react.dev
- [Resetting state with a key](https://react.dev/learn/you-might-not-need-an-effect#resetting-all-state-when-a-prop-changes) — react.dev
- [Reconciliation (legacy docs, still describes the heuristics)](https://legacy.reactjs.org/docs/reconciliation.html) — reactjs.org

## My notes

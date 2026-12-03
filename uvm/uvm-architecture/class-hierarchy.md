---
title: UVM class hierarchy
subject: UVM
path: UVM / UVM architecture
prerequisites: [uvm/verification-foundations/sv-oop-prereqs.md]
checked: IEEE 1800.2-2020; Accellera UVM 2020.3.1 on Verilator 5.052 (examples compiled and run) | 2026-12-03 | https://standards.ieee.org/ieee/1800.2/7567/ | class tree from uvm-core 2020.3.1, base class per role, utils macros, imported from the old Learn app
---
## Quick recall
1. Q: What is the root of UVM data classes, and what does uvm_component add? | A: uvm_object is the root; uvm_component (via uvm_report_object) adds hierarchy, phases and reporting.
2. Q: Which classes do transactions and sequences extend? | A: Transactions extend uvm_sequence_item; sequences extend uvm_sequence #(REQ), which itself derives from uvm_sequence_item.
3. Q: Which base classes do testbench components use? | A: The role-specific ones: uvm_test, uvm_env, uvm_agent, uvm_driver, uvm_monitor, uvm_scoreboard, uvm_subscriber.
4. Q: Which registration macro goes with which class? | A: `uvm_object_utils` for objects (constructor takes a name) and `uvm_component_utils` for components (name and parent).

## Explanation
The main branches:
- **uvm_object** — anything with a name and a type name: it can be created by the factory, copied, compared and printed.
- **uvm_transaction → uvm_sequence_item** — transactions. Extend `uvm_sequence_item` for your items.
- **uvm_sequence_base → uvm_sequence #(REQ)** — sequences that generate items. Extend `uvm_sequence #(my_item)`.
- **uvm_report_object → uvm_component** — testbench building blocks with a parent, children and phases. UVM supplies empty specialisations — `uvm_test`, `uvm_env`, `uvm_agent`, `uvm_driver #(REQ)`, `uvm_monitor`, `uvm_scoreboard`, `uvm_subscriber #(T)`, `uvm_sequencer #(REQ)` — so your code states its role.

Register every class with the factory: `\`uvm_object_utils(name)` for objects, `\`uvm_component_utils(name)` for components.

### Analogy: Employee, manager, department head
Every person in a company has a name and a badge (that is **uvm_object**). Some people also file reports to the right people (**uvm_report_object**). Some have a fixed position on the org chart, a manager and staff, and follow the company calendar of meetings (**uvm_component** and its phases).

Documents and work orders also have names and IDs, but they are not on the org chart: they are created, passed around and filed. Those are **sequence items** and **sequences**.

*Where the analogy breaks down:* In UVM the “calendar” is strict and automatic: every component gets every phase call in a defined order, whether it overrides the method or not.

### In more depth
The specialised component classes (`uvm_monitor`, `uvm_scoreboard`, `uvm_env`, …) add almost nothing to `uvm_component`; their value is **intent** and tool support (reports, debug views, coding guidelines). Some do add behaviour: `uvm_driver` has `seq_item_port`; `uvm_sequencer` implements arbitration and `seq_item_export`; `uvm_subscriber` provides an analysis export that calls your `write()`.

A surprise worth remembering: **`uvm_sequence_base` derives from `uvm_sequence_item`** — the example’s `$cast` probe shows it. That is why a sequence can be started as a child of another sequence and carry a parent-sequence pointer.

Constructors differ by family: objects take `(string name = "...")` with a default; components take `(string name, uvm_component parent)` with no defaults.

### Key terms
- **uvm_object** — The base class for UVM data: name, type name, factory creation, copy/compare/print/pack and recording hooks.
- **uvm_component** — The base class for the testbench structure: hierarchy (parent, children, full name), phases, configuration and reporting.
- **Utility macros** — `uvm_object_utils` / `uvm_component_utils` register a class with the factory and implement `get_type_name()` and `create()`.

### Key takeaways
- **uvm_object** is the root of UVM data; **uvm_component** (via uvm_report_object) adds hierarchy, phases and reporting.
- Transactions extend **uvm_sequence_item**; sequences extend **uvm_sequence #(REQ)** — which itself derives from uvm_sequence_item.
- Use the role-specific component bases (test, env, agent, driver, monitor, scoreboard, subscriber).
- Register objects with **uvm_object_utils** (default name) and components with **uvm_component_utils** (name, parent).

## How it works inside
```mermaid
flowchart TD
  O[uvm_object] --> RO[uvm_report_object]
  RO --> C[uvm_component]
  C --> R[uvm_test, uvm_env, uvm_agent, uvm_driver, uvm_monitor, uvm_scoreboard, uvm_subscriber]
  O --> T[uvm_transaction]
  T --> SI[uvm_sequence_item]
  SI --> SB[uvm_sequence_base]
  SB --> S[uvm_sequence parameterised by REQ]
```

### One decision per class
1. **Transaction.** Data that flows to the driver → extend uvm_sequence_item; register with uvm_object_utils.
2. **Sequence.** Generates alu_items → extend uvm_sequence #(alu_item).
3. **Structure.** Driver → uvm_driver #(alu_item); monitor → uvm_monitor; scoreboard → uvm_scoreboard; coverage → uvm_subscriber #(alu_item); sequencer → use uvm_sequencer #(alu_item) directly.
4. **Containers.** Agent → uvm_agent; environment → uvm_env; tests → uvm_test. All registered with uvm_component_utils and constructed with (name, parent).

### The UVM class library
*In the old app this was an interactive visualization.* An interactive tree of the core UVM classes, from uvm_void down to the classes you extend. Components are boxed; classes you normally extend are marked. Select a class to see whether it is an object or a component, whether it is abstract, its full inheritance chain and what it provides. A second tab shows when typical objects and components exist during a test.

### Under the hood
Most UVM base classes are **virtual** (abstract): you cannot construct `uvm_component` or `uvm_sequence` directly, only your extensions. The register layer (`uvm_reg_block`, `uvm_reg`) is built on `uvm_object`, not `uvm_component` — register models are not part of the component hierarchy and have no phases, although they are usually created in an environment’s build_phase. `uvm_reg_predictor` and TLM FIFOs, on the other hand, are components.

Parameterised base classes (`uvm_driver #(REQ, RSP)`) need the parameterised macros (`uvm_component_param_utils`) when *your* class is itself parameterised.

### Expert detail
The library deliberately keeps uvm_object light — no hierarchy, no phasing — so that millions of transactions are cheap. Recording (`uvm_transaction` timing, `begin_tr/end_tr`) and policy classes (`uvm_printer`, `uvm_comparer`, `uvm_packer`) hang off this layer. In IEEE 1800.2 the field-automation macros are optional conveniences; the standardised API is the `do_copy`, `do_compare`, `do_print`, `do_pack` hooks, which give better performance and debuggability in large environments.

## Best practices and real examples
### Practical example: probing the hierarchy with $cast
**ch_family.sv**

```systemverilog
// Where do the classes of a testbench sit in the UVM class hierarchy?
// $cast to a base class succeeds exactly when the object derives from it.
package ch_pkg;
  import uvm_pkg::*;
  `include "uvm_macros.svh"

  class ch_item extends uvm_sequence_item;
    `uvm_object_utils(ch_item)
    function new(string name = "ch_item"); super.new(name); endfunction
  endclass

  class ch_seq extends uvm_sequence #(ch_item);
    `uvm_object_utils(ch_seq)
    function new(string name = "ch_seq"); super.new(name); endfunction
  endclass

  class ch_driver extends uvm_driver #(ch_item);
    `uvm_component_utils(ch_driver)
    function new(string name, uvm_component parent); super.new(name, parent); endfunction
  endclass

  class ch_test extends uvm_test;
    `uvm_component_utils(ch_test)
    ch_driver drv;

    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction

    function void build_phase(uvm_phase phase);
      drv = ch_driver::type_id::create("drv", this);
    endfunction

    // Report which UVM base classes an object derives from.
    function void classify(uvm_object obj);
      uvm_sequence_item si;
      uvm_sequence_base sb;
      uvm_component     c;
      uvm_report_object ro;
      string bases = "uvm_object";
      if ($cast(si, obj)) bases = {bases, " > uvm_transaction > uvm_sequence_item"};
      if ($cast(sb, obj)) bases = {bases, " > uvm_sequence_base"};
      if ($cast(ro, obj)) bases = {bases, " > uvm_report_object"};
      if ($cast(c, obj))  bases = {bases, " > uvm_component"};
      `uvm_info("CH", $sformatf("%-10s %s", obj.get_type_name(), bases), UVM_LOW)
    endfunction

    task run_phase(uvm_phase phase);
      ch_item it = ch_item::type_id::create("it");
      ch_seq  sq = ch_seq::type_id::create("sq");
      classify(it);
      classify(sq);
      classify(drv);
      classify(this);
    endtask
  endclass
endpackage
```

`classify()` takes any uvm_object and tries `$cast` to several base classes; each cast succeeds only if the object really derives from that class.

**Simulator output: +UVM_TESTNAME=ch_test (excerpt)**

```text
[CH] ch_item    uvm_object > uvm_transaction > uvm_sequence_item
[CH] ch_seq     uvm_object > uvm_transaction > uvm_sequence_item > uvm_sequence_base
[CH] ch_driver  uvm_object > uvm_report_object > uvm_component
[CH] ch_test    uvm_object > uvm_report_object > uvm_component
```

Real output from Verilator 5.052 with Accellera UVM 2020.3.1. These lines are checked on every run of `npm run verify:uvm`; file names and line numbers are omitted.

### Why a shared class library matters
- **Interoperability**: verification IP from different vendors plugs into the same environment because everything shares these base classes.
- **Tooling**: simulators’ UVM debug views recognise agents, sequencers and sequences by their base classes.
- **Coding guidelines**: most companies’ UVM guidelines specify the base class and macro for each role.
- **Code review**: the base class tells a reviewer what a class is supposed to do before reading it.

### Performance implications
> **Keep transactions as objects.** Components carry hierarchy, phasing and reporting state; objects do not. Transactions and sequences must stay objects — creating millions of components would be impossible (and is illegal after build).

### Debugging: A test that cannot be found

**Symptom.** Running `+UVM_TESTNAME=alu_smoke_test` produces `UVM_FATAL [INVTST] Requested test from command line +UVM_TESTNAME=alu_smoke_test not found.`

```systemverilog
class alu_smoke_test extends alu_base_test;
  function new(string name, uvm_component parent);
    super.new(name, parent);
  endfunction
endclass
```

**Investigation.**
1. Check the spelling of the plusarg against the class name: identical.
2. Check that the class is compiled into the simulation: it is.
3. Notice the class has no `uvm_component_utils` line.

**Root cause.** Without the utils macro, the class is never registered with the factory, so run_test() cannot create it by name.

**Fix.** Add `` `uvm_component_utils(alu_smoke_test) `` at the top of the class body.

### Scenario: Where does the register model go?

The generator produces `class dut_regs extends uvm_reg_block;`. The engineer expected every testbench part to be a component.

- **What is uvm_reg_block?** An object: it has no parent or phases and is built explicitly (usually in the env’s build_phase) — 
- **Why might the library designers have chosen that?** A register model is shared data (thousands of registers) referenced by many components, not a phased worker — like a configuration object.

Choose the base class by role: phased structure is a component; shared data, even large, is an object.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- Find uvm_sequence_base. Which class is its parent? Does that match the example output?
- Find uvm_reg_block. Is it a component? What does that imply about phases for register models?
- Which of the classes marked “you extend” are objects, and which are components?
- Open the Lifetimes tab. Which instances exist during build_phase, and which only during run?
- Why is uvm_tlm_analysis_fifo a component while uvm_phase is an object?

## Gotchas
- **uvm_component_utils on a transaction (or object_utils on a component).** The macros generate different create() signatures; the wrong one fails to compile or breaks factory creation. Fix: Objects: `uvm_object_utils`; components: `uvm_component_utils`.
- **Extending uvm_component for everything.** Readers and tools lose the intent of the class. Fix: Use the specific base: uvm_monitor, uvm_scoreboard, uvm_env, uvm_agent, uvm_test.
- **Giving a component constructor default arguments.** Components must always be created with a name and a parent; defaults hide mistakes. Fix: Use `function new(string name, uvm_component parent)` without defaults.
- **Forgetting the default name in an object constructor.** The factory calls `new()` without arguments for objects. Fix: Use `function new(string name = "my_item")`.

## Related
- [SystemVerilog OOP prerequisites](uvm/verification-foundations/sv-oop-prereqs.md) (prerequisite)
- [UVM objects versus components](uvm/uvm-architecture/objects-vs-components.md) (next)
- The UVM factory (not written yet, uvm/uvm-architecture/factory.md)
- [Testbench architecture and transaction flow](uvm/uvm-architecture/uvm-testbench-architecture.md)

## Sources
- [IEEE 1800.2-2020 — UVM Language Reference Manual](https://standards.ieee.org/ieee/1800.2/7567/) — IEEE
- [Accellera UVM reference implementation (uvm-core)](https://github.com/accellera-official/uvm-core) — Accellera
- [Verification Academy — UVM Cookbook](https://verificationacademy.com/cookbook/uvm) — Siemens EDA

## My notes

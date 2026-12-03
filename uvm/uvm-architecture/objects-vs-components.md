---
title: UVM objects versus components
subject: UVM
path: UVM / UVM architecture
prerequisites: [uvm/uvm-architecture/class-hierarchy.md]
checked: IEEE 1800.2-2020; Accellera UVM 2020.3.1 on Verilator 5.052 (examples compiled and run) | 2026-12-03 | https://standards.ieee.org/ieee/1800.2/7567/ | creation timing, hierarchy and naming, phasing, lifetime, clone and $cast, imported from the old Learn app
---
## Quick recall
1. Q: How are components created and how long do they live? | A: In build_phase, with a parent; they have a full hierarchical name, receive phases and live for the whole test.
2. Q: How are objects different? | A: They are created at any time with only a name, have no hierarchy or phases, and live while something references them.
3. Q: What happens if you create a component after the build phase? | A: UVM raises a fatal error (ILLCRT).
4. Q: How do you copy an object safely? | A: With `clone()` followed by `$cast`; plain assignment only shares the same object.

## Explanation
**Components**
- are created with `type_id::create("name", parent)`, only during build_phase;
- have a place in the hierarchy, with a full name such as `uvm_test_top.env.agt.drv`;
- receive every phase (build, connect, run, …) and live for the whole test.

**Objects**
- are created with `type_id::create("name")`, at any time;
- have no parent, so their full name is just their name;
- receive no phases and live only while something references them.

Examples of components: test, env, agent, driver, monitor, sequencer, scoreboard. Examples of objects: transactions, sequences, configuration objects, register models.

### Analogy: Machines and parcels
A sorting centre has **machines** bolted to the floor: each has a fixed position (“hall 2, line 3, scanner”), is installed before the centre opens, and runs on the same shift schedule as everything else. Those are **components**.

The **parcels** moving through the centre are created all day, labelled, copied (a duplicate label), and leave the building. They have no place on the floor plan. Those are **objects** — transactions, sequences and configuration records.

*Where the analogy breaks down:* You cannot bolt a new machine to the floor once the centre is open: in UVM, creating a component after the build phase is a fatal error.

### In more depth
Why the build-phase rule? Phasing walks the component tree; connections are made in connect_phase and checked in end_of_elaboration. A component created during run_phase would have missed build and connect, so UVM reports `UVM_FATAL [ILLCRT]` — the example triggers it on purpose.

Objects are copied with `clone()`, which creates a new object of the same type and calls `copy()`; because clone returns `uvm_object`, you need `$cast` to get your type back. Components cannot be cloned: their identity is their place in the hierarchy.

Hierarchy queries on components — `get_full_name()`, `get_parent()`, `get_depth()`, `get_children()` — are how configuration paths, factory instance overrides and report filtering are matched.

### Key terms
- **Full (hierarchical) name** — For a component, the dot-separated path from the top: `uvm_test_top.env.agt.drv`. For an object, just its name.
- **Depth** — Number of levels below uvm_root: the test is at depth 1, the env at 2, and so on.
- **clone()** — Creates a new object of the same type and copies this object into it; returns a uvm_object handle.

### Key takeaways
- **Components**: created in build_phase with a parent, have a full name, receive phases, live for the whole test.
- **Objects**: created any time with a name only, no hierarchy, no phases, live while referenced.
- Creating a component after build is **fatal (ILLCRT)**.
- Copy objects with **clone() + $cast**; assignment only shares.

## How it works inside
### Components in build, objects anywhere
1. **Component: name plus parent, in build_phase.** The parent argument places it in the tree.
2. **Object: name only, whenever needed.** Typically in run_phase or inside a sequence body.
3. **Copy an object.** clone() returns uvm_object, so cast it back.
4. **Never create components later.** After build, `create("late", this)` on a component is fatal (ILLCRT).

### Who exists when
*In the old app this was an interactive visualization.* Starts on the Lifetimes tab: a table of typical instances (the test, a driver, a scoreboard, a configuration object, a sequence, transactions) against the phases of a test, showing in which phases each exists. Switch to the Class hierarchy tab to see which classes are objects and which are components.

### Under the hood
Configuration objects (`alu_config extends uvm_object`) are the bridge between the two worlds: a test builds one in build_phase, puts its handle into `uvm_config_db`, and every component that gets it shares the same object. Mutating that shared object at run time is visible everywhere — sometimes intended (a mode switch), often a bug.

Sequences are objects but have a run-time context: `start(sequencer)` gives them `m_sequencer`, and `get_full_name()` on a running sequence includes the sequencer path. This is still not a place in the component tree; sequences are never phased.

### Expert detail
Memory and performance follow from the split. Components exist in fixed, small numbers (tens to thousands); objects can number in the millions. Avoid per-object overheads that are fine for components: field-automation macros with recording on, per-object `uvm_report_*` handlers, or storing handles to every transaction for the whole test. UVM itself allocates transaction ids and can record transactions to a database; disable recording (and verbose printing) in long regressions.

## Best practices and real examples
### Practical example: names, depth, clones and a late component
**ovc_lifetimes.sv**

```systemverilog
// Components have a place in the hierarchy and exist for the whole test.
// Objects (transactions, sequences, configs) have neither.
package ovc_pkg;
  import uvm_pkg::*;
  `include "uvm_macros.svh"

  class ovc_item extends uvm_sequence_item;
    `uvm_object_utils(ovc_item)
    rand bit [7:0] data;
    function new(string name = "ovc_item"); super.new(name); endfunction
  endclass

  class ovc_leaf extends uvm_component;
    `uvm_component_utils(ovc_leaf)
    function new(string name, uvm_component parent); super.new(name, parent); endfunction
  endclass

  class ovc_env extends uvm_component;
    `uvm_component_utils(ovc_env)
    ovc_leaf leaf;
    function new(string name, uvm_component parent); super.new(name, parent); endfunction
    function void build_phase(uvm_phase phase);
      leaf = ovc_leaf::type_id::create("leaf", this);  // components: name + parent
    endfunction
  endclass

  class ovc_test extends uvm_test;
    `uvm_component_utils(ovc_test)
    ovc_env env;
    function new(string name, uvm_component parent); super.new(name, parent); endfunction

    function void build_phase(uvm_phase phase);
      env = ovc_env::type_id::create("env", this);
    endfunction

    task run_phase(uvm_phase phase);
      ovc_item a = ovc_item::type_id::create("a");        // objects: name only
      ovc_item b;
      uvm_component c = env.leaf;
      `uvm_info("OVC", $sformatf("component %s: depth %0d, parent %s",
                c.get_full_name(), c.get_depth(), c.get_parent().get_full_name()), UVM_LOW)
      `uvm_info("OVC", $sformatf("object    %s: no parent, full name is just its name",
                a.get_full_name()), UVM_LOW)
      a.data = 8'h5a;
      $cast(b, a.clone());                                   // objects can be copied freely
      b.data = 8'h00;
      `uvm_info("OVC", $sformatf("clone: a.data=%02h b.data=%02h", a.data, b.data), UVM_LOW)
    endtask
  endclass

  // Creating a component after build_phase is a fatal error.
  class ovc_late_test extends ovc_test;
    `uvm_component_utils(ovc_late_test)
    function new(string name, uvm_component parent); super.new(name, parent); endfunction
    task run_phase(uvm_phase phase);
      ovc_leaf late = ovc_leaf::type_id::create("late", this);
    endtask
  endclass
endpackage
```

`ovc_test` reports the hierarchy information of a component and of an object, and clones an object. `ovc_late_test` tries to create a component in run_phase.

**Simulator output: +UVM_TESTNAME=ovc_test (excerpt)**

```text
[OVC] component uvm_test_top.env.leaf: depth 3, parent uvm_test_top.env
[OVC] object    a: no parent, full name is just its name
[OVC] clone: a.data=5a b.data=00
```

Real output from Verilator 5.052 with Accellera UVM 2020.3.1. These lines are checked on every run of `npm run verify:uvm`; file names and line numbers are omitted.

**Simulator output: +UVM_TESTNAME=ovc_late_test (excerpt)**

```text
[ILLCRT] It is illegal to create a component ('late' under 'uvm_test_top') after the build phase has ended.
```

Real Verilator 5.052 with Accellera UVM 2020.3.1 output: UVM stops the test with UVM_FATAL [ILLCRT] because the build phase has already ended.

### The split in practice
- **Configuration objects** carry per-agent settings (active/passive, virtual interface, timeouts) from the test to components.
- **Transaction objects** are recorded by simulators and shown in transaction viewers.
- **Component paths** are the keys for config_db settings, factory instance overrides and report filters.
- **Reusable VIP** fixes its component structure at build time and exposes behaviour through configuration objects and sequences.

### Performance implications
> **Objects are created by the million.** Keep transaction classes small and avoid expensive work in their constructors. Release handles you no longer need (for example, matched scoreboard entries) so memory does not grow over long tests.

### Debugging: Fatal at the start of run

**Symptom.** A new test aborts at time 0 with `UVM_FATAL ... [ILLCRT] It is illegal to create a component ('inj' under 'uvm_test_top') after the build phase has ended.`

```systemverilog
task run_phase(uvm_phase phase);
  if (cfg.inject_errors)
    inj = err_injector::type_id::create("inj", this);
  ...
endtask
```

**Investigation.**
1. The message names the component and its intended parent.
2. The creation is inside run_phase, conditional on a configuration flag.

**Root cause.** A component was created after build because its existence depended on a configuration flag that the author read at run time.

**Fix.** Read the flag in build_phase and create the component there (or always create it and enable it with the flag).

### Scenario: A mode switch at run time

The driver got a handle to a shared `alu_config` object from config_db during build_phase and reads `cfg.idle_cycles` before every item.

- **What is the simplest correct approach?** At the halfway point, the test sets `cfg.idle_cycles = 2` on the same config object — the driver shares that object and sees the change on its next item.
- **What is the risk of this approach in a larger environment?** Every component holding the same config object also sees the change, which may be unintended — shared objects are shared state.

Objects passed by handle are shared; that is a feature for deliberate run-time control and a hazard otherwise.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- What depth would `uvm_test_top.env` report? And uvm_test_top?
- What would `a.get_full_name()` print if the item were created with the name "req_7"?
- After the clone, b.data was set to 00. Why is a.data still 5a?
- In the Lifetimes tab, which rows exist in every phase, and which only in run?
- Where would you create a configuration object, and why is it still an object even though it lives for the whole test?

## Gotchas
- **Creating components in run_phase or connect_phase.** They would miss earlier phases; UVM reports ILLCRT as fatal. Fix: Create every component in a build_phase; enable or disable features with configuration instead.
- **Expecting an object created with `create("x", this)` to join the hierarchy.** For objects, the optional parent argument only sets the context used to match factory instance overrides; the object still has no parent and no full path. Fix: Use `type_id::create("name")` for objects, and pass a parent (or context string) only when you need instance overrides to match.
- **Assigning instead of cloning.** `b = a` shares one object; later changes affect both. Fix: Use `$cast(b, a.clone())` when an independent copy is needed.
- **Ignoring the $cast result of clone().** A failed cast leaves the handle null and fails later, far from the cause. Fix: `if (!$cast(b, a.clone())) `uvm_fatal("CAST", "clone type mismatch")`.

## Related
- [UVM class hierarchy](uvm/uvm-architecture/class-hierarchy.md) (prerequisite)
- The UVM factory (not written yet, uvm/uvm-architecture/factory.md) (next)
- [Phases, objections and end of test](uvm/uvm-architecture/uvm-phases-and-objections.md)
- UVM topology (not written yet, uvm/uvm-architecture/topology.md)

## Sources
- [IEEE 1800.2-2020 — UVM Language Reference Manual](https://standards.ieee.org/ieee/1800.2/7567/) — IEEE
- [Verification Academy — UVM Cookbook](https://verificationacademy.com/cookbook/uvm) — Siemens EDA

## My notes

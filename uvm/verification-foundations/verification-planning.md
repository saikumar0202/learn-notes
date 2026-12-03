---
title: Verification planning
subject: UVM
path: UVM / Verification foundations
prerequisites: [uvm/verification-foundations/functional-coverage-intro.md]
checked: Verification Academy; Accellera UVM 2020.3.1 on Verilator 5.052 (examples compiled and run) | 2026-12-03 | https://verificationacademy.com/cookbook/uvm | plan items, measures, prioritisation, plan holes, imported from the old Learn app
---
## Quick recall
1. Q: What does a verification plan do? | A: It turns the specification into specific, measurable, prioritised items so "done" is defined before the testbench is written.
2. Q: What must every plan item have? | A: A measure: a coverage point, an assertion, a scoreboard check or a test result.
3. Q: What belongs in a plan besides features? | A: Boundaries, error cases, concurrency and interactions.
4. Q: What does 100% plan coverage mean? | A: Only that the plan was executed; the plan keeps evolving as the spec changes and escaped bugs add items.

## Explanation
A verification plan (or *testplan*) is a list of **plan items**. Each item has:
- an **id** and the **requirement** it verifies (traced to a section of the spec);
- a **priority** (must / should / nice-to-have, or by risk);
- a **measure** that shows it is done: a coverage bin, an assertion that fired and passed, a scoreboard check, or a specific test passing;
- a **status** updated from regression results.

Good items are specific and measurable: “a write while full is rejected and stored data is kept” — not “test the FIFO”.

### Analogy: Checklists, not memory
Pilots do not rely on remembering what to check before take-off; they follow a checklist where each line names *what* to check and *how* to confirm it (“flaps — set, indicator shows 10°”).

A **verification plan** is that checklist for a chip. Each item names a behaviour from the specification and *how its verification will be demonstrated*. At the end, the team does not ask “do we feel ready?” but “is every item ticked, with evidence?”

*Where the analogy breaks down:* A flight checklist is fixed; a verification plan evolves. New risks found during the project (bugs, spec changes) add items.

### In more depth
Where items come from:
- **Features** in the specification (every register, mode, operation).
- **Boundaries** (full/empty, min/max lengths, counter wrap).
- **Error and illegal cases** (overflow, protocol violations, timeouts).
- **Concurrency** (simultaneous read and write, back-to-back transactions, reset during traffic).
- **Interactions** between features (crosses).

Each kind of item suits a kind of measure: scenario items → functional coverage; “must never happen” items → assertions; data-integrity items → scoreboard checks; performance items → test results. An item with no measure is a **plan hole**: it can never be shown as done, however many tests run.

### Key terms
- **Verification plan** — The document (often executable) that lists what must be verified, how each item will be measured, its priority, and the criteria for completion.
- **Traceability** — The link from a specification requirement to the plan item, and from the plan item to the coverage, assertion, check or test that demonstrates it.
- **Plan hole** — A requirement with no plan item, or a plan item with no measure; either way it cannot be shown as verified.

### Key takeaways
- A plan turns the spec into **specific, measurable items** with priorities.
- Every item needs a **measure**: coverage, assertion, scoreboard check or test result.
- Include **boundaries, errors, concurrency and interactions**, not just features.
- Plans **evolve**: spec changes and escaped bugs add items; 100 % only means the plan was executed.

## How it works inside
```mermaid
flowchart TD
  A[Specification] --> B[Features, boundaries, errors, interactions]
  B --> C[Plan items with priorities]
  C --> D[Coverage point]
  C --> E[Assertion]
  C --> F[Scoreboard check]
  C --> G[Test result]
  D --> H[Regression status per item]
  E --> H
  F --> H
  G --> H
```

### From spec to plan
1. **List the features.** Write, read, full flag, empty flag, almost-full flag, reset.
2. **Add boundaries and errors.** Write when full, read when empty, fill to exactly 4, reset while holding data.
3. **Add concurrency.** Simultaneous read and write — especially when full or empty.
4. **Pick a measure for every item.** Full flag → coverage bin; no overflow → assertion; data order → scoreboard; throughput → test result. If you cannot name a measure, the item is not finished.
5. **Prioritise and link to tests.** Mark must-haves, and note which tests are expected to reach each item. The regression then updates status automatically.

### FIFO verification plan
*In the old app this was an interactive visualization.* Nine plan items for a 4-entry FIFO, each with a requirement, priority and measure. Tick the tests to include in the regression and watch the status column: covered, open, or unmeasurable. The summary shows closure of measurable items, regression time and the open must-have items; one button finds the cheapest set of tests that closes the plan.

### Under the hood
Plans are prioritised by **risk**: how likely a bug is (new logic, complex control, concurrency) times how bad it would be (data corruption, deadlock, security). High-risk items get multiple independent measures (an assertion *and* a scoreboard check *and* coverage). The plan also defines **sign-off criteria**: required closure per priority, zero open must-items, a bug-rate trend, reviewed exclusions.

Plans are living documents linked to tools: most flows (e.g. executable verification plans in commercial tools) import coverage databases and annotate each item’s status automatically after every regression.

### Expert detail
Two disciplines separate strong plans from weak ones. First, **independence**: the plan is reviewed by designers *and* architects, because the designer’s mental model is where the bugs are. Second, **feedback**: every bug found later (in the lab, by another team, by formal) triggers the question “which plan item should have caught this?”, and the plan is amended. A plan that never changes during a project is a plan nobody is using.

## Best practices and real examples
### Practical example: tracking plan items in a test
**vp_fifo_plan.sv**

```systemverilog
// A verification plan for a 4-entry FIFO, tracked during a random test.
// Every plan item is linked to something measurable; report_phase prints its status.
package vp_pkg;
  import uvm_pkg::*;
  `include "uvm_macros.svh"

  // Behavioural FIFO used as the "design" so the example needs no clock.
  class vp_fifo;
    localparam int DEPTH = 4;
    bit [7:0] q[$];
    function bit full();  return q.size() == DEPTH; endfunction
    function bit empty(); return q.size() == 0;     endfunction
    function bit push(bit [7:0] d);                    // returns 0 if rejected
      if (full()) return 0;
      q.push_back(d);
      return 1;
    endfunction
    function bit pop(output bit [7:0] d);
      if (empty()) return 0;
      d = q.pop_front();
      return 1;
    endfunction
  endclass

  // One plan item: an id, the requirement it verifies, and a hit counter.
  class vp_item;
    string id, requirement;
    int unsigned hits, goal;
    function new(string id, string requirement, int unsigned goal = 1);
      this.id = id;
      this.requirement = requirement;
      this.goal = goal;
    endfunction
  endclass

  class vp_test extends uvm_test;
    `uvm_component_utils(vp_test)
    vp_item plan[string];
    vp_fifo fifo = new();
    bit [7:0] model[$];                                // reference model
    int unsigned mismatches;

    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction

    function void add(string id, string req, int unsigned goal = 1);
      vp_item it = new(id, req, goal);
      plan[id] = it;
    endfunction

    function void build_phase(uvm_phase phase);
      add("VP-01", "write until full; full flag set at 4 entries");
      add("VP-02", "write while full is rejected and data kept", 3);
      add("VP-03", "read until empty; empty flag set");
      add("VP-04", "read while empty is rejected", 3);
      add("VP-05", "data order is preserved (checked on every read)", 50);
      add("VP-06", "reset while the FIFO holds data");
    endfunction

    task run_phase(uvm_phase phase);
      repeat (200) begin
        bit [7:0] d = 8'($urandom);
        if ($urandom_range(1)) begin                   // write
          if (fifo.full()) begin
            if (!fifo.push(d)) plan["VP-02"].hits++;
          end else begin
            void'(fifo.push(d));
            model.push_back(d);
            if (fifo.full()) plan["VP-01"].hits++;
          end
        end else begin                                 // read
          bit [7:0] got;
          if (fifo.empty()) begin
            if (!fifo.pop(got)) plan["VP-04"].hits++;
          end else begin
            void'(fifo.pop(got));
            if (got !== model.pop_front()) mismatches++;
            plan["VP-05"].hits++;
            if (fifo.empty()) plan["VP-03"].hits++;
          end
        end
      end
      // VP-06 needs a reset scenario this random test never creates.
    endtask

    function void report_phase(uvm_phase phase);
      int unsigned closed;
      foreach (plan[id]) begin
        string status = plan[id].hits >= plan[id].goal ? "covered" : "OPEN";
        if (plan[id].hits >= plan[id].goal) closed++;
        `uvm_info("PLAN", $sformatf("%s %-48s %0d/%0d %s", id, plan[id].requirement,
                  plan[id].hits, plan[id].goal, status), UVM_LOW)
      end
      `uvm_info("PLAN", $sformatf("%0d of %0d plan items closed, %0d data mismatches",
                closed, plan.size(), mismatches), UVM_LOW)
    endfunction
  endclass
endpackage
```

Six plan items for a behavioural FIFO, each with a hit goal. A 200-operation random test updates them, and report_phase prints the plan status — the same information a plan tool shows after a regression.

**Simulator output: +UVM_TESTNAME=vp_test (excerpt)**

```text
[PLAN] VP-01 write until full; full flag set at 4 entries     26/1 covered
[PLAN] VP-02 write while full is rejected and data kept       23/3 covered
[PLAN] VP-03 read until empty; empty flag set                 18/1 covered
[PLAN] VP-04 read while empty is rejected                     25/3 covered
[PLAN] VP-05 data order is preserved (checked on every read)  76/50 covered
[PLAN] VP-06 reset while the FIFO holds data                  0/1 OPEN
[PLAN] 5 of 6 plan items closed, 0 data mismatches
```

Real output from Verilator 5.052 with Accellera UVM 2020.3.1. These lines are checked on every run of `npm run verify:uvm`; file names and line numbers are omitted.

### Plans in industry
- **Executable plans**: spreadsheets or XML plans imported into coverage tools, annotated automatically every night.
- **Reviews**: plans are reviewed with designers and architects before most of the testbench is written.
- **Safety and certification**: requirements traceability from spec to evidence is mandatory in automotive and aerospace flows.
- **Project management**: plan closure per milestone is a standard metric in verification status meetings.

### Cost implications
> **Plans decide where effort goes.** Regression time and engineering time are finite. A risk-ordered plan puts the most measures on the riskiest features first, and the plan’s test links show which tests can be dropped or shortened without losing closure — the visualization’s cheapest set is the toy version of that analysis.

### Debugging: A bug the plan said was impossible

**Symptom.** The FIFO’s plan dashboard shows 100 % closure. In the lab, data is lost when software resets the block during a burst.

**Investigation.**
1. Search the plan for “reset”: only “reset values after power-up” exists.
2. No plan item covers reset while the FIFO holds data, so no coverage, assertion or test targets it.
3. The dashboard was at 100 % of an incomplete plan.

**Root cause.** A plan hole: mid-traffic reset was never listed as a requirement, so it was never measured or tested.

**Fix.** Add a must-have item “reset while holding data empties the FIFO and drops no later data”, with a coverage bin on FIFO level at reset and a scoreboard rule for flushed items; add a reset-during-traffic test; review the plan for other mid-operation events.

### Scenario: A late spec change

The plan is at 100 % closure. Regressions are green. Nobody has touched the testbench yet.

- **What is the first thing to do?** Add plan items for the interrupt (assert at threshold, clear behaviour, interaction with full/reset) with measures — closure drops below 100 %, which is the truth.
- **How do you prioritise the new items?** As must-have and high risk: new, late, untested logic that touches existing control paths — late changes are a classic source of escapes.

The plan defines what 100 % means; when the spec changes, the plan must change first.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- In the example output, why is VP-06 still OPEN after 200 random operations? What kind of test would close it?
- In the visualization, run only random_traffic. Which must-have items stay open?
- Which item stays “unmeasurable” whatever you select? What would you add to the testbench to fix that?
- Use the cheapest-set button. Why is random_traffic not in the cheapest set, and would you still run it?
- Write two more plan items for the FIFO, each with a measure.

## Gotchas
- **Plan items without measures.** “Verify the almost-full flag” cannot be ticked by any regression result. Fix: Name the coverage bin, assertion, check or test for every item.
- **Listing tests instead of requirements.** A list of test names says what you will run, not what must be true. Fix: Write items as behaviours from the spec; tests are linked to items, not the other way round.
- **Only the happy path.** Error cases, boundaries and concurrency are where bugs concentrate. Fix: Walk the spec once each for boundaries, errors, concurrency and interactions.
- **Writing the plan once and never updating it.** New bugs and spec changes reveal risks the original plan missed. Fix: After every escaped or surprising bug, add or amend a plan item.

## Related
- [Code coverage](uvm/verification-foundations/code-coverage.md) (prerequisite)
- [SystemVerilog OOP prerequisites](uvm/verification-foundations/sv-oop-prereqs.md) (next)
- Real-world verification planning (not written yet, uvm/professional-mastery/real-world-planning.md)
- Verification sign-off (not written yet, uvm/debugging-regression-and-sign-off/signoff.md)

## Sources
- [Verification Academy — UVM Cookbook](https://verificationacademy.com/cookbook/uvm) — Siemens EDA
- [IEEE 1800.2-2020 — UVM Language Reference Manual](https://standards.ieee.org/ieee/1800.2/7567/) — IEEE

## My notes

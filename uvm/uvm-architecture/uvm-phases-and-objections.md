---
title: Phases, objections and end of test
subject: UVM
path: UVM / UVM architecture
prerequisites: [uvm/uvm-architecture/uvm-testbench-architecture.md]
checked: IEEE 1800.2-2020 §9 | 2026-12-03 | https://standards.ieee.org/ieee/1800.2/7567/ | phase order and direction, task vs function phases, objections, end-of-test failures, imported from the old Learn app
---
## Quick recall
1. Q: Which phases are top-down and which bottom-up? | A: build is top-down; connect, end_of_elaboration, start_of_simulation, extract, check and report are bottom-up; final is top-down.
2. Q: Which phases consume simulation time? | A: Only the task phases (run and the run-time phases); they run in parallel across components.
3. Q: When does the run phase end? | A: When the objection count returns to zero; raise an objection before the work and drop it after.
4. Q: Why does a test without an objection end at time zero? | A: Nothing holds the run phase open, so it ends immediately.

## Explanation
UVM components override **phase methods**. The common phases run in this order:
1. `build_phase` — create children and read configuration.
2. `connect_phase` — connect ports.
3. `end_of_elaboration_phase`, `start_of_simulation_phase`.
4. `run_phase` — the only common phase that **consumes simulation time**; all components run it **in parallel**.
5. `extract_phase`, `check_phase`, `report_phase`, `final_phase`.

The run phase ends when nobody **objects**. A test calls `phase.raise_objection(this)` before starting its sequence and `phase.drop_objection(this)` afterwards. Forget the raise and the test ends at time 0.

### Analogy: From rehearsal to curtain call
Before a show, the **director** hires the department heads, who then hire their own crews — hiring goes **from the top down** (*build*). Then each crew connects its cables and checks its own equipment before reporting “ready” upwards — **from the bottom up** (*connect*).

During the **performance** (*run*) everyone works at the same time. The show ends when the last person holding up a “not finished” sign puts it down — those signs are **objections**. Afterwards, reviews are collected and reported (*extract, check, report*).

*Where the analogy breaks down:* UVM phases are executed by a scheduler inside the simulator; function phases take zero simulation time, and only task phases (run and the run-time sub-phases) let time advance.

### In more depth
Direction matters: **build** is **top-down** because a parent creates its children in its own build_phase, so children can only be built afterwards. **connect, end_of_elaboration, start_of_simulation, extract, check and report** are **bottom-up**: children finish before their parents, so a parent can rely on children being ready. **final** is top-down.

All function phases complete for every component before the next phase starts. The run phase is a task forked for every component simultaneously; when the total objection count for the phase reaches zero (and any drain time elapses), UVM ends the phase and kills the remaining run_phase processes (drivers’ `forever` loops).

Siblings are visited in alphabetical order of instance name in the reference implementation — useful to know when reading logs, but **never** rely on it for correctness.

### Key terms
- **Phase** — A step of the UVM schedule executed for every component. Function phases complete in zero time; task phases can consume simulation time.
- **Objection** — A mechanism that prevents a task phase from ending: the phase ends when the number of raised objections for it returns to zero.

### Key takeaways
- **build** is top-down; **connect … report** are bottom-up; **final** is top-down.
- Only **task** phases (run and run-time phases) consume simulation time; they run in **parallel**.
- The run phase ends when **objections** return to zero — raise before work, drop after.
- Never rely on sibling ordering; make end-of-test depend on **observable completion**.

## How it works inside
```mermaid
flowchart TD
  A[build: top-down] --> B[connect: bottom-up]
  B --> C[end_of_elaboration, start_of_simulation: bottom-up]
  C --> D[run and run-time phases: tasks, in parallel]
  D --> E{Objection count zero?}
  E -- No --> D
  E -- Yes --> F[extract, check, report: bottom-up]
  F --> G[final: top-down]
```

### Controlling the end of test
1. **Raise.** Before any time-consuming work, raise an objection on the phase you are in.
2. **Work.** Start the sequence on the agent’s sequencer; this blocks until all items are done.
3. **Drop.** Drop the objection. When the total count reaches zero, the run phase ends.
4. **Clean-up phases.** extract, check and report run bottom-up; the scoreboard can now report leftover expected items.

### Phase stepper
*In the old app this was an interactive visualization.* Step through every common phase over the ALU testbench hierarchy. The tree highlights which component executes the phase right now and ticks off those that already have; during run_phase, watch the objection counter decide when the phase ends.

### Under the hood
In parallel with run_phase, UVM schedules **run-time phases**: pre_reset, reset, post_reset, pre_configure, configure, post_configure, pre_main, main, post_main, pre_shutdown, shutdown, post_shutdown. Each has its own objection. Using them enables mid-simulation reset via phase jumping, but mixing run_phase and run-time phase objections in the same component is a common source of confusion; many teams use only run_phase.

Drain time (set on the phase’s objection) keeps the phase alive for a fixed time after the count reaches zero so that in-flight transactions reach the scoreboard. If an objection is never dropped, the test hangs until the global timeout (`uvm_top.set_timeout`/+UVM_TIMEOUT) fires a fatal error.

### Expert detail
Objection propagation walks up the hierarchy: raising in a driver notifies all ancestors, and `uvm_objection` callbacks (raised/dropped/all_dropped) can implement custom end-of-test logic, e.g. waiting until scoreboards are empty. Scalable practice: only the test (or a virtual sequence) raises run-phase objections; components that need extra time implement `phase_ready_to_end` to delay the end until their queues drain, rather than raising objections per transaction (which is expensive with millions of transactions).

Phase domains allow independent schedules for different parts of the environment (e.g. separately reset subsystems), at the cost of considerable complexity.

## Best practices and real examples
### Practical example: draining the scoreboard
**alu_scoreboard.sv (excerpt)**

```systemverilog
class alu_scoreboard extends uvm_scoreboard;
  `uvm_component_utils(alu_scoreboard)
  uvm_analysis_imp #(alu_item, alu_scoreboard) imp;
  int unsigned n_match, n_mismatch;

  function new(string name, uvm_component parent);
    super.new(name, parent);
    imp = new("imp", this);
  endfunction

  function void write(alu_item t);
    if (t.result === predict(t)) n_match++;
    else begin
      n_mismatch++;
      `uvm_error("SB", $sformatf("mismatch: %s", t.convert2string()))
    end
  endfunction

  function void check_phase(uvm_phase phase);
    if (n_match + n_mismatch == 0)
      `uvm_error("SB", "no transactions were checked — is the monitor connected?")
  endfunction

  function void report_phase(uvm_phase phase);
    `uvm_info("SB", $sformatf("%0d matches, %0d mismatches", n_match, n_mismatch), UVM_LOW)
  endfunction
endclass
```

check_phase catches the silent failure where nothing was compared at all — a test that “passes” because the monitor was never connected.

### Why phasing matters in practice
- **Reusable environments**: the same build/connect order works for every test and every DUT revision.
- **End-of-test robustness**: drain time and phase_ready_to_end prevent losing in-flight transactions.
- **Regression triage**: report_phase summaries feed dashboards across thousands of seeds.
- **Mid-test reset** using run-time phases for power-management verification.

### Performance implications
> **Do not raise objections per transaction.** Raising and dropping an objection for every transaction propagates through the whole hierarchy each time and slows large regressions measurably. Raise once at test level, and use drain time or phase_ready_to_end for in-flight work.

### Debugging: Zero transactions, zero errors

**Symptom.** A new test reports `UVM_ERROR : 0` and finishes at time 0 ns. The waveform is empty.

```systemverilog
task run_phase(uvm_phase phase);
  alu_seq seq = alu_seq::type_id::create("seq");
  fork
    seq.start(env.agt.sqr);
  join_none
endtask
```

**Investigation.**
1. Check the report summary: no `uvm_info` from the sequence.
2. Search the log for “raised” objection messages (+UVM_OBJECTION_TRACE).
3. Notice the sequence is forked with join_none and no objection is raised.

**Root cause.** No objection is ever raised, so run_phase ends immediately at time 0; the forked sequence is killed before it sends anything.

**Fix.** Raise an objection, run the sequence in the foreground, then drop it. Add a check_phase rule that fails when no transactions were compared.

### Scenario: Lost final transactions

The DUT has a 4-cycle pipeline. The test drops its objection as soon as `seq.start()` returns. The scoreboard’s check_phase reports leftover expected items.

- **Why are the last items missing?** The run phase ended while the last results were still in the pipeline, so the monitor never saw them — seq.start returns when the driver finishes, not when the DUT responds.
- **What is the most robust fix?** Let the scoreboard delay the end in phase_ready_to_end until its expected queue is empty (or set an appropriate drain time) — the component that knows about in-flight work controls the end.

Objections end the phase; make end-of-test depend on observable completion (empty scoreboard queues), not on fixed delays.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- Which component executes build_phase first, and which executes connect_phase first?
- In connect_phase, does `env` run before or after `env.agt.drv`? Why does that order make sense?
- At which step does the objection count become 0, and what happens next?
- Which phases run at simulation time 0?

## Gotchas
- **No objection in the test.** The run phase ends at time 0; the log shows no transactions but no errors either. Fix: Raise before starting sequences, drop after; add a check_phase assertion that transactions were checked.
- **Objections that are never dropped.** The test hangs until the global timeout. Fix: Pair every raise with a drop on all code paths (including error paths).
- **Connecting ports in build_phase.** Children may not exist yet. Fix: Create in build_phase, connect in connect_phase.
- **Calling super.build_phase() inconsistently.** Automatic configuration of fields registered with field macros happens in uvm_component::build_phase. Fix: Call `super.build_phase(phase)` first in every build_phase override.

## Related
- [Testbench architecture and transaction flow](uvm/uvm-architecture/uvm-testbench-architecture.md) (prerequisite)
- Objections and drain time (not written yet, uvm/advanced-uvm/objections-advanced.md) (next)
- Configuration database (not written yet, uvm/uvm-architecture/config-db.md)
- Reset handling and reset sequences (not written yet, uvm/advanced-uvm/reset-sequences.md)

## Sources
- [IEEE 1800.2-2020 §9 Phasing](https://standards.ieee.org/ieee/1800.2/7567/) — IEEE
- [Accellera UVM reference implementation and user guide](https://www.accellera.org/downloads/standards/uvm) — Accellera
- [Verification Academy — End of test mechanisms](https://verificationacademy.com/cookbook/endoftest) — Siemens EDA

## My notes

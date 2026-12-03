---
title: Blocking vs nonblocking assignments and event scheduling
subject: Verilog
path: Verilog / Verilog language and simulation
prerequisites: [verilog/sequential-logic/flip-flops-and-timing.md]
checked: IEEE 1800-2017 §4 | 2026-12-03 | https://standards.ieee.org/ieee/1800/6700/ | Active and NBA regions, race conditions, last nonblocking assignment wins, coding guidelines, imported from the old Learn app
---
## Quick recall
1. Q: When does `=` update its variable, and when does `<=`? | A: `=` updates immediately; `<=` evaluates its right-hand side now and updates in the NBA region of the same time step.
2. Q: Which assignment goes with which kind of logic? | A: `<=` for sequential (clocked) logic, `=` for combinational logic, and never mix both for one variable.
3. Q: Why do blocking assignments across two clocked always blocks race? | A: The order of processes in the Active region is unspecified, so the result depends on the simulator.
4. Q: What happens with two `<=` to the same variable in one block? | A: Both are applied in order in the NBA region, so the last one wins.

## Explanation
Inside an `always @(posedge clk)` block:
- `b = a;` (**blocking**) updates `b` *immediately*. The next statement sees the new `b`.
- `b <= a;` (**nonblocking**) reads `a` now but updates `b` *later*, after all blocks triggered by this clock edge have run.

So `b <= a; c <= b;` builds **two** flip-flops in a row (a shift register): `c` gets the *old* `b`. With blocking, `b = a; c = b;` makes `c` equal to `a` in the same edge — the middle stage disappears.

Rule of thumb: **nonblocking for flip-flops, blocking for combinational logic.**

### Analogy: Two ways to pass the homework along a row
Three students sit in a row; the teacher says “everyone pass your homework to the person on your right”.

- **Blocking** (`=`): the first student hands over the homework *immediately*; the second student, who now holds the first student’s homework, passes *that* on. The first student’s homework races to the end of the row in one go.
- **Nonblocking** (`<=`): everyone first **looks** at what they are holding, writes down “I will pass this”, and then **on the teacher’s whistle** everyone hands over at the same time. Each sheet moves exactly one seat.

Flip-flops on the same clock behave like the whistle version.

*Where the analogy breaks down:* The simulator does not wait for a “whistle” in real time: the NBA region happens in the same simulation time step, after all active statements for that step have run.

### In more depth
IEEE 1800 divides each simulation time step into regions. The two that matter here:
1. **Active**: triggered processes execute; blocking assignments update immediately; nonblocking assignments *evaluate their RHS* and schedule an update.
2. **NBA**: all scheduled nonblocking updates are applied.

The standard does **not** define the order in which concurrently triggered processes run in the Active region. Two `always @(posedge clk)` blocks that read and write each other's variables with blocking assignments therefore form a **race**: the result depends on the simulator's choice. Nonblocking assignments remove the race, because every RHS is evaluated before any LHS changes.

Guidelines (Cummings): use `<=` in sequential blocks, `=` in combinational blocks, never mix both for the same variable, and never assign the same variable from two always blocks.

### Key terms
- **Blocking assignment (=)** — Evaluates the right-hand side and updates the left-hand side before the next statement in the same process executes.
- **Nonblocking assignment (<=)** — Evaluates the right-hand side in the Active region and schedules the update of the left-hand side in the NBA region of the same time step.
- **Race condition** — Behaviour that depends on the unspecified execution order of concurrent processes within a time step.

### Key takeaways
- `=` updates **immediately**; `<=` evaluates now and updates in the **NBA region**.
- Use `<=` for **sequential** logic and `=` for **combinational** logic; never mix for one variable.
- Process order in the Active region is **unspecified** — blocking assignments across blocks race.
- Multiple `<=` to the same variable in a block: the **last one wins** — compute net updates once.
- Enforce the rules with **lint** in CI.

## How it works inside
```mermaid
flowchart TD
  A[Clock edge triggers always blocks] --> B[Active region: run statements in unspecified order]
  B --> C[Blocking assignment updates the variable immediately]
  B --> D[Nonblocking assignment evaluates RHS, schedules the update]
  C --> E[All active statements done]
  D --> E
  E --> F[NBA region, same time step: apply scheduled updates in order]
```

### a = 1, b = 0, c = 0 just before the edge
1. **Nonblocking: statement 1.** `b <= a` reads a = 1 and schedules b = 1. b is still 0.
2. **Nonblocking: statement 2.** `c <= b` reads b = **0** (old value) and schedules c = 0.
3. **NBA region.** Updates apply together: b = 1, c = 0. Two pipeline stages, as intended.
4. **Blocking instead.** `b = a` sets b = 1 immediately; `c = b` reads the **new** b = 1, so c = 1. The middle stage vanished.

### Event-region stepper
*In the old app this was an interactive visualization.* Pick an example and an assignment type, then step through each clock edge. The inspector shows variable values; the NBA queue shows scheduled updates. In the swap example, switch the simulator’s process order to expose the race.

### Under the hood
Synthesis interprets blocking assignments in a clocked block as *combinational dataflow evaluated before the register*: `b = a; c = b;` synthesises `c` as a flop fed directly by `a` (and `b` may be optimised away or become a flop too if read elsewhere). Simulation and synthesis can then disagree when a blocking-assigned variable is read by *another* always block, producing simulation/synthesis mismatches.

Within one block, multiple nonblocking assignments to the same variable are legal and the **last one wins** (they are applied in order in the NBA region). This idiom is useful for default assignments (`next <= state; if (go) next <= RUN;`) but becomes a bug when two independent `if`s update a counter in the same cycle, as in the FIFO lab.

### Expert detail
Beyond Active and NBA, SystemVerilog defines Preponed, Inactive (#0), Observed (assertion evaluation), Re-Active/Re-Inactive/Re-NBA (program blocks and testbench code) and Postponed regions. Clocking blocks sample inputs in the Preponed region (values from *before* the time step) and drive outputs in the Re-NBA region, which is why UVM drivers and monitors built on clocking blocks are race-free with respect to the RTL. `#0` delays push work into the Inactive region and are a code smell — they hide, rather than fix, ordering problems.

Lint tools flag the rule violations automatically (e.g. Verilator BLKSEQ for blocking assignments in sequential blocks, COMBDLY for nonblocking in combinational blocks); make lint part of CI.

### Why clocking blocks make testbenches race-free
A clocking block samples its inputs in the **Preponed** region — before any Active-region activity in that time step — and drives outputs in the **Re-NBA** region, after the design’s NBA updates. The testbench therefore always sees values from before the edge and changes inputs after the design has captured them. This is the same idea as nonblocking assignments, applied at the testbench boundary, and it is what UVM drivers and monitors typically rely on through virtual interfaces.

## Best practices and real examples
### Practical example: FSM with correct operators
**fsm.sv**

```systemverilog
typedef enum logic [1:0] {IDLE, RUN, DONE} state_t;
state_t state, next;

// Sequential: nonblocking only
always_ff @(posedge clk or negedge rst_n)
  if (!rst_n) state <= IDLE;
  else        state <= next;

// Combinational: blocking only, with a default to avoid latches
always_comb begin
  next = state;
  unique case (state)
    IDLE: if (start) next = RUN;
    RUN:  if (finish) next = DONE;
    DONE: next = IDLE;
  endcase
end
```

The two-process style separates state storage (`<=`) from next-state logic (`=`). The default `next = state` prevents an inferred latch.

### Where this bites
- **Pipelines**: a single misplaced `=` merges two stages and breaks timing assumptions.
- **FIFOs and credit counters**: simultaneous increment/decrement.
- **Testbenches**: blocking assignments to DUT inputs at the clock edge race with the RTL.
- **Clock-domain crossing synchronizers**: a blocking chain collapses a two-flop synchronizer into one flop.

### Design implications
> **Simulation/synthesis mismatch.** Blocking-assignment races may pass in one simulator and fail in another, while synthesis produces yet another behaviour. Lint for BLKSEQ/COMBDLY-style warnings and treat them as errors in CI.

### Debugging: Occupancy drifts during streaming

**Symptom.** A FIFO works in unit tests that write then read, but in system test (simultaneous reads and writes) the `empty` flag asserts while data is still inside, and later reads return stale data.

```verilog
always @(posedge clk) begin
  if (wr_en && !full)  count <= count + 1;
  if (rd_en && !empty) count <= count - 1;
end
```

**Investigation.**
1. Add `count` and the testbench’s expected occupancy to the waveform.
2. Find the first cycle where they diverge: it is the first cycle with wr_en and rd_en both high.
3. Recall that both nonblocking assignments execute and the later one wins.

**Root cause.** On a simultaneous read and write, `count <= count - 1` overrides `count <= count + 1`. The occupancy should stay the same but decreases by one each such cycle.

**Fix.** Compute the net change: `count <= count + (do_wr ? 1 : 0) - (do_rd ? 1 : 0);` and add a directed test for simultaneous read/write at empty, half-full and full.

### Scenario: Passes on one simulator, fails on another

The failing test checks a pipeline register `stage2`. In the RTL, `always @(posedge clk) stage1 = in;` and, in a different block, `always @(posedge clk) stage2 <= stage1;`.

- **What is the most likely cause?** A race: whether stage2 samples old or new stage1 depends on process order — the blocking write to stage1 races with the read in the other block.
- **What do you change?** Make `stage1 <= in;` and add a lint rule forbidding blocking assignments in sequential blocks — removes the race and prevents recurrence.

Unspecified process ordering makes blocking assignments in sequential logic a portability hazard. Fix the coding style and enforce it with lint.

### Lab: Debug the simultaneous read/write FIFO
*In the old app this was a hands-on lab where you edited code in a sandbox and automated checks graded it.*

## Gotchas
- **Blocking assignments in clocked blocks.** Collapses pipeline stages and creates races with other blocks reading the variable. Fix: Use `<=` for every variable assigned in `always_ff`/`always @(posedge clk)`.
- **Nonblocking assignments in combinational blocks.** The block may need extra passes and simulation can show stale values within the time step. Fix: Use `=` in `always_comb`/`always @*`.
- **Two independent updates to one counter.** With two `<=` to `count` in one cycle, the last one wins; simultaneous events lose an update. Fix: Compute the net change once: `count <= count + do_wr - do_rd;`
- **Assigning a variable from two always blocks.** Multiple drivers: undefined in synthesis and racy in simulation. Fix: Each variable has exactly one always block that assigns it.

## Related
- [Flip-flops, reset and timing](verilog/sequential-logic/flip-flops-and-timing.md) (prerequisite)
- Common RTL bugs (not written yet, verilog/verilog-language-and-simulation/rtl-bugs.md)
- Clocking blocks (not written yet, verilog/systemverilog/clocking-blocks.md) (next)
- FIFO design (not written yet, verilog/advanced-rtl-design/fifo-design.md)
- Practice project in the old app: sync fifo design — Implement and verify the FIFO in a real simulator.

## Sources
- [IEEE 1800-2017 §4 Scheduling semantics](https://standards.ieee.org/ieee/1800/6700/) — IEEE
- [Nonblocking Assignments in Verilog Synthesis, Coding Styles That Kill! (SNUG 2000)](http://www.sunburst-design.com/papers/CummingsSNUG2000SJ_NBA.pdf) — Sunburst Design (C. Cummings)
- [Verilator warnings: BLKSEQ and COMBDLY](https://verilator.org/guide/latest/warnings.html) — Veripool

## My notes

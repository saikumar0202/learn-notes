---
title: Code coverage
subject: UVM
path: UVM / Verification foundations
prerequisites: [uvm/verification-foundations/functional-coverage-intro.md]
checked: Verilator 5.052 coverage; Accellera UVM 2020.3.1 on Verilator 5.052 (examples compiled and run) | 2026-12-03 | https://verilator.org/guide/latest/ | line, branch, condition, toggle and FSM coverage, exclusions, limits of code coverage, imported from the old Learn app
---
## Quick recall
1. Q: What are the main code-coverage metrics? | A: Line (statement), branch, condition/expression, toggle and FSM coverage.
2. Q: What is code coverage blind to? | A: Features that are missing from the RTL, and whether the results that ran were actually checked.
3. Q: What can you do about a code-coverage hole? | A: Add stimulus, add a reviewed exclusion, or raise a design question (for example dead code).
4. Q: How do code coverage and functional coverage relate? | A: They measure different things and each finds holes the other misses, so you use both.

## Explanation
**Code coverage** is measured by the simulator from the RTL itself; you do not write anything. The common metrics are:
- **Line / statement**: was each executable statement run?
- **Branch**: was each outcome of every `if`, `else` and `case` arm taken?
- **Condition / expression**: was each sub-condition of a complex expression both true and false?
- **Toggle**: did each bit go 0→1 *and* 1→0?
- **FSM**: was every state visited and every transition taken?

A line that never ran was never tested, so code-coverage holes are a reliable sign of missing stimulus.

### Analogy: Which rooms did the inspector enter?
Imagine a building inspector who walks through a new building. Afterwards, dust on the floors shows exactly which rooms they entered: that is **code coverage** — an automatic record of where the test went in the design.

It cannot tell you whether the inspector actually checked the wiring in each room, and it cannot reveal a room the architect forgot to build. That is what checkers (did they check?) and functional coverage against the specification (is every required room there?) are for.

*Where the analogy breaks down:* Unlike footprints, coverage counts are exact and repeatable, and they can be merged across thousands of tests.

### In more depth
Code coverage and functional coverage answer different questions:
- **Code coverage**: *which parts of the implementation ran?* Automatic, complete for what exists, blind to what is missing.
- **Functional coverage**: *which scenarios of the specification happened?* Written by hand from the plan; can catch missing features, but only as good as the model.

You need both. 100 % code coverage with poor functional coverage means the code ran but important scenarios (combinations, sequences, timing) were never created. High functional coverage with low code coverage means the plan is missing something the designer implemented — or there is dead code.

In the example, the happy-path test never runs the bad-header branch, the zero-length branch or the ERR state, and the `error` output never toggles. The second test reaches most of them, but the `default` arm (receiving a byte while in ERR) is still unexecuted, and `error` rises but never falls.

### Key terms
- **Code coverage** — Metrics computed automatically from the design source that report which statements, branches, conditions, bit toggles and FSM transitions were exercised.
- **Toggle coverage** — For each bit of a signal, whether it transitioned from 0 to 1 and from 1 to 0 at least once.
- **Coverage exclusion** — A reviewed, documented decision that a coverage item is unreachable or irrelevant and is removed from the goal.

### Key takeaways
- Code coverage (line, branch, condition, toggle, FSM) is **automatic** and shows which RTL ran.
- It is blind to **missing** features and to whether results were **checked**.
- Every hole is either new stimulus, a **reviewed exclusion**, or a design question.
- Use code coverage together with functional coverage; each finds what the other misses.

## How it works inside
### From build to annotated source
1. **Build with coverage.** Ask the simulator to instrument the design.
2. **Run each test, writing its own coverage file.** Separate files per test let you see what each test contributes.
3. **Annotate the source.** Every line gets its hit count; `%000000` marks lines below the threshold and `~` marks lines where only some points (e.g. some bits) were covered.
4. **Merge for the regression view.** Merge all tests’ files to see what the whole regression covers.

### Code coverage of the packet parser
*In the old app this was an interactive visualization.* The case statement of the example’s packet parser, annotated with how often each line ran; never-executed lines are highlighted. Start from the happy-path test (two good packets) and add zero-length packets, bad headers and a byte after an error. The panel reports line, branch, toggle, FSM-state and FSM-transition coverage and lists the missing toggles and transitions.

### Under the hood
Each hole needs a decision:
- **Reachable but not reached** → add stimulus (often a directed or targeted sequence).
- **Unreachable by design** (e.g. a defensive `default` arm on a fully-decoded case) → a reviewed **exclusion** with a written reason.
- **Unreachable by mistake** → possibly a design bug or dead code; report it to the designer.

Toggle coverage is useful for connectivity (a bus bit that never toggles may be tied off or unconnected) and for reset logic. Branch and condition coverage find untested decision logic that line coverage hides: a single line `if (a && b)` is “covered” even if `b` was never false.

### Expert detail
Coverage is merged across a regression (`verilator_coverage` can merge `.dat` files; commercial tools merge into a database), and exclusions are usually stored separately and reviewed at sign-off so they survive RTL changes. Code coverage is typically gathered in late, stable phases of a project: early in development it mostly measures how unfinished the testbench is. Instrumentation slows simulation, so many teams collect it in dedicated runs. Beware of coverage of the testbench itself — code coverage targets are usually set for the DUT only.

## Best practices and real examples
### Practical example: two tests, two annotations
**cc_parser.sv**

```systemverilog
// A tiny packet parser and two tests, built with Verilator code coverage enabled.
// Packet: header byte A5, a length byte (0..15), then that many payload bytes.
module cc_parser (
  input  logic       clk,
  input  logic       rst_n,
  input  logic       valid,
  input  logic [7:0] data,
  output logic       done,
  output logic       error
);
  typedef enum logic [1:0] { IDLE, LENGTH, PAYLOAD, ERR } cc_state_e;
  cc_state_e  state;
  logic [3:0] remaining;

  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      state     <= IDLE;
      remaining <= '0;
      done      <= 1'b0;
      error     <= 1'b0;
    end else begin
      done <= 1'b0;
      if (valid) begin
        case (state)
          IDLE:
            if (data == 8'hA5) begin
              state <= LENGTH;
            end else begin
              state <= ERR;
              error <= 1'b1;
            end
          LENGTH:
            if (data[3:0] == 4'd0) begin
              state <= IDLE;
              done  <= 1'b1;
            end else begin
              remaining <= data[3:0];
              state     <= PAYLOAD;
            end
          PAYLOAD: begin
            remaining <= remaining - 4'd1;
            if (remaining == 4'd1) begin
              state <= IDLE;
              done  <= 1'b1;
            end
          end
          default: ;  // ERR: stay until reset
        endcase
      end
    end
  end
endmodule

interface cc_if (input logic clk);
  logic       rst_n;
  logic       valid;
  logic [7:0] data;
  logic       done;
  logic       error;
endinterface

module cc_harness;
  import uvm_pkg::*;
  logic clk = 1'b0;
  always #5 clk = ~clk;
  cc_if vif (clk);
  cc_parser dut (.clk(clk), .rst_n(vif.rst_n), .valid(vif.valid), .data(vif.data),
                 .done(vif.done), .error(vif.error));
  initial uvm_config_db#(virtual cc_if)::set(null, "uvm_test_top", "cc_vif", vif);
endmodule

package cc_pkg;
  import uvm_pkg::*;
  `include "uvm_macros.svh"

  class cc_base_test extends uvm_test;
    `uvm_component_utils(cc_base_test)
    virtual cc_if vif;
    int unsigned packets_done;

    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction

    function void build_phase(uvm_phase phase);
      if (!uvm_config_db#(virtual cc_if)::get(this, "", "cc_vif", vif))
        `uvm_fatal("NOVIF", "cc_vif not set")
    endfunction

    task send(bit [7:0] b);
      vif.valid <= 1'b1;
      vif.data  <= b;
      @(posedge vif.clk);
      vif.valid <= 1'b0;
      @(posedge vif.clk);
      if (vif.done) packets_done++;
    endtask

    task reset();
      vif.rst_n = 1'b0;
      vif.valid = 1'b0;
      repeat (2) @(posedge vif.clk);
      vif.rst_n = 1'b1;
    endtask

    virtual task stimulus();
    endtask

    task run_phase(uvm_phase phase);
      phase.raise_objection(this);
      reset();
      stimulus();
      `uvm_info("CC", $sformatf("%0d packets completed, error=%0b", packets_done, vif.error), UVM_LOW)
      phase.drop_objection(this);
    endtask
  endclass

  // Only well-formed packets with a payload.
  class cc_happy_test extends cc_base_test;
    `uvm_component_utils(cc_happy_test)
    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction
    task stimulus();
      repeat (2) begin
        send(8'hA5); send(8'd3); send(8'h11); send(8'h22); send(8'h33);
      end
    endtask
  endclass

  // Adds a zero-length packet and a bad header.
  class cc_full_test extends cc_happy_test;
    `uvm_component_utils(cc_full_test)
    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction
    task stimulus();
      super.stimulus();
      send(8'hA5); send(8'd0);
      send(8'h00);
    endtask
  endclass
endpackage
```

A packet parser with an explicit error state, and two tests: `cc_happy_test` sends only well-formed packets; `cc_full_test` adds a zero-length packet and a bad header.

**Simulator output: +UVM_TESTNAME=cc_happy_test (excerpt)**

```text
[CC] 2 packets completed, error=0
dut coverage: branch 8/10, expr 2/2, line 4/5, toggle 27/38
%000000   output logic       error
%000000               state <= ERR;
%000000               error <= 1'b1;
%000000               state <= IDLE;
%000000           default: ;  // ERR: stay until reset
```

Excerpt of the real Verilator 5.052 with Accellera UVM 2020.3.1 run: a per-metric summary for the `dut` instance (computed from the coverage data file) and lines of the `verilator_coverage --annotate` report. The error branch, the zero-length branch and the default arm never ran, and the `error` output never toggled.

**Simulator output: +UVM_TESTNAME=cc_full_test (excerpt)**

```text
[CC] 3 packets completed, error=1
dut coverage: branch 10/10, expr 2/2, line 4/5, toggle 28/38
~000001   output logic       error
 000001               state <= ERR;
 000001               state <= IDLE;
%000000           default: ;  // ERR: stay until reset
```

The full test closes branch coverage (10/10) but toggle coverage only moves from 27 to 28 of 38 points. `error` is now marked `~` (it rose but never fell), and the default arm — a byte arriving while in ERR — is still a hole.

### Where code coverage is used
- **Sign-off checklists** commonly require reviewed line, branch, toggle and FSM coverage for the DUT, with every exclusion justified.
- **Safety standards** (e.g. ISO 26262, DO-254 for airborne hardware) expect structural coverage evidence.
- **Connectivity checks**: toggle coverage at subsystem boundaries finds unconnected or tied-off bits.
- **Dead-code reviews**: unreachable code found by coverage is reported to designers and often removed.

### Performance implications
> **Instrumentation slows simulation.** Coverage instrumentation adds counters to every statement and bit. Expect slower runs and larger build times; scope coverage to the DUT, enable the metrics you need, and run it in dedicated regressions rather than in every debug run.

### Debugging: `wdata[31]` has no toggle coverage

**Symptom.** After a full regression, toggle coverage shows bit 31 of a 32-bit write-data port as never toggling, at the DUT boundary and inside it. Functional coverage of data values is at 100 %.

**Investigation.**
1. Check the stimulus: the data constraint is `data inside {[0:32'h7fff_ffff]}` — copied from a signed-integer test.
2. The functional coverpoint on data only has bins for small, medium and large values below 2^31, so it closed anyway.
3. Toggle coverage is the only metric that noticed the top bit was never 1.

**Root cause.** An over-constrained data range never set bit 31, and the functional coverage model was too coarse to notice. Upper-half data values were never tested.

**Fix.** Relax the constraint to the full legal range, add bins for values with the top bit set (and all-ones), and rerun to confirm the toggle and functional holes close together.

### Scenario: The default arm

All four states are named in the case, so with 2 bits the default arm cannot be reached in normal operation. The designer added it as defensive coding.

- **What is the right action?** Record a reviewed exclusion: unreachable by construction, with the reasoning — 
- **Later the state register grows to 3 bits with five states. What happens to the exclusion?** It must be re-reviewed: illegal encodings now exist and the default arm may matter — exclusions are tied to the design they were reviewed against.

Exclusions are engineering decisions with reasons, reviewed again whenever the code they refer to changes.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- Start with the happy-path test. Which highlighted lines match the `%000000` lines in the example output?
- Add one bad header. Which metrics change? Which FSM transition is still missing?
- Add a byte after the error. Line and branch coverage reach 100 % — why is toggle coverage still below 100 %?
- What stimulus would make `error` fall? Is it something a packet can do, or does it need a reset during the test?
- Would 100 % on every metric here prove the parser meets its specification? What could still be wrong?

## Gotchas
- **Treating 100 % line coverage as done.** Lines can run without their conditions being exercised, and nothing checks behaviour or missing features. Fix: Use branch/condition/toggle/FSM metrics too, and close functional coverage against the plan.
- **Excluding holes to hit a target.** An exclusion hides a reachable scenario that may contain a bug. Fix: Exclude only what is provably unreachable or irrelevant, with a review and a written reason.
- **Collecting code coverage too early.** Early numbers mostly measure how unfinished the testbench is, and instrumentation slows every run. Fix: Collect it when stimulus is mature, in dedicated runs.
- **Counting testbench code.** Coverage of UVM classes inflates or dilutes the number you report for the DUT. Fix: Scope targets and reports to the DUT hierarchy.

## Related
- [Functional coverage](uvm/verification-foundations/functional-coverage-intro.md) (prerequisite)
- [Verification planning](uvm/verification-foundations/verification-planning.md) (next)
- Coverage closure (not written yet, uvm/advanced-uvm/coverage-closure.md)
- Verification sign-off (not written yet, uvm/debugging-regression-and-sign-off/signoff.md)

## Sources
- [Verilator user guide](https://verilator.org/guide/latest/) — Verilator project
- [Verification Academy — UVM Cookbook](https://verificationacademy.com/cookbook/uvm) — Siemens EDA

## My notes

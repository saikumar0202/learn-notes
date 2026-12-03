---
title: Why hardware verification is necessary
subject: UVM
path: UVM / Verification foundations
prerequisites: []
checked: Verification Academy and industry references; Accellera UVM 2020.3.1 on Verilator 5.052 (examples compiled and run) | 2026-12-03 | https://verificationacademy.com/cookbook/uvm | cost of bug escapes, design vs verification, self-checking tests, imported from the old Learn app
---
## Quick recall
1. Q: Why is a bug found after tape-out so expensive? | A: Silicon cannot be patched like software; fixing it needs a re-spin of the chip.
2. Q: What does verification check the design against? | A: The specification, using an independent reference model rather than the RTL itself.
3. Q: What are the parts of a self-checking test? | A: Stimulus, a reference model that predicts the expected result, and a checker that compares DUT output with it.
4. Q: What do passing tests prove? | A: Only that the scenarios they tried work; bugs hide at boundaries and in rare combinations.

## Explanation
A chip goes from **specification** (what it must do) to **RTL** (Verilog describing how it does it) to **silicon**. Verification asks one question at every step: *does the design do what the specification says, in every situation that can happen?*

Simulation-based verification does this with a **testbench**:
- **Stimulus** drives inputs into the design.
- A **reference model** computes what the specification says the outputs should be.
- A **checker** compares the two and reports every mismatch.

A test that checks its own results is called **self-checking**. A test that only produces a waveform for a human to look at does not scale beyond a handful of cases.

### Analogy: The print run
A website can be fixed minutes after a typo is reported. A printed book cannot: once a million copies are printed, a mistake is in every one of them, and the only fix is to print again.

Silicon is the printed book. **Tape-out** sends the design to manufacturing; after that, a logic bug is physically etched into every chip. **Verification** is the proofreading done *before* the print run, and it is checked against the manuscript the author intended (the **specification**), not against what was typed.

*Where the analogy breaks down:* Some hardware can be partly corrected after manufacture (microcode updates, firmware workarounds, disabling a feature, FPGA reprogramming), but these options are limited, often cost performance, and do not exist for most fixed-function logic.

### In more depth
Why so much effort? Because a bug that escapes to silicon costs a **re-spin**: new masks, another fabrication run and months of delay, plus whatever the bug cost in the field. Industry surveys such as the Wilson Research Group functional verification studies consistently report that verification takes roughly half of a chip project's effort and that a minority of ASIC projects achieve working first silicon; logic and functional flaws are the most common cause.

The classic public example is the 1994 **Pentium FDIV bug**: missing entries in a lookup table produced wrong results for rare floating-point divisions. Intel replaced affected processors and took a charge of about **$475 million**. The flaw was a few table entries; the inputs that exposed it were rare, which is exactly why ordinary testing missed it.

Verification is therefore about **finding the cases nobody thought of**, not about confirming the cases the designer had in mind.

### Key terms
- **Functional verification** — Demonstrating that a design behaves as its specification requires, for the situations that can occur in use.
- **Tape-out and re-spin** — Tape-out is the hand-off of the final design to manufacturing. A re-spin is a further manufacturing run needed to fix bugs found afterwards.
- **Self-checking test** — A test that computes the expected result itself (from a reference model) and reports mismatches automatically, so thousands of runs need no human inspection.
- **DUT** — Design under test: the RTL block being verified. Everything around it is the testbench.

### Key takeaways
- Silicon cannot be patched like software; bugs found after tape-out cost re-spins.
- Verification checks the design against the **specification**, using an independent **reference model**.
- Tests must be **self-checking** so thousands of runs need no human inspection.
- Passing tests prove only the scenarios they tried — bugs hide at boundaries and rare combinations.

## How it works inside
```mermaid
flowchart TD
  A[Stimulus] --> B[DUT]
  A --> C[Reference model from the specification]
  B --> D[Checker compares actual with expected]
  C --> D
  D --> E[Pass or fail, no human inspection]
```

### From specification to verdict
1. **Read the specification.** The adder must return `min(a + b, 255)` for 8-bit `a` and `b`. Note the boundary: 255 is the largest result that does not saturate.
2. **Write a reference model from the spec.** Compute the sum in a wider type and clamp it. This code must not be copied from the design, otherwise it would share the design’s bugs.
3. **Drive stimulus and compare.** For every input pair, call the design and the model and count mismatches. Remember the first failing input so the bug can be reproduced.
4. **Report a verdict.** Print a summary and raise a `uvm_error` if anything mismatched. Regression tools count errors, so a failure can never be missed in a log.

### Stimulus space of a two-operand 8-bit design
*In the old app this was an interactive visualization.* A 256 × 256 grid of every possible pair of 8-bit operands. A dashed line marks a bug region the tester does not know about (by default the 255 pairs whose sum is exactly 256). Switch between three directed cases, uniform random and constrained-random stimulus, change the number of samples and the seed, and watch which strategy lands on the bug. The results panel reports whether and when the bug was hit and how much of the space was exercised.

### Under the hood
Simulation is one tool among several:
- **Simulation** (directed and constrained-random, usually in UVM) — scales to whole designs, but only proves the scenarios it exercises.
- **Formal verification** — proves properties for *all* inputs within bounds; excellent for control logic, harder for large datapaths.
- **Emulation and FPGA prototyping** — orders of magnitude faster than simulation, used to run firmware and real workloads before tape-out.
- **Static checks** — lint, clock-domain-crossing and reset analysis.

Because simulation can never try every input of a realistic design, the engineering question becomes *how do we know when we have tested enough?* That is what **coverage** and **verification planning** answer, and why the rest of this subject spends so much time on them.

### Expert detail
Treat verification as risk reduction with measurable evidence. Independence matters: a reference model derived from the RTL inherits its bugs, so models are written from the specification, ideally by someone other than the designer. Bug-escape analysis (which bugs reached later stages, and why the environment missed them) feeds the next plan: missing stimulus, missing checker, or missing coverage item. Mature teams track bug discovery rate over time; a flattening curve together with closed coverage is part of the sign-off argument, never coverage alone.

## Best practices and real examples
### Practical example: a bug that passes its tests
**wv_sat_add.sv**

```systemverilog
// An 8-bit saturating adder with a boundary bug, checked two ways.
// Spec: result = min(a + b, 255).
package wv_pkg;
  import uvm_pkg::*;
  `include "uvm_macros.svh"

  // The "design" (a function here, so the example needs no clock).
  function automatic bit [7:0] wv_sat_add(bit [7:0] a, bit [7:0] b);
    bit [8:0] sum = a + b;
    return (sum > 9'd256) ? 8'hff : sum[7:0];   // BUG: should be sum > 255
  endfunction

  // Reference model, written from the spec, never copied from the design.
  function automatic bit [7:0] wv_model(bit [7:0] a, bit [7:0] b);
    int unsigned s = a + b;
    return (s > 255) ? 8'hff : 8'(s);
  endfunction

  class wv_base_test extends uvm_test;
    `uvm_component_utils(wv_base_test)
    int unsigned checks, mismatches;
    bit [7:0] bad_a, bad_b;

    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction

    function void check(bit [7:0] a, bit [7:0] b);
      checks++;
      if (wv_sat_add(a, b) !== wv_model(a, b)) begin
        if (mismatches == 0) begin bad_a = a; bad_b = b; end
        mismatches++;
      end
    endfunction

    function void report(string kind);
      `uvm_info("WV", $sformatf("%s: %0d checks, %0d mismatches", kind, checks, mismatches), UVM_LOW)
      if (mismatches > 0)
        `uvm_error("WV", $sformatf("first mismatch a=%0d b=%0d: got %02h, expected %02h",
                   bad_a, bad_b, wv_sat_add(bad_a, bad_b), wv_model(bad_a, bad_b)))
    endfunction
  endclass

  // Three hand-picked cases: small, mid-range and clearly saturating.
  class wv_directed_test extends wv_base_test;
    `uvm_component_utils(wv_directed_test)
    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction
    task run_phase(uvm_phase phase);
      check(1, 2);
      check(100, 100);
      check(200, 200);
      report("directed");
    endtask
  endclass

  // 2000 random operand pairs against the same reference model.
  class wv_random_test extends wv_base_test;
    `uvm_component_utils(wv_random_test)
    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction
    task run_phase(uvm_phase phase);
      repeat (2000) check($urandom_range(255), $urandom_range(255));
      report("random");
    endtask
  endclass
endpackage
```

The design compares the 9-bit sum with 256 instead of 255, so `a + b = 256` wraps to 0 instead of saturating. Both tests use the same checker; only the stimulus differs.

**Simulator output: +UVM_TESTNAME=wv_directed_test**

```text
[WV] directed: 3 checks, 0 mismatches
```

Real output from Verilator 5.052 with Accellera UVM 2020.3.1. These lines are checked on every run of `npm run verify:uvm`; file names and line numbers are omitted.

**Simulator output: +UVM_TESTNAME=wv_random_test (excerpt)**

```text
[WV] random: 2000 checks, … got 00, expected ff
```

The same checker with 2000 random operand pairs reports the bug: every failing pair sums to 256 and returns 00 instead of ff. The exact number of mismatches depends on the seed.

### Where verification decides success
- **Processors and GPUs**: arithmetic units are verified against independent models across billions of random operations, plus formal proofs for critical units.
- **Automotive and medical chips**: safety standards such as ISO 26262 require documented verification evidence, not just passing tests.
- **Networking ASICs**: protocol corner cases (back-pressure, errors, reordering) are where most field failures come from.
- **FPGA designs**: even when reprogramming is possible, field updates are slow and risky, so serious teams verify in simulation first.

### Cost implications
> **Bugs get more expensive the later they are found.** In simulation a bug costs an engineer’s afternoon. In the lab, after tape-out, it costs a re-spin and months of schedule. In the field it can cost recalls and reputation. This is why teams invest heavily in verification infrastructure that finds bugs early, and why reusable environments (the purpose of UVM) pay for themselves.

### Debugging: A regression that has never failed

**Symptom.** A block’s regression has passed every night for three months. A bug is then found in the lab: results that should saturate occasionally wrap to small values.

```systemverilog
function automatic bit [7:0] model(bit [7:0] a, bit [7:0] b);
  bit [8:0] sum = a + b;
  return (sum > 9'd256) ? 8'hff : sum[7:0];  // copied from the RTL
endfunction
```

**Investigation.**
1. Re-run the failing lab inputs in simulation: the test still passes.
2. Compare the reference model with the RTL line by line.
3. Notice the model was copied from the design, including the `> 256` comparison.

**Root cause.** The reference model was derived from the RTL instead of the specification, so it reproduced the design bug and every comparison agreed.

**Fix.** Rewrite the model from the specification (`min(a + b, 255)`), add a directed test for the boundary `a + b = 256`, and review why the plan had no boundary item.

### Scenario: Tape-out next week

The block has 40 directed tests, all passing. Nobody has measured which input ranges they exercise. The reference model was written by the designer.

- **What is the most accurate answer?** “We do not yet have evidence: we do not know what the tests exercise, and the model is not independent.” — the risk is unknown, not low.
- **What do you do first with one week left?** Have someone else review the model against the spec, add boundary-biased random stimulus and measure coverage of the spec’s boundaries — independent checking plus new stimulus finds the most bugs per day.

Readiness is argued from evidence: an independent checker, stimulus that reaches the risky regions, and coverage that proves it did.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- Keep “Directed (3 cases)”. Does any case touch the dashed bug line? What would you need to know to pick a case that does?
- Switch to uniform random with 100 samples and try five seeds. How often is the bug found?
- Raise uniform random to 1000 and then 5000 samples. Compare the “P(uniform misses)” value with what you observe.
- Change the bug region to “a = b = 255”. Why does uniform random almost never find it, even with 5000 samples?
- Switch to constrained random. Which bug regions does it find quickly, and why?

## Gotchas
- **Copying the design’s logic into the reference model.** Model and design then agree on the same wrong answer, and the checker stays silent. Fix: Write the model from the specification, preferably by a different engineer, and at a higher level of abstraction.
- **Checking results by eye in a waveform.** It does not scale beyond a handful of cases and cannot run in nightly regressions. Fix: Make every test self-checking and report mismatches with `uvm_error`.
- **“All tests pass, so the design is correct”.** Tests prove only the scenarios they exercised. The example’s directed test passes on a buggy design. Fix: Measure what was exercised (coverage) and keep generating new scenarios (constrained random).
- **Testing only “normal” values.** Bugs cluster at boundaries: 0, maximum values, overflow, full/empty, first/last. Fix: List the boundaries in the specification and make sure stimulus reaches each of them.

## Related
- [Directed versus constrained-random verification](uvm/verification-foundations/directed-vs-random.md) (next)
- [Functional coverage](uvm/verification-foundations/functional-coverage-intro.md)
- [Verification planning](uvm/verification-foundations/verification-planning.md)

## Sources
- [Pentium FDIV bug](https://en.wikipedia.org/wiki/Pentium_FDIV_bug) — Wikipedia
- [Wilson Research Group functional verification study (Verification Horizons blog)](https://blogs.sw.siemens.com/verificationhorizons/) — Siemens EDA
- [Verification Academy — UVM Cookbook](https://verificationacademy.com/cookbook/uvm) — Siemens EDA

## My notes

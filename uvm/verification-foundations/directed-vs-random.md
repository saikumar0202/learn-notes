---
title: Directed versus constrained-random verification
subject: UVM
path: UVM / Verification foundations
prerequisites: [uvm/verification-foundations/why-verification.md]
checked: IEEE 1800-2023; Accellera UVM 2020.3.1 on Verilator 5.052 (examples compiled and run) | 2026-12-03 | https://standards.ieee.org/ieee/1800/7743/ | rand fields, constraints, randomize() with, constraint_mode, seeds, imported from the old Learn app
---
## Quick recall
1. Q: What is the difference between directed and constrained-random tests? | A: Directed tests check one known scenario; constrained random explores many legal scenarios, including ones nobody thought of.
2. Q: What two jobs do constraints do? | A: Legality constraints that are never turned off, and bias constraints (knobs) that tests can change to aim at risky corners.
3. Q: Why is uniform random stimulus not enough? | A: It rarely reaches thin regions such as the specification's boundaries, so stimulus must be biased toward them.
4. Q: How do you reproduce a failing random test? | A: Rerun it with the same seed; and always check the return value of `randomize()`.

## Explanation
**Directed tests** set every input by hand. They are perfect for a specific scenario (reset behaviour, a register access, reproducing a reported bug) but each one tests only one path, and they only cover what the author imagined.

**Random tests** pick inputs with a random number generator. They try combinations nobody planned, but unconstrained values are often *illegal* (an opcode that does not exist) or spread so evenly that rare corners are almost never reached.

**Constrained-random tests** describe *what is legal and what is interesting* with SystemVerilog **constraints**, and let the solver pick values that satisfy them. One transaction class with good constraints can generate millions of different, legal, relevant transactions.

### Analogy: Directed riders and random crowds
To test a new lift, you could write a script: “ride from 0 to 5, then 5 to 2”. That is a **directed test**: easy to follow, easy to repeat, and it checks exactly what the script says.

Or you could let a crowd use it all day. Crowds press buttons in orders nobody planned — someone holds the door while another presses three floors at once. That is **random testing**. But a truly random crowd might also try to ride to floor 99 of a 10-floor building, which is not a meaningful test.

**Constrained random** is a crowd with rules: only real floors, a realistic number of people, and extra rush-hour scenarios because the specification says the lift must handle them.

*Where the analogy breaks down:* Unlike a crowd, a random test is exactly reproducible: the same seed produces the same “crowd” every time, which is what makes failures debuggable.

### In more depth
In SystemVerilog, fields declared `rand` (or `randc`, which cycles through all values before repeating) are assigned by `obj.randomize()`. **Constraints** are declarative: `constraint c { a < b; }` restricts the solution space; it does not run in sequence like code.

Useful tools:
- `dist` weights values or ranges: `mode dist { ANY := 60, CORNER := 15 }`.
- Implications `cond -> expr` apply a rule only when the condition holds.
- **Inline constraints** `obj.randomize() with { a == 128; }` add rules for one call only — a directed test built from the same class.
- `c.constraint_mode(0)` turns a constraint block off; `field.rand_mode(0)` freezes a field.
- `randomize()` returns 0 when the constraints are **unsatisfiable**; always check it.

Every random test runs from a **seed**. Rerunning with the same seed reproduces exactly the same stimulus, so a failing seed from last night’s regression is a precise bug report.

### Key terms
- **Directed test** — A test whose stimulus is written out explicitly, value by value, to exercise one intended scenario.
- **Constrained-random verification (CRV)** — Generating stimulus by randomizing transaction fields subject to constraints that keep it legal and bias it towards interesting cases, measured by coverage.
- **Constraint** — A declarative rule on random variables (`constraint name { … }`) that every solution of `randomize()` must satisfy.
- **Seed** — The initial value of the random number generator. The same seed with the same code and simulator reproduces the same stimulus.

### Key takeaways
- **Directed** tests check one known scenario; **constrained random** explores many legal ones.
- Constraints separate **legality** (never off) from **bias** (knobs tests can change).
- Uniform random rarely reaches thin regions; bias towards the spec’s boundaries.
- Always check `randomize()`; reproduce failures with their **seed**; prove what happened with **coverage**.

## How it works inside
### One class, three tests
1. **Declare random fields.** Mark the transaction fields the solver may choose with `rand`.
2. **Describe interesting cases as modes.** A weighted `mode` knob chooses the kind of item; implications describe each kind. Every combination is satisfiable.
3. **Write a directed case from the same class.** Switch the knob off and pin values with an inline constraint. You get a directed test without a second transaction class.
4. **Always check randomize().** An unsatisfiable set of constraints returns 0 and leaves the fields unchanged. Without the check, the test silently reuses old values.

### Uniform versus constrained random
*In the old app this was an interactive visualization.* The same 256 × 256 operand space as before, now starting with uniform random stimulus. Compare it with constrained random, which biases operands to corner values and to sums near 256 — the same bias as the example’s mode knob. Try each bug region and several seeds, and compare when the bug is first hit and how much of the space is exercised.

### Under the hood
Good constraint design separates **legality** from **bias**. Legality constraints (protocol rules, legal opcodes) are never switched off; bias constraints (corner weighting, error injection rates) are knobs that tests override. A clean way to bias is one weighted *mode* variable plus implications that describe each mode — every combination stays satisfiable and the intended distribution stays predictable when a test adds its own inline constraints. (IEEE 1800 lets the solver ignore `dist` weights that conflict with other constraints; some solvers, Verilator 5.052 among them, fail instead.)

Uniform random is weak at thin regions: the probability that `n` uniform samples all miss a region of `k` points out of `N` is `(1 − k/N)^n`. For a single corner point in a 16-bit space, 10,000 samples still miss it about 86 % of the time. Bias is how you buy back that probability.

### Expert detail
Constrained random is only half of the methodology: without **coverage** you cannot tell which scenarios the solver actually produced. The industrial loop is *random stimulus → coverage → analyse holes → adjust constraints or add directed/targeted sequences*. Over-constraining is the silent failure mode: a constraint that is too tight (e.g. a forgotten `inside` range) removes legal scenarios, and nothing fails — coverage is the only alarm. Distribution solvers also differ between simulators (and `dist` interacts with other constraints in solver-specific ways), so never assert exact counts across tools; assert coverage goals instead.

## Best practices and real examples
### Practical example: counting interesting cases
**dr_item.sv**

```systemverilog
// One transaction class used three ways: directed, uniform random, constrained random.
package dr_pkg;
  import uvm_pkg::*;
  `include "uvm_macros.svh"

  typedef enum { DR_ANY, DR_CORNER, DR_NEAR_LIMIT } dr_mode_e;

  class dr_item extends uvm_sequence_item;
    `uvm_object_utils(dr_item)
    rand bit [7:0] a, b;
    rand dr_mode_e mode;

    // One weighted knob picks the kind of stimulus ...
    constraint c_mode { mode dist { DR_ANY := 60, DR_CORNER := 15, DR_NEAR_LIMIT := 25 }; }
    // ... and each kind is described by an implication that can always be met.
    constraint c_corner { mode == DR_CORNER -> a inside {0, 255} && b inside {0, 255}; }
    constraint c_near_limit { mode == DR_NEAR_LIMIT -> (int'(a) + int'(b)) inside {[255:257]}; }

    function new(string name = "dr_item");
      super.new(name);
    endfunction
  endclass

  class dr_test extends uvm_test;
    `uvm_component_utils(dr_test)
    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction

    // Randomize n items and count how often two interesting cases occur.
    function void measure(string label, dr_item it, int n);
      int unsigned sum256, both_max;
      repeat (n) begin
        if (!it.randomize()) `uvm_error("DR", "randomize() failed")
        if (int'(it.a) + int'(it.b) == 256) sum256++;
        if (it.a == 255 && it.b == 255) both_max++;
      end
      `uvm_info("DR", $sformatf("%-11s %0d items: a+b==256 %0d times, a==b==255 %0d times",
                label, n, sum256, both_max), UVM_LOW)
    endfunction

    task run_phase(uvm_phase phase);
      dr_item it = dr_item::type_id::create("it");

      // Directed: switch the knob off and pin every field with an inline constraint.
      it.c_mode.constraint_mode(0);
      if (!it.randomize() with { mode == DR_ANY; a == 128; b == 128; })
        `uvm_error("DR", "directed randomize() failed")
      `uvm_info("DR", $sformatf("directed    a=%0d b=%0d", it.a, it.b), UVM_LOW)

      // Uniform random: the knob stays off and fixed at DR_ANY.
      it.mode = DR_ANY;
      it.mode.rand_mode(0);
      measure("uniform", it, 2000);

      // Constrained random: the same class with its bias switched back on.
      it.mode.rand_mode(1);
      it.c_mode.constraint_mode(1);
      measure("constrained", it, 2000);
    endtask
  endclass
endpackage
```

Each strategy generates 2000 items and counts two interesting cases: a sum of exactly 256 (the saturation boundary from the previous lesson) and both operands at their maximum. Seed 7 was used.

**Simulator output: +UVM_TESTNAME=dr_test (excerpt)**

```text
[DR] directed    a=128 b=128
[DR] uniform     2000 items: a+b==256 5 times, a==b==255 0 times
[DR] constrained 2000 items: a+b==256 124 times, a==b==255 93 times
```

Real output from Verilator 5.052 with Accellera UVM 2020.3.1. These lines are checked on every run of `npm run verify:uvm`; file names and line numbers are omitted.

### When to use which
| | Directed | Constrained random |
|---|---|---|
| **Best for** | Reset and power-up sequences, register access checks, reproducing a known bug, bring-up of a new environment | Datapaths, protocols, arbitration, anything with a large combination space |
| **Cost per scenario** | One test per scenario | Thousands of scenarios per test via seeds |
| **Finds unknown bugs** | Rarely | Often, when guided by coverage |
| **Debugging** | Straightforward | Reproducible by seed; needs good logging |

### Performance implications
> **Solver cost.** Each randomize() call runs a constraint solver. Simple, satisfiable constraints solve quickly; large arrays with complex relationships and conflicting `dist` weights can dominate simulation time. Keep constraints simple, avoid randomizing fields that never change, and prefer mode knobs to many interacting weights.

### Debugging: Every item has the same values

**Symptom.** A new test sends 500 items, and the log shows every one has `a=17 b=200`. No errors are reported.

```systemverilog
repeat (500) begin
  void'(it.randomize() with { a < 10; a > 20; });
  send(it);
end
```

**Investigation.**
1. The values never change, so randomize() is not assigning anything.
2. The return value is discarded with `void'(...)`, hiding any failure.
3. The inline constraints `a < 10` and `a > 20` cannot both hold.

**Root cause.** The constraints are unsatisfiable, so every randomize() call fails and leaves the fields at their previous values; discarding the return value hid the failure.

**Fix.** Fix the constraint (the author meant `a < 10 || a > 20`), and replace `void'(...)` with an `if (!...)` check that raises `uvm_error`.

### Scenario: Random tests that never find anything

Packet length is `rand bit [10:0] len` with `constraint c { len inside {[64:1500]}; }`. Maximum length is 1500.

- **Why was the maximum length so rarely tested?** Uniform distribution: 1500 is one value out of 1437, so it appears about 0.07 % of the time — and a single seed sends relatively few packets.
- **What is the best change?** Add a length mode knob weighting MIN, MAX and typical lengths, and cover length bins including both limits — bias plus coverage proves the limits are exercised.

Bias the stimulus towards the boundaries named in the spec, and prove with coverage that they were reached.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- In the output, uniform random hit a+b = 256 only 5 times in 2000 items. Using 255 / 65,536, how many hits would you expect on average?
- Why did uniform random never produce a = b = 255, while constrained random produced it 93 times?
- In the visualization, choose the “a = b = 255” bug and uniform random with 5000 samples. Try several seeds — how often is it found?
- Switch to constrained random. How many samples does it typically need?
- What does constrained random do worse? Compare “ranges exercised” for both strategies at 100 samples.

## Gotchas
- **Ignoring the return value of randomize().** When constraints conflict, randomize() returns 0 and the fields keep their previous values; the test runs on stale data without complaint. Fix: Always write `if (!obj.randomize()) `uvm_error(...)` (or `uvm_fatal`).
- **Over-constraining.** A constraint that is tighter than the spec removes legal scenarios, and nothing fails to warn you. Fix: Keep legality constraints equal to the spec; review constraints against coverage results.
- **Mixing legality and bias in one block.** Tests that turn the block off to remove the bias also lose the legality rules and send illegal stimulus. Fix: Separate legality (`c_legal`, never disabled) from bias knobs (`c_mode`, freely overridden).
- **Treating random failures as unrepeatable.** Every random run has a seed; the same seed reproduces it exactly. Fix: Log the seed of every run and rerun failures with it before debugging.

## Related
- [Why hardware verification is necessary](uvm/verification-foundations/why-verification.md) (prerequisite)
- [Functional coverage](uvm/verification-foundations/functional-coverage-intro.md) (next)
- Transactions and sequence items (not written yet, uvm/testbench-components/transactions.md)
- Randomization failures (not written yet, uvm/debugging-regression-and-sign-off/randomization-failures.md)

## Sources
- [IEEE 1800-2023 — SystemVerilog Language Reference Manual](https://standards.ieee.org/ieee/1800/7743/) — IEEE
- [Verification Academy — UVM Cookbook](https://verificationacademy.com/cookbook/uvm) — Siemens EDA

## My notes

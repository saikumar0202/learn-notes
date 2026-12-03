---
title: Functional coverage
subject: UVM
path: UVM / Verification foundations
prerequisites: [uvm/verification-foundations/directed-vs-random.md]
checked: IEEE 1800-2023; Accellera UVM 2020.3.1 on Verilator 5.052 (examples compiled and run) | 2026-12-03 | https://standards.ieee.org/ieee/1800/7743/ | covergroups, coverpoints, bins, crosses, coverage computation, hole analysis, imported from the old Learn app
---
## Quick recall
1. Q: What is the difference between "the test passed" and "the scenario was covered"? | A: Passing says the design was right for what happened; coverage says what actually happened.
2. Q: What does a covergroup contain? | A: Coverpoints with bins taken from the verification plan, and crosses for combinations of them.
3. Q: How is coverage computed? | A: Covered bins divided by total bins; a covergroup averages its coverpoints and crosses.
4. Q: How do you treat a coverage hole? | A: Decide whether it is unreachable (fix constraints), unlikely (bias or a directed test) or irrelevant (a documented exclusion).

## Explanation
A random test that passes tells you the design behaved correctly **for whatever happened**. It does not tell you *what* happened. **Functional coverage** records that.

In SystemVerilog:
- A **covergroup** groups related measurements and is sampled with `cg.sample()` (for example once per transaction).
- A **coverpoint** watches one value, such as `op` or `a`.
- **Bins** split the values into scenarios: `bins zero = {0}; bins low = {[1:127]};` A bin is **covered** when it has been hit (at least `option.at_least` times, default 1).
- A **cross** combines coverpoints: `cross cp_op, cp_a` has one bin per combination — 4 × 4 = 16 here.

Coverage of a coverpoint is *covered bins / total bins*. A **hole** is a bin that was never hit.

### Analogy: Collecting every sticker
A sticker album has a numbered slot for every sticker in the set. Opening random packs fills slots quickly at first, then slowly: the last few stickers take ages, and some rare ones may never appear without trading.

A **covergroup** is the album. Each **bin** is a slot for a scenario from the verification plan. Random tests are the packs. **Coverage** is the fraction of slots filled, and the empty slots — **holes** — tell you exactly which stickers to trade for: which directed or targeted tests to write.

*Where the analogy breaks down:* An album only counts stickers; it does not check that they are genuine. Coverage counts scenarios that happened, not whether the design behaved correctly in them — that is the checker’s job.

### In more depth
Functional coverage is **written from the verification plan**, not from the code. Each plan item (“every operation with a zero operand”) becomes a bin or cross bin, so closing coverage means demonstrating the plan.

Covergroup coverage is the weighted average of its coverpoints and crosses (equal weights by default). In the visualization, one item `ADD a=0`, one `ADD a=10` and one `SUB a=10` give: cp_op 2/4 = 50 %, cp_a 2/4 = 50 %, cross 3/16 = 18.75 %, group (50 + 50 + 18.75)/3 ≈ 39.6 %.

More tools:
- `ignore_bins` remove values that do not matter; `illegal_bins` flag values that must never happen (a run-time error when hit).
- Automatic bins: `coverpoint op;` on an enum creates one bin per enum value; on a wide integer it creates up to `auto_bin_max` (64) range bins, which is rarely what you want.
- Sample through a **subscriber** connected to a monitor’s analysis port, so coverage reflects what the DUT really saw.

### Key terms
- **Functional coverage** — User-defined measurement of which scenarios from the verification plan occurred during simulation.
- **Bin** — A counter for a set of values (or value transitions) of a coverpoint, or for a combination of bins in a cross. It is covered once its count reaches `option.at_least`.
- **Cross coverage** — Coverage of combinations of two or more coverpoints; the number of cross bins is the product of the coverpoints’ bin counts unless excluded.
- **Coverage hole** — A bin that has not reached its goal: a planned scenario that has not been demonstrated.

### Key takeaways
- Passing says the design was right **for what happened**; coverage says **what happened**.
- Covergroups contain coverpoints with **bins** from the plan, and **crosses** for combinations.
- Coverage = covered bins / total bins; the group averages its coverpoints and crosses.
- Analyse every **hole**: unreachable (fix constraints), unlikely (bias or direct), or irrelevant (documented exclusion).

## How it works inside
### Building the ALU covergroup
1. **Read the plan.** The plan says: every operation; operands at zero, maximum and in between; and every operation with every operand class.
2. **One coverpoint per measured value.** An enum coverpoint gets one bin per value automatically. For `a`, name the bins after the plan’s operand classes.
3. **Cross what interacts.** The plan asks for combinations, so cross the two coverpoints: 16 bins.
4. **Sample once per observed transaction.** Construct the covergroup in `new()` and call `sample()` for every transaction the monitor reports.

### An ALU covergroup
*In the old app this was an interactive visualization.* Add random ALU transactions one, ten or a hundred at a time and watch the coverage of cp_op (4 operations), cp_a (zero, low, high, max) and their 16-bin cross. The matrix shows hit counts per combination with holes highlighted. Switch to a stimulus with a constraint bug or with corner bias, raise option.at_least, and close the remaining holes with directed items.

### Under the hood
Coverage closure has a characteristic shape: fast at first, then a long tail of hard bins (the example needed 500 random items to leave only 4 holes, and those 4 were 1-in-256 values). Do not try to close the tail with more seeds. Analyse each hole: is the stimulus unable to reach it (over-constrained), merely unlikely (needs bias), or not meaningful (should be an ignore bin)? The visualization’s “constraint bug” stimulus shows the most dangerous case: XOR is excluded by a mistake, nothing fails, and only the coverage report reveals it.

Crosses grow multiplicatively. Cross only what the plan says interacts, use `binsof`/`intersect` to exclude meaningless combinations, and prefer several small crosses over one huge one.

### Expert detail
Coverage measures the stimulus side of the argument; it says nothing about checking. A bin can be hit while the scoreboard is disconnected. Mature flows therefore pair coverage with checker evidence (assertion and scoreboard activity counts) and review coverage models like code: each bin must trace to a requirement, and every requirement must have a bin or a documented reason. Coverage also must be **sampled at the right moment** — sampling a covergroup in the driver records what was *intended*, not what the DUT accepted; sample from monitors, and for responses, after the response is observed.

## Best practices and real examples
### Practical example: coverage after 20, 500 and 508 items
**fc_alu_cov.sv**

```systemverilog
// Functional coverage for ALU transactions: which operations, which operand
// ranges, and which combinations of the two were exercised?
package fc_pkg;
  import uvm_pkg::*;
  `include "uvm_macros.svh"

  typedef enum bit [1:0] { FC_ADD, FC_SUB, FC_AND, FC_XOR } fc_op_e;

  class fc_item extends uvm_sequence_item;
    `uvm_object_utils(fc_item)
    rand fc_op_e   op;
    rand bit [7:0] a;
    // State the intended operation mix explicitly (here: equal weights).
    constraint c_op_mix { op dist { FC_ADD := 1, FC_SUB := 1, FC_AND := 1, FC_XOR := 1 }; }
    function new(string name = "fc_item");
      super.new(name);
    endfunction
  endclass

  class fc_coverage extends uvm_component;
    `uvm_component_utils(fc_coverage)
    fc_item tr;

    // One covergroup per question, so each can report its own percentage.
    covergroup cg_op;
      coverpoint tr.op;                              // one bin per enum value
    endgroup

    covergroup cg_a;
      coverpoint tr.a {
        bins zero = {0};
        bins low  = {[1:127]};
        bins high = {[128:254]};
        bins max  = {255};
      }
    endgroup

    // The cross of op and a-range, written the standard way ...
    covergroup cg_cross;
      cp_op: coverpoint tr.op;
      cp_a: coverpoint tr.a {
        bins zero = {0};
        bins low  = {[1:127]};
        bins high = {[128:254]};
        bins max  = {255};
      }
      op_x_a: cross cp_op, cp_a;                     // 4 x 4 = 16 combinations
    endgroup

    // ... and a hit table listing its holes, as a coverage report would.
    bit seen[4][4];
    static function int unsigned a_range(bit [7:0] a);
      return a == 0 ? 0 : a < 128 ? 1 : a < 255 ? 2 : 3;
    endfunction

    function new(string name, uvm_component parent);
      super.new(name, parent);
      cg_op = new();
      cg_a = new();
      cg_cross = new();
    endfunction

    function void sample(fc_item t);
      tr = t;
      cg_op.sample();
      cg_a.sample();
      cg_cross.sample();
      seen[t.op][a_range(t.a)] = 1;
    endfunction

    function void report(string label);
      string holes = "";
      int unsigned n_holes;
      string range_name[4] = '{"zero", "low", "high", "max"};
      foreach (seen[op, r])
        if (!seen[op][r]) begin
          fc_op_e e = fc_op_e'(op);
          n_holes++;
          holes = {holes, " ", e.name(), "/", range_name[r]};
        end
      `uvm_info("COV", $sformatf("%-11s op %5.1f%%  a %5.1f%%  cross holes %0d/16:%s", label,
                cg_op.get_inst_coverage(), cg_a.get_inst_coverage(), n_holes, holes), UVM_LOW)
    endfunction
  endclass

  class fc_test extends uvm_test;
    `uvm_component_utils(fc_test)
    fc_coverage cov;
    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction
    function void build_phase(uvm_phase phase);
      cov = fc_coverage::type_id::create("cov", this);
    endfunction

    task run_phase(uvm_phase phase);
      fc_item it = fc_item::type_id::create("it");
      repeat (20) begin
        if (!it.randomize()) `uvm_error("COV", "randomize failed")
        cov.sample(it);
      end
      cov.report("20 random");
      repeat (480) begin
        if (!it.randomize()) `uvm_error("COV", "randomize failed")
        cov.sample(it);
      end
      cov.report("500 random");
      // Directed items close the holes random stimulus is unlikely to reach.
      it.c_op_mix.constraint_mode(0);
      for (int op = 0; op < 4; op++) begin
        if (!it.randomize() with { op == fc_op_e'(local::op); a == 0; }) `uvm_error("COV", "failed")
        cov.sample(it);
        if (!it.randomize() with { op == fc_op_e'(local::op); a == 255; }) `uvm_error("COV", "failed")
        cov.sample(it);
      end
      cov.report("+8 directed");
    endtask
  endclass
endpackage
```

After 20 random items the zero and max operand bins are mostly empty. After 500, only four combinations remain — all with a 1-value bin. Eight directed items (each operation with a = 0 and a = 255) close the cross. The hit table lists holes the way a simulator’s coverage report does.

**Simulator output: +UVM_TESTNAME=fc_test (excerpt)**

```text
[COV] 20 random   op 100.0%  a  75.0%  cross holes 7/16: FC_ADD/zero FC_ADD/max FC_SUB/zero FC_SUB/max FC_AND/zero FC_AND/max FC_XOR/max
[COV] 500 random  op 100.0%  a 100.0%  cross holes 4/16: FC_ADD/zero FC_SUB/zero FC_AND/zero FC_XOR/max
[COV] +8 directed op 100.0%  a 100.0%  cross holes 0/16:
```

Real output from Verilator 5.052 with Accellera UVM 2020.3.1. These lines are checked on every run of `npm run verify:uvm`; file names and line numbers are omitted.

### Coverage in practice
- **Sign-off reviews**: coverage reports, linked to plan items, are a standard part of the evidence for tape-out.
- **Regression ranking**: tools rank seeds by unique coverage contributed, so nightly regressions keep the most useful ones.
- **Protocol checklists**: every burst type, response code and back-pressure pattern of a bus becomes a bin.
- **Hole analysis meetings**: teams review remaining holes and decide whether to add stimulus, add an exclusion or update the plan.

### Performance implications
> **Coverage is not free.** Every sample updates every coverpoint and cross. Large crosses sampled every cycle can slow simulation noticeably. Sample once per transaction rather than per clock, keep crosses small, and disable coverage collection in throughput-only runs if your flow allows.

### Debugging: A coverpoint that never closes

**Symptom.** 200 seeds have run. cp_op coverage is exactly 75 % on every seed; the XOR bin has zero hits. All tests pass.

```systemverilog
class alu_item extends uvm_sequence_item;
  rand alu_op_e op;
  constraint c_legal { op inside {ADD, SUB, AND}; }  // written before XOR existed
endclass
```

**Investigation.**
1. A bin with zero hits after 200 seeds is unreachable, not unlucky.
2. Search the constraints for anything that restricts `op`.
3. Find `c_legal`, written before XOR was added to the specification.

**Root cause.** An outdated constraint excludes XOR, so no test ever generates it; nothing fails because the checker is never asked about XOR.

**Fix.** Update the legality constraint to the current spec (`op inside {ADD, SUB, AND, XOR}` or remove it), rerun, and confirm the XOR bin and its cross bins fill.

### Scenario: The last 4 %

The remaining holes are: two cross bins for “maximum length × error response”, and one bin for a debug mode that the product will not use.

- **What do you do with the debug-mode bin?** Agree an exclusion with the architect, document the reason, and convert it to an ignore bin — exclusions are legitimate when they are reviewed and recorded.
- **And the “maximum length × error response” holes?** Write a targeted sequence (or inline constraints) that forces maximum length with an injected error, and check the results — the combination is real and risky; aim at it directly.

Every hole gets a decision: reach it with targeted stimulus, or exclude it with a documented reason.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- Add 100 uniform items. Which cross bins are still holes? Are they the same kind as in the example output?
- Keep adding 100 at a time. How many items does it take to close the cross without directed help?
- Reset and choose the constraint-bug stimulus. Add 1000 items. What is the highest coverage you can reach, and which bins never fill?
- Set option.at_least to 10 with uniform stimulus. Which bins become the bottleneck?
- Use “Close holes with directed items”. How many items did it add, compared with the random items you needed?

## Gotchas
- **Automatic bins on wide values.** `coverpoint addr;` on a 32-bit address creates 64 arbitrary range bins that match nothing in the plan. Fix: Define bins from the plan: boundaries, regions, alignment classes.
- **Sampling in the driver.** Coverage then records what the testbench intended to send, even if the DUT never accepted it. Fix: Sample from a subscriber of the monitor’s analysis port.
- **Crossing everything with everything.** Bin counts multiply; most combinations are meaningless and the cross can never close. Fix: Cross only what the plan says interacts; exclude the rest with ignore_bins.
- **Reading 100 % coverage as “no bugs”.** Coverage proves scenarios happened, not that results were checked. Fix: Pair coverage with scoreboard and assertion evidence.

## Related
- [Directed versus constrained-random verification](uvm/verification-foundations/directed-vs-random.md) (prerequisite)
- [Code coverage](uvm/verification-foundations/code-coverage.md) (next)
- [Verification planning](uvm/verification-foundations/verification-planning.md)
- Functional coverage integration (not written yet, uvm/advanced-uvm/coverage-integration.md)
- Coverage closure (not written yet, uvm/advanced-uvm/coverage-closure.md)

## Sources
- [IEEE 1800-2023 — SystemVerilog Language Reference Manual](https://standards.ieee.org/ieee/1800/7743/) — IEEE
- [Verification Academy — UVM Cookbook](https://verificationacademy.com/cookbook/uvm) — Siemens EDA

## My notes

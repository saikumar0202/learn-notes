---
title: Flip-flops, reset and timing
subject: Verilog
path: Verilog / Sequential logic
prerequisites: [verilog/digital-foundations/logic-gates-boolean.md]
checked: IEEE 1800-2017 | 2026-12-03 | https://standards.ieee.org/ieee/1800/6700/ | edge-triggered sampling, synchronous vs asynchronous reset, setup and hold, metastability, X initial state, imported from the old Learn app
---
## Quick recall
1. Q: When does a positive-edge D flip-flop change Q? | A: Only at the rising clock edge, when it samples D; between edges Q holds its value.
2. Q: How do synchronous and asynchronous reset differ? | A: Synchronous reset takes effect at a clock edge; asynchronous reset acts immediately, without waiting for the clock.
3. Q: What happens on a setup or hold violation? | A: The flip-flop can go metastable; asynchronous inputs are handled with synchronizers.
4. Q: Why is Q X in simulation before reset? | A: Four-state simulation starts uninitialised state as X, so anything that must start known has to be reset.

## Explanation
A **D flip-flop** has a data input **D**, a clock **clk** and an output **Q**. On each **rising edge** of the clock (0 → 1), Q takes the value D had *just before* the edge. Between edges Q holds its value.

In Verilog:
`always @(posedge clk) q <= d;`

A **reset** forces Q to a known value. With a **synchronous** reset, the flop checks `rst` only at the clock edge. With an **asynchronous** reset, `rst` clears Q immediately — the always block is also triggered by `posedge rst`.

Before any reset or edge, simulation shows Q as **X** (unknown), because a real flop powers up in an unpredictable state.

### Analogy: A camera that only takes photos on the beat
A flip-flop is like a camera that takes **one photo on every drumbeat** (the rising clock edge) and shows that photo until the next beat. Whatever happens between beats is ignored.

If a dancer moves **exactly** as the shutter clicks, the photo is blurry — that is a **setup/hold violation**, and the flip-flop can become **metastable** (neither clearly 0 nor 1 for a while).

A **synchronous reset** is a rule: “if the reset sign is up on the beat, take a photo of an empty stage.” An **asynchronous reset** is a hand over the lens: the moment it is pressed, the picture goes blank, beat or no beat.

*Where the analogy breaks down:* Unlike a camera, a flip-flop has a measurable delay (clock-to-Q) before the new value appears, and real metastability resolves randomly to 0 or 1 after an unbounded (though usually very short) time.

### In more depth
For correct operation D must be stable for the **setup time** before the edge and the **hold time** after it. Violations can cause **metastability**: the flop’s output hovers between levels and resolves unpredictably. Within one clock domain, static timing analysis guarantees setup/hold; signals from *other* clock domains need synchronizers.

Reset styles:
- **Synchronous**: `always @(posedge clk) if (rst) q <= 0; else q <= d;` — reset is just another data input; it needs a clock running.
- **Asynchronous**: `always @(posedge clk or posedge rst)` — reset works without a clock but its *de-assertion* must meet recovery/removal timing, usually guaranteed by an async-assert, sync-deassert reset synchronizer.

In SystemVerilog prefer `always_ff @(posedge clk)`, which lets tools check that the block infers flip-flops.

### Key terms
- **D flip-flop** — An edge-triggered storage element: at each active clock edge, Q takes the value of D; otherwise Q holds.
- **Setup and hold time** — The minimum time D must be stable before (setup) and after (hold) the active clock edge for the flip-flop to capture it reliably.
- **Metastability** — A state where a flip-flop’s output is between valid logic levels for an unpredictable time after a setup/hold violation, eventually resolving to 0 or 1.

### Key takeaways
- A D flip-flop samples D at the **active clock edge** and holds Q between edges.
- **Synchronous** reset acts at an edge; **asynchronous** reset acts immediately.
- **Setup/hold** violations cause **metastability**; synchronizers handle asynchronous inputs.
- Uninitialised state is **X** in simulation — reset what must start known.

## How it works inside
### With the default stimulus and synchronous reset
1. **Step 0: unknown.** No edge has happened yet, so q = x.
2. **Step 1: first rising edge.** rst was 1 before the edge → q becomes 0.
3. **Step 3: rising edge.** rst was 0 and d was 1 → q becomes 1.
4. **Steps 4–6.** d changes while the clock is low, but q only follows at the next rising edge.
5. **Step 11: reset again.** rst was 1 at step 10 → at the step-11 edge q is cleared. With **asynchronous** reset q would already clear at step 10.

### D flip-flop timing explorer
*In the old app this was an interactive visualization.* Toggle D and rst at any time step, choose synchronous or asynchronous reset, then step through time. Rising edges are marked under the clock; the narration states exactly what the flop did in each step. A values table is available for every signal.

> **What this model assumes.** Inputs change only while the clock is low, and the flop samples D as it was just before the rising edge — i.e. setup and hold are always met. Real timing violations and metastability cannot be shown in a zero-delay model; they are explained in the text instead.

### Under the hood
Zero-delay RTL simulation hides timing entirely: if the testbench changes D *in the same time step* as the clock edge, whether the flop sees the old or new value depends on event ordering — a race. Testbenches avoid this by driving inputs on the opposite edge, after a small delay, or through SystemVerilog clocking blocks, which sample and drive with defined skews.

X-semantics are subtle: `if (x)` takes the else branch in Verilog (X-optimism), so a design can look correct in simulation while hardware is undefined. Some teams run X-pessimistic simulation or formal X-propagation checks for reset sequences.

### Expert detail
MTBF for a two-flop synchronizer scales as e^(t_r/τ) / (T_w · f_clk · f_data), where t_r is the resolution time available (roughly one clock period minus setup), τ and T_w are process-dependent constants. That is why synchronizer flops are placed close together and marked (e.g. ASYNC_REG on AMD FPGAs) so the tools minimise routing delay between them.

Reset design is a system-level decision: FPGA flops often have defined configuration values, so some FPGA teams avoid global resets on datapath registers to save routing; ASIC designs typically require resets for control state and DFT. Asynchronous reset trees need glitch-free sources and careful de-assertion synchronisation per clock domain.

## Best practices and real examples
### Practical example: an enabled register with reset
**reg_en.sv**

```systemverilog
module reg_en #(parameter int W = 8) (
  input  logic         clk,
  input  logic         rst_n,   // active-low asynchronous reset
  input  logic         en,
  input  logic [W-1:0] d,
  output logic [W-1:0] q
);
  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n)  q <= '0;
    else if (en) q <= d;      // hold when en is 0: no latch, it is a flop with enable
  end
endmodule
```

Active-low resets (`rst_n`) are common in ASIC flows. `always_ff` documents intent; `'0` fills all bits with 0.

### Flip-flops everywhere
- **Pipeline registers** separating CPU stages.
- **State registers** of finite state machines.
- **Synchronizers** for signals crossing clock domains.
- **Configuration registers** written over a bus.

### Design implications
> **Clock period budget.** T_clk ≥ t_clk→Q + t_logic(max) + t_setup (ignoring skew). Every gate between two flops spends part of this budget; pipelining adds flops to shorten t_logic.

### Debugging: The counter stays X

**Symptom.** In simulation, a counter’s output is X forever, even though reset was asserted at the beginning.

```verilog
always @(posedge clk) begin
  if (rst_n == 1'b0) count <= 0;
  count <= count + 1;
end
```

**Investigation.**
1. Check the waveform at the first clock edge while rst_n is low.
2. Note the second assignment executes unconditionally.
3. Remember: the last nonblocking assignment to the same variable in a block wins.

**Root cause.** Both assignments execute during reset; the later `count <= count + 1` overrides the reset value. X + 1 = X, so the counter never leaves X.

**Fix.** Use if/else: `if (!rst_n) count <= 0; else count <= count + 1;`

### Scenario: Reset without a clock

The current design uses a synchronous reset driven by the e-stop button. Safety review rejects it.

- **Why does the review reject the synchronous reset?** Without a running clock, a synchronous reset never takes effect — 
- **What is the professional fix?** Asynchronous assertion of reset, with synchronous de-assertion via a reset synchronizer — immediate safe state, and a clean release that meets recovery/removal timing.

Use asynchronous assertion for immediate safety and a synchronizer for de-assertion so every flop leaves reset on a clean clock edge.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- Switch between synchronous and asynchronous reset and find the step where q differs.
- Toggle d high only at an even (clock-low) step between two edges. Does q ever see it?
- Set rst = 0 everywhere. How long does q stay x?
- Make rst a one-step pulse while the clock is high. Which reset style catches it?

## Gotchas
- **Forgetting rst in the sensitivity list for an async reset.** `always @(posedge clk) if (rst) …` is a *synchronous* reset even if you intended async. Fix: Write `always @(posedge clk or posedge rst)` (or `negedge rst_n`).
- **Relying on initial values.** An `initial q = 0;` is honoured by many FPGA tools but not in ASIC silicon. Fix: Use an explicit reset for state that must start known.
- **Driving testbench inputs exactly at the clock edge.** Zero-delay races make capture order-dependent. Fix: Drive on the opposite edge or use clocking blocks.

## Related
- [Logic gates, Boolean algebra and adders](verilog/digital-foundations/logic-gates-boolean.md) (prerequisite)
- Latches (not written yet, verilog/sequential-logic/latches.md)
- [Blocking vs nonblocking assignments and event scheduling](verilog/verilog-language-and-simulation/blocking-vs-nonblocking.md) (next)
- Synchronizers and metastability (not written yet, verilog/clock-domains-reset-and-timing/synchronizers.md)

## Sources
- [IEEE 1800-2017 — SystemVerilog (always_ff, four-state logic)](https://standards.ieee.org/ieee/1800/6700/) — IEEE
- [Synchronous Resets? Asynchronous Resets? I am so confused! (SNUG 2002)](http://www.sunburst-design.com/papers/CummingsSNUG2002SJ_Resets.pdf) — Sunburst Design (C. Cummings, D. Mills)
- [Vivado Design Suite User Guide: Synthesis (UG901) — coding flip-flops](https://docs.amd.com/r/en-US/ug901-vivado-synthesis) — AMD

## My notes

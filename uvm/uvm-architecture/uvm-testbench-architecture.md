---
title: Testbench architecture and transaction flow
subject: UVM
path: UVM / UVM architecture
prerequisites: []
checked: IEEE 1800.2-2020 (UVM 1.2 naming) | 2026-12-03 | https://standards.ieee.org/ieee/1800.2/7567/ | component roles, transaction flow, passive monitors, spec-based reference models, imported from the old Learn app
---
## Quick recall
1. Q: What is the stimulus path in a UVM testbench? | A: Sequence → sequencer → driver → DUT.
2. Q: What is the checking path? | A: DUT → monitor → scoreboard, which compares against a reference model.
3. Q: Why must the reference model follow the specification? | A: If it copies or is adjusted to the RTL, it repeats the DUT's bugs instead of finding them.
4. Q: How can a mismatch pattern point to the faulty component? | A: Errors spread across all operations point to something shared, such as timing or a monitor sampling at the wrong moment; errors on one operation point at that operation's logic.

## Explanation
A UVM testbench separates **what** to test from **how** signals wiggle:
- A **sequence item** is one transaction (e.g. op = SUB, a = 7, b = 3).
- A **sequence** creates and randomises items.
- The **sequencer** hands items to the **driver**, which converts each one into signal activity on the DUT through a **virtual interface**.
- A **monitor** watches the same interface and turns signal activity back into transactions — including the DUT’s results — and broadcasts them through an **analysis port**.
- A **scoreboard** compares what the DUT did with what a **reference model** predicts.

Driver, sequencer and monitor for one interface are grouped into an **agent**; agents and scoreboards live in an **environment**; the **test** configures the environment and starts sequences.

### Analogy: A kitchen under inspection
A **customer** (the *sequence*) writes orders. The **head waiter** (*sequencer*) decides which order goes next. A **runner** (*driver*) carries each order into the kitchen — the **chef** (*DUT*), who only understands what is put on the counter.

A silent **inspector** (*monitor*) stands at the pass and writes down every plate that leaves, without touching anything. A **food critic** (*scoreboard*) compares each plate with the **recipe book** (*reference model*). If they differ, either the chef made a mistake — or the inspector wrote it down wrong.

*Where the analogy breaks down:* In UVM everything is software running in one simulator; “parallel” components are concurrent processes. And the recipe book must be written from the specification — not by watching the chef.

### In more depth
Two class families matter. **Objects** (`uvm_object`: sequence items, sequences, configuration objects) are created and destroyed freely and have no position in the hierarchy. **Components** (`uvm_component`: tests, environments, agents, drivers, monitors, scoreboards) exist for the whole simulation, form the hierarchy (`uvm_test_top.env.agt.drv`) and take part in **phases**.

Connections use TLM: the driver’s `seq_item_port` connects to the sequencer’s `seq_item_export` (a *pull* interface: `get_next_item()` / `item_done()`), and the monitor’s `uvm_analysis_port` broadcasts with `write()` to any number of subscribers (scoreboard, coverage collector) implemented with `uvm_analysis_imp`. Analysis `write()` is a function — subscribers must not block.

All components are created through the **factory** (`type_id::create`) so tests can substitute derived classes without editing the environment, and configuration such as the virtual interface handle travels through `uvm_config_db`.

### Key terms
- **Agent** — A component encapsulating the sequencer, driver and monitor for one interface. An active agent drives stimulus; a passive agent only monitors.
- **Virtual interface** — A class-side handle to a SystemVerilog interface instance, allowing class-based components to access DUT signals.
- **Analysis port** — A TLM port whose write() method broadcasts a transaction to all connected analysis exports/imps without consuming simulation time.

### Key takeaways
- Stimulus: **sequence → sequencer → driver → DUT**. Checking: **DUT → monitor → scoreboard ← reference model**.
- Components form the hierarchy and have phases; items and sequences are **objects**.
- Monitors are **passive** and must sample on the protocol’s timing.
- Reference models follow the **specification**; never adjust them to match the DUT.
- Mismatch patterns (all ops vs one op) point to the faulty component.

## How it works inside
```mermaid
flowchart TD
  A[Sequence creates items] --> B[Sequencer]
  B --> C[Driver drives pins]
  C --> D[DUT]
  D --> E[Monitor samples pins, passive]
  E --> F[Scoreboard]
  E --> G[Reference model from the spec]
  G --> F
  F --> H[Match or mismatch report]
```

### One item, end to end
1. **Sequence.** Creates, randomises and sends an item.
2. **Driver.** Pulls items and drives pins through the virtual interface.
3. **Monitor.** Samples inputs when valid, the result one cycle later, and broadcasts.
4. **Scoreboard.** Implements write() and compares against the reference model.

### Interactive UVM testbench
*In the old app this was an interactive visualization.* Step a randomised ALU transaction through every component; the moving token shows where it is. Select any component to read its responsibility and the fields it knows at that moment. Inject a DUT or monitor bug and run a 20-item regression to compare their symptoms.

### Under the hood
The monitor must be the single source of truth for scoring. It samples on the protocol’s defined timing (typically via a clocking block) and must capture the **response phase** at the cycle the protocol says it is valid — a monitor that samples one cycle early produces *intermittent* mismatches that look like DUT bugs. Conversely, drivers must never be used as a source of expected data for checking: they know what was *requested*, not what the bus actually *carried*.

Scoreboards for pipelined or out-of-order designs keep queues keyed by transaction id; leftover expected items must be reported in `check_phase`. Reference models should be written from the specification by someone other than the RTL designer where possible, to avoid “common-mode” misunderstandings.

### Expert detail
Reusability comes from strict layering: protocol agents (VIP) know nothing about the DUT’s function; environments compose agents, predictors and scoreboards; tests only configure and choose sequences. Configuration objects per agent (active/passive, coverage enable, interface handle) are set by the env from the test’s top-level config and retrieved in `build_phase`.

At scale, debugging relies on transaction recording, consistent `uvm_info` ids, and the ability to replay a failing seed. Triage the very first mismatch: check (1) monitor sampling timing against the protocol waveform, (2) predictor inputs (are they the *observed* inputs?), (3) only then the RTL. Never change the reference model to match the DUT without a specification change.

## Best practices and real examples
### Practical example: the agent
**alu_agent.sv**

```systemverilog
class alu_agent extends uvm_agent;
  `uvm_component_utils(alu_agent)
  uvm_sequencer #(alu_item) sqr;
  alu_driver                drv;
  alu_monitor               mon;

  function new(string name, uvm_component parent);
    super.new(name, parent);
  endfunction

  function void build_phase(uvm_phase phase);
    super.build_phase(phase);
    mon = alu_monitor::type_id::create("mon", this);
    if (get_is_active() == UVM_ACTIVE) begin
      sqr = uvm_sequencer #(alu_item)::type_id::create("sqr", this);
      drv = alu_driver::type_id::create("drv", this);
    end
  endfunction

  function void connect_phase(uvm_phase phase);
    if (get_is_active() == UVM_ACTIVE)
      drv.seq_item_port.connect(sqr.seq_item_export);
  endfunction
endclass
```

The monitor is always built; the sequencer and driver only for an active agent. Children are created with the factory in build_phase and connected in connect_phase.

### Where this architecture is used
- **Block-level verification** of CPUs, DMA engines and accelerators.
- **Reusable VIP** for AXI, APB, PCIe and Ethernet — the same agent is reused across projects.
- **System-level** benches where passive agents monitor internal interfaces.
- **Regression farms** running thousands of seeds nightly.

### Design implications
> **Independence is the point.** Each layer can be replaced without touching the others: a new test overrides a sequence via the factory, a passive agent reuses the monitor, a new DUT revision reuses the whole environment. Coupling (e.g. scoreboards reading driver variables) destroys that reuse.

### Debugging: Errors on every opcode, but only sometimes

**Symptom.** The scoreboard reports `UVM_ERROR` on roughly half of all transactions, across all opcodes. The “actual” value often equals the *previous* transaction’s expected result.

```systemverilog
@(vif.cb iff vif.cb.valid);
tr.op = vif.cb.op; tr.a = vif.cb.a; tr.b = vif.cb.b;
tr.result = vif.cb.result;   // sampled in the same cycle as valid
ap.write(tr);
```

**Investigation.**
1. Compare actual values with neighbouring transactions: actual(n) == DUT result(n − 1).
2. Open the waveform: result changes one cycle after valid (registered output).
3. Check the protocol specification: result is valid in the cycle after valid.

**Root cause.** A **testbench** bug: the monitor samples `result` one cycle too early, capturing the previous transaction’s value. Matches happen only when consecutive results coincide.

**Fix.** Wait one clock (`@(vif.cb) tr.result = vif.cb.result;`) as the protocol defines. Add an assertion in the interface that result changes only in the cycle after valid.

### Scenario: SUB fails, sometimes

All failing transactions are SUB with a ≠ b; SUB with a == b always passes. Monitor timing has been checked against the waveform and is correct.

- **Where is the defect most likely?** In the DUT: the subtraction operands look swapped (b − a) — b − a equals a − b only when a == b, which matches the pattern.
- **What do you do?** File an RTL bug with a minimal failing seed and transaction; keep the checker unchanged — 

Use the failure pattern to localise the defect, then fix the component that disagrees with the specification — never the checker.

### Lab: Root-cause scoreboard mismatches
*In the old app this was a hands-on lab where you edited code in a sandbox and automated checks graded it.*

## Gotchas
- **Building expected values from the driver.** The driver knows what was requested, not what the bus carried; protocol bugs become invisible. Fix: Predict from monitor-observed inputs.
- **Monitors that drive or depend on drivers.** A monitor must work in passive agents (e.g. at system level) where no driver exists. Fix: Monitors only sample the interface.
- **Creating components with new().** Bypasses the factory, so tests cannot override them. Fix: Use `type_id::create(name, parent)`.
- **“Fixing” the reference model to match the DUT.** The checker stops checking the specification. Fix: Only change the model when the specification changes; otherwise file an RTL bug.

## Related
- [UVM objects versus components](uvm/uvm-architecture/objects-vs-components.md) (prerequisite)
- [Phases, objections and end of test](uvm/uvm-architecture/uvm-phases-and-objections.md) (next)
- Scoreboards and reference models (not written yet, uvm/testbench-components/scoreboards.md)
- Factory overrides (not written yet, uvm/uvm-architecture/factory-overrides.md)
- Practice project in the old app: alu uvm environment — Write this testbench for real in a UVM-capable simulator.

## Sources
- [IEEE 1800.2-2020 UVM Language Reference Manual](https://standards.ieee.org/ieee/1800.2/7567/) — IEEE
- [Accellera UVM downloads and user guide](https://www.accellera.org/downloads/standards/uvm) — Accellera
- [Verification Academy — UVM Cookbook](https://verificationacademy.com/cookbook/uvm) — Siemens EDA

## My notes

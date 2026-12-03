---
title: Transaction-level modelling
subject: UVM
path: UVM / Verification foundations
prerequisites: [uvm/verification-foundations/why-verification.md]
checked: IEEE 1800.2-2020; Accellera UVM 2020.3.1 on Verilator 5.052 (examples compiled and run) | 2026-12-03 | https://standards.ieee.org/ieee/1800.2/7567/ | transactions, pin vs transaction level, blocking put/get, TLM FIFO back-pressure, analysis ports, imported from the old Learn app
---
## Quick recall
1. Q: What is a transaction? | A: An object that describes a whole operation (for example "write 4 bytes to 0x1000") instead of individual pin wiggles.
2. Q: Which testbench components work at pin level? | A: Only the driver and the monitor; everything else works with transactions.
3. Q: How do TLM put/get differ from analysis write? | A: `put`/`get` block, which gives flow control and back-pressure; analysis `write` broadcasts to subscribers without blocking.
4. Q: Where must a monitor get its transactions from? | A: From the pins, using the protocol's completion condition, never from the driver.

## Explanation
A **transaction** is an object that describes one complete operation on an interface: a bus write, a packet, an ALU instruction. In UVM it is a class derived from `uvm_sequence_item` with fields such as `addr` and `data`.

Working with transactions has three big benefits:
- **Readability**: stimulus and checks talk about operations, not cycles.
- **Reuse**: the same sequences and scoreboard work if the bus timing changes; only the driver and monitor change.
- **Speed**: most of the testbench does no per-cycle work at all.

Only two components touch pins: the **driver** (transactions → pins) and the **monitor** (pins → transactions). Everything else exchanges transaction objects.

### Analogy: Orders, not muscle movements
You tell a waiter “one soup, one salad”. You do not describe how the chef should move a knife. The **order** is a transaction: a complete, meaningful request. The kitchen turns it into hundreds of small actions.

A testbench works the same way. A **sequence** writes orders (“write 4 bytes to 0x1000”). Only the **driver** — the chef — turns them into clock-by-clock pin activity. A **monitor** is a food critic who watches the kitchen through a window and writes down what was actually served.

*Where the analogy breaks down:* Kitchens can improvise; a driver must follow the bus protocol exactly. And the critic must judge only what is visible on the pins, never trust the waiter’s notes.

### In more depth
Components exchange transactions through **TLM** (transaction-level modelling) ports, which are standardised method calls:
- `put(t)` sends a transaction and may **block** until the receiver can accept it.
- `get(t)` receives one and blocks until one is available.
- `write(t)` on an **analysis port** broadcasts to any number of subscribers and never blocks.

A `uvm_tlm_fifo` sits between a producer and a consumer. With a depth of 1, a second `put` blocks until the consumer `get`s the first item — the transaction-level form of back-pressure. The example shows this with real timestamps: the third put completes at time 40, exactly when the consumer frees the FIFO.

A monitor must build its transactions from the **protocol** (e.g. a handshake), not by peeking at the driver. Otherwise a broken driver and a broken monitor agree with each other.

### Key terms
- **Transaction** — An object describing one complete operation on an interface, independent of its cycle-level timing.
- **TLM (transaction-level modelling)** — Communication between components by calling standard methods (`put`, `get`, `write`, …) that pass transaction objects, instead of driving signals.
- **Back-pressure** — A receiver signalling it cannot accept more data yet: `ready = 0` on a stream, `PREADY = 0` on APB, or a full TLM FIFO that blocks `put`.

### Key takeaways
- A **transaction** describes a whole operation; only the **driver** and **monitor** deal with pins.
- TLM `put`/`get` block for flow control; analysis `write` broadcasts without blocking.
- A monitor reconstructs transactions from the **protocol’s completion condition**, never from the driver.
- Protocol changes stay inside the driver, monitor and interface — sequences and checkers are reused.

## How it works inside
```mermaid
flowchart TD
  A[Producer] -- put blocks when full --> B[TLM FIFO]
  B -- get blocks when empty --> C[Driver]
  C --> D[Pins of the DUT interface]
  D --> E[Monitor rebuilds transactions from the protocol]
  E -- analysis write, non-blocking --> F[Scoreboard]
  E -- analysis write, non-blocking --> G[Coverage subscriber]
```

### Through the example at transaction level
1. **Create a transaction.** The producer fills one `tl_burst` with an address and four data bytes. No clock is involved.
2. **Put it.** `put_port.put(t)` hands the object to the FIFO. If the FIFO is full, `put` blocks — the producer waits without polling.
3. **Get it and drive pins.** The consumer `get`s the burst and spends four clock periods turning it into beats. This is the only place timing appears.
4. **Connect in connect_phase.** The test wires ports to the FIFO’s exports. Neither component knows who is on the other side.

### Pins versus transactions
*In the old app this was an interactive visualization.* A pin-level waveform of a valid/ready stream (or an APB bus) with the transaction-level view underneath. Step edge by edge: the driver panel explains what is being driven, the monitor panel explains what the monitor concludes, and two lists compare the transactions that really completed on the bus with those the monitor published. Add back-pressure or wait states, and switch to a buggy monitor to see duplicates or wrong read data appear.

### Under the hood
Transaction-level thinking also defines **what is checked**. A scoreboard compares transactions, so its precision is only as good as the monitor’s reconstruction: if a monitor publishes on `valid` alone, back-pressure produces duplicate transactions; if it samples read data in the APB setup phase, it publishes data the slave has not returned yet. The visualization shows both bugs.

Transaction timing still matters: a transaction can carry start and end times, IDs for out-of-order protocols, and response fields. Higher-level models (e.g. a C or SystemC reference) can be connected at transaction level, which is how the same scoreboard checks RTL, gate-level and emulation runs.

### Expert detail
TLM in UVM is based on the OSCI TLM-1 interfaces (put/get/peek, analysis) plus a TLM-2.0 subset (generic payload, blocking/non-blocking transport with phases) for memory-mapped modelling. In practice, UVM environments use TLM-1 analysis ports for monitors and the sequencer–driver pull interface (`seq_item_port`), and rarely TLM-2.0 sockets except when integrating SystemC models. Decoupling via FIFOs also decouples *time*: a scoreboard fed by analysis FIFOs can compare transactions whose request and response arrive many cycles apart.

## Best practices and real examples
### Practical example: transactions through a TLM FIFO
**tl_burst.sv**

```systemverilog
// A burst write as ONE transaction object, passed between components through
// a TLM FIFO. The consumer turns each transaction into four pin-level beats.
package tl_pkg;
  import uvm_pkg::*;
  `include "uvm_macros.svh"

  class tl_burst extends uvm_sequence_item;
    `uvm_object_utils(tl_burst)
    bit [15:0] addr;
    bit [7:0]  data[4];

    function new(string name = "tl_burst");
      super.new(name);
    endfunction

    function string convert2string();
      return $sformatf("WRITE addr=%04h data=%02h %02h %02h %02h",
                       addr, data[0], data[1], data[2], data[3]);
    endfunction
  endclass

  // Produces transactions without knowing anything about pins or timing.
  class tl_producer extends uvm_component;
    `uvm_component_utils(tl_producer)
    uvm_blocking_put_port #(tl_burst) put_port;

    function new(string name, uvm_component parent);
      super.new(name, parent);
      put_port = new("put_port", this);
    endfunction

    task run_phase(uvm_phase phase);
      phase.raise_objection(this);
      for (int i = 0; i < 3; i++) begin
        tl_burst t = tl_burst::type_id::create($sformatf("t%0d", i));
        t.addr = 16'h1000 + 16'(i * 4);
        foreach (t.data[j]) t.data[j] = 8'(16 * i + j);
        put_port.put(t);                       // blocks while the FIFO is full
        `uvm_info("PROD", $sformatf("put    %s", t.convert2string()), UVM_LOW)
      end
      phase.drop_objection(this);
    endtask
  endclass

  // Consumes transactions and spends 10 time units ("one clock") per data beat.
  class tl_consumer extends uvm_component;
    `uvm_component_utils(tl_consumer)
    uvm_blocking_get_port #(tl_burst) get_port;

    function new(string name, uvm_component parent);
      super.new(name, parent);
      get_port = new("get_port", this);
    endfunction

    task run_phase(uvm_phase phase);
      tl_burst t;
      forever begin
        get_port.get(t);
        phase.raise_objection(this);
        `uvm_info("CONS", $sformatf("got    %s", t.convert2string()), UVM_LOW)
        foreach (t.data[j]) #10;              // four beats on the pins
        `uvm_info("CONS", $sformatf("driven %04h in 4 beats", t.addr), UVM_LOW)
        phase.drop_objection(this);
      end
    endtask
  endclass

  class tl_test extends uvm_test;
    `uvm_component_utils(tl_test)
    tl_producer prod;
    tl_consumer cons;
    uvm_tlm_fifo #(tl_burst) fifo;

    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction

    function void build_phase(uvm_phase phase);
      prod = tl_producer::type_id::create("prod", this);
      cons = tl_consumer::type_id::create("cons", this);
      fifo = new("fifo", this, 1);             // room for one transaction
    endfunction

    function void connect_phase(uvm_phase phase);
      prod.put_port.connect(fifo.put_export);
      cons.get_port.connect(fifo.get_export);
    endfunction
  endclass
endpackage
```

The producer creates three bursts as fast as it can; the consumer needs 40 time units per burst. With a one-entry FIFO, the third `put` cannot complete until the consumer takes the second burst at time 40.

**Simulator output: +UVM_TESTNAME=tl_test (excerpt)**

```text
@ 0: uvm_test_top.prod [PROD] put    WRITE addr=1000 data=00 01 02 03
@ 0: uvm_test_top.cons [CONS] got    WRITE addr=1000 data=00 01 02 03
@ 0: uvm_test_top.prod [PROD] put    WRITE addr=1004 data=10 11 12 13
@ 40: uvm_test_top.cons [CONS] driven 1000 in 4 beats
@ 40: uvm_test_top.cons [CONS] got    WRITE addr=1004 data=10 11 12 13
@ 40: uvm_test_top.prod [PROD] put    WRITE addr=1008 data=20 21 22 23
@ 80: uvm_test_top.cons [CONS] driven 1004 in 4 beats
@ 80: uvm_test_top.cons [CONS] got    WRITE addr=1008 data=20 21 22 23
@ 120: uvm_test_top.cons [CONS] driven 1008 in 4 beats
```

Real output from Verilator 5.052 with Accellera UVM 2020.3.1. These lines are checked on every run of `npm run verify:uvm`; file names and line numbers are omitted.

### Transaction level in practice
- **Protocol VIP**: commercial AXI, PCIe and USB verification IP exposes transactions; users never write pin-level code.
- **Reference models**: C, C++ or SystemC models plug in at transaction level through DPI or TLM.
- **Scoreboards across abstraction levels**: the same scoreboard checks RTL, gate-level simulation and emulation.
- **Performance analysis**: transactions carry timestamps for latency and throughput statistics.

### Performance implications
> **Do work once per transaction, not once per cycle.** A component that waits on every clock edge costs simulation time even when nothing happens. Transaction-level components are idle until a transaction arrives, which is a large part of why UVM environments scale to long regressions.

### Debugging: The scoreboard sees writes that never happened

**Symptom.** Only in tests with a slow sink, the scoreboard reports unexpected extra writes with the same data as the previous one.

```systemverilog
forever begin
  @(posedge vif.clk);
  if (vif.valid) begin
    t = stream_item::type_id::create("t");
    t.data = vif.data;
    ap.write(t);
  end
end
```

**Investigation.**
1. The extra writes appear only when the sink applies back-pressure.
2. Each duplicate has exactly the data of the item before it.
3. The monitor publishes whenever `valid` is high, regardless of `ready`.

**Root cause.** While `ready` is low, the source holds `valid` and `data` stable; a monitor that ignores `ready` publishes the same item once per stalled cycle.

**Fix.** Publish only when `vif.valid && vif.ready` on the sampling edge (preferably through a clocking block).

### Scenario: A protocol change

The environment has 60 sequences, a scoreboard, a coverage collector, a driver and a monitor. All sequences create `stream_item` transactions.

- **Which components must change?** Driver and monitor (and the interface); sequences and scoreboard stay as they are — the payload did not change, only how it travels.
- **What is the main verification risk of the change?** The monitor reconstructing transactions incorrectly, so checks pass or fail for the wrong reasons — the monitor is what every check depends on.

Transaction-level design confines protocol changes to the pin-level components — which is why their correctness deserves the most scrutiny.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- In the example output, why does the second `put` complete at time 0 but the third only at time 40?
- Predict the output if the FIFO depth were 3 instead of 1. When would each put complete?
- In the visualization, step through the stream with stalls. On which edges does a transaction complete?
- Switch to “Monitor ignores ready”. How many transactions does it publish, and why?
- Switch to APB with wait states and the setup-phase monitor bug. Which transaction is wrong, and why only that one?

## Gotchas
- **Sequences that drive pins.** Timing and protocol details leak into stimulus, so every protocol change breaks every sequence. Fix: Sequences create transactions; only the driver knows the protocol.
- **Monitors that copy the driver’s transaction.** The checker then verifies the testbench’s intent, not what the DUT saw; driver bugs become invisible. Fix: Reconstruct every transaction from pins using the protocol’s completion condition.
- **Publishing on `valid` alone.** Under back-pressure the same item is published on every stalled cycle. Fix: Publish on the handshake: `valid && ready` on the sampling edge.
- **Reusing one transaction object for every put.** The receiver may still hold a handle to the previous item; changing its fields changes what the receiver sees. Fix: Create a new object per transaction (or clone before sending).

## Related
- [Directed versus constrained-random verification](uvm/verification-foundations/directed-vs-random.md) (prerequisite)
- [Testbench architecture and transaction flow](uvm/uvm-architecture/uvm-testbench-architecture.md) (next)
- TLM communication (not written yet, uvm/testbench-components/tlm.md)
- Monitors (not written yet, uvm/testbench-components/monitors.md)

## Sources
- [IEEE 1800.2-2020 — UVM Language Reference Manual](https://standards.ieee.org/ieee/1800.2/7567/) — IEEE
- [Verification Academy — UVM Cookbook](https://verificationacademy.com/cookbook/uvm) — Siemens EDA

## My notes

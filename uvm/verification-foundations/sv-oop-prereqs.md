---
title: SystemVerilog OOP prerequisites
subject: UVM
path: UVM / Verification foundations
prerequisites: []
checked: IEEE 1800-2023; Accellera UVM 2020.3.1 on Verilator 5.052 (examples compiled and run) | 2026-12-03 | https://standards.ieee.org/ieee/1800/7743/ | handles and objects, shallow copy, virtual dispatch, $cast, parameterised classes, imported from the old Learn app
---
## Quick recall
1. Q: What is the difference between a handle and an object? | A: A handle is a variable that refers to an object; the object itself is created by `new`.
2. Q: What do `q = p` and `q = new p` do? | A: `q = p` shares the same object; `new p` makes a shallow copy without running the constructor.
3. Q: Why does UVM rely on virtual methods? | A: They dispatch on the object's actual class, which is the basis of factory overrides and UVM phases.
4. Q: When do you need `$cast`? | A: For downcasts (base handle to derived handle); it checks the type at run time. Upcasts are implicit.

## Explanation
- A **class** describes data (properties) and behaviour (methods).
- `oop_packet p;` declares a **handle**, initially `null`. `p = new(8);` creates an **object** and runs the constructor `new()`.
- `q = p;` copies the handle: both refer to one object.
- `c = new p;` makes a **shallow copy**: a new object with the same property values (handles inside it are copied, not the objects they point to). It does **not** call the constructor.
- `class oop_err_packet extends oop_packet` **inherits** everything and can add or override. A derived constructor calls `super.new(...)` first.
- **static** properties are shared by all objects of the class (`oop_packet::created`).

### Analogy: A phone’s contact list
A contact in your phone is not a person; it is a way to **reach** a person. Two contacts can reach the same person (“Mum” and “Alice”). Deleting a contact does not delete anyone. If Alice changes her hair, everyone who calls her sees the change.

In SystemVerilog, a **handle** is the contact and an **object** is the person. `q = p` adds a second contact for the same object. `c = new p` is different: it creates a twin — a new person who starts out identical and then lives their own life.

*Where the analogy breaks down:* Unlike people, objects with no handles left are reclaimed automatically by the simulator’s garbage collection.

### In more depth
**Virtual methods** make polymorphism work: when a method is declared `virtual`, a call through a base-class handle runs the version of the *object’s* class. A non-virtual method is chosen by the *handle’s* type. In the example, `p.kind()` (virtual) returns “error packet” while `p.label()` (non-virtual) returns “plain” — through the same handle, to the same object.

A base handle can point to a derived object (**upcast**, always legal). Going the other way (**downcast**) needs `$cast(derived_h, base_h)`, which checks the object’s real type at run time and returns 0 if it does not match.

**Parameterised classes** take types as parameters: `oop_box #(oop_packet)`. UVM uses them everywhere: `uvm_sequencer #(alu_item)`, `uvm_analysis_port #(alu_item)`, `uvm_config_db #(virtual alu_if)`.

### Key terms
- **Handle** — A class variable that refers to an object (or is null). Assigning handles copies the reference, not the object.
- **Virtual method** — A method whose implementation is selected at run time from the class of the object, not the type of the handle.
- **$cast** — A run-time checked assignment between class handles; it fails (returns 0 as a function) when the object is not of the destination type.
- **Parameterised class** — A class with type or value parameters, specialised when used, e.g. `uvm_sequencer #(alu_item)`.

### Key takeaways
- A **handle** refers to an **object**; `q = p` shares, `new p` makes a shallow copy (without running new).
- **virtual** methods dispatch on the object’s class — the basis of factory overrides and UVM phases.
- Upcasts are implicit; downcasts use **$cast**, which checks at run time.
- **Parameterised classes** (`#(T)`) let UVM provide one sequencer, port or config_db for every type.

## How it works inside
### Four steps
1. **Create.** Declare a handle and construct an object.
2. **Share or copy.** `q = p` shares; `c = new p` copies (shallow, without calling new).
3. **Extend and override.** A derived class calls `super.new` and overrides the virtual method.
4. **Use through a base handle.** The library (or your code) holds a base handle; virtual calls reach the derived code. Use `$cast` when you need derived-only members.

### Memory view of the example
*In the old app this was an interactive visualization.* Steps through the example line by line. On the left, the current line; on the right, every handle with the object it points to, and every object with its class, fields and the handles that reference it. The narration explains each step, and lines printed by the example accumulate below — they match the verified simulator output.

### Under the hood
Why UVM depends on these features:
- **Factory overrides** work because components create objects through a base type and the factory returns a derived one; virtual methods then run the derived behaviour.
- `uvm_object` methods such as `copy`, `compare`, `print` and `convert2string` are virtual, so a base-class library can operate on your transaction types.
- Phases (`build_phase`, `run_phase`) are virtual methods of `uvm_component`; the library calls them through base handles.
- Transactions are passed by handle: a monitor that reuses one object for every transaction, or a scoreboard that stores a handle and later sees it change, are classic OOP bugs in testbenches.

Deep copies require code: either `do_copy` (UVM) or a hand-written method that constructs new sub-objects.

### Expert detail
SystemVerilog classes are always dynamic and reference-based, unlike modules; there are no destructors and no multiple inheritance of implementation (interface classes provide multiple inheritance of method prototypes). `local` and `protected` control visibility; `pure virtual` methods in `virtual class`es define abstract APIs (UVM uses this for e.g. `uvm_port_base`). Parameterised classes are specialised per distinct parameter set at elaboration, so static members are per specialisation — `uvm_config_db #(int)` and `uvm_config_db #(string)` are separate classes with separate storage.

## Best practices and real examples
### Practical example: OOP inside a UVM test
**oop_basics.sv**

```systemverilog
// The SystemVerilog OOP features UVM is built on: handles, inheritance,
// virtual methods, copies, static members and parameterised classes.
package oop_pkg;
  import uvm_pkg::*;
  `include "uvm_macros.svh"

  class oop_packet;
    static int unsigned created;          // one counter shared by all objects
    bit [7:0] len;
    function new(bit [7:0] len = 4);
      this.len = len;
      created++;
    endfunction
    virtual function string kind();       // virtual: the object's class decides
      return "packet";
    endfunction
    function string label();              // non-virtual: the handle's type decides
      return "plain";
    endfunction
  endclass

  class oop_err_packet extends oop_packet;
    bit bad_crc = 1;
    function new(bit [7:0] len = 4);
      super.new(len);                     // always construct the base part first
    endfunction
    virtual function string kind();
      return "error packet";
    endfunction
    function string label();
      return "error";
    endfunction
  endclass

  // A parameterised class, like uvm_sequencer #(REQ).
  class oop_box #(type T = int);
    T items[$];
    function void put(T t); items.push_back(t); endfunction
    function int size(); return items.size(); endfunction
  endclass

  class oop_test extends uvm_test;
    `uvm_component_utils(oop_test)
    function new(string name, uvm_component parent);
      super.new(name, parent);
    endfunction

    task run_phase(uvm_phase phase);
      oop_packet     p, q, c;
      oop_err_packet e;
      oop_box #(oop_packet) box = new();

      p = new(8);                         // an object, referenced by handle p
      q = p;                              // a second handle, the same object
      q.len = 16;
      `uvm_info("OOP", $sformatf("handles: p.len=%0d (changed through q)", p.len), UVM_LOW)

      c = new p;                          // shallow copy: a new object
      c.len = 32;
      `uvm_info("OOP", $sformatf("copy:    p.len=%0d c.len=%0d", p.len, c.len), UVM_LOW)

      e = new(2);
      p = e;                              // base handle to a derived object
      `uvm_info("OOP", $sformatf("virtual: %s, non-virtual: %s", p.kind(), p.label()), UVM_LOW)

      if ($cast(e, p)) `uvm_info("OOP", $sformatf("cast ok: bad_crc=%0d", e.bad_crc), UVM_LOW)
      box.put(p);
      box.put(c);
      `uvm_info("OOP", $sformatf("box holds %0d, objects created: %0d",
                box.size(), oop_packet::created), UVM_LOW)
    endtask
  endclass
endpackage
```

Plain SystemVerilog classes exercised inside a UVM test. Note the last line: only two objects were constructed, because the shallow copy `new p` does not run `new()`.

**Simulator output: +UVM_TESTNAME=oop_test (excerpt)**

```text
[OOP] handles: p.len=16 (changed through q)
[OOP] copy:    p.len=16 c.len=32
[OOP] virtual: error packet, non-virtual: plain
[OOP] cast ok: bad_crc=1
[OOP] box holds 2, objects created: 2
```

Real output from Verilator 5.052 with Accellera UVM 2020.3.1. These lines are checked on every run of `npm run verify:uvm`; file names and line numbers are omitted.

### OOP feature → UVM usage
| | Feature | In UVM |
|---|---|---|
| **Inheritance** | extends | Every component and transaction extends a UVM base class |
| **Virtual methods** | virtual function/task | Phases, copy/compare/print, convert2string |
| **Polymorphism** | Base handle → derived object | Factory overrides replace components and items |
| **Parameterised classes** | #(type T) | Sequencers, drivers, TLM ports, config_db |
| **Static members** | static | Singletons such as the factory and the report server |

### Performance implications
> **Objects cost memory and time.** Millions of transactions mean millions of objects. Creating one per transaction is correct and usually fine; the expensive mistakes are keeping handles alive in queues forever (memory growth) and deep-copying large objects unnecessarily. Clear scoreboard queues as items are matched.

### Debugging: Expected values that rewrite themselves

**Symptom.** A scoreboard stores expected items in a queue. When it compares later, every stored item has the field values of the most recent transaction.

```systemverilog
alu_item tr = new();
forever begin
  @(vif.mon_cb iff vif.mon_cb.valid_in);
  tr.op = vif.mon_cb.op;
  tr.a  = vif.mon_cb.a;
  ap.write(tr);        // the scoreboard pushes this handle into its queue
end
```

**Investigation.**
1. Print the handles (`%p` or object ids) of the queued items: they are all the same object.
2. The monitor constructs `tr` once, outside the loop.
3. Every `write` sends the same handle; each new transaction overwrites the fields of the one shared object.

**Root cause.** One object was reused for every transaction, so every stored handle refers to it and reflects its latest values.

**Fix.** Construct a new item inside the loop (`tr = alu_item::type_id::create("tr");`) before filling it.

### Scenario: An override that does nothing

In alu_driver: `function void drive_item(alu_item t);` — no `virtual` keyword. run_phase calls `drive_item(req)`.

- **Why does the override have no effect?** drive_item is not virtual, so the call inside alu_driver::run_phase binds to alu_driver::drive_item — 
- **What is the fix?** Declare drive_item virtual in alu_driver — then the object’s class decides.

Base classes must declare extension points as virtual; otherwise overrides compile but never run.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- Before the `q.len = 16` step, predict p.len afterwards. Step and check.
- At `c = new p`, predict the value of `created`. Why does it not change?
- At `p = e`, which object is still reachable only through q?
- Predict both strings printed by `p.kind(); p.label();`. What single keyword would make label() return “error”?
- What would `$cast(e, q)` return at the last step, and why?

## Gotchas
- **Using a handle before `new`.** The handle is null; accessing a member is a null-pointer error at run time. Fix: Construct with `new` (or `type_id::create` in UVM) before use.
- **Reusing one transaction object.** Receivers keep handles; changing the shared object later changes what they stored. Fix: Create a new object per transaction, or `clone()` before storing.
- **Forgetting `virtual` on an overridable method.** Calls through base handles (the factory, the UVM library) run the base version. Fix: Declare methods that derived classes should override as virtual in the base class.
- **Plain assignment instead of `$cast` for downcasts.** Assigning a base handle to a derived handle is a compile error; forcing it hides type errors. Fix: Use `if (!$cast(d, b)) `uvm_fatal(...)`.

## Related
- [UVM class hierarchy](uvm/uvm-architecture/class-hierarchy.md) (next)
- [UVM objects versus components](uvm/uvm-architecture/objects-vs-components.md)
- The UVM factory (not written yet, uvm/uvm-architecture/factory.md)
- Transactions and sequence items (not written yet, uvm/testbench-components/transactions.md)

## Sources
- [IEEE 1800-2023 — SystemVerilog Language Reference Manual](https://standards.ieee.org/ieee/1800/7743/) — IEEE
- [Verification Academy — UVM Cookbook](https://verificationacademy.com/cookbook/uvm) — Siemens EDA

## My notes

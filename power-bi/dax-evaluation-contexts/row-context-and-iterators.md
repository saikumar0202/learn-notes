---
title: Row context, iterators and context transition
subject: Power BI
path: Power BI / DAX evaluation contexts
prerequisites: [power-bi/dax-evaluation-contexts/filter-context.md]
checked: Microsoft Learn DAX reference | 2026-12-03 | https://learn.microsoft.com/dax/sumx-function-dax | row context vs filter context, SUMX evaluation, context transition, calculated columns vs measures, imported from the old Learn app
---
## Quick recall
1. Q: What is row context, and does it filter other tables? | A: It means "the current row" of a calculated column or an iterator; it does not filter anything.
2. Q: How does an iterator like SUMX evaluate? | A: It evaluates the table in the current filter context, evaluates the expression once per row, then aggregates the results.
3. Q: Why does `SUM(Sales[Amount])` in a calculated column return the grand total? | A: The column only has row context, which does not filter, so SUM sees the whole table.
4. Q: What is context transition? | A: CALCULATE (and every measure reference) turns the current row context into an equivalent filter context.

## Explanation
**Row context** exists when DAX evaluates something *for each row* of a table: in a **calculated column**, or inside an **iterator** such as SUMX, AVERAGEX or FILTER. In a row context you can read the current row’s columns, e.g. `Sales[Quantity] * Sales[UnitPrice]`.

Row context does **not** create a filter. So in a calculated column on Product, `SUM(Sales[Amount])` sums the *whole* Sales table on every row.

To make the current row act like a filter, wrap the aggregation in **CALCULATE** — or reference a **measure**, which is implicitly wrapped in CALCULATE. This conversion is called **context transition**.

### Analogy: The teacher with a class register
A teacher goes down the class register **one line at a time** and, for each pupil, multiplies “homework done” by “points per homework”. While looking at a line, the teacher knows exactly *which pupil* they are on — that is **row context**.

But if, while on Maya’s line, the teacher asks the school office “how many homework points were given?”, the office answers for the **whole school**: the teacher only *pointed* at a line; they never told the office to filter by Maya.

To get Maya’s number from the office, the teacher must say “**only for this pupil**” — that sentence is **context transition**, and in DAX it is spoken by CALCULATE.

*Where the analogy breaks down:* Context transition filters by *every column* of the current row, not just a name — if two rows were identical in every column, they would be filtered together. In practice tables have a unique key, so it behaves like “this row”.

### In more depth
Iterators take a table and an expression: `SUMX(Sales, Sales[Quantity] * Sales[UnitPrice])`. The table argument is evaluated in the current *filter* context; then, for each row, a row context is created and the expression is evaluated; results are aggregated. SUMX over a filtered Sales table is why a matrix cell shows per-category results.

`RELATED(Product[Color])` follows a many-to-one relationship *from the current row* — it needs a row context on the many side.

Context transition: CALCULATE invoked in a row context first turns the row context into a filter context (a filter on all columns of the iterated row), then applies its own filter arguments. Every measure reference `[Total Sales]` is an implicit CALCULATE, so `SUMX(Product, [Total Sales])` computes per-product totals and adds them up.

### Key terms
- **Row context** — The current row while a table is being iterated (calculated columns, iterator functions). It allows column references to return the value in that row; it does not filter the model.
- **Iterator (X-function)** — A function that evaluates an expression for each row of a table and aggregates the results, e.g. SUMX, AVERAGEX, MAXX, RANKX.
- **Context transition** — The transformation of a row context into an equivalent filter context, performed by CALCULATE (explicitly or implicitly by a measure reference).

### Key takeaways
- **Row context** = “current row”; created by calculated columns and iterators. It does **not** filter.
- **Iterators** evaluate the table in the filter context, then the expression per row, then aggregate.
- **CALCULATE** (and every measure reference) performs **context transition**: the row becomes a filter.
- Context transition over large or non-unique tables is **slow** and can **double count**.
- Iterate the **grain** you need, and prefer measures for anything that must respond to filters.

## How it works inside
```mermaid
flowchart TD
  A[SUMX called in the current filter context] --> B[Evaluate the table argument under that filter context]
  B --> C[For each row: create row context]
  C --> D[Evaluate the expression for that row]
  D --> E{More rows?}
  E -- Yes --> C
  E -- No --> F[Sum the per-row results]
```

### Sales (SUMX) for the Bikes row
1. **Filter context first.** The cell’s filter context is Product[Category] = "Bikes". It flows to Sales.
2. **Evaluate the table argument.** `Sales` is evaluated under that filter context — only bike rows remain.
3. **Iterate.** For each remaining row, a row context is created and `Sales[Quantity] * Sales[UnitPrice]` is computed for that row only.
4. **Aggregate.** SUMX adds the row results: 14,400 for Bikes in the sample model.

### Row context stepper
*In the old app this was an interactive visualization.* **Iterator mode** steps SUMX through each visible Sales row, showing the row expression and the running total. **Calculated column mode** evaluates a Product column row by row with three formulas; compare the filter context each row sees with and without context transition.

### Under the hood
Context transition filters by every column of the current row of the *iterated table*. Iterating a fact table without a unique key and calling a measure can therefore aggregate duplicate rows multiple times — a classic double-counting bug. It is also expensive: each row produces a separate filter context, so `SUMX(Sales, [Measure])` over millions of rows forces the formula engine to evaluate the measure millions of times. Prefer iterating dimension tables (fewer rows) or computing row expressions directly on columns.

### Expert detail
The storage engine (VertiPaq) can compute simple row expressions such as `Quantity * UnitPrice` inside SUMX in a single scan. Context transition, IF branches and measure references usually push work into the single-threaded formula engine with many storage-engine requests (“CallbackDataID”). When optimising, use DAX Studio’s Server Timings to see whether an iterator stays in the storage engine, and consider materialising stable row-level calculations in Power Query rather than as calculated columns or iterators.

## Best practices and real examples
### Practical example: column vs measure for margin
**Margin.dax**

```dax
-- Calculated column on Sales: stored per row, computed at refresh
Sales[Line Margin] = Sales[Amount] - Sales[Quantity] * RELATED ( Product[UnitCost] )

-- Measure: computed at query time, respects every filter
Margin = SUMX ( Sales, Sales[Amount] - Sales[Quantity] * RELATED ( Product[UnitCost] ) )

-- Ratio measure: must be a measure (ratios do not add up)
Margin % = DIVIDE ( [Margin], [Total Sales] )
```

*Illustrative — the in-browser sample model has no UnitCost column.* Calculated columns cost memory and refresh time; measures cost query time. A ratio can never be a calculated column summed in a visual.

### Choosing the right construct
| | Calculated column | Measure | Iterator in a measure |
|---|---|---|---|
| **Evaluated** | At refresh, once per row | At query time, per cell | At query time, per row per cell |
| **Context** | Row context (no filters) | Filter context | Filter context, then row context |
| **Good for** | Slicing/grouping attributes | Aggregations and ratios | Row-level math before aggregating |
| **Cost** | Memory, refresh time | CPU at query time | CPU proportional to rows iterated |

### Iterators in practice
- **Revenue = Σ quantity × price** when only unit-level data exists.
- **Weighted averages** (e.g. price weighted by volume) with `DIVIDE(SUMX(…), SUM(…))`.
- **Ranking** customers or products with RANKX over a dimension.
- **Banking**: average daily balance with AVERAGEX over a date table.

### Performance implications
> **Iterate the smallest table that answers the question.** Context transition inside an iterator over a 10-million-row fact table is a common cause of multi-second visuals. Iterating a 5,000-row dimension with a measure is usually fast. Measure with Performance Analyzer and DAX Studio before and after changes.

### Debugging: A “Product Sales” column repeats one number

**Symptom.** An analyst adds a calculated column to Product to rank products. Every row shows **16,820**, so RANKX gives every product rank 1.

```dax
Product[Product Sales] = SUM ( Sales[Amount] )
Product[Sales Rank] = RANKX ( Product, Product[Product Sales] )
```

**Investigation.**
1. Notice 16,820 is the grand total of Sales — the column ignores the current product.
2. Recall that a calculated column has a row context but an empty filter context.
3. SUM aggregates the Sales table under the (empty) filter context.

**Root cause.** No context transition: row context on Product does not filter Sales.

**Fix.** Use `CALCULATE(SUM(Sales[Amount]))` or reference the measure `[Total Sales]`. Each row then sees only its product’s Sales rows (8,350; 6,050; 1,050; 360; 1,010) and RANKX works.

### Scenario: The slow and double-counted average

The measure is `Avg Basket = AVERAGEX(SalesLines, [Basket Value])`, where `[Basket Value] = SUM(SalesLines[Amount])`. SalesLines has 40 million rows, one per product line, and no unique line id. Several identical lines exist when a customer buys two of the same item in separate scans.

- **Why are values too high?** Context transition filters by all columns; identical rows are filtered together, so their amount is counted once per duplicate — duplicate rows each see the combined total of all identical rows.
- **What should the measure iterate?** The baskets: `AVERAGEX(VALUES(SalesLines[BasketId]), [Basket Value])` — iterate the grain you are averaging; far fewer rows, and each basket is unique.
- **How do you validate?** Compare against a SQL query of SUM(amount)/COUNT(DISTINCT basket_id) and measure Server Timings in DAX Studio — independent check plus performance evidence.

Iterate the grain you want (baskets, not lines), avoid context transition over non-unique fact rows, and validate against an independent source while measuring performance.

### Try it yourself
In the old app these were experiments to run in an interactive explorer; you can still reason them through on paper or in a sandbox.
- Iterator mode: change the Category filter and confirm the number of iterated rows changes, but the row expression for a given row does not.
- Calculated column mode with `SUM(Sales[Amount])`: confirm every row shows 16,820.
- Switch to `CALCULATE(SUM(Sales[Amount]))` and read the filter context the inspector shows for each row.
- Switch to `[Total Sales]` and confirm the results match CALCULATE exactly. Explain why.

## Gotchas
- **Expecting row context to filter related tables.** Row context only identifies a row; aggregations still see the whole filter context. Fix: Use RELATED / RELATEDTABLE, or CALCULATE for context transition.
- **Calling measures inside iterators over large fact tables.** Each row triggers context transition — slow, and wrong if rows are not unique. Fix: Iterate a dimension (e.g. `SUMX(VALUES(Product[ProductKey]), [Measure])`) or compute directly on columns.
- **Storing ratios as calculated columns.** Visuals sum the column, producing meaningless totals. Fix: Compute ratios as measures with DIVIDE.

## Related
- [Filter context and CALCULATE](power-bi/dax-evaluation-contexts/filter-context.md) (prerequisite)
- Calculated columns, measures and calculated tables (not written yet, power-bi/dax-evaluation-contexts/columns-vs-measures.md)
- Ranking (not written yet, power-bi/dax-evaluation-contexts/ranking.md) (next)
- Advanced DAX optimisation (not written yet, power-bi/advanced-dax/dax-optimization.md)

## Sources
- [Row context (DAX overview)](https://learn.microsoft.com/dax/dax-overview#row-context) — Microsoft Learn
- [SUMX function (DAX)](https://learn.microsoft.com/dax/sumx-function-dax) — Microsoft Learn
- [CALCULATE function (DAX) — context transition](https://learn.microsoft.com/dax/calculate-function-dax) — Microsoft Learn
- [Calculated columns in Power BI Desktop](https://learn.microsoft.com/power-bi/transform-model/desktop-calculated-columns) — Microsoft Learn
- [Create measures for data analysis in Power BI Desktop](https://learn.microsoft.com/power-bi/transform-model/desktop-measures) — Microsoft Learn

## My notes

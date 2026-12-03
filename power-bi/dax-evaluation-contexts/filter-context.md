---
title: Filter context and CALCULATE
subject: Power BI
path: Power BI / DAX evaluation contexts
prerequisites: []
checked: Microsoft Learn DAX reference | 2026-12-03 | https://learn.microsoft.com/dax/calculate-function-dax | filter context sources, relationship propagation, CALCULATE, ALL, REMOVEFILTERS, ALLSELECTED, imported from the old Learn app
---
## Quick recall
1. Q: Where does a visual cell's filter context come from? | A: Slicers, the row and column headers of that cell, and the filters pane, all combined.
2. Q: How do filters on a dimension table reach the fact table? | A: They propagate along relationships, from the one side to the many side by default.
3. Q: What do column predicates, ALL/REMOVEFILTERS and ALLSELECTED do inside CALCULATE? | A: Predicates replace filters on those columns, ALL/REMOVEFILTERS remove filters, ALLSELECTED restores the outer (visual-level) filters.
4. Q: Why is `ALL(FactTable)` usually not what you want? | A: It removes filters on the expanded table, so filters coming from related dimensions are removed too.

## Explanation
A **measure** like `Total Sales = SUM(Sales[Amount])` does not store a number. Power BI evaluates it again for **every cell** of every visual.

Before evaluating, Power BI collects the cell’s **filters**: selected slicer values, the row and column headers of the cell, and filters in the Filters pane. Those filters are applied to the tables they belong to (for example Product[Category] = "Bikes"), and then they **flow along relationships** from the “one” side (Product) to the “many” side (Sales). Only the Sales rows that survive are summed.

The **Total** row has fewer filters (no Category), which is why it is not always the sum of what you see — for non-additive measures like percentages it is computed afresh.

### Analogy: Asking a librarian to count books
Imagine asking a librarian: “How many pages are in our books?” The answer depends on the **request slip** you hand over. Each sticker on the slip narrows the shelves they visit: *“Year: 2024”*, *“Section: Science”*.

A Power BI visual hands the librarian a **different slip for every cell**. The cell in the “Bikes” row has an extra sticker that says *Category = Bikes*.

**CALCULATE** is you editing the slip before handing it over: peel off the Category sticker (`ALL(Product)`), or replace the Colour sticker with “Red” (`Product[Color] = "Red"`).

*Where the analogy breaks down:* The librarian walks through relationships, not shelves: a sticker on the Product “catalogue” only affects Sales because the model links them. And unlike a slip, filters can also be tables of value combinations, not only single stickers.

### In more depth
Filter context is the set of filters active when a measure is evaluated. In a star schema, filters placed on dimension columns propagate through relationships to the fact table (one → many, and many → one only when cross-filter direction is *Both*).

`CALCULATE(expression, filter1, filter2, …)` evaluates the expression in a **modified** filter context:
- **Column predicates** such as `Product[Color] = "Red"` *replace* any existing filter on that column.
- `ALL(table)` / `REMOVEFILTERS(table)` *remove* filters from a table (REMOVEFILTERS is the clearer name when used as a modifier).
- `ALL(column)` removes filters from one column only.
- `ALLSELECTED(table)` removes the filters coming from the *visual itself* (rows, columns) while keeping those from outside the visual (slicers, filter pane) — ideal for “% of what the user selected”.

This is why `DIVIDE([Total Sales], CALCULATE([Total Sales], ALL(Product)))` gives a category’s share of *all products* yet still honours a Year slicer: only Product filters were removed.

### Key terms
- **Filter context** — The set of filters applied to the data model when a DAX expression is evaluated. It comes from report interactions and from CALCULATE/CALCULATETABLE.
- **CALCULATE** — Evaluates an expression in a filter context modified by the specified filters. Boolean filter arguments replace existing filters on the same columns.
- **ALL / REMOVEFILTERS** — Return all rows of a table or all values of columns, ignoring filters. As a CALCULATE modifier, they remove filters; REMOVEFILTERS can only be used as a modifier.

### Key takeaways
- Every cell evaluates a measure in its **own filter context** (slicers + headers + filters).
- Filters on dimensions **flow along relationships** to the fact table (one → many by default).
- **CALCULATE** rewrites the filter context: predicates **replace** column filters, ALL/REMOVEFILTERS **remove**, ALLSELECTED **restores** outer filters.
- `ALL(FactTable)` removes filters on the **expanded table** — usually not what you want.
- Validate measures across **many** filter combinations, not just the current one.

## How it works inside
```mermaid
flowchart TD
  A[Slicers] --> D[Filter context of one cell]
  B[Row and column headers] --> D
  C[Filters pane] --> D
  D --> E[Filters propagate from dimensions to the fact table]
  E --> F{CALCULATE in the measure?}
  F -- Yes --> G[Replace, remove or restore filters]
  F -- No --> H[Evaluate the measure]
  G --> H
```

### Evaluating “% of All Products” for Bikes with Year = 2023
1. **Collect the cell’s filters.** Slicer: Date[Year] = 2023. Row header: Product[Category] = "Bikes".
2. **Numerator.** `[Total Sales]` under those filters. Filters flow from Date and Product to Sales; only 2023 bike rows are summed: **6,000**.
3. **Denominator: CALCULATE edits the context.** `CALCULATE([Total Sales], ALL(Product))` removes the Category filter but keeps Year = 2023.
4. **Evaluate the denominator.** All 2023 sales across products: **6,988**.
5. **Divide.** `DIVIDE(6000, 6988)` = **85.9%**. DIVIDE returns BLANK instead of an error when the denominator is 0.

### Filter context explorer
*In the old app this was an interactive visualization.* Change the Year, Region and Color slicers. Click any matrix cell to see its filter context, how CALCULATE modifies it (each numbered step), which tables and relationships carry filters, and exactly which Sales rows are aggregated.

> **Things to try.** - Select the **Bikes / % of All Products** cell and compare step 1 and step 2: which filter disappears?
> - Set the Color slicer to **Black** and look at **Red Sales**. Why is it not blank?
> - Set Color = Red, then compare **% of All Products** with **% of Selected** for Bikes.

### Under the hood
Formally, CALCULATE evaluates its filter arguments in the *original* context, performs context transition if a row context exists, then applies the filter arguments: each filter argument is a table of allowed values; filters on the same columns are overwritten, filters on other columns are intersected. Modifiers (ALL, REMOVEFILTERS, ALLSELECTED, KEEPFILTERS, USERELATIONSHIP, CROSSFILTER) change how arguments combine with the existing context.

Removing filters from a **fact** table with `ALL(Sales)` removes filters on its *expanded table* — which includes every dimension related on the one side. That is why `ALL(Sales)` also discards Year and Region filters, a frequent source of wrong totals.

### Expert detail
Real `ALLSELECTED` is defined via *shadow filter contexts* created by iterators in the query that the visual sends (SUMMARIZECOLUMNS / ROLLUPADDISSUBTOTAL). In simple visuals that equals “restore the filters outside this visual”, which is what the simulator models; inside custom iterations (e.g. a measure that calls ALLSELECTED from within SUMX over the same column) results differ and should be tested with DAX Studio.

Also note *auto-exist*: when filters on two columns of the same table are applied together in a SUMMARIZECOLUMNS query, only existing combinations are kept, which can make a later `ALL(column)` produce surprising results. Prefer filtering dimension columns and keep the model a clean star to keep semantics predictable.

### Expanded tables, explained
Every table in DAX has an **expanded table**: the table itself plus all columns of tables reachable by following many-to-one relationships. Sales’ expanded table contains Product, Store and Date columns; Product’s expanded table contains only Product.

A filter on a column *filters every expanded table that contains that column*. That is the formal reason a filter on Product[Category] reduces Sales (Sales’ expanded table contains Product[Category]) but a filter on Sales does not reduce Product. It is also why `ALL(Sales)` removes Date and Store filters: they are columns of Sales’ expanded table.

## Best practices and real examples
### Practical example: three share-of-total measures
**Share measures.dax**

```dax
-- Share of every product, still filtered by slicers on other tables
% of All Products =
DIVIDE ( [Total Sales], CALCULATE ( [Total Sales], REMOVEFILTERS ( Product ) ) )

-- Share of what the user selected in slicers (100% across the visible rows)
% of Selected Products =
DIVIDE ( [Total Sales], CALCULATE ( [Total Sales], ALLSELECTED ( Product ) ) )

-- Share of the whole company, ignoring every slicer except Date
% of Company (Period) =
DIVIDE ( [Total Sales], CALCULATE ( [Total Sales], REMOVEFILTERS ( Product ), REMOVEFILTERS ( Store ) ) )
```

Each denominator removes a *different* set of filters. Choosing the set is a business decision — write it down in the measure description.

### Where filter context decisions matter
- **Market share** and **mix** analysis (share of category, region or channel).
- **Contribution to growth** reports where the denominator must stay fixed while rows change.
- **Benchmark** columns (“company average”) next to filtered values.
- **Row-level security** — RLS is itself a filter context applied to every query.

### Design and performance implications
> **Boolean filters are cheap; FILTER over tables can be expensive.** `CALCULATE([Sales], Product[Color] = "Red")` is internally a filter over the *column* values, which the storage engine handles efficiently. `CALCULATE([Sales], FILTER(Sales, …))` iterates the whole fact table and is a common cause of slow reports. Filter columns, not tables, whenever possible.

### Debugging: Region slicer breaks the market-share measure

**Symptom.** With no slicers, the “% of All Products” column adds up to 100%. When the user selects Region = North, the Bikes share jumps to 54% and the column total shows 61%.

```dax
% of All Products =
DIVIDE ( [Total Sales], CALCULATE ( [Total Sales], ALL ( Sales ) ) )
```

**Investigation.**
1. Evaluate the denominator alone in a card visual with Region = North: it shows 16,820 — the unfiltered company total.
2. The numerator for Bikes with Region = North is 9,150; 9,150 / 16,820 = 54%.
3. Recall that ALL(Sales) removes filters from the expanded Sales table, which includes the Store table.

**Root cause.** The denominator ignores the Region slicer because `ALL(Sales)` removes filters from every table related to Sales on the one side (Store, Date, Product).

**Fix.** Use `CALCULATE([Total Sales], REMOVEFILTERS(Product))`. With Region = North the denominator becomes 10,229 and the shares add up to 100% again.

### Scenario: The executive YoY revenue mismatch

The CFO says the dashboard shows **Revenue = 9,832** for 2024 but **Revenue PY** is *(blank)* for every year, so the YoY % card shows nothing. Finance expects PY for 2024 to be 6,988. The report's Year slicer uses `'Calendar'[Year]`, and the measure is `Revenue PY = CALCULATE([Total Sales], SAMEPERIODLASTYEAR(Sales[OrderDate]))`.

- **What do you inspect first?** Which date column the time-intelligence function uses, and whether Calendar is related to Sales and marked as a date table — a blank PY in every year points at conflicting date filters, not at the data.
- **Why is PY blank?** The shifted 2023 dates filter Sales[OrderDate], but the slicer’s Calendar[Year] = 2024 filter still reaches Sales through the relationship — no row satisfies both — two filters on different columns intersect, leaving an empty set.
- **What is the robust fix?** Use SAMEPERIODLASTYEAR('Calendar'[Date]) on a contiguous Calendar marked as a date table, then validate PY against finance’s 6,988 — on a marked date table, the shifted date filter replaces the other Calendar filters, and you validate against an independent number.

Time-intelligence functions should shift filters on the date table’s date column. Applying them to a fact-table date column leaves the slicer’s date-table filter in place and the two filters intersect to nothing. Model first, formula second, then validate against an independent source.

### Lab: Build measures that survive every filter
*In the old app this was a hands-on lab where you edited code in a sandbox and automated checks graded it.*

## Gotchas
- **Using ALL(Sales) to get a “grand total”.** `ALL(Sales)` removes filters on Sales’ expanded table, including Date and Store, so a Year slicer stops working in the denominator. Fix: Remove filters only from the dimension you want to ignore: `REMOVEFILTERS(Product)`.
- **Expecting the Total row to be the sum of rows.** Each cell, including totals, is evaluated in its own filter context. For ratios and distinct counts the total is not the sum. Fix: Decide what the total should mean and, if necessary, write it explicitly (e.g. with ISINSCOPE).
- **Filtering the fact table instead of the dimension.** Filters on Sales do not flow to dimensions (single direction), so slicers built on fact columns behave unexpectedly. Fix: Slice by dimension columns; keep fact tables for keys and numbers.
- **Turning on bidirectional filtering “to make it work”.** Bidirectional relationships can create ambiguous paths and slow models. Fix: Prefer single direction; use CROSSFILTER inside a specific measure when needed.

## Related
- Star schemas (not written yet, power-bi/data-modelling/star-schema.md) (prerequisite)
- Filter direction (not written yet, power-bi/data-modelling/filter-direction.md)
- [Row context, iterators and context transition](power-bi/dax-evaluation-contexts/row-context-and-iterators.md) (next) — The other half of DAX evaluation.
- Time intelligence (not written yet, power-bi/advanced-dax/time-intelligence.md)
- Practice project in the old app: retail sales dashboard — Build these measures in Power BI Desktop on the same sample data.

## Sources
- [DAX overview — Context](https://learn.microsoft.com/dax/dax-overview#context) — Microsoft Learn
- [CALCULATE function (DAX)](https://learn.microsoft.com/dax/calculate-function-dax) — Microsoft Learn
- [ALL function (DAX)](https://learn.microsoft.com/dax/all-function-dax) — Microsoft Learn
- [REMOVEFILTERS function (DAX)](https://learn.microsoft.com/dax/removefilters-function-dax) — Microsoft Learn
- [ALLSELECTED function (DAX)](https://learn.microsoft.com/dax/allselected-function-dax) — Microsoft Learn
- [Understand star schema and the importance for Power BI](https://learn.microsoft.com/power-bi/guidance/star-schema) — Microsoft Learn
- [Model relationships in Power BI Desktop](https://learn.microsoft.com/power-bi/transform-model/desktop-relationships-understand) — Microsoft Learn

## My notes

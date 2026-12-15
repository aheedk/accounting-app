# Report customization — Design Spec

**Status:**
- Implemented 2026-12-14 for the Profit and Loss (migration `0122`).
- Extended 2026-12-15 to the Balance Sheet, with filters, number format, header/footer and accountant-only saving (migration `0123`).

This comes from Faizan's 12-09 video, items 124 and 125:
- QuickBooks' **Customize** panel on a report, so a report can be set up the way a client asks for it.
- **Save customization**, so it can be opened again.

His example is a client's P&L with several periods, year to date, last year's year to date, and percentages.

The General Ledger and A/R and A/P Aging are next, after feedback on this round. The preset P&L pages (Quarterly, % of Income, YTD Comparison) stay as they are.

## What it does

The P&L and Balance Sheet pages each have a **Customize** button. One panel (`pages/reports/ReportCustomize.tsx`) serves both reports:

- **Report period and columns:**
  - A date range: This month, This quarter, This year, This year to date, Last month, Last quarter, Last year, Last year to date, or Custom dates.
  - "Display columns by": Total only, Months, Quarters or Years.
  - On the Balance Sheet, a column is the **balance at the end of** that period. The range's end is the as-of date.
- **Compare another period:**
  - Previous period (PP) and Previous year (PY), each with an optional $ change and % change.
  - P&L only: Year-to-date and Previous year-to-date. The Balance Sheet has no YTD, since a balance is already "to date".
- **Percentages:**
  - P&L: % of Income.
  - Balance Sheet: % of Column. An asset line is a % of total assets; a liability or equity line is a % of total liabilities and equity.
- **Number format:**
  - Divide by 1,000 (the heading then says "Amounts in thousands").
  - Hide cents.
  - Negatives in parentheses.
  - Negatives in red.
  - Hide zero rows.
  - All are off by default except Hide zero rows.
- **Filters:**
  - Customer, Vendor and Class, each a multi-select with a search box.
  - A transaction must match every filter that is set (AND).
  - The heading shows "Filtered by: Acme Corp, Consulting".
  - There is no Location filter.
- **Header and footer:**
  - Company name: on by default.
  - Date prepared: on by default ("Date prepared: Dec 15, 2026").
  - A free-text footer note.
  - The report title and dates are always shown. There is no firm name or logo for now.

The report shows one column per month, quarter or year. Each period is followed, in QuickBooks' order, by:
- its % column;
- its PP column and its PY column, each followed by its $ and % change;
- its YTD and YTD (PY) columns (P&L only).

The P&L then adds a Total column.

Amounts click through to the General Ledger. The Balance Sheet's Net Income YTD line has no account behind it, so it has no link.

Excel export and print both follow the columns shown, the number format and the heading and footer.
- In Excel, amounts stay real numbers with a matching cell format, for example `#,##0;[Red](#,##0)`.
- The report states which of its columns are amounts (`ExportMeta.amountColumns`). Without cents, amounts can't otherwise be told from counts.
- The PDF export (`buildPdf`) is not updated. Neither report page offers it.

**Save customization** asks for a name and saves every option above, including filters, format and header. Saving again under the same name replaces that saved report.

Saved reports appear:
- in a dropdown on each report's page;
- under **Customized reports** on Reports → Custom reports, which links to `/reports/pnl?view=<id>` or `/reports/balance-sheet?view=<id>`.

A saved report keeps its *range*, not its dates: "This year to date" opened next month covers next month's dates. A Custom-dates report keeps its dates.

**Permissions:**
- Saved reports are shared by everyone in the company; there are no private ones.
- Accountants and firm admins can save, replace and delete them.
- Staff, viewers and custom roles at those levels can open saved reports and customize the report in front of them. The Save button and the delete icon are hidden from them, and the API refuses them (`requireMinRole('accountant')`).

## How

- **Columns are worked out on the web side.** `pages/reports/pnlColumns.ts` and `bsColumns.ts` are pure modules with their own tests. They work out:
  - which periods (or as-of dates);
  - the labels;
  - each row's value per column.
- **The number format** lives in `reportFormat.ts`.
- **The panel's state** lives in `reportCustomization.ts`: options, saved reports, filter choices and the heading lines.
- **Periods follow the business's fiscal year start month.** Quarters and years are fiscal, and YTD runs from the start of the fiscal year containing the column's end date.
- **Previous period** is the period of the same length just before: the month before a month, and the 3 months before a quarter. A range that isn't whole months is shifted back by its number of days.
- **Previous year** is the same dates a year earlier, and a month's end stays a month's end (Feb 29 becomes Feb 28).
- **Column endpoints** (at most 60 periods or dates each):
  - `GET /reports/pnl/columns?periods=start_end,…` returns one P&L per period.
  - `GET /reports/balance-sheet/columns?dates=YYYY-MM-DD,…` returns one Balance Sheet per date.
  - Both take `customer_ids`, `vendor_ids` and `class_names` (comma-separated).
  - Rows are every account that appears in any column, so a month with nothing in an account shows 0 rather than losing the row.
- **Filters** (`services/reports/reportFilters.ts`) work on the ledger lines:
  - **Class** is `journal_entry_lines.class_name`, matched case-insensitively.
  - **Customer:**
    - an entry whose source document belongs to the customer: invoice, payment, credit memo, an expense's customer, or a check to them;
    - or a line or payee named the same.
  - **Vendor:**
    - a bill, bill payment, vendor credit, an expense's vendor, or a check to them;
    - or a line or payee named the same.
  - `GET /reports/filter-options` lists the customers, vendors and classes in use.
  - A filtered Balance Sheet isn't expected to balance, so its "In balance" banner is hidden.
- **$ change** is the column minus its comparison.
- **% change** is the $ change divided by the size of the comparison amount. It is left blank when the comparison is 0.
- **% of Income or % of Column** is left blank when the total is 0.
- **Saved reports:**
  - Stored in the `report_views` table: business, report (`pnl` or `balance_sheet`), name, options as JSON, and owner. Names are unique per business and report.
  - Routes:
    - `GET /reports/views?report=` (open to anyone who can read reports);
    - `POST /reports/views` (accountant and up; saving under an existing name replaces that report);
    - `DELETE /reports/views/:id` (accountant and up).
  - The routes are under the `reports` area for custom roles.
  - Audit actions: `report_view.save`, `report_view.delete`.
  - Options saved before filters, format or header existed are read with those groups' defaults.
- **The plain one-column report** is unchanged when nothing is customized. Its header and footer settings still apply.

## Decisions

- **A new table, not `custom_report_definitions`.** That table holds the Custom reports builder's definitions (accounts, a group-by, debit/credit columns). Its page reads them as that shape, so mixing a second shape into it would break that page.
- **Customer and vendor are traced through source documents.** Invoices and bills don't name the customer on each ledger line, so a name-only match would miss most of their activity.
- **"Full access, Basic access, View only"** in the request are mapped to this app's staff and viewer tiers. Custom roles act at their level in the reports area.
- **Not built from QuickBooks' panel:**
  - the Location filter (not wanted);
  - firm name and logo (not for now);
  - rows by customer or vendor.

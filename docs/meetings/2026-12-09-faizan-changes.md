# Faizan's changes — 12-09

What Faizan asked for on 12-09, from the transcript of his screen recording, with a first look at
the code for each item. Item numbers carry on from the earlier meeting notes, which ended at 121.

**Status 12-15:** 123, 124 and 125 are built; 124 now covers the P&L and the Balance Sheet, and the General Ledger and A/R and A/P Aging wait for feedback. 122 is in LedgerFlow, which isn't in this repo, so it's with Aheed.

**Two things block work, so they come first (122 and 123).** Clients can't be added to LedgerFlow,
and a journal-entry import with a 0 in the amount column is refused. Most of the video, though, is
about 124: QuickBooks-style report customization.

## Bugs

- [ ] **122 — LedgerFlow: can't add a client.**
  - **Where:** LedgerFlow → add client, and the Excel client import.
  - **What he saw:**
    - Saving a new client fails with **"Could not save client information."**
    - Importing clients from the Excel template gives the same error, even with every column filled in the template's format.
    - He already reported it in the WhatsApp group.
  - **First look:**
    - That message isn't in this repo. LedgerFlow is its own project, the general ledger app Aheed moved off Base44 (see [10-16](./2026-10-16-follow-ups.md)).
    - Since the form and the import both fail, the cause is probably on the server's save, not in either form. Reading the LedgerFlow API log when he clicks Save will show it.
    - **Owner: Aheed.**
  - **12-14: not fixable from this repo.** The LedgerFlow code isn't here. Aheed needs to read the LedgerFlow API log for the failing save.

- [x] **123 — Journal-entry import refuses a 0 amount.**
  - **Where:** Company import from QuickBooks → journal entries.
  - **What he saw:**
    - When a line has **0** in an amount column, the file isn't read and the import shows an error.
    - Today his team has to delete every zero from the journal entries by hand before the file will go in.
    - He wants the zeros accepted, so the file can be uploaded as QuickBooks exports it.
  - **First look:**
    - The ledger import already leaves out a line whose debit and credit are both zero (`qbLedger.ts:138`), and reports how many it skipped.
    - So the refusal must happen earlier: reading a `0`, `0.00` or `$0.00` cell, or a blank one next to it.
    - Reproduce it with one of his exported files.
    - Fix: read a zero as zero, and keep skipping all-zero lines with a note, rather than refusing the file.
    - He hasn't moved a client yet. He'll record a video when he does.
  - **Fixed 12-14:**
    - **Cause:** the import did skip all-zero lines, but only after it had looked up every line's account. A zero line on an account the books don't have, or can't post to (common on $0 invoice and item lines in QuickBooks' Journal report), failed the whole file.
    - **Server:** zero lines are now dropped before the account lookup (`qbLedger.ts`, `importHistory`).
    - **File reader:** a line with 0 or blank on both sides is now left out (`parseJournal` in `apps/web/src/lib/qbImport.ts`). A transaction made only of zero lines, such as a $0 invoice, is left out with a note saying how many.
    - **Tests:** new cases in `qbImport.test.ts` (web) and `tests/integration/qbImport.test.ts` (API). Both suites pass, as does the typecheck.
    - **Not yet confirmed against one of his own files.** Recheck when his team moves the first client.

## Changes

- [x] **124 — Customize any report, as in QuickBooks.**
  - **Where:** Reports, every report.
  - **What he wants:**
    - A **Customize** button on every report, with the same options QuickBooks has, so a report can be set up the way a client asks for it.
    - His example is one client's P&L:
      - several periods side by side
      - year to date
      - the previous year's year to date
      - percentage columns
    - Our built-in report layouts are good, but there's no way to change them.
  - **First look:**
    - Reports already have a **Customize** button, but it only hides and shows columns (`StandardReport.tsx:199`).
    - QuickBooks' Customize panel also has:
      - **Rows/columns:** columns by month, quarter or year; comparison columns for the previous period and previous year, with $ and % change; % of income / % of row / % of column; year to date.
      - **Filters.**
      - **Header/footer.**
      - **Number format.**
      - **Saving the customized report.**
    - This is a feature, not a fix: it needs its own spec, starting with P&L and Balance Sheet.

  - **Built 12-14, for the P&L** (spec: [report customization](../specs/2026-12-14-report-customization-design.md)):
    - A **Customize** button on the P&L opens a panel:
      - the date range (This month … Last year to date, or custom dates);
      - Display columns by: Total, Months, Quarters or Years;
      - Previous period and Previous year, each with $ change and % change;
      - Year-to-date and Previous year-to-date;
      - % of Income.
    - His client's layout works: months + YTD + YTD (PY) + % of Income.
    - Excel export and print follow the columns shown. Amounts still click through to the General Ledger for that column's dates.
    - **Tests:** column logic 5, API 3, and all 78 report page tests pass.
  - **Added 12-15:**
    - **Balance Sheet:**
      - The same panel.
      - Each column is the balance at the period's end.
      - PP and PY with $ and % change.
      - % of Column (of total assets, or of total liabilities and equity).
      - No YTD.
    - **Filters on both reports:**
      - Customer, Vendor and Class multi-selects with search, combined with AND.
      - A "Filtered by: …" line under the title.
    - **Number format:**
      - Divide by 1,000 (with "Amounts in thousands"), hide cents, negatives in parentheses, negatives in red, hide zero rows.
      - Only hide zero rows is on by default.
    - **Header and footer:**
      - Company name and Date prepared (both on by default).
      - A footer note.
    - All of these are saved with the customization, and Excel and print follow them.
    - **Not yet:**
      - the General Ledger and A/R and A/P Aging (waiting for feedback);
      - the PDF export (neither page offers it).
    - **Tests:** Balance Sheet and number format 6, API 5, report page and export tests 102.

- [x] **125 — Save a customized report for reuse (part of 124).**
  - **Where:** Reports.
  - **What he wants:**
    - Implied by 124: the client's P&L layout should be set up once and reopened, not rebuilt every month.
  - **First look:**
    - QuickBooks has **Save customization** and a **Custom reports** tab.
    - We have a Custom reports page (its own report builder), but nothing saves a report's customization.
    - Decide when writing 124's spec.
  - **Built 12-14:**
    - **Save customization** names the report.
    - Saving again under the same name replaces it.
    - Saved reports show in a dropdown on the P&L and under **Customized reports** on Reports → Custom reports.
    - A saved report keeps its range ("This year to date"), not fixed dates, so it is current whenever it's opened.
    - Migration `0122` (the `report_views` table).
    - **12-15:**
      - Balance Sheet reports save too (migration `0123`).
      - Saved reports are shared by the whole company.
      - Only accountants and firm admins can save or delete them; the button and delete icon are hidden for everyone else, who can still open them and customize for the moment.

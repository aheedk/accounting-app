# Faizan's changes — 12-09

What Faizan asked for on 12-09, from the transcript of his screen recording, with a first look at
the code for each item. Item numbers carry on from the earlier meeting notes, which ended at 121.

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

- [ ] **123 — Journal-entry import refuses a 0 amount.**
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

## Changes

- [ ] **124 — Customize any report, as in QuickBooks.**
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

- [ ] **125 — Save a customized report for reuse (part of 124).**
  - **Where:** Reports.
  - **What he wants:**
    - Implied by 124: the client's P&L layout should be set up once and reopened, not rebuilt every month.
  - **First look:**
    - QuickBooks has **Save customization** and a **Custom reports** tab.
    - We have neither.
    - Decide when writing 124's spec.

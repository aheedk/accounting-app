# What's left, and what to work on next — 2026-11-11

Where things stand after the move to Azure and Supabase (11-08), custom roles
(11-09) and Asif starting to make the firm's logins (11-09). Item numbers carry on
from [`2026-11-05-faizan-changes.md`](./2026-11-05-faizan-changes.md) (which ended
at 111). Items still open in [`2026-10-25-follow-ups.md`](./2026-10-25-follow-ups.md)
keep their numbers there and are listed here so the open work is in one place.

## Left from the move to Azure (Aheed)

| # | What |
|---|---|
| 112 | **Stop Railway's API**: remove the deployment, keep the project about two weeks as the way back. Around **11-22**: take `railway.json`, `nixpacks.toml` and `apps/web/netlify.toml` out of the repo, and update `docs/guides/recovery-plan.md` and `docs/guides/backups.md` for Azure and Supabase |
| 113 | **Riham's phone build** with `EXPO_PUBLIC_API_URL` set to the Azure API (`https://khanarndt-accounting-api-g2fjghhefjdrgcfm.eastus-01.azurewebsites.net`). Until then the phone app still calls Railway |
| 114 | **A copy of the secrets outside Azure**, `FIELD_ENCRYPTION_KEY` above all, in the firm's password manager. Carried from the 10-25 meeting; not reached in the demo |
| 96 | **The sign-in pass on the live site**, with one of Asif's new logins: choosing its own password, a role taken away, being made to set up the second step |

## Before moving real clients

| # | What | Who |
|---|---|---|
| 115 | **Try the QuickBooks import on one real client's exports.** It has only been tried on made-up exports (Maple Street Bakery, `apps/web/src/lib/qbImport.fixtures.ts`). The column names are QuickBooks' as we understand them; where a real export differs, the reader is fixed before the rest move. Spec: [`../specs/2026-10-28-quickbooks-import-design.md`](../specs/2026-10-28-quickbooks-import-design.md) | Faizan or Asif exports, Aheed |
| 116 | **Payroll year-to-date.** The import cannot bring each employee's pay and taxes so far this year (for W-2s and wage limits); nothing in the payroll code takes them. Either keep payroll clients' payroll in QuickBooks until January 1, or build that import | Firm decides, Aheed |

## Waiting on Faizan or the firm

| # | What | Who |
|---|---|---|
| 95 | Test the reconciliation on a client whose books are complete for the period | Faizan |
| 44 | A card payment "waiting for the bank statement": test both orders on a real client | Faizan |
| 84 | Which account showed as a liability on the P&L, and on which client | Faizan |
| 90 | Which screen the bank was missing from, and the bank account's name | Faizan |
| 36 | The check stock the firm prints on, and a test print lined up against it | Faizan, Aheed |
| 37 | Whether year end should also post a closing entry | Faizan |
| 11 | What "make recurring" on a bank deposit should do, then test it | Faizan, Riham |
| 17 | Three decisions from the app audit (items 11–13 of [`../qa/2026-09-28-app-audit.md`](../qa/2026-09-28-app-audit.md)): a naming question, which Contractors page to keep, whether to merge the two rule systems | Firm |
| 111 | Search in every report, or the General Ledger only (done), and whether Ctrl+F should open the app's search | Faizan |

## What can be built next

In the order suggested.

| # | What | Needs |
|---|---|---|
| 47 | **Email from the app.** Unlocks logins that arrive by email (today the firm admin passes on a one-time password), "forgot password" links, and emailing invoices to customers | Asif registers the app with Google or Microsoft in the firm's name |
| 117 | **The phone app and custom roles.** The phone app's menu follows the built-in role (`apps/mobile/lib/roleAccess.ts`), so a login with a custom role is shown Staff's menu, and the API refuses the areas the role has at No access. It should use `roleForPage` from `packages/shared/src/permissions.ts` as the web app does | Nothing |
| 118 | **The phone app's first-sign-in steps.** Nothing in `apps/mobile` reads `setup_required`, so it has no screens for choosing your own password or the second step. Until it does, a new login signs in on the website first. To check: what the phone does for a login with two-step on | Nothing |
| 116 | Payroll year-to-date import (above), if the firm wants payroll clients moved before January 1 | Firm decides |
| 119 | **Match suggestions on bank lines**: suggest the invoice, bill or entry a bank line probably is, by amount, date and payee (in [`../backlog.md`](../backlog.md)) | Nothing |
| 120 | Phone app: swipe to approve in the AI inbox, and the real app icon | The firm's logo, for the icon |
| 121 | Numbering settings for bills, purchase orders and sales orders; late fees, deposits and discounts in Sales settings (in [`../backlog.md`](../backlog.md)) | Nothing |

## Later, needing outside accounts

From the 10-25 meeting's "Later" list: live bank feeds (Plaid, 20 and 21), a
"Pay now" link on invoices (Stripe, 79), paying bills from the app (80), and
signing in with Google or Microsoft (26).

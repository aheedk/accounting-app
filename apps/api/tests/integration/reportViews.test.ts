// The P&L by column, and saved customizations.
// Spec: docs/specs/2026-12-14-report-customization-design.md
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { schemas } from '@accounting/shared';
import { startTestDb, stopTestDb, truncateAll, type TestDb } from '../helpers/testDb.js';
import { makeFirm, makeBusiness, makeUser, seedYearPeriods, seedCoa } from '../helpers/factories.js';
import * as ledger from '../../src/services/core/ledgerService.js';
import { profitLossColumns, balanceSheetColumns, saveView, listViews, deleteView } from '../../src/services/reports/reportViewService.js';
import { filterOptions } from '../../src/services/reports/reportFilters.js';
import { makeCustomer } from '../helpers/factories.js';
import type { ServiceCtx } from '../../src/lib/ctx.js';

const meta = { request_id: '00000000-0000-0000-0000-0000000000aa', ip_address: '127.0.0.1', user_agent: 'vitest' };
const OPTIONS = schemas.pnlCustomizationSchema.parse({
  range: 'this_year_to_date', columns_by: 'month', previous_period: false, previous_year: true,
  dollar_change: true, percent_change: true, year_to_date: true, previous_year_to_date: true, percent_of_income: false,
});

describe('report customization', () => {
  let t: TestDb;
  let ctx: ServiceCtx;
  let bizId: string;
  beforeAll(async () => { t = await startTestDb(); });
  afterAll(async () => { await stopTestDb(); });
  beforeEach(async () => {
    await truncateAll(t.db);
    const firm = await makeFirm(t.db);
    const user = await makeUser(t.db, firm.id, { role: 'accountant' });
    bizId = (await makeBusiness(t.db, firm.id)).id;
    ctx = { user_id: user.id, firm_id: firm.id, business_id: bizId, effective_role: 'accountant', ...meta };
  });

  it('runs one P&L per period, in the order asked', async () => {
    await seedYearPeriods(t.db, bizId, 2026);
    await seedCoa(t.db, bizId);
    const acct = (code: string) => t.db.selectFrom('chart_of_accounts').select('id').where('business_id', '=', bizId).where('code', '=', code).executeTakeFirstOrThrow();
    const cash = await acct('1020'); const revenue = await acct('4010');
    for (const [date, amount] of [['2026-01-10', '100.0000'], ['2026-02-10', '250.0000']] as const) {
      await t.db.transaction().execute(trx => ledger.postJournalEntry(trx, ctx, {
        business_id: bizId, entry_date: date, source_type: 'manual', memo: null,
        lines: [{ account_id: cash.id, debit: amount, credit: '0.0000', memo: null }, { account_id: revenue.id, debit: '0.0000', credit: amount, memo: null }],
      }));
    }
    const reports = await profitLossColumns(t.db, bizId, [
      { start: '2026-02-01', end: '2026-02-28' }, { start: '2026-01-01', end: '2026-01-31' }, { start: '2026-01-01', end: '2026-02-28' },
    ]);
    expect(reports.map(r => Number(r.net_income))).toEqual([250, 100, 350]);
  });

  it('reads periods from the query, and refuses a bad one', () => {
    expect(schemas.pnlColumnsQuerySchema.parse({ periods: '2026-01-01_2026-01-31,2026-02-01_2026-02-28' }).periods).toHaveLength(2);
    expect(schemas.pnlColumnsQuerySchema.safeParse({ periods: '2026-02-01_2026-01-01' }).success).toBe(false);
    expect(schemas.pnlColumnsQuerySchema.safeParse({ periods: '' }).success).toBe(false);
  });

  it('saves a customization by name, replaces it under the same name, and deletes it', async () => {
    const first = await t.db.transaction().execute(trx => saveView(trx, ctx, { report: 'pnl', name: 'Client P&L', options: OPTIONS }));
    await t.db.transaction().execute(trx => saveView(trx, ctx, { report: 'pnl', name: 'Client P&L', options: { ...OPTIONS, percent_of_income: true } }));
    const list = await listViews(t.db, bizId, 'pnl');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: first.id, name: 'Client P&L', options: { percent_of_income: true } });

    await t.db.transaction().execute(trx => deleteView(trx, ctx, first.id));
    expect(await listViews(t.db, bizId, 'pnl')).toEqual([]);
    const audit = await t.db.selectFrom('audit_logs').select('action').where('entity_type', '=', 'report_view').execute();
    expect(audit.map(a => a.action).sort()).toEqual(['report_view.delete', 'report_view.save', 'report_view.save']);
  });

  it('runs a balance sheet per date, and filters both reports by customer and class', async () => {
    await seedYearPeriods(t.db, bizId, 2026);
    await seedCoa(t.db, bizId);
    const acme = await makeCustomer(t.db, bizId, { name: 'Acme Corp' });
    const acct = (code: string) => t.db.selectFrom('chart_of_accounts').select('id').where('business_id', '=', bizId).where('code', '=', code).executeTakeFirstOrThrow();
    const cash = await acct('1020'); const revenue = await acct('4010');
    const post = (date: string, amount: string, name: string | null, cls: string | null) => t.db.transaction().execute(trx => ledger.postJournalEntry(trx, ctx, {
      business_id: bizId, entry_date: date, source_type: 'manual', memo: null,
      lines: [
        { account_id: cash.id, debit: amount, credit: '0.0000', memo: null, name, class_name: cls },
        { account_id: revenue.id, debit: '0.0000', credit: amount, memo: null, name, class_name: cls },
      ],
    }));
    await post('2026-01-10', '100.0000', 'Acme Corp', 'Consulting');
    await post('2026-02-10', '250.0000', 'Someone else', 'Consulting');
    await post('2026-02-12', '40.0000', 'acme corp', 'Audit');

    const sheets = await balanceSheetColumns(t.db, bizId, ['2026-01-31', '2026-02-28']);
    expect(sheets.map(r => Number(r.assets_total))).toEqual([100, 390]);

    const acmeOnly = await profitLossColumns(t.db, bizId, [{ start: '2026-01-01', end: '2026-02-28' }], { customer_ids: [acme.id] });
    expect(Number(acmeOnly[0]!.net_income)).toBe(140); // matched by name, any case
    const acmeConsulting = await profitLossColumns(t.db, bizId, [{ start: '2026-01-01', end: '2026-02-28' }], { customer_ids: [acme.id], class_names: ['Consulting'] });
    expect(Number(acmeConsulting[0]!.net_income)).toBe(100); // AND of both filters
    const filteredSheet = await balanceSheetColumns(t.db, bizId, ['2026-02-28'], { class_names: ['Audit'] });
    expect(Number(filteredSheet[0]!.assets_total)).toBe(40);

    const options = await filterOptions(t.db, bizId);
    expect(options.classes).toEqual(['Audit', 'Consulting']);
    expect(options.customers.map(c => c.name)).toContain('Acme Corp');
  });

  it('keeps P&L and Balance Sheet saved reports apart, and opens one saved before filters existed', async () => {
    await t.db.transaction().execute(trx => saveView(trx, ctx, { report: 'balance_sheet', name: 'Month ends', options: { ...OPTIONS, percent_of_column: true } }));
    await t.db.insertInto('report_views').values({
      business_id: bizId, report: 'pnl', name: 'Old one', owner_user_id: ctx.user_id,
      options: JSON.stringify({ range: 'this_month', columns_by: 'total', previous_period: false, previous_year: false, dollar_change: false, percent_change: false, year_to_date: false, previous_year_to_date: false, percent_of_income: false }),
    }).execute();
    expect((await listViews(t.db, bizId, 'balance_sheet')).map(v => v.name)).toEqual(['Month ends']);
    const old = await listViews(t.db, bizId, 'pnl');
    expect(old[0]!.options.number_format.hide_zero_rows).toBe(true);
    expect(old[0]!.options.filters.customer_ids).toEqual([]);
  });
});

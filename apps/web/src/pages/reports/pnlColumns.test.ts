import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CUSTOMIZATION, buildColumns, multiColumnRows, periodLabel, periodsToFetch, previousPeriod, previousYear,
  resolveRange, splitRange, type PnlCustomization,
} from './pnlColumns';
import type { PnlReport } from './pnlLayout';

const opts = (o: Partial<PnlCustomization>): PnlCustomization => ({ ...DEFAULT_CUSTOMIZATION, ...o });

const report = (start: string, end: string, sales: string, rent: string): PnlReport => ({
  period_start: start, period_end: end,
  revenue_lines: Number(sales) ? [{ account_id: 's', account_code: '4000', account_name: 'Sales', amount: sales, section: 'income' }] : [],
  revenue_total: sales, income_total: sales,
  expense_lines: [{ account_id: 'r', account_code: '6000', account_name: 'Rent', amount: rent, section: 'operating' }],
  expense_total: rent, operating_expenses_total: rent, cogs_total: '0',
  gross_profit: sales, operating_income: String(Number(sales) - Number(rent)),
  other_income_total: '0', other_expenses_total: '0', net_other_income: '0', net_income: String(Number(sales) - Number(rent)),
});

describe('P&L customization', () => {
  it('reads date ranges against today and the fiscal year', () => {
    expect(resolveRange(opts({ range: 'this_year_to_date' }), '2026-12-14', 1)).toEqual({ start: '2026-01-01', end: '2026-12-14' });
    expect(resolveRange(opts({ range: 'last_month' }), '2026-03-15', 1)).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(resolveRange(opts({ range: 'this_quarter' }), '2026-12-14', 1)).toEqual({ start: '2026-10-01', end: '2026-12-31' });
    // A July fiscal year: "this year" is Jul 2026 – Jun 2027.
    expect(resolveRange(opts({ range: 'this_year' }), '2026-12-14', 7)).toEqual({ start: '2026-07-01', end: '2027-06-30' });
    expect(resolveRange(opts({ range: 'last_year_to_date' }), '2026-12-14', 1)).toEqual({ start: '2025-01-01', end: '2025-12-14' });
  });

  it('splits by month and quarter, cut to the range', () => {
    expect(splitRange({ start: '2026-01-15', end: '2026-03-10' }, 'month', 1).map(periodLabel))
      .toEqual(['Jan 15, 2026 – Jan 31, 2026', 'Feb 2026', 'Mar 1, 2026 – Mar 10, 2026']);
    expect(splitRange({ start: '2026-01-01', end: '2026-12-31' }, 'quarter', 1).map(periodLabel))
      .toEqual(['Jan – Mar 2026', 'Apr – Jun 2026', 'Jul – Sep 2026', 'Oct – Dec 2026']);
  });

  it('finds the previous period and the previous year', () => {
    expect(previousPeriod({ start: '2026-03-01', end: '2026-03-31' })).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(previousPeriod({ start: '2026-04-01', end: '2026-06-30' })).toEqual({ start: '2026-01-01', end: '2026-03-31' });
    expect(previousPeriod({ start: '2026-03-10', end: '2026-03-19' })).toEqual({ start: '2026-02-28', end: '2026-03-09' });
    expect(previousYear({ start: '2024-02-01', end: '2024-02-29' })).toEqual({ start: '2023-02-01', end: '2023-02-28' });
  });

  it("builds Faizan's client P&L: months, YTD, last year's YTD, % of income", () => {
    const cols = buildColumns(opts({ columns_by: 'month', year_to_date: true, previous_year_to_date: true, percent_of_income: true }),
      { start: '2026-01-01', end: '2026-02-28' }, 1);
    expect(cols.map(c => c.label)).toEqual([
      'Jan 2026', '% of Income', 'YTD', '% of Income', 'YTD (PY)', '% of Income',
      'Feb 2026', '% of Income', 'YTD', '% of Income', 'YTD (PY)', '% of Income',
      'Total', '% of Income', 'YTD', '% of Income', 'YTD (PY)', '% of Income',
    ]);
    // Feb's YTD and the Total are the same dates: asked for once.
    expect(periodsToFetch(cols)).toHaveLength(5);
  });

  it('fills each column, with 0 for an account that had nothing that period, and the changes', () => {
    const cols = buildColumns(opts({ previous_year: true, dollar_change: true, percent_change: true, percent_of_income: true }),
      { start: '2026-01-01', end: '2026-01-31' }, 1);
    const rows = multiColumnRows(cols, [report('2026-01-01', '2026-01-31', '1000', '200'), report('2025-01-01', '2025-01-31', '0', '100')]);
    const keys = Object.fromEntries(cols.map(c => [c.label, c.key]));
    const sales = rows.find(r => r.row.kind === 'line' && r.row.line.account_name === 'Sales')!;
    expect(sales.values[keys['Total']!]).toBe('1000');
    expect(sales.values[keys['Jan 2025 (PY)']!]).toBe('0');
    const rent = rows.find(r => r.row.kind === 'line' && r.row.line.account_name === 'Rent')!;
    expect(rent.values[keys['$ Change']!]).toBe('100.00');
    expect(rent.values[keys['% Change']!]).toBe(100);
    const net = rows.find(r => r.row.kind === 'result' && r.row.label === 'NET INCOME')!;
    expect(net.values[cols[1]!.key]).toBe(80); // 800 of 1000 income
  });
});

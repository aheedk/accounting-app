import { describe, expect, it } from 'vitest';
import { bsMultiColumnRows, buildBsColumns, datesToFetch, type BalanceSheetReport } from './bsColumns';
import { DEFAULT_CUSTOMIZATION, cellText, withoutZeroRows, type PnlCustomization } from './pnlColumns';
import { DEFAULT_NUMBER_FORMAT, excelNumFmt, formatAmount, formatNotes } from './reportFormat';

const opts = (o: Partial<PnlCustomization>): PnlCustomization => ({ ...DEFAULT_CUSTOMIZATION, ...o });

const sheet = (as_of: string, cash: string, equipment: string, loan: string): BalanceSheetReport => {
  const assets = Number(cash) + Number(equipment);
  return {
    as_of,
    asset_lines: [
      { account_id: 'c', account_code: '1000', account_name: 'Checking', amount: cash, group: 'Bank' },
      { account_id: 'e', account_code: '1500', account_name: 'Equipment', amount: equipment, group: 'Fixed Assets' },
    ],
    assets_total: String(assets),
    liability_lines: [{ account_id: 'l', account_code: '2500', account_name: 'Loan', amount: loan, group: 'Long Term Liabilities' }],
    liabilities_total: loan,
    equity_lines: [],
    equity_total: '0',
    net_income_ytd: String(assets - Number(loan)),
    liabilities_equity_total: String(assets),
    in_balance: true,
  };
};

describe('Balance Sheet customization', () => {
  it('has one balance per period end, with comparisons and % of column', () => {
    const cols = buildBsColumns(opts({ columns_by: 'quarter', previous_year: true, dollar_change: true, percent_of_column: true }),
      { start: '2026-01-01', end: '2026-06-30' }, 1);
    expect(cols.map(c => c.label)).toEqual([
      'Jan – Mar 2026', '% of Column', 'Jan – Mar 2025 (PY)', '% of Column', '$ Change',
      'Apr – Jun 2026', '% of Column', 'Apr – Jun 2025 (PY)', '% of Column', '$ Change',
    ]);
    expect(datesToFetch(cols)).toEqual(['2026-03-31', '2025-03-31', '2026-06-30', '2025-06-30']);
  });

  it('labels a Total column by its as-of date', () => {
    const cols = buildBsColumns(opts({ previous_period: true }), { start: '2026-12-01', end: '2026-12-31' }, 1);
    expect(cols.map(c => c.label)).toEqual(['As of Dec 31, 2026', 'As of Nov 30, 2026 (PP)']);
  });

  it('fills values, subtotals and % of total assets', () => {
    const cols = buildBsColumns(opts({ previous_period: true, dollar_change: true, percent_of_column: true }),
      { start: '2026-12-01', end: '2026-12-31' }, 1);
    const rows = bsMultiColumnRows(cols, [sheet('2026-12-31', '300', '100', '150'), sheet('2026-11-30', '200', '100', '150')]);
    const find = (label: string) => rows.find(r => (r.row.kind === 'line' ? r.row.line.account_name : 'label' in r.row ? r.row.label : '') === label)!;
    const [a0, pc0, a1, , ch] = cols.map(c => c.key) as [string, string, string, string, string];
    expect(find('Checking').values[a0]).toBe('300');
    expect(find('Checking').values[a1]).toBe('200');
    expect(find('Checking').values[ch]).toBe('100.00');
    expect(find('Checking').values[pc0]).toBe(75);
    expect(find('Total Assets').values[a0]).toBe('400');
    // The liabilities side is a % of total liabilities and equity.
    expect(find('Loan').values[pc0]).toBe(37.5);
    expect(find('Net Income YTD').values[a0]).toBe('250');
  });

  it('hides accounts that are zero in every column', () => {
    const cols = buildBsColumns(opts({}), { start: '2026-01-01', end: '2026-12-31' }, 1);
    const rows = bsMultiColumnRows(cols, [sheet('2026-12-31', '0', '100', '0')]);
    const names = withoutZeroRows(rows, cols).flatMap(r => (r.row.kind === 'line' ? [r.row.line.account_name] : []));
    expect(names).toEqual(['Equipment', 'Net Income YTD']);
  });
});

describe('Number format', () => {
  it('divides, drops cents and writes negatives the chosen way', () => {
    const nf = { ...DEFAULT_NUMBER_FORMAT, divide_by_1000: true, hide_cents: true, negatives_in_parentheses: true };
    expect(formatAmount(-12345.67, nf)).toBe('(12)');
    expect(formatAmount(1234567, nf)).toBe('1,235');
    expect(formatAmount(-0.4, { ...DEFAULT_NUMBER_FORMAT, hide_cents: true })).toBe('0');
    expect(formatAmount(-1234.5, DEFAULT_NUMBER_FORMAT)).toBe('-1,234.50');
    expect(formatNotes(nf)).toEqual(['Amounts in thousands']);
    expect(excelNumFmt({ ...nf, negatives_in_red: true })).toBe('#,##0;[Red](#,##0)');
  });

  it('formats cells the same way the export does', () => {
    const col = { kind: 'amount' as const, key: 'a0', label: 'Total', period: { start: '2026-01-01', end: '2026-12-31' } };
    expect(cellText(col, '-50', { ...DEFAULT_NUMBER_FORMAT, negatives_in_parentheses: true })).toBe('(50.00)');
    expect(cellText(col, 12.345)).toBe('12.3%');
    expect(cellText(col, null)).toBe('');
  });
});

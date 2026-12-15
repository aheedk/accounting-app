// The Balance Sheet's Customize options: a balance at the end of each month,
// quarter or year, compared with the previous period or the previous year,
// and each line as a % of the column's total. A balance sheet is a snapshot,
// so there is no year to date here: every column is already "to date".
// Spec: docs/specs/2026-12-14-report-customization-design.md
import type { AccountGroup } from '@accounting/shared';
import { assetBlocks, liabilityBlocks, type SheetBlock } from '@/lib/balanceSheetLayout';
import { LEDGER_HISTORY_START } from '@/lib/reportDrilldown';
import type { PnlRow } from './pnlLayout';
import {
  periodLabel, previousPeriod, previousYear, splitRange, type Period, type PnlColumn, type PnlCustomization, type PnlMultiRow,
} from './pnlColumns';

export type BsLine = { account_id: string; account_code: string; account_name: string; amount: string; group?: AccountGroup | null };
export type BalanceSheetReport = {
  as_of: string;
  asset_lines: BsLine[]; assets_total: string;
  liability_lines: BsLine[]; liabilities_total: string;
  equity_lines: BsLine[]; equity_total: string;
  net_income_ytd: string; liabilities_equity_total: string; in_balance: boolean;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "As of Dec 31, 2026". */
export function asOfLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `As of ${MONTHS[m! - 1]} ${d}, ${y}`;
}

const balanceOn = (asOf: string): Period => ({ start: LEDGER_HISTORY_START, end: asOf });

/**
 * The columns: the balance at the end of each period (one column, the range's
 * end, for Total), each followed by its previous-period and previous-year
 * balance with their $ and % change, and % of column beside every balance.
 */
export function buildBsColumns(o: PnlCustomization, range: Period, startMonth: number): PnlColumn[] {
  const pieces = splitRange(range, o.columns_by, startMonth);
  const cols: PnlColumn[] = [];
  let n = 0;
  const amount = (asOf: string, label: string) => {
    const key = `a${n++}`;
    cols.push({ kind: 'amount', key, label, period: balanceOn(asOf) });
    if (o.percent_of_column) cols.push({ kind: 'percent_of_column', key: `k${n++}`, label: '% of Column', of: key });
    return key;
  };
  const compare = (base: string, p: Period, label: string) => {
    const key = amount(p.end, label);
    if (o.dollar_change) cols.push({ kind: 'change', key: `c${n++}`, label: '$ Change', of: base, against: key });
    if (o.percent_change) cols.push({ kind: 'percent_change', key: `p${n++}`, label: '% Change', of: base, against: key });
  };
  for (const piece of pieces) {
    const base = amount(piece.end, o.columns_by === 'total' ? asOfLabel(piece.end) : periodLabel(piece));
    if (o.previous_period) {
      const pp = previousPeriod(piece);
      compare(base, pp, o.columns_by === 'total' ? `${asOfLabel(pp.end)} (PP)` : `${periodLabel(pp)} (PP)`);
    }
    if (o.previous_year) {
      const py = previousYear(piece);
      compare(base, py, o.columns_by === 'total' ? `${asOfLabel(py.end)} (PY)` : `${periodLabel(py)} (PY)`);
    }
  }
  return cols;
}

/** The distinct as-of dates to ask the API for. */
export function datesToFetch(cols: PnlColumn[]): string[] {
  return [...new Set(cols.flatMap(c => (c.kind === 'amount' ? [c.period.end] : [])))];
}

const lineKey = (l: BsLine) => l.account_id || `name:${l.account_name}`;

type Side = 'assets' | 'other';
type Plan = { row: PnlRow; side: Side; value: (r: BalanceSheetReport, sumOf: (keys: string[]) => string) => string | null };

function union(reports: BalanceSheetReport[], pick: (r: BalanceSheetReport) => BsLine[]): BsLine[] {
  const seen = new Map<string, BsLine>();
  for (const r of reports) for (const l of pick(r)) if (!seen.has(lineKey(l))) seen.set(lineKey(l), l);
  return [...seen.values()].sort((a, b) => a.account_code.localeCompare(b.account_code));
}

/**
 * The sheet's rows with a value per column, laid out as the plain page does
 * (Current Assets with its account types, Fixed Assets…). Rows are every
 * account with a balance in any column; a subtotal is the sum of its accounts
 * in that column.
 */
export function bsMultiColumnRows(cols: PnlColumn[], reports: BalanceSheetReport[]): PnlMultiRow[] {
  if (reports.length === 0) return [];
  const byDate = new Map(reports.map(r => [r.as_of, r]));
  const plan: Plan[] = [];
  const asLine = (l: BsLine): PnlRow => ({ kind: 'line', line: { account_id: l.account_id, account_code: l.account_code, account_name: l.account_name, amount: l.amount } });
  const lineValue = (l: BsLine, pick: (r: BalanceSheetReport) => BsLine[]) =>
    (r: BalanceSheetReport) => pick(r).find(x => lineKey(x) === lineKey(l))?.amount ?? '0';

  const blocks = (side: Side, sheet: SheetBlock<BsLine>[], pick: (r: BalanceSheetReport) => BsLine[]) => {
    for (const block of sheet) {
      const blockKeys = block.groups.flatMap(g => g.lines.map(lineKey));
      if (block.label) plan.push({ row: { kind: 'heading', label: block.label }, side, value: () => null });
      for (const group of block.groups) {
        plan.push({ row: { kind: 'heading', label: group.label }, side, value: () => null });
        for (const l of group.lines) plan.push({ row: asLine(l), side, value: lineValue(l, pick) });
        const keys = group.lines.map(lineKey);
        plan.push({ row: { kind: 'total', label: `Total ${group.label}`, amount: '0' }, side, value: (_r, sumOf) => sumOf(keys) });
      }
      if (block.label) plan.push({ row: { kind: 'total', label: `Total ${block.label}`, amount: '0' }, side, value: (_r, sumOf) => sumOf(blockKeys) });
    }
  };

  const assetLines = union(reports, r => r.asset_lines);
  const liabilityLines = union(reports, r => r.liability_lines);
  const equityLines = union(reports, r => r.equity_lines);

  plan.push({ row: { kind: 'heading', label: 'Assets' }, side: 'assets', value: () => null });
  blocks('assets', assetBlocks(assetLines), r => r.asset_lines);
  plan.push({ row: { kind: 'result', label: 'Total Assets', amount: '0' }, side: 'assets', value: r => r.assets_total });
  plan.push({ row: { kind: 'heading', label: 'Liabilities' }, side: 'other', value: () => null });
  blocks('other', liabilityBlocks(liabilityLines), r => r.liability_lines);
  plan.push({ row: { kind: 'total', label: 'Total Liabilities', amount: '0' }, side: 'other', value: r => r.liabilities_total });
  plan.push({ row: { kind: 'heading', label: 'Equity' }, side: 'other', value: () => null });
  for (const l of equityLines) plan.push({ row: asLine(l), side: 'other', value: lineValue(l, r => r.equity_lines) });
  plan.push({
    row: { kind: 'line', line: { account_id: '', account_code: '', account_name: 'Net Income YTD', amount: '0' } },
    side: 'other', value: r => r.net_income_ytd,
  });
  plan.push({
    row: { kind: 'total', label: 'Total Equity + Net Income', amount: '0' }, side: 'other',
    value: r => (Number(r.equity_total) + Number(r.net_income_ytd)).toFixed(4),
  });
  plan.push({ row: { kind: 'result', label: 'TOTAL LIABILITIES AND EQUITY', amount: '0' }, side: 'other', value: r => r.liabilities_equity_total, });

  const allLines = (r: BalanceSheetReport) => [...r.asset_lines, ...r.liability_lines, ...r.equity_lines];
  return plan.map(({ row, side, value }) => {
    const values: PnlMultiRow['values'] = {};
    const amounts = new Map<string, { v: string | null; r: BalanceSheetReport | undefined }>();
    for (const c of cols) {
      if (c.kind !== 'amount') continue;
      const r = byDate.get(c.period.end);
      const sumOf = (keys: string[]) => (r
        ? allLines(r).filter(l => keys.includes(lineKey(l))).reduce((s, l) => s + Number(l.amount), 0).toFixed(4)
        : '0');
      const v = r ? value(r, sumOf) : null;
      amounts.set(c.key, { v, r });
      values[c.key] = v;
    }
    for (const c of cols) {
      if (c.kind === 'amount') continue;
      const a = amounts.get(c.of);
      if (!a || a.v === null || !a.r) { values[c.key] = null; continue; }
      if (c.kind === 'percent_of_column') {
        const total = Number(side === 'assets' ? a.r.assets_total : a.r.liabilities_equity_total);
        values[c.key] = total === 0 ? null : (Number(a.v) / total) * 100;
        continue;
      }
      if (c.kind === 'percent_of_income') { values[c.key] = null; continue; }
      const b = amounts.get(c.against)?.v;
      if (b === null || b === undefined) { values[c.key] = null; continue; }
      const diff = Number(a.v) - Number(b);
      values[c.key] = c.kind === 'change' ? diff.toFixed(2) : (Number(b) === 0 ? null : (diff / Math.abs(Number(b))) * 100);
    }
    return { row, values };
  });
}

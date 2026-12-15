// The P&L's Customize options (QuickBooks' Rows/Columns and Compare): which
// periods to run, which columns to show, and each row's value in each column.
// Spec: docs/specs/2026-12-14-report-customization-design.md
import type { schemas } from '@accounting/shared';
import { DEFAULT_NUMBER_FORMAT, fmtPercent, formatAmount, type NumberFormat } from './reportFormat';
import { pnlRows, type PnlLine, type PnlReport, type PnlRow } from './pnlLayout';

export type PnlCustomization = schemas.PnlCustomization;
export type Period = { start: string; end: string };

export const DEFAULT_CUSTOMIZATION: PnlCustomization = {
  range: 'this_year_to_date', columns_by: 'total',
  previous_period: false, previous_year: false, dollar_change: false, percent_change: false,
  year_to_date: false, previous_year_to_date: false, percent_of_income: false, percent_of_column: false,
  filters: { customer_ids: [], vendor_ids: [], class_names: [] },
  number_format: DEFAULT_NUMBER_FORMAT,
  header: { show_company_name: true, show_date_prepared: true, footer_note: '' },
};

export const hasFilters = (o: PnlCustomization) =>
  o.filters.customer_ids.length > 0 || o.filters.vendor_ids.length > 0 || o.filters.class_names.length > 0;

/** The filters as query parameters for the column endpoints. */
export function filterParams(o: PnlCustomization): Record<string, string> {
  const out: Record<string, string> = {};
  if (o.filters.customer_ids.length) out['customer_ids'] = o.filters.customer_ids.join(',');
  if (o.filters.vendor_ids.length) out['vendor_ids'] = o.filters.vendor_ids.join(',');
  if (o.filters.class_names.length) out['class_names'] = o.filters.class_names.join(',');
  return out;
}

/**
 * Whether the report needs the multi-column view: more columns, filters, or a
 * number format other than the plain one (hide zero rows is the plain one's
 * own behavior, since the API leaves zero accounts out).
 */
export function isCustomized(o: PnlCustomization): boolean {
  const nf = o.number_format;
  return o.columns_by !== 'total' || o.previous_period || o.previous_year || o.year_to_date
    || o.previous_year_to_date || o.percent_of_income || o.percent_of_column || hasFilters(o)
    || nf.divide_by_1000 || nf.hide_cents || nf.negatives_in_parentheses || nf.negatives_in_red || !nf.hide_zero_rows;
}

// ── Dates, as YYYY-MM-DD strings (no time zones involved) ──────────────────

type Ymd = { y: number; m: number; d: number }; // m is 1-12
const parse = (iso: string): Ymd => { const [y, m, d] = iso.split('-').map(Number); return { y: y!, m: m!, d: d! }; };
const pad = (n: number) => String(n).padStart(2, '0');
const fmt = ({ y, m, d }: Ymd) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const monthStart = (y: number, m: number) => fmt({ y, m, d: 1 });
const monthEnd = (y: number, m: number) => fmt({ y, m, d: daysIn(y, m) });
/** Adds months, keeping the day inside the new month (Mar 31 - 1 month = Feb 28). */
function addMonths(iso: string, n: number): string {
  const { y, m, d } = parse(iso);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12); const nm = (total % 12) + 1;
  return fmt({ y: ny, m: nm, d: Math.min(d, daysIn(ny, nm)) });
}
function addDays(iso: string, n: number): string {
  const { y, m, d } = parse(iso);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const daysBetween = (a: string, b: string) => {
  const t = (iso: string) => { const { y, m, d } = parse(iso); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86_400_000);
};
const isMonthStart = (iso: string) => parse(iso).d === 1;
const isMonthEnd = (iso: string) => { const { y, m, d } = parse(iso); return d === daysIn(y, m); };
/** Whole months from start to end, when both fall on month boundaries; else null. */
function wholeMonths(p: Period): number | null {
  if (!isMonthStart(p.start) || !isMonthEnd(p.end)) return null;
  const a = parse(p.start); const b = parse(p.end);
  return (b.y - a.y) * 12 + (b.m - a.m) + 1;
}

/** The fiscal year (start month 1-12) that contains a date. */
function fiscalYearOf(iso: string, startMonth: number): Period {
  const { y, m } = parse(iso);
  const sy = m >= startMonth ? y : y - 1;
  return { start: monthStart(sy, startMonth), end: addDays(monthStart(sy + 1, startMonth), -1) };
}
/** The fiscal quarter that contains a date. */
function quarterOf(iso: string, startMonth: number): Period {
  const fy = fiscalYearOf(iso, startMonth);
  const { y, m } = parse(iso); const s = parse(fy.start);
  const monthsIn = (y - s.y) * 12 + (m - s.m);
  const qStart = addMonths(fy.start, Math.floor(monthsIn / 3) * 3);
  return { start: qStart, end: addDays(addMonths(qStart, 3), -1) };
}

/** The dates a range stands for, today. A custom range is its own dates. */
export function resolveRange(o: PnlCustomization, today: string, startMonth: number): Period {
  const { y, m } = parse(today);
  const lastMonth = addMonths(monthStart(y, m), -1);
  switch (o.range) {
    case 'custom': return { start: o.period_start ?? fiscalYearOf(today, startMonth).start, end: o.period_end ?? today };
    case 'this_month': return { start: monthStart(y, m), end: monthEnd(y, m) };
    case 'last_month': return { start: lastMonth, end: monthEnd(parse(lastMonth).y, parse(lastMonth).m) };
    case 'this_quarter': return quarterOf(today, startMonth);
    case 'last_quarter': return quarterOf(addMonths(quarterOf(today, startMonth).start, -1), startMonth);
    case 'this_year': return fiscalYearOf(today, startMonth);
    case 'this_year_to_date': return { start: fiscalYearOf(today, startMonth).start, end: today };
    case 'last_year': return fiscalYearOf(addMonths(fiscalYearOf(today, startMonth).start, -1), startMonth);
    case 'last_year_to_date': {
      const ly = fiscalYearOf(addMonths(fiscalYearOf(today, startMonth).start, -1), startMonth);
      return { start: ly.start, end: addMonths(today, -12) };
    }
  }
}

/** Splits the range into months, quarters or years, each cut to the range. */
export function splitRange(p: Period, by: PnlCustomization['columns_by'], startMonth: number): Period[] {
  if (by === 'total') return [p];
  const out: Period[] = [];
  let cursor = p.start;
  while (cursor <= p.end && out.length < 60) {
    const whole = by === 'month' ? { start: monthStart(parse(cursor).y, parse(cursor).m), end: monthEnd(parse(cursor).y, parse(cursor).m) }
      : by === 'quarter' ? quarterOf(cursor, startMonth) : fiscalYearOf(cursor, startMonth);
    const piece = { start: cursor, end: whole.end < p.end ? whole.end : p.end };
    out.push(piece);
    cursor = addDays(piece.end, 1);
  }
  return out;
}

/** The period just before, of the same length: the month before a month, the 3 months before a quarter. */
export function previousPeriod(p: Period): Period {
  const months = wholeMonths(p);
  if (months !== null) {
    const start = addMonths(p.start, -months);
    const { y, m } = parse(addMonths(p.start, -1));
    return { start, end: monthEnd(y, m) };
  }
  const len = daysBetween(p.start, p.end);
  const end = addDays(p.start, -1);
  return { start: addDays(end, -len), end };
}

/** The same dates a year earlier (a month's end stays a month's end: Feb 29 -> Feb 28). */
export function previousYear(p: Period): Period {
  const shift = (iso: string, keepEnd: boolean) => {
    const back = addMonths(iso, -12);
    if (!keepEnd) return back;
    const { y, m } = parse(back);
    return monthEnd(y, m);
  };
  return { start: addMonths(p.start, -12), end: shift(p.end, isMonthEnd(p.end)) };
}

// ── Columns ─────────────────────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => { const { y, m, d } = parse(iso); return `${MONTHS[m - 1]} ${d}, ${y}`; };
/** "Jan 2026", "Jan – Mar 2026", "Jan 2026 – Dec 2026" or "Jan 5 – Feb 3, 2026". */
export function periodLabel(p: Period): string {
  const a = parse(p.start); const b = parse(p.end);
  if (isMonthStart(p.start) && isMonthEnd(p.end)) {
    if (a.y === b.y && a.m === b.m) return `${MONTHS[a.m - 1]} ${a.y}`;
    if (a.y === b.y) return `${MONTHS[a.m - 1]} – ${MONTHS[b.m - 1]} ${a.y}`;
    return `${MONTHS[a.m - 1]} ${a.y} – ${MONTHS[b.m - 1]} ${b.y}`;
  }
  return `${short(p.start)} – ${short(p.end)}`;
}

export type PnlColumn =
  | { kind: 'amount'; key: string; label: string; period: Period }
  | { kind: 'change'; key: string; label: string; of: string; against: string }
  | { kind: 'percent_change'; key: string; label: string; of: string; against: string }
  | { kind: 'percent_of_income'; key: string; label: string; of: string }
  /** Balance Sheet: the line as a % of that column's total assets. */
  | { kind: 'percent_of_column'; key: string; label: string; of: string };

const periodKey = (p: Period) => `${p.start}_${p.end}`;

/**
 * Every column, in QuickBooks' order: for each period (and the Total after a
 * split), its amount, then each comparison with its $ and % change, then year
 * to date and last year's year to date; % of income beside every amount.
 */
export function buildColumns(o: PnlCustomization, range: Period, startMonth: number): PnlColumn[] {
  const pieces = splitRange(range, o.columns_by, startMonth);
  const bases: Array<{ period: Period; label: string }> = pieces.map(p => ({ period: p, label: o.columns_by === 'total' ? 'Total' : periodLabel(p) }));
  if (pieces.length > 1) bases.push({ period: range, label: 'Total' });

  const cols: PnlColumn[] = [];
  let n = 0;
  const amount = (period: Period, label: string) => {
    const key = `a${n++}`;
    cols.push({ kind: 'amount', key, label, period });
    if (o.percent_of_income) cols.push({ kind: 'percent_of_income', key: `i${n++}`, label: '% of Income', of: key });
    return key;
  };
  const compare = (base: string, period: Period, label: string) => {
    const key = amount(period, label);
    if (o.dollar_change) cols.push({ kind: 'change', key: `c${n++}`, label: '$ Change', of: base, against: key });
    if (o.percent_change) cols.push({ kind: 'percent_change', key: `p${n++}`, label: '% Change', of: base, against: key });
  };
  for (const b of bases) {
    const base = amount(b.period, b.label);
    if (o.previous_period) { const pp = previousPeriod(b.period); compare(base, pp, `${periodLabel(pp)} (PP)`); }
    if (o.previous_year) { const py = previousYear(b.period); compare(base, py, `${periodLabel(py)} (PY)`); }
    if (o.year_to_date || o.previous_year_to_date) {
      const ytd: Period = { start: fiscalYearOf(b.period.end, startMonth).start, end: b.period.end };
      if (o.year_to_date) amount(ytd, 'YTD');
      if (o.previous_year_to_date) amount(previousYear(ytd), 'YTD (PY)');
    }
  }
  return cols;
}

/** The distinct periods to ask the API for. */
export function periodsToFetch(cols: PnlColumn[]): Period[] {
  const seen = new Map<string, Period>();
  for (const c of cols) if (c.kind === 'amount') seen.set(periodKey(c.period), c.period);
  return [...seen.values()];
}
export const periodsParam = (periods: Period[]) => periods.map(periodKey).join(',');

// ── Values ──────────────────────────────────────────────────────────────────

/** A row's value in each column: an amount as a string, a percentage as a number, null for none. */
export type PnlMultiRow = { row: PnlRow; values: Record<string, string | number | null> };

const TOTALS: Record<string, (r: PnlReport) => string> = {
  'Total Income': r => r.income_total ?? r.revenue_total,
  'Total Cost of Goods Sold': r => r.cogs_total ?? '0',
  'GROSS PROFIT': r => r.gross_profit,
  'Total Expenses': r => (r.income_total === undefined ? r.expense_total : r.operating_expenses_total),
  'NET OPERATING INCOME': r => r.operating_income,
  'Total Other Income': r => r.other_income_total ?? '0',
  'Total Other Expenses': r => r.other_expenses_total,
  'NET OTHER INCOME': r => r.net_other_income ?? '0',
  'NET INCOME': r => r.net_income,
};

/**
 * The report's rows with a value per column. The rows are every account that
 * has an amount in any column, so a month with nothing in an account shows 0
 * rather than the account going missing.
 */
export function multiColumnRows(cols: PnlColumn[], reports: PnlReport[]): PnlMultiRow[] {
  const byPeriod = new Map(reports.map(r => [`${r.period_start}_${r.period_end}`, r]));
  const union = (pick: (r: PnlReport) => PnlLine[]) => {
    const seen = new Map<string, PnlLine>();
    for (const r of reports) for (const l of pick(r)) if (!seen.has(l.account_id)) seen.set(l.account_id, l);
    return [...seen.values()].sort((a, b) => a.account_code.localeCompare(b.account_code));
  };
  // A stand-in report holding every account, so pnlRows lays out every section any column needs.
  const first = reports[0];
  if (!first) return [];
  const skeleton: PnlReport = {
    ...first,
    revenue_lines: union(r => r.revenue_lines),
    expense_lines: union(r => r.expense_lines),
  };
  const amountOf = (row: PnlRow, r: PnlReport | undefined): string | null => {
    if (!r) return null;
    if (row.kind === 'line') {
      const l = [...r.revenue_lines, ...r.expense_lines].find(x => x.account_id === row.line.account_id);
      return l ? l.amount : '0';
    }
    if (row.kind === 'total' || row.kind === 'result') return TOTALS[row.label]?.(r) ?? null;
    return null;
  };
  const income = (r: PnlReport | undefined) => (r ? Number(r.income_total ?? r.revenue_total) : 0);

  return pnlRows(skeleton).map(row => {
    const values: PnlMultiRow['values'] = {};
    const amounts = new Map<string, { value: string | null; report: PnlReport | undefined }>();
    for (const c of cols) {
      if (c.kind !== 'amount') continue;
      const report = byPeriod.get(periodKey(c.period));
      const value = amountOf(row, report);
      amounts.set(c.key, { value, report });
      values[c.key] = value;
    }
    for (const c of cols) {
      if (c.kind === 'amount') continue;
      const a = amounts.get(c.of);
      if (!a || a.value === null) { values[c.key] = null; continue; }
      if (c.kind === 'percent_of_column') { values[c.key] = null; continue; }
      if (c.kind === 'percent_of_income') {
        const inc = income(a.report);
        values[c.key] = inc === 0 ? null : (Number(a.value) / inc) * 100;
        continue;
      }
      const b = amounts.get(c.against)?.value;
      if (b === null || b === undefined) { values[c.key] = null; continue; }
      const diff = Number(a.value) - Number(b);
      values[c.key] = c.kind === 'change' ? diff.toFixed(2) : (Number(b) === 0 ? null : (diff / Math.abs(Number(b))) * 100);
    }
    return { row, values };
  });
}

/** A cell as text, the same on the page, in the export and in print. */
export function cellText(_col: PnlColumn, value: string | number | null, nf: NumberFormat = DEFAULT_NUMBER_FORMAT): string {
  if (value === null) return '';
  if (typeof value === 'number') return fmtPercent(value);
  return formatAmount(Number(value), nf);
}

/** Hide zero rows: an account row whose every amount column is zero goes; headings and totals stay. */
export function withoutZeroRows(rows: PnlMultiRow[], cols: PnlColumn[]): PnlMultiRow[] {
  const amountKeys = cols.filter(c => c.kind === 'amount').map(c => c.key);
  return rows.filter(({ row, values }) => row.kind !== 'line'
    || amountKeys.some(k => { const v = values[k]; return typeof v === 'string' && Number(v) !== 0; }));
}

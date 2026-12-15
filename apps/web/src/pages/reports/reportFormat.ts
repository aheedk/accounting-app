// Customize → Number format, on the page, in print and in Excel: divide by
// 1,000, hide cents, negatives in parentheses or red, and hide zero rows.
// Spec: docs/specs/2026-12-14-report-customization-design.md
import type { schemas } from '@accounting/shared';

export type NumberFormat = schemas.NumberFormat;

export const DEFAULT_NUMBER_FORMAT: NumberFormat = {
  divide_by_1000: false, hide_cents: false, negatives_in_parentheses: false, negatives_in_red: false, hide_zero_rows: true,
};

/** An amount as text. `signed` keeps a + off and shows the minus (or parentheses) the same way either way. */
export function formatAmount(value: number, nf: NumberFormat): string {
  const scaled = nf.divide_by_1000 ? value / 1000 : value;
  const digits = nf.hide_cents ? 0 : 2;
  const text = Math.abs(scaled).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  // A value that rounds to zero is shown as zero, not -0.
  const negative = scaled < 0 && Number(text.replace(/,/g, '')) !== 0;
  if (!negative) return text;
  return nf.negatives_in_parentheses ? `(${text})` : `-${text}`;
}

export const isNegativeText = (text: string) => text.startsWith('-') || text.startsWith('(');

/** The same rules as an Excel cell format, so the exported sheet keeps real numbers. */
export function excelNumFmt(nf: NumberFormat): string {
  const base = nf.hide_cents ? '#,##0' : '#,##0.00';
  const negative = nf.negatives_in_parentheses ? `(${base})` : `-${base}`;
  return `${base};${nf.negatives_in_red ? '[Red]' : ''}${negative}`;
}

export const fmtPercent = (n: number) => `${n.toFixed(1)}%`;

/** Heading lines the format adds, e.g. "Amounts in thousands". */
export function formatNotes(nf: NumberFormat): string[] {
  return nf.divide_by_1000 ? ['Amounts in thousands'] : [];
}

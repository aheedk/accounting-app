// Shared layout for everything the app exports or prints: a header naming the
// company, the report and its period; amounts as right-aligned numbers; bold
// section and total rows; and a footer with when it was produced and the page
// number. Pages hand over plain rows of text, so the structure is worked out
// from the data here rather than described by every caller.

export type ExportMeta = {
  /** Report name, e.g. "Profit & Loss". */
  title?: string;
  /** Period or as-of line, e.g. "January 1, 2026 - March 31, 2026". */
  subtitle?: string;
  /**
   * Headings and rows only -- no title block or footer. For files meant to be
   * filled in and uploaded again (import templates), which must start at the
   * column headings.
   */
  bare?: boolean;
  /** Leave the company name off the heading (Customize → Header). */
  hideCompany?: boolean;
  /** More heading lines under the subtitle: "Date prepared: …", "Amounts in thousands", "Filtered by: …". */
  extraLines?: string[];
  /** A note printed at the foot of the report, e.g. "Unaudited". */
  note?: string;
  /** How amounts are written (Customize → Number format); the default is 1,234.50 / -1,234.50. */
  formatAmount?: (value: number) => string;
  /** The same for Excel, as a cell number format, e.g. '#,##0;(#,##0)'. */
  excelNumFmt?: string;
  /** Which columns hold amounts, when the report knows (amounts without cents can't be told from counts). */
  amountColumns?: boolean[];
};

/** The heading lines every export shares: company, title, subtitle, then any extra lines. */
export function headingLines(meta: ExportMeta, fallbackTitle = ''): string[] {
  const company = meta.hideCompany ? '' : getExportCompany();
  return [company, meta.title ?? fallbackTitle, meta.subtitle ?? '', ...(meta.extraLines ?? [])].filter(line => line !== '');
}

let exportCompany = '';

/** The company whose books are open; AppShell keeps this current. */
export function setExportCompany(name: string | null | undefined): void {
  exportCompany = name ?? '';
}

export function getExportCompany(): string {
  return exportCompany;
}

export function generatedLine(now: Date = new Date()): string {
  const date = now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const time = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `Generated ${date} at ${time}`;
}

const NUMBER_LIKE = /^\(?-?\$?\d[\d,]*(\.\d+)?\)?%?$/;
// Columns that hold identifiers even when every value happens to be digits.
// Judged by the heading's last word, so "Account Balance" is still money and "Tax ID" is not.
const IDENTIFIER_HEADER = /(^|\s)(no\.?|num|number|#|code|id|sku|ref|reference|check|zip|phone|year|account|acct|ein|ssn|tin)\.?$/i;
const MONEY_HEADER = /(amount|total|balance|debit|credit|price|cost|paid|due|open|remaining|subtotal|tax|value|current|net|gross|income|expense|payment|\d+\s*[-–+]\s*\d*)/i;
// A narrow date column (e.g. "8/3/26" or "08/03/2026") otherwise wraps on the
// slash in a print layout, splitting the year onto its own line.
const DATE_HEADER = /(^|\s)date$/i;

/** "1,234.50", "(1,234.50)", "$12" -> number; anything else -> null. */
export function parseAmount(text: string): number | null {
  const trimmed = text.trim();
  if (!NUMBER_LIKE.test(trimmed) || trimmed.endsWith('%')) return null;
  const negative = trimmed.startsWith('(') || trimmed.includes('-');
  const value = Number(trimmed.replace(/[()$,-]/g, ''));
  if (Number.isNaN(value)) return null;
  return negative ? -value : value;
}

/**
 * Which columns are amounts. A column qualifies when every filled cell reads
 * as a number and either some carry decimals or the heading names money --
 * and the heading is not an identifier (invoice no., account code, year...).
 */
export function amountColumns(headers: string[], rows: string[][]): boolean[] {
  return headers.map((header, index) => {
    if (IDENTIFIER_HEADER.test(header)) return false;
    const cells = rows.map(row => (row[index] ?? '').trim()).filter(cell => cell !== '');
    if (cells.length === 0) return false;
    if (!cells.every(cell => parseAmount(cell) !== null)) return false;
    return cells.some(cell => cell.includes('.')) || MONEY_HEADER.test(header);
  });
}

export type RowKind = 'total' | 'section' | 'normal';

const TOTAL_LABEL = /^(report\s+)?(grand\s+)?(sub)?total\b|^total\s|^net\s|^gross\s(profit|margin)|^account total$/i;

/** A total line, a section heading (a label with nothing else in the row), or an ordinary row. */
export function rowKind(row: string[]): RowKind {
  const filled = row.map(cell => cell.trim()).filter(cell => cell !== '');
  if (filled.some(cell => TOTAL_LABEL.test(cell))) return 'total';
  if (filled.length === 1 && row.length > 1 && parseAmount(filled[0]!) === null) return 'section';
  return 'normal';
}

export function fmtExportAmount(value: number): string {
  const text = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return value < 0 ? `-${text}` : text;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export type PrintReportInput = ExportMeta & {
  title: string;
  headers: string[];
  rows: string[][];
};

/** The printable page for a report, as an HTML document. Exposed for testing. */
export function buildPrintHtml(input: PrintReportInput, now: Date = new Date()): string {
  const company = input.hideCompany ? '' : getExportCompany();
  const fmtAmount = input.formatAmount ?? fmtExportAmount;
  const rows = input.rows.filter(row => row.some(cell => cell.trim() !== ''));
  const amounts = input.amountColumns ?? amountColumns(input.headers, rows);
  const dates = input.headers.map(header => DATE_HEADER.test(header));
  const cellClass = (index: number) => amounts[index] ? 'num' : dates[index] ? 'nowrap' : '';
  const running = [company, input.title].filter(Boolean).join(' · ');
  // The page opens as a preview with a Portrait / Landscape choice and a Print
  // button, as in QuickBooks; a wide report starts on landscape. The choice sets
  // the @page size, so the browser's own dialog has no Layout option to undo it.
  // The company, report name and period are the first row of the table head, so
  // the browser repeats them at the top of every printed page.
  // The page has no top margin: that is where the browser prints its own line
  // (the time and the page title), which Faizan asked to have gone. The report
  // heading's padding makes the top gap on every page instead.
  const orientation = input.headers.length > 6 ? 'landscape' : 'portrait';
  const radio = (value: string) => `<input type="radio" name="orientation" value="${value}"${value === orientation ? ' checked' : ''}>`;
  const reportHead = `${company ? `<div class="company">${escapeHtml(company)}</div>` : ''}<div class="title">${escapeHtml(input.title)}</div>${input.subtitle ? `<div class="subtitle">${escapeHtml(input.subtitle)}</div>` : ''}${(input.extraLines ?? []).map(line => `<div class="subtitle">${escapeHtml(line)}</div>`).join('')}`;

  const head = input.headers
    .map((header, index) => `<th class="${cellClass(index)}">${escapeHtml(header)}</th>`)
    .join('');
  const body = rows.map(row => {
    const kind = rowKind(row);
    const cells = input.headers.map((_, index) => {
      const raw = (row[index] ?? '').trim();
      const amount = amounts[index] ? parseAmount(raw) : null;
      const text = amount !== null ? fmtAmount(amount) : raw;
      return `<td class="${cellClass(index)}">${escapeHtml(text)}</td>`;
    }).join('');
    return `<tr class="${kind}">${cells}</tr>`;
  }).join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(running)}</title><style>
@page { margin: 0 12mm 18mm;
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial, sans-serif; color: #666; } }
body { font-family: Arial, Helvetica, sans-serif; font-size: 10px; color: #111; margin: 0; background: #e9e9e9; }
.print-bar { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 16px; padding: 10px 16px; background: #fff; border-bottom: 1px solid #ccc; font-size: 13px; }
.print-bar label { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
.print-bar button { margin-left: auto; padding: 6px 18px; font-size: 13px; color: #fff; background: #2563eb; border: 0; border-radius: 4px; cursor: pointer; }
.sheet { box-sizing: border-box; width: 8.5in; margin: 16px auto; padding: 0 12mm 18mm; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.2); }
body[data-orientation="landscape"] .sheet { width: 11in; }
@media print { .print-bar { display: none; } body { background: none; } .sheet { width: auto; margin: 0; padding: 0; box-shadow: none; } }
th.report-head { text-align: center; padding: 12mm 0 14px; border: 0; text-transform: none; letter-spacing: 0; }
.company { font-size: 16px; font-weight: 700; }
.title { font-size: 13px; font-weight: 600; margin-top: 2px; }
.subtitle { font-size: 10.5px; font-weight: 400; color: #444; margin-top: 2px; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th { text-align: left; padding: 5px 7px; border-top: 1px solid #111; border-bottom: 1px solid #111; font-size: 9px; text-transform: uppercase; letter-spacing: .03em; }
td { padding: 4px 7px; border-bottom: 1px solid #e3e3e3; vertical-align: top; }
.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.nowrap { white-space: nowrap; }
tr { page-break-inside: avoid; }
tr.total td { font-weight: 700; border-top: 1px solid #111; border-bottom: 1px solid #111; }
tr.section td { font-weight: 700; background: #f3f3f3; }
footer { margin-top: 12px; font-size: 8.5px; color: #666; }
.note { margin-top: 12px; font-size: 10px; font-style: italic; }
</style><style id="page-size">@page { size: letter ${orientation}; }</style></head><body data-orientation="${orientation}">
<div class="print-bar"><strong>Orientation</strong><label>${radio('portrait')} Portrait</label><label>${radio('landscape')} Landscape</label><button type="button" id="print">Print</button></div>
<div class="sheet">
<table><thead><tr><th class="report-head" colspan="${input.headers.length}">${reportHead}</th></tr><tr>${head}</tr></thead><tbody>${body}</tbody></table>
${input.note ? `<p class="note">${escapeHtml(input.note)}</p>` : ''}<footer>${escapeHtml(generatedLine(now))}</footer>
</div>
</body></html>`;
}

/**
 * The preview's Portrait / Landscape choice and Print button, wired from here
 * rather than by a script inside the page: the page then runs no script of its
 * own, so the Content-Security-Policy (no inline script) can be enforced.
 */
function wirePrintControls(doc: Document, print: () => void): void {
  doc.querySelectorAll<HTMLInputElement>('input[name="orientation"]').forEach(radio => {
    radio.addEventListener('change', () => {
      const size = doc.getElementById('page-size');
      if (size) size.textContent = `@page { size: letter ${radio.value}; }`;
      doc.body.setAttribute('data-orientation', radio.value);
    });
  });
  doc.getElementById('print')?.addEventListener('click', print);
}

/** Open the print preview for a report: pick portrait or landscape, then Print (or "Save as PDF"). */
export function printReport(input: PrintReportInput): void {
  const win = window.open('', '_blank');
  if (!win) return;
  win.document.write(buildPrintHtml(input));
  win.document.close();
  wirePrintControls(win.document, () => win.print());
}

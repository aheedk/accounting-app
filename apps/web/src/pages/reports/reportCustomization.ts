import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/lib/apiClient';
import type { ExportMeta } from '@/lib/reportExport';
import { cellText, DEFAULT_CUSTOMIZATION, hasFilters, type PnlColumn, type PnlCustomization, type PnlMultiRow } from './pnlColumns';
import { excelNumFmt, formatAmount, formatNotes } from './reportFormat';

// The state behind the Customize panel shared by the P&L and the Balance Sheet:
// options, saved customizations, filter choices, and the heading/export settings.
// Spec: docs/specs/2026-12-14-report-customization-design.md

export type ReportKind = 'pnl' | 'balance_sheet';
export type SavedView = { id: string; name: string; options: PnlCustomization };
export type FilterOptions = { customers: Array<{ id: string; name: string }>; vendors: Array<{ id: string; name: string }>; classes: string[] };

export const RANGES: Array<[PnlCustomization['range'], string]> = [
  ['this_month', 'This month'], ['this_quarter', 'This quarter'], ['this_year', 'This year'],
  ['this_year_to_date', 'This year to date'], ['last_month', 'Last month'], ['last_quarter', 'Last quarter'],
  ['last_year', 'Last year'], ['last_year_to_date', 'Last year to date'], ['custom', 'Custom dates'],
];

/** A saved option from before a group existed comes back with that group's defaults. */
function withDefaults(o: Partial<PnlCustomization> & Pick<PnlCustomization, 'range'>): PnlCustomization {
  return {
    ...DEFAULT_CUSTOMIZATION, ...o,
    filters: { ...DEFAULT_CUSTOMIZATION.filters, ...o.filters },
    number_format: { ...DEFAULT_CUSTOMIZATION.number_format, ...o.number_format },
    header: { ...DEFAULT_CUSTOMIZATION.header, ...o.header },
  };
}

/**
 * The customization state of one report page: its options, the saved
 * customizations (?view=<id> opens one), and the filter choices.
 * `onApply` is told when options arrive from a saved report, so the page can set its dates.
 */
export function useReportCustomization(report: ReportKind, bizId: string | null, onApply: (o: PnlCustomization) => void) {
  const [params, setParams] = useSearchParams();
  const [options, setOptions] = useState<PnlCustomization>(DEFAULT_CUSTOMIZATION);
  const [open, setOpen] = useState(false);
  const [views, setViews] = useState<SavedView[]>([]);
  const [filterChoices, setFilterChoices] = useState<FilterOptions>({ customers: [], vendors: [], classes: [] });
  const [err, setErr] = useState<string | null>(null);
  const viewId = params.get('view') ?? '';

  const loadViews = useCallback(async () => {
    if (!bizId) return;
    try {
      const r = await api.get<{ views?: SavedView[] }>(`/businesses/${bizId}/reports/views`, { params: { report } });
      setViews((r.data.views ?? []).map(v => ({ ...v, options: withDefaults(v.options) })));
    } catch { setViews([]); }
  }, [bizId, report]);
  useEffect(() => { void loadViews(); }, [loadViews]);

  // The filter lists are fetched once the panel is first opened, or a saved report has filters.
  const needChoices = open || hasFilters(options);
  useEffect(() => {
    if (!bizId || !needChoices) return;
    api.get<Partial<FilterOptions>>(`/businesses/${bizId}/reports/filter-options`)
      .then(r => setFilterChoices({ customers: r.data.customers ?? [], vendors: r.data.vendors ?? [], classes: r.data.classes ?? [] }))
      .catch(() => { /* the filters just stay empty */ });
  }, [bizId, needChoices]);

  const apply = useCallback((o: PnlCustomization) => { setOptions(o); onApply(o); }, [onApply]);

  useEffect(() => {
    const v = views.find(x => x.id === viewId);
    if (v) apply(v.options);
  }, [viewId, views, apply]);

  const setViewId = (id: string) => setParams(p => { if (id) p.set('view', id); else p.delete('view'); return p; }, { replace: true });

  async function save(dates: { start: string; end: string }) {
    const current = views.find(v => v.id === viewId);
    const name = window.prompt('Name this customized report', current?.name ?? (report === 'pnl' ? 'Profit and Loss' : 'Balance Sheet'))?.trim();
    if (!name || !bizId) return;
    const toSave = options.range === 'custom' ? { ...options, period_start: dates.start, period_end: dates.end } : options;
    try {
      const r = await api.post<SavedView>(`/businesses/${bizId}/reports/views`, { report, name, options: toSave });
      await loadViews();
      setViewId(r.data.id);
    } catch (e: unknown) {
      setErr((e as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message ?? 'Could not save');
    }
  }

  async function remove() {
    const v = views.find(x => x.id === viewId);
    if (!v || !bizId || !window.confirm(`Delete the saved report "${v.name}"?`)) return;
    try {
      await api.delete(`/businesses/${bizId}/reports/views/${v.id}`);
      setViewId('');
      await loadViews();
    } catch (e: unknown) {
      setErr((e as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message ?? 'Could not delete');
    }
  }

  const viewName = views.find(v => v.id === viewId)?.name ?? null;
  return { options, setOptions, apply, open, setOpen, views, viewId, viewName, setViewId, save, remove, filterChoices, err };
}

/** "Filtered by: Acme Corp, Consulting". */
export function filterSummary(o: PnlCustomization, choices: FilterOptions): string | null {
  const names = [
    ...o.filters.customer_ids.map(id => choices.customers.find(c => c.id === id)?.name ?? 'a customer'),
    ...o.filters.vendor_ids.map(id => choices.vendors.find(v => v.id === id)?.name ?? 'a vendor'),
    ...o.filters.class_names,
  ];
  return names.length ? `Filtered by: ${names.join(', ')}` : null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function preparedToday(): string {
  const d = new Date();
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

/** The heading lines and export settings the Header and Number format sections set. */
export function reportHeading(o: PnlCustomization, choices: FilterOptions): { lines: string[]; exportMeta: Partial<ExportMeta> } {
  const filtered = filterSummary(o, choices);
  const lines = [
    ...(o.header.show_date_prepared ? [`Date prepared: ${preparedToday()}`] : []),
    ...formatNotes(o.number_format),
    ...(filtered ? [filtered] : []),
  ];
  const nf = o.number_format;
  const plain = !nf.divide_by_1000 && !nf.hide_cents && !nf.negatives_in_parentheses;
  return {
    lines,
    exportMeta: {
      hideCompany: !o.header.show_company_name,
      extraLines: lines,
      ...(o.header.footer_note.trim() ? { note: o.header.footer_note.trim() } : {}),
      // Rows are exported already formatted (in thousands, say); this keeps print and Excel writing them the same way.
      ...(plain ? {} : { formatAmount: (v: number) => formatAmount(nf.divide_by_1000 ? v * 1000 : v, nf) }),
      excelNumFmt: excelNumFmt(nf),
    },
  };
}

/** Which export columns are amounts: Code and Account are not; amounts and $ changes are. */
export const exportAmountColumns = (cols: PnlColumn[]): boolean[] =>
  [false, false, ...cols.map(c => c.kind === 'amount' || c.kind === 'change')];

/** Export rows: code, account, then each column as shown. */
export function exportRows(rows: PnlMultiRow[], cols: PnlColumn[], options: PnlCustomization): string[][] {
  return rows.map(({ row, values }) => {
    if (row.kind === 'heading' || row.kind === 'empty') return ['', row.label, ...cols.map(() => '')];
    const code = row.kind === 'line' ? row.line.account_code : '';
    const label = row.kind === 'line' ? row.line.account_name : row.label;
    return [code, label, ...cols.map(c => cellText(c, values[c.key] ?? null, options.number_format))];
  });
}

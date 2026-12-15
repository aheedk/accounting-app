import { Fragment, useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { AppSelect } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { DateInput } from '@/components/ui/date-input';
import { Input } from '@/components/ui/input';
import { ReportAmountLink } from '@/components/ui/ReportAmountLink';
import { generalLedgerDrilldownUrl } from '@/lib/reportDrilldown';
import { cellText, DEFAULT_CUSTOMIZATION, type PnlColumn, type PnlCustomization, type PnlMultiRow } from './pnlColumns';
import { isNegativeText } from './reportFormat';
import { RANGES, type FilterOptions, type ReportKind, type SavedView } from './reportCustomization';

// QuickBooks' Customize panel, shared by the P&L and the Balance Sheet, and the
// multi-column report it draws. Spec: docs/specs/2026-12-14-report-customization-design.md

function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-2 text-sm ${disabled ? 'opacity-50' : ''}`}>
      <input type="checkbox" className="h-4 w-4 rounded border-input" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** A dropdown of checkboxes with a search box, for hundreds of customers. */
function MultiSelect({ label, options, selected, onChange }: {
  label: string; options: Array<{ value: string; label: string }>; selected: string[]; onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const shown = query.trim() ? options.filter(o => o.label.toLowerCase().includes(query.trim().toLowerCase())) : options;
  const summary = selected.length === 0 ? 'All' : selected.length === 1
    ? (options.find(o => o.value === selected[0])?.label ?? '1 selected') : `${selected.length} selected`;
  return (
    <div className="relative" ref={box}>
      <div className="mb-1 text-xs text-muted-foreground">{label}</div>
      <button type="button" aria-label={`${label} filter`} onClick={() => setOpen(o => !o)}
        className="flex h-9 w-full items-center justify-between rounded-md border bg-background px-2 text-left text-sm">
        <span className="truncate">{summary}</span><ChevronDown className="h-4 w-4 text-muted-foreground" />
      </button>
      {open && (
        <div className="absolute z-20 mt-1 w-full min-w-[220px] rounded-md border bg-popover p-2 shadow-md">
          <Input autoFocus placeholder={`Search ${label.toLowerCase()}`} value={query} onChange={e => setQuery(e.target.value)} className="mb-2 h-8" />
          <div className="max-h-56 overflow-y-auto">
            {shown.length === 0 && <div className="p-2 text-sm text-muted-foreground">None found</div>}
            {shown.map(o => (
              <label key={o.value} className="flex items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted">
                <input type="checkbox" className="h-4 w-4" checked={selected.includes(o.value)}
                  onChange={e => onChange(e.target.checked ? [...selected, o.value] : selected.filter(x => x !== o.value))} />
                <span className="truncate">{o.label}</span>
              </label>
            ))}
          </div>
          {selected.length > 0 && <button type="button" className="mt-2 text-xs text-link hover:underline" onClick={() => onChange([])}>Clear</button>}
        </div>
      )}
    </div>
  );
}

export function ReportCustomizePanel(props: {
  report: ReportKind;
  options: PnlCustomization;
  onChange: (o: PnlCustomization) => void;
  periodStart: string; periodEnd: string;
  onDates: (start: string, end: string) => void;
  filterChoices: FilterOptions;
  /** Accountants and up save customizations; anyone may still customize the view in front of them. */
  canSave: boolean;
  onSave: () => void;
}) {
  const o = props.options;
  const set = (patch: Partial<PnlCustomization>) => props.onChange({ ...o, ...patch });
  const setNf = (patch: Partial<PnlCustomization['number_format']>) => set({ number_format: { ...o.number_format, ...patch } });
  const setHeader = (patch: Partial<PnlCustomization['header']>) => set({ header: { ...o.header, ...patch } });
  const setFilters = (patch: Partial<PnlCustomization['filters']>) => set({ filters: { ...o.filters, ...patch } });
  const comparing = o.previous_period || o.previous_year;
  const pnl = props.report === 'pnl';
  const heading = (text: string) => <div className="text-xs font-medium uppercase text-muted-foreground">{text}</div>;
  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Customize report</h2>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => props.onChange({ ...DEFAULT_CUSTOMIZATION, range: o.range })}>Reset</Button>
          {props.canSave && <Button size="sm" onClick={props.onSave}>Save customization</Button>}
        </div>
      </div>
      <div className="grid gap-6 md:grid-cols-3">
        <div className="space-y-2">
          {heading('Report period')}
          <AppSelect className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={o.range}
            onChange={e => set({ range: e.target.value as PnlCustomization['range'] })}>
            {RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </AppSelect>
          {o.range === 'custom' && (
            <div className="flex gap-2">
              <DateInput value={props.periodStart} onChange={e => props.onDates(e.target.value, props.periodEnd)} />
              <DateInput value={props.periodEnd} onChange={e => props.onDates(props.periodStart, e.target.value)} />
            </div>
          )}
          <div className="pt-2">{heading('Display columns by')}</div>
          <AppSelect className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={o.columns_by}
            onChange={e => set({ columns_by: e.target.value as PnlCustomization['columns_by'] })}>
            <option value="total">Total only</option>
            <option value="month">Months</option>
            <option value="quarter">Quarters</option>
            <option value="year">Years</option>
          </AppSelect>
          {!pnl && o.columns_by !== 'total' && <p className="text-xs text-muted-foreground">Each column is the balance at that period's end.</p>}
        </div>
        <div className="space-y-2">
          {heading('Compare another period')}
          <Check label="Previous period (PP)" checked={o.previous_period} onChange={v => set({ previous_period: v })} />
          <Check label="Previous year (PY)" checked={o.previous_year} onChange={v => set({ previous_year: v })} />
          <div className="ml-6 space-y-2">
            <Check label="$ change" checked={o.dollar_change} disabled={!comparing} onChange={v => set({ dollar_change: v })} />
            <Check label="% change" checked={o.percent_change} disabled={!comparing} onChange={v => set({ percent_change: v })} />
          </div>
          {/* A balance sheet is already "to date": no YTD there. */}
          {pnl && <Check label="Year-to-date" checked={o.year_to_date} onChange={v => set({ year_to_date: v })} />}
          {pnl && <Check label="Previous year-to-date" checked={o.previous_year_to_date} onChange={v => set({ previous_year_to_date: v })} />}
          <div className="pt-2">{heading('Percentages')}</div>
          {pnl
            ? <Check label="% of Income" checked={o.percent_of_income} onChange={v => set({ percent_of_income: v })} />
            : <Check label="% of Column" checked={o.percent_of_column} onChange={v => set({ percent_of_column: v })} />}
        </div>
        <div className="space-y-2">
          {heading('Number format')}
          <Check label="Divide by 1,000" checked={o.number_format.divide_by_1000} onChange={v => setNf({ divide_by_1000: v })} />
          <Check label="Hide cents" checked={o.number_format.hide_cents} onChange={v => setNf({ hide_cents: v })} />
          <Check label="Negatives in parentheses" checked={o.number_format.negatives_in_parentheses} onChange={v => setNf({ negatives_in_parentheses: v })} />
          <Check label="Negatives in red" checked={o.number_format.negatives_in_red} onChange={v => setNf({ negatives_in_red: v })} />
          <Check label="Hide zero rows" checked={o.number_format.hide_zero_rows} onChange={v => setNf({ hide_zero_rows: v })} />
        </div>
      </div>
      <div className="mt-6 grid gap-6 md:grid-cols-3">
        <div className="space-y-2 md:col-span-2">
          {heading('Filters')}
          <div className="grid gap-3 sm:grid-cols-3">
            <MultiSelect label="Customer" options={props.filterChoices.customers.map(c => ({ value: c.id, label: c.name }))}
              selected={o.filters.customer_ids} onChange={v => setFilters({ customer_ids: v })} />
            <MultiSelect label="Vendor" options={props.filterChoices.vendors.map(c => ({ value: c.id, label: c.name }))}
              selected={o.filters.vendor_ids} onChange={v => setFilters({ vendor_ids: v })} />
            <MultiSelect label="Class" options={props.filterChoices.classes.map(c => ({ value: c, label: c }))}
              selected={o.filters.class_names} onChange={v => setFilters({ class_names: v })} />
          </div>
          <p className="text-xs text-muted-foreground">A transaction must match every filter that is set.</p>
        </div>
        <div className="space-y-2">
          {heading('Header and footer')}
          <Check label="Company name" checked={o.header.show_company_name} onChange={v => setHeader({ show_company_name: v })} />
          <Check label="Date prepared" checked={o.header.show_date_prepared} onChange={v => setHeader({ show_date_prepared: v })} />
          <div>
            <div className="mb-1 text-xs text-muted-foreground">Footer note</div>
            <Input value={o.header.footer_note} maxLength={200} placeholder="e.g. Unaudited"
              onChange={e => setHeader({ footer_note: e.target.value })} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The saved-report dropdown, and delete for those who may. */
export function SavedViewPicker({ views, viewId, onPick, canDelete, onDelete, deleteIcon }: {
  views: SavedView[]; viewId: string; onPick: (id: string) => void; canDelete: boolean; onDelete: () => void; deleteIcon: React.ReactNode;
}) {
  if (views.length === 0) return null;
  return (
    <>
      <AppSelect className="h-9 w-48 rounded-md border bg-background px-2 text-sm" value={viewId} onChange={e => onPick(e.target.value)}>
        <option value="">Saved customizations…</option>
        {views.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
      </AppSelect>
      {viewId && canDelete && (
        <Button variant="ghost" size="icon" aria-label="Delete saved customization" onClick={onDelete}>{deleteIcon}</Button>
      )}
    </>
  );
}

/** The multi-column report, in the chosen number format. */
export function ReportMultiColumnTable({ cols, rows, options }: { cols: PnlColumn[]; rows: PnlMultiRow[]; options: PnlCustomization }) {
  const nf = options.number_format;
  const red = nf.negatives_in_red;
  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b">
            <th className="sticky left-0 bg-card p-3 text-left font-medium" />
            {cols.map(c => (
              <th key={c.key} className={`whitespace-nowrap p-3 text-right text-xs font-medium ${c.kind === 'amount' ? '' : 'text-muted-foreground'}`}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ row, values }, i) => {
            if (row.kind === 'heading' || row.kind === 'empty') {
              return (
                <tr key={i} className="border-b">
                  <td colSpan={cols.length + 1} className={row.kind === 'heading'
                    ? 'p-3 text-xs font-medium uppercase tracking-wide text-muted-foreground'
                    : 'p-3 pl-8 text-muted-foreground'}>{row.label}</td>
                </tr>
              );
            }
            const strong = row.kind !== 'line';
            return (
              <tr key={i} className={`border-b ${strong ? 'font-semibold' : 'hover:bg-muted/30'}`}>
                <td className={`sticky left-0 whitespace-nowrap bg-card p-3 ${row.kind === 'line' ? 'pl-8' : ''}`}>
                  {row.kind === 'line'
                    ? <><span className="mr-3 font-mono text-muted-foreground">{row.line.account_code}</span>{row.line.account_name}</>
                    : row.label}
                </td>
                {cols.map(c => {
                  const v = values[c.key] ?? null;
                  const text = cellText(c, v, nf);
                  const negativeClass = red && typeof v === 'string' && isNegativeText(text) ? 'text-destructive' : '';
                  return (
                    <td key={c.key} className={`whitespace-nowrap p-3 text-right font-mono ${c.kind === 'amount' ? '' : 'text-muted-foreground'} ${negativeClass}`}>
                      {row.kind === 'line' && row.line.account_id && c.kind === 'amount' && v !== null
                        ? (
                          <ReportAmountLink
                            to={generalLedgerDrilldownUrl({ accountId: row.line.account_id, periodStart: c.period.start, periodEnd: c.period.end })}
                            title={`View ${row.line.account_name} transactions in the General Ledger`}
                          >{text}</ReportAmountLink>
                        )
                        : <Fragment>{text}</Fragment>}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}


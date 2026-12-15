import { useCallback, useEffect, useState } from 'react';
import { FileDown, Printer, SlidersHorizontal, Trash2 } from 'lucide-react';
import { DateInput } from '@/components/ui/date-input';
import { api } from '@/lib/apiClient';
import { useActiveBusinessId } from '@/lib/business';
import { useAuth } from '@/auth/useAuth';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ReportCard } from '@/components/ui/ReportCard';
import { fmtMoney, fmtSigned } from '@/lib/money';
import { fmtLongDate } from '@/lib/dates';
import { useFiscalYear } from '@/lib/fiscalYear';
import { downloadAsExcel } from '@/lib/download';
import { ReportAmountLink } from '@/components/ui/ReportAmountLink';
import { generalLedgerDrilldownUrl } from '@/lib/reportDrilldown';
import { printReport } from '@/lib/reportExport';
import { LoadingIndicator } from '@/components/ui/LoadingIndicator';
import { pnlRows, type PnlReport } from './pnlLayout';
import { todayLocal } from '@/lib/dates';
import { useCan } from '@/lib/roleAccess';
import {
  buildColumns, filterParams, isCustomized, multiColumnRows, periodsParam, periodsToFetch, resolveRange, withoutZeroRows,
  type PnlCustomization,
} from './pnlColumns';
import { ReportCustomizePanel, ReportMultiColumnTable, SavedViewPicker } from './ReportCustomize';
import { exportAmountColumns, exportRows, reportHeading, useReportCustomization } from './reportCustomization';

function pickErr(e: unknown): string {
  return (e as { response?: { data?: { error?: { message?: string } } } } | undefined)
    ?.response?.data?.error?.message ?? 'Failed to load report';
}

function ytdRange(now: Date): { start: string; end: string } {
  const y = now.getFullYear();
  const iso = (d: Date): string => {
    const yy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  };
  return { start: `${y}-01-01`, end: iso(now) };
}

export default function ProfitLossPage() {
  const [bizId] = useActiveBusinessId();
  const { businesses } = useAuth();
  const bizName = businesses.find(b => b.id === bizId)?.name ?? '';
  const defaults = ytdRange(new Date());
  // Year to date starts at the client's fiscal year, not always January 1.
  const fiscalYear = useFiscalYear();
  const [periodStart, setPeriodStart] = useState<string>(fiscalYear.start);
  const [periodEnd, setPeriodEnd] = useState<string>(defaults.end);
  const [report, setReport] = useState<PnlReport | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [err, setErr] = useState<string | null>(null);
  // QuickBooks' Customize panel (12-09, items 124 and 125; Balance Sheet round 12-14).
  const can = useCan();
  const applyDates = useCallback((o: PnlCustomization) => {
    if (o.range !== 'custom') {
      const r = resolveRange(o, todayLocal(), fiscalYear.startMonth);
      setPeriodStart(r.start); setPeriodEnd(r.end);
    } else if (o.period_start && o.period_end) {
      setPeriodStart(o.period_start); setPeriodEnd(o.period_end);
    }
  }, [fiscalYear.startMonth]);
  const cz = useReportCustomization('pnl', bizId, applyDates);
  const options = cz.options;
  const [multi, setMulti] = useState<PnlReport[] | null>(null);
  const customized = isCustomized(options);
  const cols = customized ? buildColumns(options, { start: periodStart, end: periodEnd }, fiscalYear.startMonth) : [];
  const colsParam = customized ? periodsParam(periodsToFetch(cols)) : '';
  const filterKey = JSON.stringify(filterParams(options));

  const setDates = (start: string, end: string) => {
    setPeriodStart(start); setPeriodEnd(end);
    cz.setOptions(o => ({ ...o, range: 'custom', period_start: start, period_end: end }));
  };

  const load = useCallback(async (): Promise<void> => {
    if (!bizId) return;
    setLoading(true);
    setErr(null);
    try {
      if (colsParam) {
        const r = await api.get<{ reports: PnlReport[] }>(`/businesses/${bizId}/reports/pnl/columns`, { params: { periods: colsParam, ...(JSON.parse(filterKey) as Record<string, string>) } });
        setMulti(r.data.reports);
      } else {
        setMulti(null);
      }
      const r = await api.get<PnlReport>(`/businesses/${bizId}/reports/pnl`, {
        params: { period_start: periodStart, period_end: periodEnd },
      });
      setReport(r.data);
    } catch (e: unknown) {
      setErr(pickErr(e));
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [bizId, periodStart, periodEnd, colsParam, filterKey]);

  useEffect(() => { void load(); }, [load]);

  const allRows = customized && multi ? multiColumnRows(cols, multi) : null;
  const multiRows = allRows && options.number_format.hide_zero_rows ? withoutZeroRows(allRows, cols) : allRows;
  // With filters on, the cards show the filtered totals (the Total column's own report).
  const shown = (multi && customized ? multi.find(r => r.period_start === periodStart && r.period_end === periodEnd) : null) ?? report;
  const heading = reportHeading(options, cz.filterChoices);

  const [excelBusy, setExcelBusy] = useState(false);
  if (!bizId) return <div>Pick a business.</div>;

  // No Section column: each section is a heading row of its own, as on the page.
  const dlHeaders = multiRows ? ['Code', 'Account', ...cols.map(c => c.label)] : ['Code', 'Account', 'Amount'];
  const dlRows = () => multiRows ? exportRows(multiRows, cols, options) : report ? pnlRows(report).map(row => {
    switch (row.kind) {
      case 'heading': return ['', row.label, ''];
      case 'line': return [row.line.account_code, row.line.account_name, row.line.amount];
      case 'empty': return ['', row.label, ''];
      default: return ['', row.label, row.amount];
    }
  }) : [];

  const netIncomeNum = shown ? parseFloat(shown.net_income) : 0;
  const exportMeta = () => ({
    title: cz.viewName ?? 'Profit & Loss',
    subtitle: `${fmtLongDate(periodStart)} – ${fmtLongDate(periodEnd)}`,
    ...heading.exportMeta,
    ...(multiRows ? { amountColumns: exportAmountColumns(cols) } : {}),
  });
  async function handleExport() {
    setExcelBusy(true);
    try { await downloadAsExcel(dlHeaders, dlRows(), `pnl-${periodStart}-${periodEnd}`, exportMeta()); } finally { setExcelBusy(false); }
  }

  function handlePrint() {
    printReport({ ...exportMeta(), headers: dlHeaders, rows: dlRows() });
  }
  const netIncomeClass = netIncomeNum >= 0 ? 'text-emerald-600' : 'text-destructive';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-end gap-3">
        <h1 className="sr-only">Profit &amp; Loss</h1>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <div className="mb-1 text-xs text-muted-foreground">Period start</div>
            <DateInput value={periodStart} onChange={e => setDates(e.target.value, periodEnd)} />
          </div>
          <div>
            <div className="mb-1 text-xs text-muted-foreground">Period end</div>
            <DateInput value={periodEnd} onChange={e => setDates(periodStart, e.target.value)} />
          </div>
          <Button variant="outline" onClick={() => { void load(); }} disabled={loading}>
            {loading ? <span className="inline-flex items-center gap-2"><LoadingIndicator size="sm" /> Loading…</span> : 'Refresh'}
          </Button>
          <div className="flex items-center gap-2">
            <SavedViewPicker views={cz.views} viewId={cz.viewId} onPick={cz.setViewId}
              canDelete={can.accountant} onDelete={() => void cz.remove()} deleteIcon={<Trash2 className="h-4 w-4" />} />
            <Button variant={cz.open ? 'secondary' : 'outline'} onClick={() => cz.setOpen(o => !o)} aria-expanded={cz.open}>
              <SlidersHorizontal className="mr-2 h-4 w-4" />Customize
            </Button>
            <div className="relative group">
              <button className="inline-flex h-9 w-9 items-center justify-center rounded-md border bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground disabled:opacity-50" onClick={handleExport} disabled={excelBusy} aria-label="Export to Excel">
                <FileDown className="h-4 w-4" />
              </button>
              <div className="pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded bg-gray-900 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100">Export to Excel</div>
            </div>
            <div className="relative group">
              <button className="inline-flex h-9 w-9 items-center justify-center rounded-md border bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground" onClick={handlePrint} aria-label="Print">
                <Printer className="h-4 w-4" />
              </button>
              <div className="pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded bg-gray-900 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100">Print</div>
            </div>
          </div>
        </div>
      </div>

      {cz.open && (
        <ReportCustomizePanel
          report="pnl" options={options} onChange={cz.apply}
          periodStart={periodStart} periodEnd={periodEnd} onDates={setDates}
          filterChoices={cz.filterChoices}
          canSave={can.accountant} onSave={() => void cz.save({ start: periodStart, end: periodEnd })}
        />
      )}

      {(err ?? cz.err) && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          {err ?? cz.err}
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card>
              <CardContent className="p-4">
                <div className="text-xs uppercase text-muted-foreground">Revenue Total</div>
                <div className="mt-1 text-2xl font-semibold font-mono">{fmtMoney(shown?.revenue_total ?? report.revenue_total)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs uppercase text-muted-foreground">Expense Total</div>
                <div className="mt-1 text-2xl font-semibold font-mono">{fmtMoney(shown?.expense_total ?? report.expense_total)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs uppercase text-muted-foreground">Net Income</div>
                <div className={`mt-1 text-2xl font-semibold font-mono ${netIncomeClass}`}>{fmtSigned(shown?.net_income ?? report.net_income)}</div>
              </CardContent>
            </Card>
          </div>

          <ReportCard
            companyName={options.header.show_company_name ? bizName : ''}
            title={cz.viewName ? `Profit and Loss · ${cz.viewName}` : 'Profit and Loss'}
            subtitle={`${fmtLongDate(report.period_start)} – ${fmtLongDate(report.period_end)}`}
            lines={heading.lines}
            {...(heading.exportMeta.note ? { note: heading.exportMeta.note } : {})}
          >
            {multiRows ? <ReportMultiColumnTable cols={cols} rows={multiRows} options={options} /> : (
            <div className="w-full overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {pnlRows(report).map((row, i) => {
                  switch (row.kind) {
                    case 'heading':
                      return (
                        <tr key={i} className="border-b">
                          <td colSpan={2} className="p-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">{row.label}</td>
                        </tr>
                      );
                    case 'empty':
                      return <tr key={i} className="border-b"><td colSpan={2} className="p-3 pl-8 text-muted-foreground">{row.label}</td></tr>;
                    case 'line':
                      return (
                        <tr key={i} className="border-b hover:bg-muted/30">
                          <td className="p-3 pl-8"><span className="mr-3 font-mono text-muted-foreground">{row.line.account_code}</span>{row.line.account_name}</td>
                          <td className="p-3 text-right font-mono">
                            <ReportAmountLink
                              to={generalLedgerDrilldownUrl({ accountId: row.line.account_id, periodStart: report.period_start, periodEnd: report.period_end })}
                              title={`View ${row.line.account_name} transactions in the General Ledger`}
                            >
                              {fmtMoney(row.line.amount)}
                            </ReportAmountLink>
                          </td>
                        </tr>
                      );
                    case 'total':
                      return (
                        <tr key={i} className="border-b font-semibold">
                          <td className="p-3">{row.label}</td>
                          <td className="p-3 text-right font-mono">{fmtMoney(row.amount)}</td>
                        </tr>
                      );
                    case 'result':
                      return (
                        <tr key={i} className={row.final ? 'font-semibold' : 'border-b font-semibold'}>
                          <td className="p-3">{row.label}</td>
                          <td className={`p-3 text-right font-mono ${row.final ? netIncomeClass : ''}`}>{fmtSigned(row.amount)}</td>
                        </tr>
                      );
                  }
                })}
              </tbody>
            </table>
            </div>
            )}
          </ReportCard>
        </>
      )}
    </div>
  );
}

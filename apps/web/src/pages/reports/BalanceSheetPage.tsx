import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { FileDown, Printer, SlidersHorizontal, Trash2 } from 'lucide-react';
import { DateInput } from '@/components/ui/date-input';
import { Decimal } from 'decimal.js';
import { api } from '@/lib/apiClient';
import { useActiveBusinessId } from '@/lib/business';
import { Button } from '@/components/ui/button';
import { ReportCard } from '@/components/ui/ReportCard';
import { useAuth } from '@/auth/useAuth';
import { fmtMoney } from '@/lib/money';
import { downloadAsExcel } from '@/lib/download';
import { fmtLongDate, todayLocal } from '@/lib/dates';
import { pickErr } from '@/lib/apiErrors';
import { ReportAmountLink } from '@/components/ui/ReportAmountLink';
import { generalLedgerDrilldownUrl, LEDGER_HISTORY_START } from '@/lib/reportDrilldown';
import { printReport } from '@/lib/reportExport';
import { assetBlocks, liabilityBlocks, type SheetBlock } from '@/lib/balanceSheetLayout';
import { useFiscalYear } from '@/lib/fiscalYear';
import { useCan } from '@/lib/roleAccess';
import { bsMultiColumnRows, buildBsColumns, datesToFetch, type BalanceSheetReport, type BsLine } from './bsColumns';
import { filterParams, hasFilters, isCustomized, resolveRange, withoutZeroRows, type PnlCustomization } from './pnlColumns';
import { ReportCustomizePanel, ReportMultiColumnTable, SavedViewPicker } from './ReportCustomize';
import { exportAmountColumns, exportRows, reportHeading, useReportCustomization } from './reportCustomization';


const EMPTY_REPORT: BalanceSheetReport = {
  as_of: '',
  asset_lines: [],
  assets_total: '0',
  liability_lines: [],
  liabilities_total: '0',
  equity_lines: [],
  equity_total: '0',
  net_income_ytd: '0',
  liabilities_equity_total: '0',
  in_balance: true,
};

export default function BalanceSheetPage() {
  const [bizId] = useActiveBusinessId();
  const { businesses } = useAuth();
  const bizName = businesses.find(b => b.id === bizId)?.name ?? '';
  const [asOf, setAsOf] = useState(todayLocal());
  const [report, setReport] = useState<BalanceSheetReport>(EMPTY_REPORT);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // QuickBooks' Customize panel, as on the P&L (12-14). The range's end is the
  // as-of date; its start matters only when columns split it into periods.
  const fiscalYear = useFiscalYear();
  const [rangeStart, setRangeStart] = useState<string>(fiscalYear.start);
  const can = useCan();
  const applyDates = useCallback((o: PnlCustomization) => {
    if (o.range !== 'custom') {
      const r = resolveRange(o, todayLocal(), fiscalYear.startMonth);
      setRangeStart(r.start); setAsOf(r.end);
    } else if (o.period_start && o.period_end) {
      setRangeStart(o.period_start); setAsOf(o.period_end);
    }
  }, [fiscalYear.startMonth]);
  const cz = useReportCustomization('balance_sheet', bizId, applyDates);
  const options = cz.options;
  const customized = isCustomized(options);
  const cols = customized ? buildBsColumns(options, { start: rangeStart, end: asOf }, fiscalYear.startMonth) : [];
  const datesParam = customized ? datesToFetch(cols).join(',') : '';
  const filterKey = JSON.stringify(filterParams(options));
  const [multi, setMulti] = useState<BalanceSheetReport[] | null>(null);
  const setDates = (start: string, end: string) => {
    setRangeStart(start); setAsOf(end);
    cz.setOptions(o => ({ ...o, range: 'custom', period_start: start, period_end: end }));
  };

  const load = useCallback(async (): Promise<void> => {
    if (!bizId) return;
    setLoading(true);
    setErr(null);
    try {
      if (datesParam) {
        const m = await api.get<{ reports: BalanceSheetReport[] }>(`/businesses/${bizId}/reports/balance-sheet/columns`,
          { params: { dates: datesParam, ...(JSON.parse(filterKey) as Record<string, string>) } });
        setMulti(m.data.reports);
      } else {
        setMulti(null);
      }
      const r = await api.get<BalanceSheetReport>(
        `/businesses/${bizId}/reports/balance-sheet`,
        { params: { as_of: asOf } },
      );
      setReport(r.data);
    } catch (e: unknown) {
      setErr(pickErr(e));
      setReport(EMPTY_REPORT);
    } finally {
      setLoading(false);
    }
  }, [bizId, asOf, datesParam, filterKey]);

  useEffect(() => { void load(); }, [load]);

  const equityPlusNi = useMemo(
    () => new Decimal(report.equity_total || '0').plus(new Decimal(report.net_income_ytd || '0')).toFixed(4),
    [report.equity_total, report.net_income_ytd],
  );

  // Assets and liabilities under their account types, as QuickBooks lays the sheet out.
  const assets = useMemo(() => assetBlocks(report.asset_lines), [report.asset_lines]);
  const liabilities = useMemo(() => liabilityBlocks(report.liability_lines), [report.liability_lines]);

  const allRows = customized && multi ? bsMultiColumnRows(cols, multi) : null;
  const multiRows = allRows && options.number_format.hide_zero_rows ? withoutZeroRows(allRows, cols) : allRows;
  const heading = reportHeading(options, cz.filterChoices);

  const [excelBusy, setExcelBusy] = useState(false);
  if (!bizId) return <div>Pick a business.</div>;

  function blockExportRows(blocks: SheetBlock<BsLine>[]): string[][] {
    return blocks.flatMap(block => [
      ...(block.label ? [['', block.label, '']] : []),
      ...block.groups.flatMap(group => [
        ['', group.label, ''],
        ...group.lines.map(l => [l.account_code, l.account_name, l.amount]),
        ['', `Total ${group.label}`, group.total],
      ]),
      ...(block.label ? [['', `Total ${block.label}`, block.total]] : []),
    ]);
  }

  function accountRow(l: BsLine, indent: string) {
    return (
      <tr key={l.account_id} className="border-b hover:bg-muted/30">
        <td className={`p-3 ${indent}`}><span className="mr-3 font-mono text-muted-foreground">{l.account_code}</span>{l.account_name}</td>
        <td className="p-3 text-right font-mono">
          <ReportAmountLink
            to={generalLedgerDrilldownUrl({ accountId: l.account_id, periodStart: LEDGER_HISTORY_START, periodEnd: report.as_of })}
            title={`View ${l.account_name} transactions in the General Ledger`}
          >
            {fmtMoney(l.amount)}
          </ReportAmountLink>
        </td>
      </tr>
    );
  }

  // A block is "Current Assets" with its account types inside it, or one type on its own.
  function blockRows(blocks: SheetBlock<BsLine>[]) {
    return blocks.map(block => (
      <Fragment key={block.label ?? block.groups[0]?.label}>
        {block.label && (
          <tr className="border-b">
            <td colSpan={2} className="p-3 pl-6 font-medium">{block.label}</td>
          </tr>
        )}
        {block.groups.map(group => (
          <Fragment key={group.label}>
            <tr className="border-b">
              <td colSpan={2} className={`p-3 font-medium ${block.label ? 'pl-10' : 'pl-6'}`}>{group.label}</td>
            </tr>
            {group.lines.map(l => accountRow(l, block.label ? 'pl-14' : 'pl-10'))}
            <tr className="border-b font-medium">
              <td className={`p-3 ${block.label ? 'pl-10' : 'pl-6'}`}>Total {group.label}</td>
              <td className="p-3 text-right font-mono">{fmtMoney(group.total)}</td>
            </tr>
          </Fragment>
        ))}
        {block.label && (
          <tr className="border-b font-semibold">
            <td className="p-3 pl-6">Total {block.label}</td>
            <td className="p-3 text-right font-mono">{fmtMoney(block.total)}</td>
          </tr>
        )}
      </Fragment>
    ));
  }

  // No Section column: each section is a heading row of its own, as on the page.
  const dlHeaders = multiRows ? ['Code', 'Account', ...cols.map(c => c.label)] : ['Code', 'Account', 'Amount'];
  const dlRows = () => multiRows ? exportRows(multiRows, cols, options) : [
    ['', 'Assets', ''],
    ...blockExportRows(assets),
    ['', 'Total Assets', report.assets_total],
    ['', 'Liabilities', ''],
    ...blockExportRows(liabilities),
    ['', 'Total Liabilities', report.liabilities_total],
    ['', 'Equity', ''],
    ...report.equity_lines.map(l => [l.account_code, l.account_name, l.amount]),
    ['', 'Net Income YTD', report.net_income_ytd],
    ['', 'Total Equity + Net Income', equityPlusNi],
    ['', 'Total Liabilities + Equity', report.liabilities_equity_total],
  ];
  const subtitle = multiRows && options.columns_by !== 'total'
    ? `${fmtLongDate(rangeStart)} – ${fmtLongDate(asOf)}` : `As of ${fmtLongDate(asOf)}`;
  const exportMeta = () => ({
    title: cz.viewName ?? 'Balance Sheet',
    subtitle,
    ...heading.exportMeta,
    ...(multiRows ? { amountColumns: exportAmountColumns(cols) } : {}),
  });
  async function handleExport() {
    setExcelBusy(true);
    try { await downloadAsExcel(dlHeaders, dlRows(), `balance-sheet-${asOf}`, exportMeta()); } finally { setExcelBusy(false); }
  }

  function handlePrint() {
    printReport({ ...exportMeta(), headers: dlHeaders, rows: dlRows() });
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <h1 className="sr-only">Balance Sheet</h1>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <div className="mb-1 text-xs text-muted-foreground">as of</div>
            <DateInput value={asOf} onChange={e => setDates(rangeStart, e.target.value)} />
          </div>
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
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
          report="balance_sheet" options={options} onChange={cz.apply}
          periodStart={rangeStart} periodEnd={asOf} onDates={setDates}
          filterChoices={cz.filterChoices}
          canSave={can.accountant} onSave={() => void cz.save({ start: rangeStart, end: asOf })}
        />
      )}

      {(err ?? cz.err) && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {err ?? cz.err}
        </div>
      )}

      {/* A filtered sheet shows only part of the books, so it is not expected to balance. */}
      {!hasFilters(options) && <div
        className={
          report.in_balance
            ? 'rounded-md border border-green-600/40 bg-green-600/10 p-3 text-sm font-medium text-green-700'
            : 'rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm font-medium text-destructive'
        }
      >
        {report.in_balance ? 'In balance ✓' : 'Out of balance'}
      </div>}

      <ReportCard
        companyName={options.header.show_company_name ? bizName : ''}
        title={cz.viewName ? `Balance Sheet · ${cz.viewName}` : 'Balance Sheet'}
        subtitle={subtitle}
        lines={heading.lines}
        {...(heading.exportMeta.note ? { note: heading.exportMeta.note } : {})}
      >
        {multiRows ? <ReportMultiColumnTable cols={cols} rows={multiRows} options={options} /> : (
        <div className="w-full overflow-x-auto">
        <table className="w-full text-sm">
          <tbody>
            <tr className="border-b">
              <td colSpan={2} className="p-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Assets</td>
            </tr>
            {report.asset_lines.length === 0 && (
              <tr className="border-b"><td colSpan={2} className="p-3 pl-8 text-muted-foreground">No asset balances.</td></tr>
            )}
            {blockRows(assets)}
            <tr className="border-b font-semibold">
              <td className="p-3">Total Assets</td>
              <td className="p-3 text-right font-mono">{fmtMoney(report.assets_total)}</td>
            </tr>

            <tr className="border-b">
              <td colSpan={2} className="p-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Liabilities</td>
            </tr>
            {report.liability_lines.length === 0 && (
              <tr className="border-b"><td colSpan={2} className="p-3 pl-8 text-muted-foreground">No liability balances.</td></tr>
            )}
            {blockRows(liabilities)}
            <tr className="border-b font-semibold">
              <td className="p-3">Total Liabilities</td>
              <td className="p-3 text-right font-mono">{fmtMoney(report.liabilities_total)}</td>
            </tr>

            <tr className="border-b">
              <td colSpan={2} className="p-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Equity</td>
            </tr>
            {report.equity_lines.map(l => (
              <tr key={l.account_id || l.account_name} className="border-b hover:bg-muted/30">
                <td className="p-3 pl-8"><span className="mr-3 font-mono text-muted-foreground">{l.account_code}</span>{l.account_name}</td>
                <td className="p-3 text-right font-mono">
                  {/* Earlier years' profit shown with no account behind it has nothing to drill into. */}
                  {!l.account_id ? fmtMoney(l.amount) : (
                  <ReportAmountLink
                    to={generalLedgerDrilldownUrl({ accountId: l.account_id, periodStart: LEDGER_HISTORY_START, periodEnd: report.as_of })}
                    title={`View ${l.account_name} transactions in the General Ledger`}
                  >
                    {fmtMoney(l.amount)}
                  </ReportAmountLink>
                  )}
                </td>
              </tr>
            ))}
            <tr className="border-b hover:bg-muted/30">
              <td className="p-3 pl-8 italic">Net Income YTD</td>
              <td className="p-3 text-right font-mono">{fmtMoney(report.net_income_ytd)}</td>
            </tr>
            <tr className="border-b font-semibold">
              <td className="p-3">Total Equity + Net Income</td>
              <td className="p-3 text-right font-mono">{fmtMoney(equityPlusNi)}</td>
            </tr>

            <tr className="font-semibold">
              <td className="p-3">TOTAL LIABILITIES AND EQUITY</td>
              <td className="p-3 text-right font-mono">{fmtMoney(report.liabilities_equity_total)}</td>
            </tr>
          </tbody>
        </table>
        </div>
        )}
      </ReportCard>
    </div>
  );
}

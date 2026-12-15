import { z } from 'zod';

export const pnlQuerySchema = z.object({
  period_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type PnlQuery = z.infer<typeof pnlQuerySchema>;

export const balanceSheetQuerySchema = z.object({
  as_of: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type BalanceSheetQuery = z.infer<typeof balanceSheetQuerySchema>;

export const cashFlowQuerySchema = z.object({
  period_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cash_account_id: z.string().uuid().optional(),
});
export type CashFlowQuery = z.infer<typeof cashFlowQuerySchema>;

export const periodCloseBodySchema = z.object({
  memo: z.string().max(500).nullable().optional(),
});

export const periodReopenBodySchema = z.object({
  reason: z.string().min(1).max(500),
});

// ── Customizing a report, and saving the customization (QuickBooks' Customize
// panel). Spec: docs/specs/2026-12-14-report-customization-design.md
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Several P&Ls at once, one per column: `start_end` pairs, comma-separated. */
export const MAX_PNL_COLUMNS = 60;
const MAX_PNL_COLUMNS_FOR_BS = 60;
/** Filters in a query string: comma-separated ids or class names. */
const csv = z.string().max(20_000).optional().transform(v => (v ? v.split(',').map(x => x.trim()).filter(Boolean) : []));
export const reportFiltersQuerySchema = z.object({
  customer_ids: csv.pipe(z.array(z.string().uuid())),
  vendor_ids: csv.pipe(z.array(z.string().uuid())),
  class_names: csv,
});

/** Several balance sheets at once, one per column: as-of dates, comma-separated. */
export const balanceSheetColumnsQuerySchema = reportFiltersQuerySchema.extend({
  dates: z.string().max(MAX_PNL_COLUMNS_FOR_BS * 11).transform((raw, ctx) => {
    const out = raw.split(',').filter(Boolean);
    if (out.length === 0 || out.length > MAX_PNL_COLUMNS_FOR_BS || out.some(d => !/^\d{4}-\d{2}-\d{2}$/.test(d))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Between 1 and ${MAX_PNL_COLUMNS_FOR_BS} dates (YYYY-MM-DD)` });
      return z.NEVER;
    }
    return out;
  }),
});

export const pnlColumnsQuerySchema = reportFiltersQuerySchema.extend({
  periods: z.string().max(MAX_PNL_COLUMNS * 22).transform((raw, ctx) => {
    const out: Array<{ start: string; end: string }> = [];
    for (const part of raw.split(',').filter(Boolean)) {
      const [start = '', end = ''] = part.split('_');
      if (!isoDate.safeParse(start).success || !isoDate.safeParse(end).success || start > end) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `"${part}" is not a period (start_end)` });
        return z.NEVER;
      }
      out.push({ start, end });
    }
    if (out.length === 0 || out.length > MAX_PNL_COLUMNS) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Between 1 and ${MAX_PNL_COLUMNS} periods` });
      return z.NEVER;
    }
    return out;
  }),
});

/** Which dates the report covers. Anything but custom moves with today's date, so a saved report stays current. */
export const REPORT_RANGES = [
  'custom', 'this_month', 'this_quarter', 'this_year', 'this_year_to_date',
  'last_month', 'last_quarter', 'last_year', 'last_year_to_date',
] as const;
export type ReportRange = (typeof REPORT_RANGES)[number];

// New groups default, so a customization saved before them still opens.
export const reportFiltersSchema = z.object({
  customer_ids: z.array(z.string().uuid()).max(500).default([]),
  vendor_ids: z.array(z.string().uuid()).max(500).default([]),
  class_names: z.array(z.string().max(200)).max(200).default([]),
});
export type ReportFiltersInput = z.infer<typeof reportFiltersSchema>;

export const numberFormatSchema = z.object({
  divide_by_1000: z.boolean().default(false),
  hide_cents: z.boolean().default(false),
  negatives_in_parentheses: z.boolean().default(false),
  negatives_in_red: z.boolean().default(false),
  hide_zero_rows: z.boolean().default(true),
});
export type NumberFormat = z.infer<typeof numberFormatSchema>;

export const reportHeaderSchema = z.object({
  show_company_name: z.boolean().default(true),
  show_date_prepared: z.boolean().default(true),
  footer_note: z.string().max(200).default(''),
});
export type ReportHeader = z.infer<typeof reportHeaderSchema>;

/** The Customize panel, shared by the P&L and the Balance Sheet; each report uses the options that apply to it. */
export const pnlCustomizationSchema = z.object({
  range: z.enum(REPORT_RANGES),
  /** Used when range is custom. */
  period_start: isoDate.optional(),
  period_end: isoDate.optional(),
  /** Display columns by: one Total, or one per month/quarter/year (on the Balance Sheet, the balance at each one's end). */
  columns_by: z.enum(['total', 'month', 'quarter', 'year']),
  previous_period: z.boolean(),
  previous_year: z.boolean(),
  /** Shown beside each comparison turned on. */
  dollar_change: z.boolean(),
  percent_change: z.boolean(),
  /** P&L only. */
  year_to_date: z.boolean(),
  previous_year_to_date: z.boolean(),
  percent_of_income: z.boolean(),
  /** Balance Sheet only: each line as a % of total assets. */
  percent_of_column: z.boolean().default(false),
  filters: reportFiltersSchema.default({}),
  number_format: numberFormatSchema.default({}),
  header: reportHeaderSchema.default({}),
});
export type PnlCustomization = z.infer<typeof pnlCustomizationSchema>;
export type ReportCustomization = PnlCustomization;
export const REPORT_VIEW_REPORTS = ['pnl', 'balance_sheet'] as const;
export type ReportViewReport = (typeof REPORT_VIEW_REPORTS)[number];

export const reportViewSaveSchema = z.object({
  report: z.enum(REPORT_VIEW_REPORTS),
  name: z.string().trim().min(1).max(100),
  options: pnlCustomizationSchema,
});
export type ReportViewSave = z.infer<typeof reportViewSaveSchema>;

export const reportViewListQuerySchema = z.object({ report: z.enum(REPORT_VIEW_REPORTS).default('pnl') });

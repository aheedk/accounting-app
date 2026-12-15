import type { Kysely, Transaction } from 'kysely';
import { AUDIT, schemas } from '@accounting/shared';
import type { DB } from '../../db/types.js';
import { NotFoundError } from '../../lib/errors.js';
import { record as auditRecord } from '../audit/auditService.js';
import { scopeBusiness, type ServiceCtx } from '../../lib/ctx.js';
import { profitLoss, type PnlReport } from './profitLossService.js';
import { balanceSheet, type BalanceSheetReport } from './balanceSheetService.js';
import type { ReportFilters } from './reportFilters.js';

// QuickBooks' Customize panel on a report, and "Save customization".
// Spec: docs/specs/2026-12-14-report-customization-design.md

export type ReportView = {
  id: string; report: schemas.ReportViewReport; name: string; options: schemas.ReportCustomization;
  owner_user_id: string;
};

/** One P&L per column. Run one at a time so a 24-column report doesn't take the whole connection pool. */
export async function profitLossColumns(
  db: Kysely<DB>, business_id: string, periods: Array<{ start: string; end: string }>, filters?: ReportFilters,
): Promise<PnlReport[]> {
  const out: PnlReport[] = [];
  for (const p of periods) out.push(await profitLoss(db, { business_id, period_start: p.start, period_end: p.end, filters }));
  return out;
}

/** One Balance Sheet per column: the balance as of each date. */
export async function balanceSheetColumns(
  db: Kysely<DB>, business_id: string, dates: string[], filters?: ReportFilters,
): Promise<BalanceSheetReport[]> {
  const out: BalanceSheetReport[] = [];
  for (const as_of of dates) out.push(await balanceSheet(db, { business_id, as_of, filters }));
  return out;
}

export async function listViews(db: Kysely<DB>, business_id: string, report: schemas.ReportViewReport): Promise<ReportView[]> {
  const rows = await db.selectFrom('report_views')
    .select(['id', 'report', 'name', 'options', 'owner_user_id'])
    .where('business_id', '=', business_id).where('report', '=', report)
    .orderBy('name').execute();
  // A saved option the schema no longer has is dropped rather than failing the whole list.
  return rows.flatMap(r => {
    const options = schemas.pnlCustomizationSchema.safeParse(r.options);
    return options.success ? [{ ...r, options: options.data }] : [];
  });
}

/** Saves under a name. Saving again under the same name replaces it, as QuickBooks does. */
export async function saveView(trx: Transaction<DB>, ctx: ServiceCtx, input: schemas.ReportViewSave): Promise<ReportView> {
  const business_id = scopeBusiness(ctx);
  const before = await trx.selectFrom('report_views').select(['id', 'options'])
    .where('business_id', '=', business_id).where('report', '=', input.report).where('name', '=', input.name)
    .executeTakeFirst();
  const row = await trx.insertInto('report_views').values({
    business_id, report: input.report, name: input.name, options: JSON.stringify(input.options), owner_user_id: ctx.user_id,
  }).onConflict(oc => oc.columns(['business_id', 'report', 'name']).doUpdateSet({ options: JSON.stringify(input.options) }))
    .returning(['id', 'report', 'name', 'owner_user_id']).executeTakeFirstOrThrow();
  await auditRecord(trx, ctx, {
    action: AUDIT.REPORT_VIEW_SAVE, entity_type: 'report_view', entity_id: row.id,
    before: before ? { options: before.options } : null, after: { name: input.name, options: input.options },
  });
  return { ...row, options: input.options };
}

export async function deleteView(trx: Transaction<DB>, ctx: ServiceCtx, id: string): Promise<void> {
  const business_id = scopeBusiness(ctx);
  const row = await trx.deleteFrom('report_views').where('id', '=', id).where('business_id', '=', business_id)
    .returning(['id', 'name']).executeTakeFirst();
  if (!row) throw new NotFoundError('report_view', id);
  await auditRecord(trx, ctx, {
    action: AUDIT.REPORT_VIEW_DELETE, entity_type: 'report_view', entity_id: row.id, before: { name: row.name }, after: null,
  });
}


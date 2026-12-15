import { sql, type RawBuilder } from 'kysely';
import type { Kysely } from 'kysely';
import type { DB } from '../../db/types.js';

// The Customize panel's filters on the P&L and Balance Sheet: by customer,
// vendor and class. Every filter set must match (AND). Written against the
// report queries' own aliases: `jel` (the ledger line) and `je` (its entry).
// Spec: docs/specs/2026-12-14-report-customization-design.md

export type ReportFilters = {
  customer_ids?: string[] | undefined;
  vendor_ids?: string[] | undefined;
  class_names?: string[] | undefined;
};

export const hasFilters = (f: ReportFilters | undefined): f is ReportFilters =>
  !!f && ((f.customer_ids?.length ?? 0) > 0 || (f.vendor_ids?.length ?? 0) > 0 || (f.class_names?.length ?? 0) > 0);

/**
 * A ledger line belongs to a customer when its entry came from that customer's
 * invoice, payment, credit memo, expense or check, or when the line (or the
 * entry's payee) names them — a journal entry's Name column, a bank deposit's
 * "received from". Invoices and bills don't name anyone on the line itself,
 * so their documents are looked up.
 */
function customerMatch(ids: string[]): RawBuilder<boolean> {
  const list = sql`${ids}::uuid[]`;
  return sql<boolean>`(
    (je.source_type = 'invoice' AND je.source_id IN (SELECT id FROM invoices WHERE customer_id = ANY(${list})))
    OR (je.source_type = 'payment' AND je.source_id IN (SELECT id FROM payments WHERE customer_id = ANY(${list})))
    OR (je.source_type = 'credit_memo' AND je.source_id IN (SELECT id FROM credit_memos WHERE customer_id = ANY(${list})))
    OR (je.source_type = 'expense' AND je.source_id IN (SELECT id FROM expense_transactions WHERE customer_id = ANY(${list})))
    OR (je.source_type = 'check' AND je.source_id IN (SELECT id FROM checks WHERE payee_id = ANY(${list})))
    OR lower(COALESCE(jel.name, je.payee_name, '')) IN (SELECT lower(name) FROM customers WHERE id = ANY(${list}))
  )`;
}

function vendorMatch(ids: string[]): RawBuilder<boolean> {
  const list = sql`${ids}::uuid[]`;
  return sql<boolean>`(
    (je.source_type = 'bill' AND je.source_id IN (SELECT id FROM bills WHERE vendor_id = ANY(${list})))
    OR (je.source_type = 'bill_payment' AND je.source_id IN (SELECT id FROM bill_payments WHERE vendor_id = ANY(${list})))
    OR (je.source_type = 'vendor_credit' AND je.source_id IN (SELECT id FROM vendor_credits WHERE vendor_id = ANY(${list})))
    OR (je.source_type = 'expense' AND je.source_id IN (SELECT id FROM expense_transactions WHERE vendor_id = ANY(${list})))
    OR (je.source_type = 'check' AND je.source_id IN (SELECT id FROM checks WHERE payee_id = ANY(${list})))
    OR lower(COALESCE(jel.name, je.payee_name, '')) IN (SELECT lower(name) FROM vendors WHERE id = ANY(${list}))
  )`;
}

/** The filters as one SQL condition on `jel`/`je`; TRUE when none are set. */
export function filterCondition(f: ReportFilters | undefined): RawBuilder<boolean> {
  if (!hasFilters(f)) return sql<boolean>`TRUE`;
  const parts: RawBuilder<boolean>[] = [];
  if (f.customer_ids?.length) parts.push(customerMatch(f.customer_ids));
  if (f.vendor_ids?.length) parts.push(vendorMatch(f.vendor_ids));
  if (f.class_names?.length) {
    parts.push(sql<boolean>`lower(COALESCE(jel.class_name, '')) IN (${sql.join(f.class_names.map(c => sql`${c.toLowerCase()}`))})`);
  }
  return sql<boolean>`(${sql.join(parts, sql` AND `)})`;
}

/** What the filter dropdowns offer: the company's customers, vendors, and every class used on a line. */
export async function filterOptions(db: Kysely<DB>, business_id: string): Promise<{
  customers: Array<{ id: string; name: string }>; vendors: Array<{ id: string; name: string }>; classes: string[];
}> {
  const [customers, vendors, classes] = await Promise.all([
    db.selectFrom('customers').select(['id', 'name']).where('business_id', '=', business_id).orderBy('name').execute(),
    db.selectFrom('vendors').select(['id', 'name']).where('business_id', '=', business_id).orderBy('name').execute(),
    db.selectFrom('journal_entry_lines as jel').innerJoin('journal_entries as je', 'je.id', 'jel.journal_entry_id')
      .select('jel.class_name').distinct()
      .where('je.business_id', '=', business_id).where('jel.class_name', 'is not', null).where('jel.class_name', '!=', '')
      .orderBy('jel.class_name').execute(),
  ]);
  return { customers, vendors, classes: classes.map(c => c.class_name!).filter(Boolean) };
}

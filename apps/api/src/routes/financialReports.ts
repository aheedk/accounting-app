import { Router } from 'express';
import type { Request } from 'express';
import { schemas } from '@accounting/shared';
import { db } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { resolveBusiness } from '../middleware/tenancy.js';
import * as pnl from '../services/reports/profitLossService.js';
import * as bs from '../services/reports/balanceSheetService.js';
import * as cf from '../services/reports/cashFlowService.js';
import * as scf from '../services/reports/statementOfCashFlowsService.js';
import * as gl from '../services/reports/generalLedgerService.js';
import * as views from '../services/reports/reportViewService.js';
import { filterOptions } from '../services/reports/reportFilters.js';
import { requireMinRole } from '../middleware/rbac.js';
import type { ServiceCtx } from '../lib/ctx.js';

const router = Router({ mergeParams: true });
router.use('/businesses/:businessId', requireAuth, resolveBusiness);

function ctxFromReq(req: Request): ServiceCtx {
  return {
    user_id: req.auth!.user_id, firm_id: req.auth!.firm_id,
    business_id: req.tenancy!.business_id, effective_role: req.tenancy!.effective_role,
    request_id: req.request_id, ip_address: req.ip ?? '0.0.0.0',
    user_agent: req.header('user-agent') ?? '',
  };
}

// The P&L with several columns (months, quarters, comparisons): one report per period.
// Spec: docs/specs/2026-12-14-report-customization-design.md
router.get('/businesses/:businessId/reports/pnl/columns', async (req: Request, res, next) => {
  try {
    const { periods, ...filters } = schemas.pnlColumnsQuerySchema.parse(req.query);
    res.json({ reports: await views.profitLossColumns(db, req.tenancy!.business_id, periods, filters) });
  } catch (e) { next(e); }
});

router.get('/businesses/:businessId/reports/balance-sheet/columns', async (req: Request, res, next) => {
  try {
    const { dates, ...filters } = schemas.balanceSheetColumnsQuerySchema.parse(req.query);
    res.json({ reports: await views.balanceSheetColumns(db, req.tenancy!.business_id, dates, filters) });
  } catch (e) { next(e); }
});

// What the Customize panel's filters offer.
router.get('/businesses/:businessId/reports/filter-options', async (req: Request, res, next) => {
  try {
    res.json(await filterOptions(db, req.tenancy!.business_id));
  } catch (e) { next(e); }
});

// Saved customizations ("Save customization" in QuickBooks).
router.get('/businesses/:businessId/reports/views', async (req: Request, res, next) => {
  try {
    const report = schemas.reportViewListQuerySchema.parse(req.query).report;
    res.json({ views: await views.listViews(db, req.tenancy!.business_id, report) });
  } catch (e) { next(e); }
});

// Shared within the company; accountants and up save, replace and delete them (12-14 brief).
router.post('/businesses/:businessId/reports/views', requireMinRole('accountant'), async (req: Request, res, next) => {
  try {
    const body = schemas.reportViewSaveSchema.parse(req.body);
    res.json(await db.transaction().execute(trx => views.saveView(trx, ctxFromReq(req), body)));
  } catch (e) { next(e); }
});

router.delete('/businesses/:businessId/reports/views/:id', requireMinRole('accountant'), async (req: Request, res, next) => {
  try {
    await db.transaction().execute(trx => views.deleteView(trx, ctxFromReq(req), req.params['id']!));
    res.status(204).end();
  } catch (e) { next(e); }
});

router.get('/businesses/:businessId/reports/pnl', async (req: Request, res, next) => {
  try {
    const q = schemas.pnlQuerySchema.parse({
      period_start: req.query['period_start'],
      period_end: req.query['period_end'],
    });
    const report = await pnl.profitLoss(db, {
      business_id: req.tenancy!.business_id,
      period_start: q.period_start,
      period_end: q.period_end,
    });
    res.json(report);
  } catch (e) { next(e); }
});

router.get('/businesses/:businessId/reports/balance-sheet', async (req: Request, res, next) => {
  try {
    const q = schemas.balanceSheetQuerySchema.parse({
      as_of: req.query['as_of'] ?? new Date().toISOString().slice(0, 10),
    });
    const report = await bs.balanceSheet(db, {
      business_id: req.tenancy!.business_id,
      as_of: q.as_of,
    });
    res.json(report);
  } catch (e) { next(e); }
});

router.get('/businesses/:businessId/reports/statement-of-cash-flows', async (req: Request, res, next) => {
  try {
    const q = schemas.pnlQuerySchema.parse({
      period_start: req.query['period_start'],
      period_end: req.query['period_end'],
    });
    res.json(await scf.statementOfCashFlows(db, {
      business_id: req.tenancy!.business_id,
      period_start: q.period_start,
      period_end: q.period_end,
    }));
  } catch (e) { next(e); }
});

router.get('/businesses/:businessId/reports/cash-flow', async (req: Request, res, next) => {
  try {
    const q = schemas.cashFlowQuerySchema.parse({
      period_start: req.query['period_start'],
      period_end: req.query['period_end'],
      ...(typeof req.query['cash_account_id'] === 'string' ? { cash_account_id: req.query['cash_account_id'] } : {}),
    });
    const report = await cf.cashFlow(db, {
      business_id: req.tenancy!.business_id,
      period_start: q.period_start,
      period_end: q.period_end,
      ...(q.cash_account_id !== undefined ? { cash_account_id: q.cash_account_id } : {}),
    });
    res.json(report);
  } catch (e) { next(e); }
});

router.get('/businesses/:businessId/reports/general-ledger', async (req: Request, res, next) => {
  try {
    const q = schemas.generalLedgerQuerySchema.parse({
      period_start: req.query['period_start'],
      period_end: req.query['period_end'],
      ...(typeof req.query['account_id'] === 'string' ? { account_id: req.query['account_id'] } : {}),
    });
    const report = await gl.generalLedger(db, {
      business_id: req.tenancy!.business_id,
      period_start: q.period_start,
      period_end: q.period_end,
      ...(q.account_id !== undefined ? { account_id: q.account_id } : {}),
    });
    res.json(report);
  } catch (e) { next(e); }
});

router.get('/businesses/:businessId/reports/register/:accountId', async (req: Request, res, next) => {
  try {
    const register = await gl.accountRegister(db, {
      business_id: req.tenancy!.business_id,
      account_id: req.params['accountId']!,
    });
    res.json(register);
  } catch (e) { next(e); }
});

export default router;

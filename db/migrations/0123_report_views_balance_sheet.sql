-- Saved customizations for the Balance Sheet too (0122 allowed only the P&L).
-- Spec: docs/specs/2026-12-14-report-customization-design.md
ALTER TABLE report_views DROP CONSTRAINT IF EXISTS report_views_report_check;
ALTER TABLE report_views ADD CONSTRAINT report_views_report_check CHECK (report IN ('pnl', 'balance_sheet'));

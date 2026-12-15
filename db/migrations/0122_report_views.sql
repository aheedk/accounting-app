-- A report's customization (columns by month/quarter/year, comparisons,
-- % of income, its date range), saved under a name to open again: QuickBooks'
-- "Save customization". Spec: docs/specs/2026-12-14-report-customization-design.md
CREATE TABLE IF NOT EXISTS report_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id),
  report text NOT NULL CHECK (report IN ('pnl')),
  name text NOT NULL,
  options jsonb NOT NULL,
  owner_user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, report, name)
);
CREATE INDEX IF NOT EXISTS report_views_business ON report_views (business_id, report);
CREATE TRIGGER report_views_updated_at BEFORE UPDATE ON report_views FOR EACH ROW EXECUTE FUNCTION set_updated_at();

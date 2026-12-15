import type { ColumnType, Generated } from 'kysely';

type Timestamp = ColumnType<Date, string | Date, string | Date>;

export type UserRole = 'firm_admin' | 'accountant' | 'staff' | 'viewer' | 'client';

export interface FirmsTable {
  id: Generated<string>;
  name: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  // Firm security settings (migration 0109): every login sets up the second
  // step; a browser left alone this many minutes is signed out.
  require_two_step: Generated<boolean>;
  idle_sign_out_minutes: Generated<number>;
  // The firm's single top-level owner, and a pending transfer of that
  // designation (migration 0118). See docs/specs/2026-11-15-user-invitations-and-signin-design.md.
  primary_admin_user_id: string | null;
  transfer_target_user_id: string | null;
  transfer_token_hash: string | null;
  transfer_expires_at: Timestamp | null;
}

export interface BusinessAddress {
  line1?: string | undefined;
  line2?: string | undefined;
  city?: string | undefined;
  state?: string | undefined;
  postal_code?: string | undefined;
  country?: string | undefined;
}

export interface BusinessesTable {
  id: Generated<string>;
  firm_id: string;
  name: string;
  legal_name: string | null;
  tax_id: string | null;
  fiscal_year_start_month: Generated<number>;
  address: ColumnType<BusinessAddress | null, string | null, string | null>;
  phone: string | null;
  import_email: string | null;
  /** Firm policy: auto-post high-confidence AI suggestions without review. */
  ai_auto_post_enabled: Generated<boolean>;
  /** With this on, staff entries that would post at once wait for an accountant (migration 0095). */
  staff_entries_need_approval: Generated<boolean>;
  /** Amount at or above which a long-lived tangible item is capitalized. */
  capitalization_threshold: ColumnType<string, string | number | undefined, string | number>;
  // Company settings (migration 0104).
  invoice_number_prefix: Generated<string>;
  /** Invoice numbers start here at the lowest; NULL means 1001. Bigint, read as a string. */
  invoice_next_number: ColumnType<string, string | number | null | undefined, string | number | null> | null;
  default_invoice_terms_days: Generated<number>;
  default_bill_terms_days: Generated<number>;
  default_sales_tax_code_id: string | null;
  default_expense_payment_method: Generated<string>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export interface UsersTable {
  id: Generated<string>;
  firm_id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  last_login_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
  // Accounts and signing in (migration 0091)
  deactivated_at: Timestamp | null;
  failed_login_count: Generated<number>;
  locked_until: Timestamp | null;
  sessions_revoked_at: Timestamp | null;
  totp_secret: Buffer | null;
  totp_enabled_at: Timestamp | null;
  // Whether this login may open payroll (migration 0093). A firm admin always may.
  payroll_access: Generated<boolean>;
  // Migration 0109: the password was made by a firm admin and must be replaced
  // before the app opens; the 30-second step of the last code accepted (bigint).
  must_change_password: Generated<boolean>;
  totp_last_step: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  // Migration 0116: one of the firm's own roles. Set only on a login stored as staff.
  custom_role_id: string | null;
  // Migration 0117: an emailed invitation link, in place of an admin-typed
  // password. See docs/specs/2026-11-15-user-invitations-and-signin-design.md.
  invitation_status: Generated<'pending' | 'sent' | 'accepted'>;
  invitation_token_hash: string | null;
  invitation_expires_at: Timestamp | null;
  email_verified: Generated<boolean>;
  // A separate, shorter-lived "forgot password" link.
  password_reset_token_hash: string | null;
  password_reset_expires_at: Timestamp | null;
  // Migration 0119: social sign-in (account linking) and the "last changed"
  // date shown on My account. See docs/specs/2026-11-17-auth-email-lifecycle-and-social-login-design.md.
  google_id: string | null;
  microsoft_id: string | null;
  // Migration 0121: the phone text/call sign-in codes go to (docs/specs/2026-12-03-sign-in-methods-design.md).
  phone_e164: string | null;
  phone_verified_at: Timestamp | null;
  avatar_url: string | null;
  password_changed_at: Timestamp | null;
}

// Migration 0119: a browser/location a login has signed in from before.
export interface UserDevicesTable {
  id: Generated<string>;
  user_id: string;
  device_fingerprint: string;
  device_label: string | null;
  ip_address: string | null;
  last_seen: Generated<Timestamp>;
  created_at: Generated<Timestamp>;
}

export interface UserPasskeysTable {
  id: Generated<string>;
  user_id: string;
  credential_id: string;
  public_key: Buffer;
  sign_count: ColumnType<string, string | number | undefined, string | number>;
  transports: Generated<string[]>;
  label: string;
  last_used_at: Timestamp | null;
  created_at: Generated<Timestamp>;
}

export type SignInChallengePurpose = 'email_code' | 'sms_code' | 'voice_code' | 'phone_verify' | 'passkey_auth' | 'passkey_register';

export interface SignInChallengesTable {
  id: Generated<string>;
  user_id: string | null;
  purpose: SignInChallengePurpose;
  secret: string;
  target: string | null;
  attempts: Generated<number>;
  expires_at: Timestamp;
  consumed_at: Timestamp | null;
  created_at: Generated<Timestamp>;
}

export interface UserBusinessAccessTable {
  id: Generated<string>;
  user_id: string;
  business_id: string;
  role_override: UserRole | null;
  // Migration 0116: one of the firm's own roles for this company, instead of a built-in one.
  custom_role_id: string | null;
  created_at: Generated<Timestamp>;
}

// Migration 0116: the firm's own roles, a level for each area of the books.
export interface FirmRolesTable {
  id: Generated<string>;
  firm_id: string;
  name: string;
  description: string | null;
  // Area -> level (packages/shared/src/permissions.ts). Read back as an object.
  permissions: ColumnType<unknown, string, string>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface RefreshTokensTable {
  id: Generated<string>;
  user_id: string;
  token_hash: string;
  expires_at: Timestamp;
  revoked_at: Timestamp | null;
  last_used_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  // Which sign-in this token belongs to, and when it happened; both carried from
  // one token to the next (migration 0091).
  session_id: Generated<string>;
  session_started_at: ColumnType<Date, string | Date | undefined, string | Date>;
  user_agent: string | null;
  ip_address: string | null;
  // 'web' sessions refresh via the httpOnly cookie route; 'mobile' ones via
  // /auth/refresh-mobile's body-based route (migration 0106).
  token_type: Generated<'web' | 'mobile'>;
}

export interface PushTokensTable {
  id: Generated<string>;
  user_id: string;
  token: string;
  platform: 'ios' | 'android';
  created_at: Generated<Timestamp>;
  last_used_at: Generated<Timestamp>;
}

export interface AuditLogsTable {
  id: Generated<string>;
  firm_id: string;
  business_id: string | null;
  user_id: string | null;
  request_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before_state: unknown | null;
  after_state: unknown | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: Generated<Timestamp>;
}

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export type FiscalPeriodStatus = 'open' | 'closed';
export type JournalEntryStatus = 'draft' | 'posted' | 'voided';
export type JournalEntrySourceType =
  | 'manual' | 'invoice' | 'payment' | 'credit_memo'
  | 'bill' | 'bill_payment' | 'vendor_credit'
  | 'reversal' | 'adjustment' | 'bank_import' | 'invoice_import'
  | 'bank_deposit' | 'expense' | 'check' | 'reconciliation_adjustment';

export type ReconciliationSessionStatus = 'in_progress' | 'completed' | 'cancelled';
export type ReconciliationItemType = 'deposit' | 'expense' | 'check' | 'journal_entry' | 'service_charge' | 'interest';
export type TransactionReconciliationStatus = 'unreconciled' | 'cleared' | 'reconciled';

export interface ChartOfAccountsTable {
  id: Generated<string>;
  business_id: string;
  code: string;
  name: string;
  account_type: AccountType;
  parent_id: string | null;
  detail_type: string | null;
  description: string | null;
  is_system: Generated<boolean>;
  /** What a system account is ('accounts_receivable', 'suspense'...); its number can change, this cannot. */
  system_key: string | null;
  is_active: Generated<boolean>;
  is_locked: Generated<boolean>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface FiscalPeriodsTable {
  id: Generated<string>;
  business_id: string;
  starts_on: ColumnType<string, string, string>;
  ends_on: ColumnType<string, string, string>;
  status: Generated<FiscalPeriodStatus>;
  closed_at: Timestamp | null;
  closed_by_user_id: string | null;
  close_memo: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface JournalEntriesTable {
  id: Generated<string>;
  business_id: string;
  period_id: string;
  entry_date: ColumnType<string, string, string>;
  journal_number: Generated<string>;
  memo: string | null;
  reference: string | null;
  status: Generated<JournalEntryStatus>;
  source_type: Generated<JournalEntrySourceType>;
  source_id: string | null;
  reversed_entry_id: string | null;
  corrected_from_entry_id: string | null;
  transaction_type: ColumnType<string | null, string | null | undefined, string | null>;
  payee_name: ColumnType<string | null, string | null | undefined, string | null>;
  posted_at: Timestamp | null;
  posted_by_user_id: string | null;
  voided_at: Timestamp | null;
  voided_by_user_id: string | null;
  void_reason: string | null;
  created_at: Generated<Timestamp>;
  created_by_user_id: string | null;
  updated_at: Generated<Timestamp>;
  reconciliation_status: Generated<TransactionReconciliationStatus>;
  reconciliation_id: string | null;
}

export interface JournalEntryLinesTable {
  id: Generated<string>;
  journal_entry_id: string;
  line_number: number;
  account_id: string;
  // Money columns are STRINGS on the JS side (we configured pg to parse
  // numeric as string). Operations go through decimal.js helpers.
  debit: ColumnType<string, string | number, string | number>;
  credit: ColumnType<string, string | number, string | number>;
  memo: string | null;
  name: string | null;
  class_name: string | null;
}

export type InvoiceStatus = 'draft' | 'posted' | 'voided' | 'paid';
export type PaymentStatus = 'draft' | 'posted' | 'voided';
export type PaymentMethod = 'cash' | 'check' | 'ach' | 'wire' | 'card' | 'other' | 'credit_card' | 'debit_card';
export type CreditMemoStatus = 'draft' | 'posted' | 'voided' | 'applied';

export interface CustomersTable {
  id: Generated<string>;
  business_id: string;
  name: string;
  company_name: string | null;
  title: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  suffix: string | null;
  email: string | null;
  email_cc: string | null;
  email_bcc: string | null;
  phone: string | null;
  mobile: string | null;
  fax: string | null;
  other_phone: string | null;
  website: string | null;
  name_on_checks: string | null;
  billing_address: unknown | null;
  shipping_address: unknown | null;
  shipping_same_as_billing: Generated<boolean>;
  notes: string | null;
  primary_payment_method: string | null;
  sales_form_delivery: string | null;
  invoice_language: Generated<string>;
  credit_limit: ColumnType<string, string | number | null | undefined, string | number | null> | null;
  customer_type: string | null;
  tax_exemption_details: string | null;
  opening_balance: ColumnType<string, string | number | null | undefined, string | number | null> | null;
  opening_balance_as_of: ColumnType<string, string | null | undefined, string | null> | null;
  default_terms_days: Generated<number>;
  /** False hides the customer from dropdowns and keeps their history (migration 0096). */
  is_active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export interface TaxCodesTable {
  id: Generated<string>;
  business_id: string;
  code: string;
  name: string;
  tax_payable_account_id: string;
  is_active: Generated<boolean>;
  /** The taxing authority this code's collections are owed to — null until set. */
  agency: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface TaxRatesTable {
  id: Generated<string>;
  tax_code_id: string;
  rate: ColumnType<string, string | number, string | number>;
  effective_from: ColumnType<string, string, string>;
  effective_to: ColumnType<string, string, string> | null;
  created_at: Generated<Timestamp>;
}

export interface InvoicesTable {
  id: Generated<string>;
  business_id: string;
  customer_id: string;
  invoice_number: string;
  issue_date: ColumnType<string, string, string>;
  due_date: ColumnType<string, string, string>;
  status: Generated<InvoiceStatus>;
  subtotal: ColumnType<string, string | number | undefined, string | number>;
  tax_total: ColumnType<string, string | number | undefined, string | number>;
  total: ColumnType<string, string | number | undefined, string | number>;
  ar_account_id: string;
  posted_journal_entry_id: string | null;
  memo: string | null;
  terms: string | null;
  posted_at: Timestamp | null;
  posted_by_user_id: string | null;
  voided_at: Timestamp | null;
  voided_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  created_by_user_id: string | null;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export interface InvoiceLinesTable {
  id: Generated<string>;
  invoice_id: string;
  line_number: number;
  description: string;
  quantity: ColumnType<string, string | number, string | number>;
  unit_price: ColumnType<string, string | number, string | number>;
  revenue_account_id: string;
  tax_code_id: string | null;
  line_subtotal: ColumnType<string, string | number, string | number>;
  tax_amount: ColumnType<string, string | number | undefined, string | number>;
  line_total: ColumnType<string, string | number, string | number>;
  /** The product/service this line was for, when one was picked — null for a
   * free-text line, or one written before this column existed. */
  inventory_item_id: string | null;
}

export interface PaymentsTable {
  id: Generated<string>;
  business_id: string;
  customer_id: string;
  payment_date: ColumnType<string, string, string>;
  payment_method: PaymentMethod;
  reference: string | null;
  amount: ColumnType<string, string | number, string | number>;
  unapplied_amount: ColumnType<string, string | number, string | number>;
  cash_account_id: string;
  status: Generated<PaymentStatus>;
  posted_journal_entry_id: string | null;
  memo: string | null;
  is_deposited: Generated<boolean>;
  posted_at: Timestamp | null;
  posted_by_user_id: string | null;
  voided_at: Timestamp | null;
  voided_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  created_by_user_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface PaymentApplicationsTable {
  id: Generated<string>;
  payment_id: string | null;
  credit_memo_id: string | null;
  invoice_id: string;
  applied_amount: ColumnType<string, string | number, string | number>;
  applied_at: Generated<Timestamp>;
  applied_by_user_id: string | null;
}

export interface CreditMemosTable {
  id: Generated<string>;
  business_id: string;
  customer_id: string;
  credit_memo_number: string | null;
  memo_date: ColumnType<string, string, string>;
  status: Generated<CreditMemoStatus>;
  amount: ColumnType<string, string | number, string | number>;
  remaining_amount: ColumnType<string, string | number, string | number>;
  source_payment_id: string | null;
  ar_account_id: string;
  revenue_account_id: string;
  posted_journal_entry_id: string | null;
  memo: string | null;
  posted_at: Timestamp | null;
  posted_by_user_id: string | null;
  voided_at: Timestamp | null;
  voided_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  created_by_user_id: string | null;
  updated_at: Generated<Timestamp>;
}

export type BillStatus = 'draft' | 'posted' | 'paid' | 'voided';
export type BillPaymentStatus = 'draft' | 'posted' | 'voided';
export type VendorCreditStatus = 'draft' | 'posted' | 'applied' | 'voided';

export interface VendorsTable {
  id: Generated<string>;
  business_id: string;
  name: string;
  company_name: string | null;
  title: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  suffix: string | null;
  email: string | null;
  email_cc: string | null;
  email_bcc: string | null;
  phone: string | null;
  mobile: string | null;
  fax: string | null;
  other_phone: string | null;
  website: string | null;
  name_on_checks: string | null;
  billing_address: ColumnType<unknown, unknown, unknown> | null;
  notes: string | null;
  account_number: string | null;
  default_expense_account_id: string | null;
  opening_balance: ColumnType<string, string | number | null | undefined, string | number | null> | null;
  opening_balance_as_of: ColumnType<string, string | null | undefined, string | null> | null;
  tax_id_encrypted: Buffer | null;
  tax_id_last_four: string | null;
  tax_id_type: 'SSN' | 'EIN' | null;
  is_1099: Generated<boolean>;
  is_active: Generated<boolean>;
  default_terms_days: Generated<number>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export interface VendorNotesTable {
  id: Generated<string>;
  business_id: string;
  vendor_id: string;
  user_id: string;
  note_text: string;
  created_at: Generated<Timestamp>;
}

export type ExpenseTransactionStatus = 'draft' | 'posted' | 'void';

export interface ExpenseTransactionsTable {
  id: Generated<string>;
  business_id: string;
  transaction_date: ColumnType<string, string, string>;
  payee_text: string | null;
  vendor_id: string | null;
  customer_id: string | null;
  payment_account_id: string;
  payment_method: Generated<PaymentMethod>;
  reference: string | null;
  total_amount: ColumnType<string, string | number | undefined, string | number>;
  memo: string | null;
  status: Generated<ExpenseTransactionStatus>;
  journal_entry_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  created_by_user_id: string | null;
  posted_at: Timestamp | null;
  posted_by_user_id: string | null;
  voided_at: Timestamp | null;
  voided_by_user_id: string | null;
  reconciliation_status: Generated<TransactionReconciliationStatus>;
  reconciliation_id: string | null;
}

export interface ExpenseTransactionLinesTable {
  id: Generated<string>;
  expense_transaction_id: string;
  business_id: string;
  category_account_id: string;
  description: string | null;
  amount: ColumnType<string, string | number | undefined, string | number>;
  sort_order: Generated<number>;
  created_at: Generated<Timestamp>;
}

export type CheckStatus = 'draft' | 'posted' | 'void';
export type CheckPayeeType = 'vendor' | 'customer' | 'other';

export interface ChecksTable {
  id: Generated<string>;
  business_id: string;
  check_number: string;
  payee_id: string | null;
  payee_type: CheckPayeeType | null;
  payee_text: string | null;
  bank_account_id: string;
  payment_date: ColumnType<string, string, string>;
  mailing_address: string | null;
  memo: string | null;
  total_amount: ColumnType<string, string | number | undefined, string | number>;
  print_later: Generated<boolean>;
  is_printed: Generated<boolean>;
  status: Generated<CheckStatus>;
  journal_entry_id: string | null;
  created_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  posted_at: Timestamp | null;
  posted_by_user_id: string | null;
  voided_at: Timestamp | null;
  voided_by_user_id: string | null;
  reconciliation_status: Generated<TransactionReconciliationStatus>;
  reconciliation_id: string | null;
}

export interface CheckLinesTable {
  id: Generated<string>;
  check_id: string;
  business_id: string;
  line_number: Generated<number>;
  account_id: string;
  description: string | null;
  amount: ColumnType<string, string | number | undefined, string | number>;
  created_at: Generated<Timestamp>;
}

export type PeriodReviewTaskKey = 'reconcile_bank' | 'post_adjustments' | 'review_unreviewed_txns' | 'close_period';
export type PeriodReviewTaskStatus = 'todo' | 'in_progress' | 'done';

export interface PeriodReviewTasksTable {
  id: Generated<string>;
  business_id: string;
  period_id: string;
  task_key: PeriodReviewTaskKey;
  status: Generated<PeriodReviewTaskStatus>;
  assignee_user_id: string | null;
  notes: string | null;
  signed_off_at: Timestamp | null;
  signed_off_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export type RecurringTemplateType = 'journal_entry' | 'invoice' | 'bill' | 'deposit' | 'expense' | 'check';
export type RecurringTemplateRecurrence = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface RecurringTemplatesTable {
  id: Generated<string>;
  business_id: string;
  name: string;
  template_type: RecurringTemplateType;
  payload: ColumnType<unknown, unknown, unknown>;
  recurrence: RecurringTemplateRecurrence;
  recurrence_type: Generated<'scheduled' | 'reminder' | 'unscheduled'>;
  days_in_advance: number | null;
  next_run_date: ColumnType<string, string, string>;
  end_date: ColumnType<string, string, string> | null;
  last_run_at: Timestamp | null;
  is_active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  created_by_user_id: string | null;
}

export interface FilesTable {
  id: Generated<string>;
  business_id: string;
  original_name: string;
  mime_type: string;
  byte_size: ColumnType<string, string | number, string | number>;
  storage_path: string;
  uploaded_by_user_id: string;
  created_at: Generated<Timestamp>;
}

export type ReceiptLinkedEntityType = 'bank_transaction' | 'bill' | 'expense_transaction' | 'invoice' | 'journal_entry' | 'check' | 'bank_deposit' | 'unlinked';

export interface ReceiptsTable {
  id: Generated<string>;
  business_id: string;
  file_id: string;
  uploaded_by_user_id: string;
  linked_entity_type: Generated<ReceiptLinkedEntityType>;
  linked_entity_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export type IntegrationSource = 'stripe_csv' | 'paypal_csv' | 'shopify_csv' | 'generic';
export type IntegrationInboxStatus = 'pending' | 'matched' | 'categorized' | 'excluded';

export interface IntegrationInboxTable {
  id: Generated<string>;
  business_id: string;
  source: IntegrationSource;
  external_id: string | null;
  occurred_at: ColumnType<string, string, string>;
  description: string;
  amount: ColumnType<string, string | number, string | number>;
  raw_payload: ColumnType<unknown, unknown, unknown>;
  status: Generated<IntegrationInboxStatus>;
  matched_journal_entry_id: string | null;
  excluded_reason: string | null;
  imported_at: Generated<Timestamp>;
  reviewed_at: Timestamp | null;
  reviewed_by_user_id: string | null;
}

export type PurchaseOrderStatus = 'draft' | 'sent' | 'received' | 'closed' | 'void';

export interface PurchaseOrdersTable {
  id: Generated<string>;
  business_id: string;
  po_number: string;
  vendor_id: string;
  order_date: ColumnType<string, string, string>;
  expected_delivery_date: ColumnType<string, string, string> | null;
  status: Generated<PurchaseOrderStatus>;
  memo: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  created_by_user_id: string | null;
}

export interface PurchaseOrderLinesTable {
  id: Generated<string>;
  purchase_order_id: string;
  line_number: number;
  inventory_item_id: string;
  description: string | null;
  quantity: ColumnType<string, string | number, string | number>;
  unit_cost: ColumnType<string, string | number, string | number>;
}

export interface ItemReceiptsTable {
  id: Generated<string>;
  business_id: string;
  purchase_order_id: string;
  receipt_date: ColumnType<string, string, string>;
  bill_id: string | null;
  memo: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  created_by_user_id: string | null;
}

export type SalesOrderStatus = 'draft' | 'confirmed' | 'fulfilled' | 'void';

export interface SalesOrdersTable {
  id: Generated<string>;
  business_id: string;
  so_number: string;
  customer_id: string;
  order_date: ColumnType<string, string, string>;
  status: Generated<SalesOrderStatus>;
  invoice_id: string | null;
  memo: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  created_by_user_id: string | null;
}

export interface SalesOrderLinesTable {
  id: Generated<string>;
  sales_order_id: string;
  line_number: number;
  inventory_item_id: string;
  description: string | null;
  quantity: ColumnType<string, string | number, string | number>;
  unit_price: ColumnType<string, string | number, string | number>;
}

// Spec: docs/specs/2026-10-20-estimates-design.md
export type EstimateStatus = 'pending' | 'accepted' | 'rejected' | 'closed';

export interface EstimatesTable {
  id: Generated<string>;
  business_id: string;
  estimate_number: string;
  customer_id: string;
  estimate_date: ColumnType<string, string, string>;
  expiration_date: ColumnType<string | null, string | null | undefined, string | null>;
  status: Generated<EstimateStatus>;
  memo: string | null;
  subtotal: ColumnType<string, string | number | undefined, string | number>;
  tax_total: ColumnType<string, string | number | undefined, string | number>;
  total: ColumnType<string, string | number | undefined, string | number>;
  accepted_by: string | null;
  accepted_date: ColumnType<string | null, string | null | undefined, string | null>;
  invoice_id: string | null;
  closed_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  created_by_user_id: string | null;
}

export interface EstimateLinesTable {
  id: Generated<string>;
  estimate_id: string;
  line_number: number;
  inventory_item_id: string | null;
  description: string;
  quantity: ColumnType<string, string | number, string | number>;
  unit_price: ColumnType<string, string | number, string | number>;
  revenue_account_id: string;
  tax_code_id: string | null;
  line_subtotal: ColumnType<string, string | number, string | number>;
  tax_amount: ColumnType<string, string | number | undefined, string | number>;
  line_total: ColumnType<string, string | number, string | number>;
}

export interface ShippingLabelsTable {
  id: Generated<string>;
  business_id: string;
  invoice_id: string | null;
  sales_order_id: string | null;
  carrier: string;
  tracking_number: string;
  shipped_at: ColumnType<string, string, string>;
  cost: ColumnType<string, string | number, string | number> | null;
  label_file_id: string | null;
  notes: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  created_by_user_id: string | null;
}

export interface CustomReportDefinitionsTable {
  id: Generated<string>;
  business_id: string;
  name: string;
  owner_user_id: string;
  definition: ColumnType<unknown, unknown, unknown>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

/** A report's saved customization (migration 0122). */
export interface ReportViewsTable {
  id: Generated<string>;
  business_id: string;
  report: 'pnl' | 'balance_sheet';
  name: string;
  options: ColumnType<unknown, string, string>;
  owner_user_id: string;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export type BudgetStatus = 'draft' | 'active' | 'archived';

export interface BudgetsTable {
  id: Generated<string>;
  business_id: string;
  name: string;
  fiscal_year: number;
  status: Generated<BudgetStatus>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  created_by_user_id: string | null;
}

export interface BudgetLinesTable {
  id: Generated<string>;
  budget_id: string;
  account_id: string;
  month_offset: number;
  amount: ColumnType<string, string | number, string | number>;
}

export type PayFrequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly';
export type W4FilingStatus = 'single' | 'married_jointly' | 'married_separately' | 'head_of_household';

export interface EmployeesTable {
  id: Generated<string>;
  business_id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  address: ColumnType<unknown, unknown, unknown> | null;
  ssn_encrypted: Buffer | null;
  ssn_last_four: string | null;
  hire_date: ColumnType<string, string, string>;
  termination_date: ColumnType<string, string, string> | null;
  default_pay_rate_cents: Generated<string>;
  default_pay_frequency: Generated<PayFrequency>;
  w4_filing_status: W4FilingStatus | null;
  is_active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export type PayRunStatus = 'draft' | 'finalized' | 'void';

export interface PayRunsTable {
  id: Generated<string>;
  business_id: string;
  pay_period_start: ColumnType<string, string, string>;
  pay_period_end: ColumnType<string, string, string>;
  pay_date: ColumnType<string, string, string>;
  status: Generated<PayRunStatus>;
  journal_entry_id: string | null;
  wages_expense_account_id: string;
  payroll_tax_expense_account_id: string;
  cash_account_id: string;
  fed_tax_liability_account_id: string;
  state_tax_liability_account_id: string | null;
  fica_liability_account_id: string;
  memo: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  created_by_user_id: string | null;
  finalized_at: Timestamp | null;
  finalized_by_user_id: string | null;
}

export interface PayRunLinesTable {
  id: Generated<string>;
  pay_run_id: string;
  employee_id: string;
  gross: ColumnType<string, string | number, string | number>;
  federal_wh: Generated<string>;
  state_wh: Generated<string>;
  fica_employee: Generated<string>;
  fica_employer: Generated<string>;
  medicare_employee: Generated<string>;
  medicare_employer: Generated<string>;
  other_deductions: Generated<string>;
  net: ColumnType<string, string | number, string | number>;
}

export type PayrollTaxPeriod = 'monthly' | 'quarterly' | 'annual';
export type PayrollTaxStatus = 'accrued' | 'paid';

export interface PayrollTaxLiabilitiesTable {
  id: Generated<string>;
  business_id: string;
  period: PayrollTaxPeriod;
  period_start: ColumnType<string, string, string>;
  period_end: ColumnType<string, string, string>;
  liability_account_id: string;
  amount: ColumnType<string, string | number, string | number>;
  status: Generated<PayrollTaxStatus>;
  paid_at: Timestamp | null;
  payment_journal_entry_id: string | null;
  notes: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export type ComplianceItemKey = 'state_registration' | 'new_hire_report' | 'labor_law_poster' | 'annual_filing';
export type ComplianceItemStatus = 'open' | 'in_progress' | 'done' | 'na';

export interface ComplianceItemsTable {
  id: Generated<string>;
  business_id: string;
  item_key: ComplianceItemKey;
  status: Generated<ComplianceItemStatus>;
  due_date: ColumnType<string, string, string> | null;
  notes: string | null;
  document_file_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface BillsTable {
  id: Generated<string>;
  business_id: string;
  vendor_id: string;
  bill_number: string;
  bill_date: ColumnType<string, string, string>;
  due_date: ColumnType<string, string, string>;
  status: Generated<BillStatus>;
  subtotal: ColumnType<string, string | number | undefined, string | number>;
  total: ColumnType<string, string | number | undefined, string | number>;
  ap_account_id: string;
  posted_journal_entry_id: string | null;
  memo: string | null;
  terms: string | null;
  posted_at: Timestamp | null;
  posted_by_user_id: string | null;
  voided_at: Timestamp | null;
  voided_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  created_by_user_id: string | null;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export interface BillLinesTable {
  id: Generated<string>;
  bill_id: string;
  line_number: number;
  description: string;
  quantity: ColumnType<string, string | number, string | number>;
  unit_price: ColumnType<string, string | number, string | number>;
  expense_account_id: string;
  line_subtotal: ColumnType<string, string | number, string | number>;
}

export interface BillPaymentsTable {
  id: Generated<string>;
  business_id: string;
  vendor_id: string;
  payment_date: ColumnType<string, string, string>;
  payment_method: PaymentMethod;
  reference: string | null;
  amount: ColumnType<string, string | number, string | number>;
  unapplied_amount: ColumnType<string, string | number | undefined, string | number>;
  cash_account_id: string;
  status: Generated<BillPaymentStatus>;
  posted_journal_entry_id: string | null;
  memo: string | null;
  posted_at: Timestamp | null;
  posted_by_user_id: string | null;
  voided_at: Timestamp | null;
  voided_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  created_by_user_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface BillPaymentApplicationsTable {
  id: Generated<string>;
  bill_payment_id: string | null;
  vendor_credit_id: string | null;
  bill_id: string;
  applied_amount: ColumnType<string, string | number, string | number>;
  applied_at: Generated<Timestamp>;
  applied_by_user_id: string | null;
}

export interface VendorCreditsTable {
  id: Generated<string>;
  business_id: string;
  vendor_id: string;
  vendor_credit_number: string | null;
  credit_date: ColumnType<string, string, string>;
  amount: ColumnType<string, string | number, string | number>;
  remaining_amount: ColumnType<string, string | number, string | number>;
  offset_account_id: string;
  ap_account_id: string;
  status: Generated<VendorCreditStatus>;
  posted_journal_entry_id: string | null;
  memo: string | null;
  posted_at: Timestamp | null;
  posted_by_user_id: string | null;
  voided_at: Timestamp | null;
  voided_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  created_by_user_id: string | null;
  updated_at: Generated<Timestamp>;
}

export type BankTransactionStatus = 'unreviewed' | 'matched' | 'categorized' | 'excluded';

export interface BankAccountsTable {
  id: Generated<string>;
  business_id: string;
  name: string;
  institution: string | null;
  account_last_four: string | null;
  cash_account_id: string;
  is_active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export interface BankTransactionsTable {
  id: Generated<string>;
  business_id: string;
  bank_account_id: string;
  transaction_date: ColumnType<string, string, string>;
  description: string;
  amount: ColumnType<string, string | number, string | number>;
  external_id: string | null;
  status: Generated<BankTransactionStatus>;
  matched_journal_entry_id: string | null;
  excluded_reason: string | null;
  is_reconciled: Generated<boolean>;
  reconciliation_id: string | null;
  imported_at: Generated<Timestamp>;
  reviewed_at: Timestamp | null;
  reviewed_by_user_id: string | null;
  import_batch_id: string | null;
  /** { confidence, source_layer, band, lines: [...] }; null = unclassified. */
  suggestion: ColumnType<unknown, string | null, string | null>;
}

/** Learned per-client coding rules for the AI auto-coding engine. */
export interface AccountCodingMemoryTable {
  id: Generated<string>;
  business_id: string;
  normalized_vendor: string;
  direction: 'debit' | 'credit';
  bank_account_id: string | null;
  lines: ColumnType<unknown, string, string>;
  /** '' for a whole-transaction rule; a normalized line key for invoice lines. */
  line_key: Generated<string>;
  times_applied: Generated<number>;
  times_corrected: Generated<number>;
  last_applied_at: ColumnType<Timestamp | null, string | null, string | null>;
  created_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface BankImportBatchesTable {
  id: Generated<string>;
  business_id: string;
  bank_account_id: string;
  filename: string | null;
  rows_submitted: number;
  imported: number;
  deduped: number;
  created_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  undone_at: Timestamp | null;
}

export interface BankReconciliationsTable {
  id: Generated<string>;
  business_id: string;
  bank_account_id: string;
  period_start: ColumnType<string, string, string>;
  period_end: ColumnType<string, string, string>;
  statement_ending_balance: ColumnType<string, string | number, string | number>;
  reconciled_at: Generated<Timestamp>;
  reconciled_by_user_id: string | null;
  memo: string | null;
}

export interface ReconciliationsTable {
  id: Generated<string>;
  business_id: string;
  /** Any balance-sheet account (asset/liability/equity) — not necessarily one with a bank_accounts row. */
  account_id: string;
  statement_beginning_balance: ColumnType<string, string | number, string | number>;
  statement_ending_balance: ColumnType<string, string | number, string | number>;
  statement_ending_date: ColumnType<string, string, string>;
  beginning_balance: ColumnType<string, string | number, string | number>;
  service_charge_amount: ColumnType<string, string | number | undefined, string | number>;
  service_charge_date: ColumnType<string, string, string> | null;
  service_charge_account_id: string | null;
  interest_earned_amount: ColumnType<string, string | number | undefined, string | number>;
  interest_earned_date: ColumnType<string, string, string> | null;
  interest_earned_account_id: string | null;
  status: Generated<ReconciliationSessionStatus>;
  difference: ColumnType<string, string | number | undefined, string | number>;
  adjustment_journal_entry_id: string | null;
  completed_at: Timestamp | null;
  completed_by_user_id: string | null;
  created_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface ReconciliationItemsTable {
  id: Generated<string>;
  reconciliation_id: string;
  transaction_type: ReconciliationItemType;
  transaction_id: string;
  transaction_date: ColumnType<string, string, string>;
  description: string | null;
  amount: ColumnType<string, string | number, string | number>;
  is_cleared: Generated<boolean>;
  cleared_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  auto_matched: Generated<boolean>;
}

export type BankRuleSignFilter = 'any' | 'inflow_only' | 'outflow_only';
export type FixedAssetStatus = 'active' | 'disposed';
export type DepreciationMethod = 'straight_line';

export interface BankTransactionRulesTable {
  id: Generated<string>;
  business_id: string;
  name: string;
  description_contains: string;
  min_amount: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  max_amount: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  sign_filter: Generated<BankRuleSignFilter>;
  offset_account_id: string;
  bank_account_id: string | null;
  priority: Generated<number>;
  is_active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export interface FixedAssetsTable {
  id: Generated<string>;
  business_id: string;
  name: string;
  asset_account_id: string;
  depreciation_expense_account_id: string;
  accumulated_depreciation_account_id: string;
  purchase_date: ColumnType<string, string, string>;
  cost: ColumnType<string, string | number, string | number>;
  salvage_value: ColumnType<string, string | number | undefined, string | number>;
  useful_life_years: number;
  depreciation_method: Generated<DepreciationMethod>;
  status: Generated<FixedAssetStatus>;
  memo: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export interface CostCentersTable {
  id: Generated<string>;
  business_id: string;
  name: string;
  code: string | null;
  is_active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export type StockMovementReason =
  | 'adjustment'
  | 'opening_balance'
  | 'manual_in'
  | 'manual_out'
  | 'write_off';

export interface InventoryItemsTable {
  id: Generated<string>;
  business_id: string;
  sku: string;
  name: string;
  description: string | null;
  unit_of_measure: Generated<string>;
  purchase_cost: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  sale_price: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  income_account_id: string | null;
  expense_account_id: string | null;
  inventory_asset_account_id: string | null;
  is_active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
}

export interface StockMovementsTable {
  id: Generated<string>;
  inventory_item_id: string;
  movement_date: ColumnType<string, string, string>;
  quantity_delta: ColumnType<string, string | number, string | number>;
  reason: StockMovementReason;
  memo: string | null;
  posted_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  /** Cost per unit of this movement; null only on rows older than migration 0090 with no item cost. */
  unit_cost: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  /** Signed like quantity_delta: what this movement added to, or took from, the value of stock. */
  total_cost: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  /** The journal entry that recorded it; null until posted (see "Post opening balance"). */
  journal_entry_id: string | null;
}

export interface DepreciationEntriesTable {
  id: Generated<string>;
  fixed_asset_id: string;
  period_end: ColumnType<string, string, string>;
  amount: ColumnType<string, string | number, string | number>;
  journal_entry_id: string;
  posted_at: Generated<Timestamp>;
  posted_by_user_id: string | null;
}

export interface NumberingCountersTable {
  business_id: string;
  entity_type: string;
  last_value: ColumnType<string, string | number | undefined, string | number>;
}

// A staff entry waiting for an accountant (migration 0095).
export interface ApprovalRequestsTable {
  id: Generated<string>;
  business_id: string;
  requested_by_user_id: string;
  action: string;
  method: string;
  path: string;
  payload: ColumnType<unknown, string, string>;
  summary: string;
  amount: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  status: Generated<string>;
  decided_by_user_id: string | null;
  decided_at: Timestamp | null;
  decision_note: string | null;
  result: ColumnType<unknown, string | null | undefined, string | null>;
  created_at: Generated<Timestamp>;
}

// The thread between a client and the firm (migration 0094).
export interface MessagesTable {
  id: Generated<string>;
  business_id: string;
  author_user_id: string;
  body: string;
  created_at: Generated<Timestamp>;
}

export interface MessageReadsTable {
  user_id: string;
  business_id: string;
  last_read_at: Generated<Timestamp>;
}

export interface DB {
  firms: FirmsTable;
  businesses: BusinessesTable;
  users: UsersTable;
  user_devices: UserDevicesTable;
  user_passkeys: UserPasskeysTable;
  report_views: ReportViewsTable;
  sign_in_challenges: SignInChallengesTable;
  user_business_access: UserBusinessAccessTable;
  refresh_tokens: RefreshTokensTable;
  firm_roles: FirmRolesTable;
  push_tokens: PushTokensTable;
  audit_logs: AuditLogsTable;
  chart_of_accounts: ChartOfAccountsTable;
  fiscal_periods: FiscalPeriodsTable;
  journal_entries: JournalEntriesTable;
  journal_entry_lines: JournalEntryLinesTable;
  customers: CustomersTable;
  tax_codes: TaxCodesTable;
  tax_rates: TaxRatesTable;
  invoices: InvoicesTable;
  invoice_lines: InvoiceLinesTable;
  payments: PaymentsTable;
  payment_applications: PaymentApplicationsTable;
  credit_memos: CreditMemosTable;
  vendors: VendorsTable;
  vendor_notes: VendorNotesTable;
  bills: BillsTable;
  bill_lines: BillLinesTable;
  bill_payments: BillPaymentsTable;
  bill_payment_applications: BillPaymentApplicationsTable;
  vendor_credits: VendorCreditsTable;
  bank_accounts: BankAccountsTable;
  account_coding_memory: AccountCodingMemoryTable;
  bank_transactions: BankTransactionsTable;
  bank_reconciliations: BankReconciliationsTable;
  reconciliations: ReconciliationsTable;
  reconciliation_items: ReconciliationItemsTable;
  bank_transaction_rules: BankTransactionRulesTable;
  fixed_assets: FixedAssetsTable;
  depreciation_entries: DepreciationEntriesTable;
  cost_centers: CostCentersTable;
  inventory_items: InventoryItemsTable;
  stock_movements: StockMovementsTable;
  expense_transactions: ExpenseTransactionsTable;
  expense_transaction_lines: ExpenseTransactionLinesTable;
  checks: ChecksTable;
  check_lines: CheckLinesTable;
  period_review_tasks: PeriodReviewTasksTable;
  recurring_templates: RecurringTemplatesTable;
  files: FilesTable;
  receipts: ReceiptsTable;
  integration_inbox: IntegrationInboxTable;
  purchase_orders: PurchaseOrdersTable;
  purchase_order_lines: PurchaseOrderLinesTable;
  item_receipts: ItemReceiptsTable;
  sales_orders: SalesOrdersTable;
  sales_order_lines: SalesOrderLinesTable;
  shipping_labels: ShippingLabelsTable;
  custom_report_definitions: CustomReportDefinitionsTable;
  budgets: BudgetsTable;
  budget_lines: BudgetLinesTable;
  employees: EmployeesTable;
  pay_runs: PayRunsTable;
  pay_run_lines: PayRunLinesTable;
  payroll_tax_liabilities: PayrollTaxLiabilitiesTable;
  compliance_items: ComplianceItemsTable;
  numbering_counters: NumberingCountersTable;
  bank_import_batches: BankImportBatchesTable;
  email_import_staging: EmailImportStagingTable;
  check_stubs: CheckStubsTable;
  suspense_reclassifications: SuspenseReclassificationsTable;
  invoice_import_staging: InvoiceImportStagingTable;
  bank_deposits: BankDepositsTable;
  bank_deposit_lines: BankDepositLinesTable;
  chat_conversations: ChatConversationsTable;
  chat_messages: ChatMessagesTable;
  messages: MessagesTable;
  message_reads: MessageReadsTable;
  approval_requests: ApprovalRequestsTable;
  estimates: EstimatesTable;
  estimate_lines: EstimateLinesTable;
  qb_import_batches: QbImportBatchesTable;
  qb_import_records: QbImportRecordsTable;
}

export interface InvoiceImportStagingTable {
  id: Generated<string>;
  business_id: string | null;
  gmail_message_id: string | null;
  email_from: string | null;
  email_subject: string | null;
  received_at: string;
  invoice_type: string;
  vendor_customer: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  line_items: unknown;
  subtotal: string | null;
  tax_amount: string | null;
  total: string | null;
  status: string;
  addressed_to: string | null;
  rejection_reason: string | null;
  pdf_data: Buffer | null;
  approved_by_user_id: string | null;
  approved_at: string | null;
  source: Generated<'email' | 'upload'>;
  uploaded_by_user_id: string | null;
  original_filename: string | null;
  created_at: Generated<string>;
}

export interface EmailImportStagingTable {
  id: Generated<string>;
  business_id: string | null;
  gmail_message_id: string | null;
  email_from: string | null;
  email_subject: string | null;
  received_at: string;
  extracted_transactions: string;
  status: string;
  addressed_to: string | null;
  rejection_reason: string | null;
  pdf_data: Buffer | null;
  approved_by_user_id: string | null;
  approved_at: string | null;
  source: Generated<'email' | 'upload'>;
  uploaded_by_user_id: string | null;
  original_filename: string | null;
  created_at: Generated<string>;
  statement_kind: Generated<'bank' | 'credit_card'>;
  account_hint: string | null;
  // What the statement says about its account (migration 0105); null when unread.
  period_start: string | null;
  period_end: string | null;
  beginning_balance: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  ending_balance: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  /** The statement's own account, chosen when it was approved. */
  account_id: string | null;
}

export interface CheckStubsTable {
  id: Generated<string>;
  business_id: string;
  check_number: string | null;
  check_date: ColumnType<string | null, string | null | undefined, string | null>;
  payee_name: string | null;
  amount: ColumnType<string, string | number, string | number>;
  memo: string | null;
  suggested_account_name: string | null;
  suggested_account_id: string | null;
  source_file_id: string | null;
  source_filename: string | null;
  gmail_message_id: string | null;
  status: Generated<'unmatched' | 'matched' | 'dismissed'>;
  matched_journal_entry_id: string | null;
  matched_at: Timestamp | null;
  matched_by_user_id: string | null;
  uploaded_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface SuspenseReclassificationsTable {
  id: Generated<string>;
  business_id: string;
  journal_entry_id: string;
  method: 'edited' | 'journal_entry';
  result_journal_entry_id: string | null;
  to_account_id: string;
  amount: ColumnType<string, string | number, string | number>;
  created_by_user_id: string | null;
  created_at: Generated<Timestamp>;
}
export interface BankDepositsTable {
  id: Generated<string>;
  business_id: string;
  bank_account_id: string;
  deposit_date: ColumnType<string, string, string>;
  deposit_number: string;
  memo: string | null;
  total_amount: ColumnType<string, string | number, string | number>;
  cash_back_account_id: string | null;
  cash_back_memo: string | null;
  cash_back_amount: ColumnType<string | null, string | number | null, string | number | null>;
  journal_entry_id: string | null;
  voided_at: Timestamp | null;
  voided_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  reconciliation_status: Generated<TransactionReconciliationStatus>;
  reconciliation_id: string | null;
}

export interface BankDepositLinesTable {
  id: Generated<string>;
  deposit_id: string;
  business_id: string;
  line_type: Generated<'other_funds' | 'undeposited_funds'>;
  payment_id: string | null;
  received_from: string | null;
  account_id: string | null;
  description: string | null;
  payment_method: string | null;
  ref_no: string | null;
  amount: ColumnType<string, string | number, string | number>;
  sort_order: Generated<number>;
  created_at: Generated<Timestamp>;
}

export type ChatMessageRole = 'user' | 'assistant';

export interface ChatConversationsTable {
  id: Generated<string>;
  business_id: string;
  user_id: string;
  title: string | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface ChatMessagesTable {
  id: Generated<string>;
  conversation_id: string;
  role: ChatMessageRole;
  content: string;
  action_payload: ColumnType<unknown, unknown, unknown> | null;
  sql_query: string | null;
  created_at: Generated<Timestamp>;
}

// Moving a client from QuickBooks (migrations 0114, 0115).
export type QbImportStep =
  | 'accounts' | 'customers' | 'vendors' | 'items'
  | 'open_invoices' | 'open_bills' | 'uncleared' | 'history' | 'trial_balance';
export type QbImportEntityType =
  | 'account' | 'account_renamed' | 'customer' | 'vendor' | 'inventory_item' | 'stock_movement'
  | 'journal_entry' | 'invoice' | 'bill' | 'credit_memo' | 'vendor_credit' | 'reconciliation'
  | 'vendor_default';

export interface QbImportBatchesTable {
  id: Generated<string>;
  business_id: string;
  step: QbImportStep;
  cutover_date: ColumnType<string, string, string>;
  file_name: string | null;
  summary: ColumnType<unknown, unknown, unknown>;
  created_by_user_id: string | null;
  created_at: Generated<Timestamp>;
  undone_at: Timestamp | null;
  undone_by_user_id: string | null;
}

export interface QbImportRecordsTable {
  id: Generated<string>;
  batch_id: string;
  entity_type: QbImportEntityType;
  entity_id: string;
  previous: ColumnType<unknown, unknown, unknown> | null;
  sort_order: Generated<number>;
}

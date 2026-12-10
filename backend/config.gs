/**
 * Alaya Belmonte API - shared configuration.
 *
 * Nothing in this file is secret. Keys live ONLY in Script Properties
 * (Project Settings -> Script properties), created by setupKeys().
 */

var CONFIG = {
  API_VERSION: '1',
  /** Script Property names for non-secret configuration. */
  PROP: {
    SHEET_ID: 'SHEET_ID',
    FOLDER_ID: 'DRIVE_FOLDER_ID',
    OAUTH_CLIENT_ID: 'OAUTH_CLIENT_ID',
    CURRENT_KEY_VERSION: 'CURRENT_KEY_VERSION',
    /** Email that becomes admin on first sign-in, only while there is no admin. Set by hand; never commit it. */
    FIRST_ADMIN_EMAIL: 'FIRST_ADMIN_EMAIL',
    KEY_BACKUP_SHOWN_AT: 'KEY_BACKUP_SHOWN_AT',
    ROTATION_TARGET: 'ROTATION_TARGET',
    ROTATION_CURSOR: 'ROTATION_CURSOR'
  },
  /** Session lifetime: 12 hours. */
  SESSION_TTL_MS: 12 * 60 * 60 * 1000,
  /** Names of the secret keys (values are 256-bit, base64). */
  KEYS: {
    ENC: 'ENC_KEY_v1',
    MAC: 'MAC_KEY_v1',
    INDEX: 'INDEX_KEY',
    SESSION: 'SESSION_KEY',
    PERMIT: 'PERMIT_KEY',
    FILE_TOKEN: 'FILE_TOKEN_KEY'
  },
  SPREADSHEET_NAME: 'Alaya Belmonte - Data (PRIVATE - do not share)',
  FOLDER_NAME: 'Alaya Belmonte - Files (PRIVATE - do not share)',
  /** Largest request body accepted by doPost (base64 upload of a 2 MB PDF is about 2.7 MB). */
  MAX_BODY_BYTES: 4 * 1024 * 1024,
  /** Link used in emails when the appUrl setting is empty. Public by design. */
  APP_URL: 'https://alaya-belmonte-app.alayabelmontes.workers.dev',
  /** Next application number (AB-00001, ...). Kept in Script Properties, changed only under the lock. */
  APP_COUNTER_PROP: 'NEXT_APP_NO',
  /** Next maintenance receipt number (MD-00001, ...). */
  DUES_COUNTER_PROP: 'NEXT_DUES_NO'
};

/**
 * Sheet tabs and their header rows. Only columns needed for counting,
 * filtering and workflow are plain text; personal data is in enc_* columns.
 * key_version / row_mac are included wherever encrypted or security-relevant
 * data is stored, for key rotation and tamper detection.
 */
var SHEETS = {
  Applications: [
    'app_no', 'type', 'created_at', 'updated_at', 'applicant_idx', 'flat_idx',
    'chairman_decision', 'secretary_decision', 'payment_status', 'final_status',
    'issue_status', 'closed_at', 'days_taken', 'sticker_status', 'permit_status',
    'enc_payload', 'key_version', 'row_mac'
  ],
  Users: [
    'user_idx', 'role', 'status', 'session_version', 'enc_profile', 'created_at',
    'approved_by_idx', 'key_version', 'row_mac'
  ],
  Files: [
    'file_id', 'app_no', 'drive_file_id', 'mime_type', 'size_bytes', 'sha256',
    'enc_original_name', 'uploaded_by_idx', 'created_at', 'deleted', 'key_version'
  ],
  /** Society maintenance payments: one row per payment (monthly months or a full year). */
  Dues: [
    'payment_id', 'fy', 'flat_no', 'plan', 'months', 'amount', 'status', 'received_on', 'created_at',
    'enc_details', 'key_version', 'row_mac'
  ],
  Permits: ['permit_no', 'valid_date', 'time_slot', 'status', 'signature', 'created_at'],
  AuditLog: ['ts', 'actor_idx', 'role', 'action', 'app_no', 'result', 'enc_details', 'key_version'],
  Settings: ['key', 'value', 'updated_at'],
  /** Migration from the old Google Form: one row per old row (a keyed hash, never its content). */
  Migration: ['source_key', 'source_tab', 'source_row', 'status', 'app_no', 'files', 'reason', 'created_at']
};

/** Default settings (non-personal, plain text). */
var DEFAULT_SETTINGS = {
  approvalRule: 'ANY',
  /** 'true': anyone who signs in with Google and picks a flat becomes a resident at once (no admin approval). */
  autoApproveResidents: 'true',
  /** Lift deposit in rupees, collected before a lift permit is approved. '0' = no deposit. */
  liftDeposit: '3000',
  /**
   * 'true': emails carry the application details (the applicant gets the
   * approved details; the chairman and secretary get everything except
   * documents). 'false': emails only say the number and status.
   */
  detailedEmails: 'true',
  /** Monthly maintenance in rupees for a flat lived in by its owner, and by a tenant. */
  ownerMonthly: '3000',
  tenantMonthly: '3500',
  /** Months free when the full year is paid at once (1: pay 11 months for 12). */
  yearlyDiscountMonths: '1',
  /** Last day of each month to pay that month's maintenance (1-31; a shorter month uses its last day). */
  monthlyDueDay: '10',
  /** Last date to pay the full year at once, as MM-DD inside the financial year ('04-30' = 30 April). */
  yearlyDueDate: '04-30',
  /** Late fee in rupees per day after the last date: for a month, and for the full year. '0' = none. */
  monthlyLateFee: '50',
  yearlyLateFee: '50',
  /** First month (yyyy-MM) that late fees apply to; '' = every month. */
  lateFeeFrom: '',
  /** Society UPI ID and payee name for residents' online payments ('' = online payment off). Not secret. */
  upiId: '',
  upiName: '',
  photoRetentionDays: '365',
  maxUploadMb: '2',
  appUrl: ''
};

var ROLES = ['resident', 'chairman', 'secretary', 'supervisor', 'security', 'admin'];
var USER_STATUSES = ['pending', 'approved', 'blocked'];

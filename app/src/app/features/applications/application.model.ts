export type Decision = 'Pending' | 'Approved' | 'Rejected';
export type PaymentStatus = 'Pending' | 'Verified' | 'Rejected' | 'Not Required';

export const DECISIONS: readonly Decision[] = ['Pending', 'Approved', 'Rejected'];
export const PAYMENT_STATUSES: readonly PaymentStatus[] = ['Pending', 'Verified', 'Rejected', 'Not Required'];
export const LIST_STATUSES = ['Pending', 'Approved', 'Rejected', 'Open', 'In Progress', 'Resolved', 'Not Resolved'] as const;

export interface ApplicationSummary {
  appNo: string;
  type: string;
  createdAt: string;
  updatedAt?: string;
  finalStatus?: string;
  chairmanDecision?: string;
  secretaryDecision?: string;
  paymentStatus?: string;
  issueStatus?: string;
  stickerStatus?: string;
  permitStatus?: string;
  applicantName?: string;
  flatNo?: string;
  tampered?: boolean;
  /** The resident sent payment details with the application. */
  paymentReported?: boolean;
}

export interface ApplicationFile {
  id: string;
  fieldKey: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  deleted: boolean;
}

export interface HistoryEntry {
  ts: string;
  role: string;
  by: string;
  action: string;
  note: string;
}

/** What the resident paid with the application (lift deposit, sticker fee). */
export interface PaymentReport {
  mode: string;
  reference: string;
  paidOn: string;
  proofFileId: string;
  reportedAt: string;
}

export interface ApplicationDetail extends ApplicationSummary {
  paymentReport?: PaymentReport | null;
  applicant: { name: string; email: string; mobile: string; flatNo: string };
  fields: Record<string, string>;
  remarks: string;
  /** Complaint timeline (committee steps and resident replies). */
  steps?: IssueStep[];
  /** Resident feedback after each resolution. */
  feedbacks?: IssueFeedback[];
  supervisorRemarks?: string;
  closedAt: string;
  daysTaken: string;
  history: HistoryEntry[];
  /** Answers from the old Google Form that have no field in the app (imported applications). */
  legacy?: Record<string, string> | null;
  /** True for applications imported from the old Google Form. */
  migrated?: boolean;
  files: ApplicationFile[];
  paymentApplicable: boolean;
  /** The fee may be collected, but approving without it is allowed (vehicle sticker). */
  paymentOptional?: boolean;
  /** Amount the society fixes for this type (lift deposit), or null. */
  paymentDue?: number | null;
  /** Money received, recorded by the committee when approving. */
  payment?: PaymentRecord | null;
  approvedAt?: string;
  /** Role that made the final decision (chairman, secretary or admin). */
  decidedByRole?: string;
  /** ANY: one approval is final. BOTH: the chairman and the secretary each approve. */
  approvalRule?: 'ANY' | 'BOTH';
  /** The chairman's or secretary's own decision (empty for others). */
  myDecision?: string;
  /** Signed code for the verify QR on the approval letter (approved only). */
  verifyCode?: string;
  /** Lift permit (approved lift applications). */
  permit?: Permit | null;
  can: { chairman: boolean; secretary: boolean; payment: boolean; remarks: boolean; issue?: boolean; feedback?: boolean };
}

export type IssueAction = 'update' | 'resolve' | 'reject' | 'reopen';

export interface IssueStep {
  ts: string;
  role: string;
  /** update | resolve | reject | reopen (committee), feedback | notResolved (resident). */
  action: string;
  status: string;
  note: string;
}

export interface IssueFeedback {
  round: number;
  resolved: boolean;
  rating: number | null;
  comment: string;
  at: string;
}

export const PAYMENT_MODES = ['Cash', 'UPI', 'Cheque', 'Bank transfer'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export interface PaymentRecord {
  amount: number;
  mode: PaymentMode;
  reference: string;
  receivedAt: string;
  recordedByRole?: string;
}

export interface Permit {
  /** Signed code shown as a QR code. */
  code: string;
  status: 'Active' | 'Cancelled' | string;
  validDate: string;
  timeSlot: string;
  direction: string;
}

/** Result of a security check of a lift permit. */
export interface PermitCheck {
  result: 'valid' | 'notYet' | 'expired' | 'cancelled' | 'notApproved' | 'invalid' | 'notFound';
  appNo: string;
  flatNo?: string;
  direction?: string;
  date?: string;
  timeSlot?: string;
  items?: string;
}

export interface ListFilters {
  type?: string;
  status?: string;
  flatNo?: string;
  appNo?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

/** The chairman's / secretary's "To act on" list (also loaded ahead from Home). */
export const TO_ACT_FILTERS: ListFilters = { status: 'ToAct', page: 1, pageSize: 50 };

export interface ListResult {
  items: ApplicationSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DecideRequest {
  appNo: string;
  chairmanDecision?: Decision;
  secretaryDecision?: Decision;
  paymentStatus?: PaymentStatus;
  /** The caller's own decision (one approval is final under the ANY rule). */
  decision?: Decision;
  /** Money received; marks the payment Verified. */
  payment?: { amount: number; mode: PaymentMode; reference?: string };
  remarks?: string;
}

/** A document ready to upload (already compressed). */
export interface PreparedFile {
  name: string;
  mimeType: string;
  dataBase64: string;
  sizeBytes: number;
  /** Object URL for a thumbnail (images only); revoke when removed. */
  previewUrl?: string;
}

/** The colour of a status chip. */
export function statusColor(status: string | undefined): string {
  switch (status) {
    case 'Approved':
    case 'Resolved':
    case 'Verified':
    case 'Issued':
    case 'Active':
      return 'success';
    case 'Rejected':
    case 'Not Resolved':
    case 'Cancelled':
      return 'danger';
    case 'In Progress':
      return 'secondary';
    case 'Pending':
      return 'warning';
    default:
      return 'medium';
  }
}

/** The status a resident cares about: final status, or issue status for complaints. */
export function mainStatus(a: ApplicationSummary): string {
  return a.finalStatus || a.issueStatus || 'Pending';
}

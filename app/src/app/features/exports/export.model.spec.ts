import { DuesExport, ExportApp, applicationsSheets, duesSheets, istStamp, legacyText, safeName } from './export.model';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}(${Object.entries(params).map(([k, v]) => `${k}=${v}`).join(',')})` : key;

const lift: ExportApp = {
  appNo: 'AB-00002', type: 'liftUsage', createdAt: '2026-12-01T05:00:00.000Z', finalStatus: 'Approved', paymentStatus: 'Verified',
  permitStatus: 'Active',
  applicant: { name: 'Ravi Shah', email: 'r@example.invalid', mobile: '9876543210', flatNo: 'A-101' },
  fields: { direction: 'In', shiftingDate: '2026-12-05', timeSlot: '09:00-12:00', items: 'Sofa' },
  payment: { amount: 3000, mode: 'UPI', reference: 'U1', receivedAt: '2026-12-01T06:00:00.000Z' },
  approvedAt: '2026-12-01T06:00:00.000Z', decidedByRole: 'secretary', remarks: 'ok', files: [],
};
const issue: ExportApp = {
  appNo: 'AB-00003', type: 'issue', createdAt: '2026-12-02T05:00:00.000Z', issueStatus: 'Resolved', daysTaken: '2', closedAt: '2026-12-04T05:00:00.000Z',
  applicant: { name: 'Ravi Shah', email: 'r@example.invalid', mobile: '9876543210', flatNo: 'A-101' },
  fields: { category: 'Water', location: 'Terrace', description: 'Leak' },
  steps: [{ ts: '2026-12-03T05:00:00.000Z', role: 'secretary', action: 'resolve', status: 'Resolved', note: 'Fixed' }],
  feedbacks: [{ round: 1, resolved: true, rating: 4, comment: 'Thanks', at: '' }],
  files: [{ fileId: 'f', field: 'photos', name: 'p.jpg', mimeType: 'image/jpeg', sizeBytes: 1, deleted: false }],
};

describe('export model', () => {
  it('formats Indian time stamps and safe names', () => {
    expect(istStamp('2026-12-01T20:00:00.000Z')).toBe('2026-12-02 01:30');
    expect(istStamp('2026-12-01T20:00:00.000Z', false)).toBe('2026-12-02');
    expect(istStamp('')).toBe('');
    expect(safeName('../a:b*c?.pdf')).toBe('__a_b_c_.pdf');
    expect(safeName('')).toBe('file');
  });

  it('builds an all-applications sheet and one sheet per type', () => {
    const sheets = applicationsSheets([lift, issue, { appNo: 'AB-00009', type: 'issue', createdAt: '2026-12-03T00:00:00Z', tampered: true }], t);
    expect(sheets.map((s) => s.name)).toEqual(['xl.allApplications', 'Lift usage (shifting)', 'Society issue / complaint']);
    const all = sheets[0];
    expect(all.rows.length).toBe(3);
    expect(all.rows[0].slice(0, 5)).toEqual(['AB-00002', 'Lift usage (shifting)', '2026-12-01 10:30', 'A-101', 'Ravi Shah']);
    expect(all.rows[0][9]).toBe(3000);
    expect(all.rows[2][7]).toBe('xl.tampered');
    const liftSheet = sheets[1];
    expect(liftSheet.columns.map((c) => c.header)).toContain('xl.permit');
    expect(liftSheet.rows[0]).toContain('Sofa');
    const issueSheet = sheets[2];
    const row = issueSheet.rows[0];
    expect(row).toContain('Water');
    expect(row).toContain(4);
    expect(row[row.length - 1]).toBe('2026-12-03 10:30 issue.step.resolve (role.secretary): Fixed');
  });

  it('builds the maintenance flats grid and payments', () => {
    const d: DuesExport = {
      fy: '2026-27',
      tampered: 0,
      year: {
        fy: '2026-27', currentFy: '2026-27', months: ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'],
        dueCount: 9, amounts: { owner: { monthly: 1500, yearly: 16500 }, tenant: { monthly: 2000, yearly: 22000 }, discountMonths: 1 }, collected: 3000, tampered: 0,
        flats: [{ flatNo: 'A-101', paid: [0, 1], yearly: false, pending: 7, total: 3000 }],
      },
      payments: [{
        paymentId: 'MD-00001', fy: '2026-27', flatNo: 'A-101', plan: 'Monthly', months: ['2026-04', '2026-05'], amount: 3000, status: 'Active',
        receivedOn: '2026-05-02', createdAt: '', mode: 'UPI', reference: 'U', notes: 'n', recordedByRole: 'secretary', voidReason: '', voidedAt: '',
        occupancy: 'Owner', submittedByResident: false, proofFileId: '', reviewedByRole: '', reviewedAt: '', rejectReason: '',
      }, {
        paymentId: 'MD-00002', fy: '2026-27', flatNo: 'A-101', plan: 'Monthly', months: ['2026-06'], amount: 1500, status: 'Rejected',
        receivedOn: '2026-06-02', createdAt: '', mode: 'UPI', reference: '412345678901', notes: '', recordedByRole: '', voidReason: '', voidedAt: '',
        occupancy: 'Owner', submittedByResident: true, proofFileId: '', reviewedByRole: 'chairman', reviewedAt: '', rejectReason: 'Not in bank',
      }],
    };
    const [flats, payments] = duesSheets(d, t);
    expect(flats.rows[0].slice(0, 5)).toEqual(['A-101', 'A', 'dues.cell.paid', 'dues.cell.paid', 'dues.cell.due']);
    expect(flats.rows[0][13]).toBe('');
    expect(flats.rows[0][14]).toBe(7);
    expect(payments.rows[0]).toEqual(['MD-00001', 'A-101', 'dues.planName.Monthly', 'Apr–May 2026', 3000, 'UPI', 'U', '2026-05-02', 'dues.paid', 'role.secretary', 'n', '']);
    expect(payments.rows[1][8]).toBe('dues.rejectedList');
    expect(payments.rows[1][11]).toBe('Not in bank');
  });
});

describe('legacyText', () => {
  it('lists old form answers one per line', () => {
    expect(legacyText({ appNo: 'AB-00001', type: 'issue', createdAt: '', legacy: { 'Heard from': 'Notice', Floor: '3' } })).toBe('Heard from: Notice\nFloor: 3');
    expect(legacyText({ appNo: 'AB-00002', type: 'issue', createdAt: '' })).toBe('');
  });
});

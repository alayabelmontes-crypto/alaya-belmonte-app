import {
  buildDuesReceipt,
  DuesAmounts,
  DuesPayment,
  duesAmount,
  flatState,
  fyMonths,
  fyOf,
  fyOptions,
  monthLabel,
  monthsSummary,
  rateFor,
  blocksSending,
  referenceProblem,
  upiLink,
  upiNote,
  lateFeeFor,
  monthDueOn,
  yearDueOn,
  ordinal,
  monthDayLabel,
  DuesRules,
} from './dues.model';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}(${Object.entries(params).map(([k, v]) => `${k}=${v}`).join(',')})` : key;

describe('dues model', () => {
  it('works with Indian financial years', () => {
    expect(fyOf('2027-03-31')).toBe('2026-27');
    expect(fyOf('2027-04-01')).toBe('2027-28');
    expect(fyOptions('2026-27')).toEqual(['2027-28', '2026-27', '2025-26', '2024-25', '2023-24']);
    const m = fyMonths('2026-27');
    expect(m.length).toBe(12);
    expect(m[0]).toBe('2026-04');
    expect(m[8]).toBe('2026-12');
    expect(m[9]).toBe('2027-01');
    expect(monthLabel('2027-01')).toBe('Jan 2027');
    expect(monthLabel('2027-01', true)).toBe('Jan');
  });

  it('summarises months as ranges', () => {
    expect(monthsSummary(['2026-06', '2026-04', '2026-05'], '2026-27', t)).toBe('Apr–Jun 2026');
    expect(monthsSummary(['2026-12', '2027-01'], '2026-27', t)).toBe('Dec 2026–Jan 2027');
    expect(monthsSummary(['2026-04', '2026-07'], '2026-27', t)).toBe('Apr 2026, Jul 2026');
    expect(monthsSummary(fyMonths('2026-27'), '2026-27', t)).toBe('dues.fullYear(fy=2026-27)');
  });

  it('describes a flat', () => {
    expect(flatState({ yearly: true, pending: 0, paid: [] })).toBe('yearly');
    expect(flatState({ yearly: false, pending: 2, paid: [0] })).toBe('pending');
    expect(flatState({ yearly: false, pending: 0, paid: [0, 1] })).toBe('paid');
    expect(flatState({ yearly: false, pending: 0, paid: [] })).toBe('none');
  });

  it('builds a maintenance receipt (and marks void ones)', () => {
    const p: DuesPayment = {
      paymentId: 'MD-00003', fy: '2026-27', flatNo: 'B-1203', plan: 'Monthly', months: ['2026-04', '2026-05'],
      amount: 3000, status: 'Active', receivedOn: '2026-05-02', createdAt: '', mode: 'UPI', reference: '77',
      recordedByRole: 'secretary', voidReason: '', voidedAt: '', occupancy: '', submittedByResident: false,
      proofFileId: '', reviewedByRole: '', reviewedAt: '', rejectReason: '',
    };
    const r = buildDuesReceipt(p, t, 'Alaya Belmonte');
    expect(r.appNo).toBe('MD-00003');
    expect(r.stamp).toBe('dues.paid');
    expect(r.details.map((d) => d.value)).toEqual(['B-1203', '2026-27', 'dues.planName.Monthly', 'Apr–May 2026']);
    expect(r.payment[0].value).toBe('₹3,000');
    expect(buildDuesReceipt(p, t, 'x', 'Rs. ').payment[0].value).toBe('Rs. 3,000');
    const v = buildDuesReceipt({ ...p, status: 'Void', voidReason: 'Wrong flat' }, t, 'x');
    expect(v.void).toBeTrue();
    expect(v.remarks).toBe('dues.voidNote(reason=Wrong flat)');
    expect(r.qrText).toBeNull();
    const signed = buildDuesReceipt({ ...p, verifyCode: 'ABV1.MD-00003.sig' }, t, 'x', '₹', 'https://society.example');
    expect(signed.qrText).toBe('https://society.example/verify?code=ABV1.MD-00003.sig');
    expect(signed.qrCaption).toBe('receipt.qrVerifyCaption');
    const tenant = buildDuesReceipt({ ...p, occupancy: 'Tenant' }, t, 'x');
    expect(tenant.details.map((d) => d.value)).toEqual(['B-1203', 'dues.occ.Tenant', '2026-27', 'dues.planName.Monthly', 'Apr–May 2026']);
  });

  const amounts: DuesAmounts = { owner: { monthly: 3000, yearly: 33000 }, tenant: { monthly: 3500, yearly: 38500 }, discountMonths: 1 };

  it('prices owners and tenants, with the full year at 11 months', () => {
    expect(rateFor(amounts, 'Tenant').monthly).toBe(3500);
    expect(rateFor(amounts, '').monthly).toBe(3000);
    expect(duesAmount(amounts, 'Owner', 'Monthly', 2)).toBe(6000);
    expect(duesAmount(amounts, 'Tenant', 'Monthly', 3)).toBe(10500);
    expect(duesAmount(amounts, 'Owner', 'Yearly', 0)).toBe(33000);
    expect(duesAmount(amounts, 'Tenant', 'Yearly', 12)).toBe(38500);
  });

  it('builds a UPI link with the exact amount and a note', () => {
    const note = upiNote('A-101', '2026-27', ['2026-04', '2026-05'], t);
    expect(note).toBe('Maintenance A-101 2026-27 Apr-May 2026');
    expect(upiNote('A-101', '2026-27', fyMonths('2026-27'), (k) => (k === 'dues.fullYear' ? 'Full year ✓' : k))).toBe('Maintenance A-101 2026-27 Full year ');
    const link = upiLink({ id: 'alayabelmonte@okaxis', name: 'Alaya Belmonte' }, 6000, note);
    expect(link.startsWith('upi://pay?pa=alayabelmonte%40okaxis&pn=Alaya%20Belmonte&am=6000.00&cu=INR&tn=')).toBeTrue();
    expect(decodeURIComponent(link.split('tn=')[1])).toBe(note);
  });

  it('checks payment references', () => {
    expect(referenceProblem('', 'UPI')).toBeNull();
    expect(referenceProblem('412345678901', 'UPI')).toBeNull();
    expect(referenceProblem('4123 4567 8901', 'UPI')).toBeNull();
    expect(referenceProblem('T24120912345', 'UPI')).toBe('utr');
    expect(referenceProblem('NEFT-998877', 'Bank transfer')).toBeNull();
    expect(referenceProblem('<script>', 'Bank transfer')).toBe('chars');
    expect(referenceProblem('123', 'Bank transfer')).toBe('short');
    expect(referenceProblem('57', 'Cash')).toBeNull();
    expect(referenceProblem('<b>', 'Cash')).toBe('chars');
    expect(referenceProblem('000123', 'Cheque')).toBeNull();
    expect(referenceProblem('1312', 'Cheque')).toBe('cheque');
    expect(referenceProblem('1234567', 'Cheque')).toBe('cheque');
    expect(referenceProblem('AB1234', 'Cheque')).toBe('cheque');
    expect(blocksSending('cheque')).toBeTrue();
    expect(blocksSending('utr')).toBeFalse();
    expect(blocksSending(null)).toBeFalse();
  });

  describe('late fee (same rule as the server)', () => {
    const rules: DuesRules = { monthlyDueDay: 10, yearlyDueDate: '04-30', monthlyLateFee: 50, yearlyLateFee: 100, lateFeeFrom: '' };

    it('works out the last dates', () => {
      expect(monthDueOn('2026-05', 10)).toBe('2026-05-10');
      expect(monthDueOn('2026-06', 31)).toBe('2026-06-30');
      expect(monthDueOn('2027-02', 30)).toBe('2027-02-28');
      expect(yearDueOn('2026-27', '04-30')).toBe('2026-04-30');
      expect(yearDueOn('2026-27', '01-15')).toBe('2027-01-15');
    });

    it('charges each late month per day, and the full year at its own rate', () => {
      expect(lateFeeFor('2026-27', 'Monthly', ['2026-05'], '2026-05-10', rules).total).toBe(0);
      expect(lateFeeFor('2026-27', 'Monthly', ['2026-05'], '2026-05-11', rules).total).toBe(50);
      const f = lateFeeFor('2026-27', 'Monthly', ['2026-05', '2026-06', '2026-07'], '2026-06-22', rules);
      expect(f.total).toBe((43 + 12) * 50);
      expect(f.items.map((i) => i.month)).toEqual(['2026-05', '2026-06']);
      expect(lateFeeFor('2026-27', 'Yearly', [], '2026-05-05', rules).total).toBe(500);
      expect(lateFeeFor('2026-27', 'Monthly', ['2026-05', '2026-06'], '2026-06-22', { ...rules, lateFeeFrom: '2026-06' }).total).toBe(600);
      expect(lateFeeFor('2026-27', 'Monthly', ['2026-05'], '2026-09-01', undefined).total).toBe(0);
      expect(lateFeeFor('2026-27', 'Monthly', ['2026-05'], '', rules).total).toBe(0);
    });

    it('labels dates', () => {
      expect(ordinal(1)).toBe('1st');
      expect(ordinal(10)).toBe('10th');
      expect(ordinal(22)).toBe('22nd');
      expect(ordinal(13)).toBe('13th');
      expect(monthDayLabel('04-30')).toBe('30 Apr');
    });
  });
});

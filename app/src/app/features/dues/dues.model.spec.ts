import { buildDuesReceipt, DuesPayment, flatState, fyMonths, fyOf, fyOptions, monthLabel, monthsSummary } from './dues.model';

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
      recordedByRole: 'secretary', voidReason: '', voidedAt: '',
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
  });
});

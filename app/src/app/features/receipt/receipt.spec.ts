import { ApplicationDetail } from '../applications/application.model';
import { appOrigin, buildReceipt, formatDate, formatDateTime, formatRupees, permitCodeFrom, permitQrText, verifyQrText } from './receipt';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}(${Object.entries(params).map(([k, v]) => `${k}=${v}`).join(',')})` : key;

function app(patch: Partial<ApplicationDetail>): ApplicationDetail {
  return {
    appNo: 'AB-00007',
    type: 'liftUsage',
    createdAt: '2026-12-01T05:00:00Z',
    finalStatus: 'Approved',
    applicant: { name: 'Ravi Shah', email: 'ravi@example.invalid', mobile: '9876543210', flatNo: 'B-1203' },
    fields: { direction: 'In', shiftingDate: '2026-12-12', timeSlot: '09:00-12:00', items: 'Sofa' },
    remarks: '',
    closedAt: '',
    daysTaken: '',
    history: [],
    files: [],
    paymentApplicable: true,
    paymentDue: 3000,
    payment: { amount: 3000, mode: 'UPI', reference: '4321', receivedAt: '2026-12-09T09:00:00Z' },
    approvedAt: '2026-12-09T09:00:00Z',
    decidedByRole: 'secretary',
    permit: { code: 'ABP1.AB-00007.sig', status: 'Active', validDate: '2026-12-12', timeSlot: '09:00-12:00', direction: 'In' },
    can: { chairman: false, secretary: false, payment: false, remarks: false },
    ...patch,
  };
}

describe('receipt', () => {
  it('formats dates, times and rupees', () => {
    expect(formatDate('2026-12-12')).toBe('12 Dec 2026');
    expect(formatDateTime('2026-12-09T09:00:00Z')).toBe('9 Dec 2026, 2:30 PM');
    expect(formatRupees(3000)).toBe('₹3,000');
    expect(formatRupees(1234567)).toBe('₹12,34,567');
    expect(formatRupees(500, 'Rs. ')).toBe('Rs. 500');
  });

  it('builds a lift permit with payment and a QR link', () => {
    const r = buildReceipt(app({}), t, 'https://society.example')!;
    expect(r.title).toContain('Lift usage permit');
    expect(r.details).toEqual([
      { label: 'receipt.flat', value: 'B-1203' },
      { label: 'receipt.applicant', value: 'Ravi Shah' },
      { label: 'Moving', value: 'In' },
      { label: 'Shifting date', value: '12 Dec 2026' },
      { label: 'Time slot', value: '09:00-12:00' },
      { label: 'Items being moved', value: 'Sofa' },
    ]);
    expect(r.payment[0]).toEqual({ label: 'receipt.amountReceived(label=Lift deposit)', value: '₹3,000' });
    expect(r.payment.map((l) => l.value)).toContain('4321');
    expect(r.approvedBy).toBe('receipt.by(role=role.secretary)');
    expect(r.qrText).toBe('https://society.example/scan?code=ABP1.AB-00007.sig');
    expect(r.note).toBe('receipt.liftNote');
    expect(r.fileName).toBe('AB-00007-receipt.pdf');
  });

  it('shows only the vehicle for a sticker', () => {
    const r = buildReceipt(
      app({
        type: 'vehicleSticker',
        fields: { vehicleType: '4-wheeler', vehicleNumber: 'GJ01AB1234', makeModel: 'Swift', colour: 'White' },
        permit: null,
      }),
      t,
      'https://society.example',
    )!;
    expect(r.details.map((l) => l.value)).toEqual(['B-1203', '4-wheeler', 'GJ 01 AB 1234', 'Swift', 'White']);
    expect(JSON.stringify(r)).not.toContain('Ravi');
    expect(JSON.stringify(r)).not.toContain('9876543210');
    expect(r.qrText).toBeNull();
  });

  it('puts the committee verify QR on other approval letters', () => {
    const r = buildReceipt(app({ type: 'vehicleSticker', permit: null, verifyCode: 'ABV1.AB-00012.sig' }), t, 'https://society.example/')!;
    expect(r.qrText).toBe('https://society.example/verify?code=ABV1.AB-00012.sig');
    expect(r.qrCaption).toBe('receipt.qrVerifyCaption');
    expect(permitCodeFrom(r.qrText!)).toBe('ABV1.AB-00012.sig');
    expect(verifyQrText('a b', 'https://x')).toBe('https://x/verify?code=a%20b');
  });

  it('has no receipt before approval, for complaints, or a QR code for a cancelled permit', () => {
    expect(buildReceipt(app({ finalStatus: 'Pending' }), t, 'x')).toBeNull();
    expect(buildReceipt(app({ type: 'issue', finalStatus: 'Approved' }), t, 'x')).toBeNull();
    const cancelled = app({ permit: { code: 'c', status: 'Cancelled', validDate: '', timeSlot: '', direction: '' } });
    expect(buildReceipt(cancelled, t, 'x')!.qrText).toBeNull();
  });

  it('reads permit codes from links or plain text', () => {
    const link = permitQrText('ABP1.AB-00007.a_b-c', 'https://society.example/');
    expect(permitCodeFrom(link)).toBe('ABP1.AB-00007.a_b-c');
    expect(permitCodeFrom('  AB-00007 ')).toBe('AB-00007');
  });

  it('uses the public address inside the native app', () => {
    expect(appOrigin({ origin: 'https://a.example', protocol: 'https:' })).toBe('https://a.example');
    expect(appOrigin({ origin: 'capacitor://localhost', protocol: 'capacitor:' })).toContain('workers.dev');
  });
});

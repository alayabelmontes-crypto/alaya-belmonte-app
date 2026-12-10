import { MigrationPlanView, MigrationTab, planPayload, planProblems, rowList, statusOptions, sumTotals, tabTypes, targetOptions } from './migration.model';

function tab(over: Partial<MigrationTab> = {}): MigrationTab {
  return {
    name: 'Lift Usage Applications',
    headers: ['Timestamp', 'Flat', 'Moving'],
    rows: 2,
    changed: false,
    type: 'liftUsage',
    cols: ['timestamp', 'flatNo', 'f:direction'],
    defaultStatus: 'Pending',
    ...over,
  };
}

function plan(tabs: MigrationTab[]): MigrationPlanView {
  return { sourceId: 'x', sourceName: 'Old', stickersIssued: true, saved: false, tabs };
}

describe('migration model', () => {
  it('offers core targets plus the fields and uploads of the tab\'s types', () => {
    const lift = targetOptions(tab()).map((o) => o.value);
    expect(lift).toContain('timestamp');
    expect(lift).toContain('f:direction');
    expect(lift).not.toContain('f:vehicleNumber');
    expect(lift[lift.length - 1]).toBe('file:any');
    const mixed = tab({ type: 'column', typeCol: 2, typeMap: { Car: 'vehicleSticker', Rent: 'rentAgreement', Other: 'skip' } });
    expect(tabTypes(mixed)).toEqual(['vehicleSticker', 'rentAgreement']);
    const opts = targetOptions(mixed);
    expect(opts.map((o) => o.value)).toContain('file:rcBook');
    expect(opts.find((o) => o.value === 'f:tenantName')?.label).toContain('Rent agreement: ');
    expect(tabTypes(tab({ type: 'skip' }))).toEqual([]);
  });

  it('status choices depend on the type', () => {
    expect(statusOptions(tab({ type: 'issue' }))).toEqual(['Pending', 'In Progress', 'Resolved', 'Rejected']);
    expect(statusOptions(tab())).toEqual(['Pending', 'Approved', 'Rejected']);
  });

  it('finds plan problems before saving', () => {
    expect(planProblems(plan([tab()]))).toEqual([]);
    expect(planProblems(plan([tab({ type: 'skip' })])).map((p) => p.key)).toEqual(['mig.err.noTab']);
    const keys = planProblems(plan([tab({ cols: ['legacy', 'legacy', 'f:direction'] })])).map((p) => p.key);
    expect(keys).toEqual(['mig.err.timestamp', 'mig.err.flat']);
    expect(planProblems(plan([tab({ cols: ['timestamp', 'flatNo', 'flatNo'] })]))[0]).toEqual({ key: 'mig.err.twice', params: { tab: 'Lift Usage Applications', target: 'flatNo' } });
    expect(planProblems(plan([tab({ type: 'column', typeCol: -1 })])).map((p) => p.key)).toEqual(['mig.err.typeCol']);
    expect(planProblems(plan([tab({ cols: ['timestamp', 'flatNo', 'file:any'] }), tab({ name: 'B', cols: ['timestamp', 'flatNo', 'file:any'] })]))).toEqual([]);
  });

  it('builds the payload the server expects', () => {
    const p = planPayload(plan([tab(), tab({ name: 'Mixed', type: 'column', typeCol: 2, typeMap: { Car: 'vehicleSticker' } })]));
    expect(p.tabs['Lift Usage Applications']).toEqual({ type: 'liftUsage', cols: ['timestamp', 'flatNo', 'f:direction'], defaultStatus: 'Pending' });
    expect(p.tabs['Mixed']).toEqual(jasmine.objectContaining({ typeCol: 2, typeMap: { Car: 'vehicleSticker' } }));
    expect(p.stickersIssued).toBeTrue();
  });

  it('summarises totals and row lists', () => {
    const s = sumTotals({ a: { rows: 3, imported: 2, skipped: 1, ignored: 0, files: 2, filesFailed: 1 }, b: { imported: 1, skipped: 0, ignored: 1, files: 0, filesFailed: 0 } });
    expect(s).toEqual({ rows: 3, imported: 3, already: 0, skipped: 1, ignored: 1, files: 2, filesFailed: 1 });
    expect(rowList({ tab: 'a', reason: 'r', rows: [3, 7], count: 5 })).toEqual({ rows: '3, 7', more: 3 });
    expect(rowList({ tab: 'a', reason: 'r', rows: [0], count: 1 })).toEqual({ rows: '', more: 0 });
  });
});

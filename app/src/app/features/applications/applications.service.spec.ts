import { TestBed } from '@angular/core/testing';

import { ApiService } from '../../core/api/api.service';
import { PreparedFile } from './application.model';
import { ApplicationsService, base64ToBlob } from './applications.service';

describe('ApplicationsService', () => {
  let service: ApplicationsService;
  let api: jasmine.SpyObj<ApiService>;

  const file = (name: string): PreparedFile => ({ name, mimeType: 'image/jpeg', dataBase64: 'AAAA', sizeBytes: 3 });

  beforeEach(() => {
    api = jasmine.createSpyObj<ApiService>('ApiService', ['call']);
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
    service = TestBed.inject(ApplicationsService);
  });

  it('uploads each document, then submits the form with the file ids', async () => {
    let n = 0;
    api.call.and.callFake(async (action: string) => {
      if (action === 'uploadFile') return { fileId: 'f' + ++n } as never;
      return { appNo: 'AB-00007', application: { appNo: 'AB-00007' } } as never;
    });
    const progress: number[] = [];
    const res = await service.submit(
      'rentAgreement',
      { tenantName: 'Ravi' },
      { idProof: [file('id.jpg')], agreement: [file('a.jpg')] },
      (p) => progress.push(p.done),
    );
    expect(res.appNo).toBe('AB-00007');
    expect(api.call.calls.count()).toBe(3);
    expect(api.call.calls.argsFor(0)).toEqual([
      'uploadFile',
      { type: 'rentAgreement', fieldKey: 'idProof', mimeType: 'image/jpeg', fileName: 'id.jpg', dataBase64: 'AAAA' },
    ]);
    expect(api.call.calls.argsFor(2)).toEqual([
      'submitApplication',
      { type: 'rentAgreement', fields: { tenantName: 'Ravi' }, files: { idProof: ['f1'], agreement: ['f2'] } },
    ]);
    expect(progress).toEqual([0, 1, 2]);
  });

  it('does not submit when an upload fails', async () => {
    api.call.and.rejectWith(new Error('upload failed'));
    await expectAsync(service.submit('issue', {}, { photos: [file('p.jpg')] })).toBeRejected();
    expect(api.call).toHaveBeenCalledTimes(1);
  });

  it('list drops empty filters', async () => {
    api.call.and.resolveTo({ items: [], total: 0, page: 1, pageSize: 20 });
    await service.list({ type: '', status: 'Pending', flatNo: ' A-101 ', page: 2 });
    expect(api.call).toHaveBeenCalledWith('listApplications', { status: 'Pending', flatNo: 'A-101', page: 2 });
  });

  it('openFile uses a one-time token then downloads', async () => {
    api.call.and.callFake(async (action: string) =>
      (action === 'getFileToken' ? { token: 't1' } : { mimeType: 'application/pdf', name: 'x.pdf', dataBase64: btoa('%PDF-1') }) as never,
    );
    const out = await service.openFile('abc');
    expect(api.call.calls.argsFor(0)).toEqual(['getFileToken', { fileId: 'abc' }]);
    expect(api.call.calls.argsFor(1)).toEqual(['downloadFile', { token: 't1' }]);
    expect(out.blob.type).toBe('application/pdf');
    expect(await out.blob.text()).toBe('%PDF-1');
  });

  it('base64ToBlob keeps binary bytes', async () => {
    const blob = base64ToBlob(btoa(String.fromCharCode(0, 255, 128)), 'image/png');
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual([0, 255, 128]);
  });
});

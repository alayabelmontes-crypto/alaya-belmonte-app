import { FilePrepError, acceptAttribute, blobToBase64, prepareFile } from './file-prep';

function pdf(size = 100): File {
  const bytes = new Uint8Array(size);
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
  return new File([bytes], 'doc.pdf', { type: 'application/pdf' });
}

async function expectPrepError(p: Promise<unknown>, key: string): Promise<void> {
  try {
    await p;
    fail('expected an error');
  } catch (err) {
    expect(err instanceof FilePrepError).toBeTrue();
    expect((err as FilePrepError).key).toBe(key);
  }
}

describe('file-prep', () => {
  it('accept attribute', () => {
    expect(acceptAttribute(['image'])).toBe('image/jpeg,image/png,image/webp');
    expect(acceptAttribute(['image', 'pdf'])).toContain('application/pdf');
  });

  it('accepts a real PDF', async () => {
    const out = await prepareFile(pdf(), ['image', 'pdf']);
    expect(out.mimeType).toBe('application/pdf');
    expect(out.sizeBytes).toBe(100);
    expect(atob(out.dataBase64).slice(0, 5)).toBe('%PDF-');
  });

  it('refuses a fake, too large or unwanted PDF', async () => {
    const fake = new File(['<html></html>'], 'x.pdf', { type: 'application/pdf' });
    await expectPrepError(prepareFile(fake, ['pdf']), 'apply.file.notPdf');
    await expectPrepError(prepareFile(pdf(2 * 1024 * 1024 + 1), ['pdf']), 'apply.file.tooLargePdf');
    await expectPrepError(prepareFile(pdf(), ['image']), 'apply.file.photosOnly');
  });

  it('refuses other file types', async () => {
    const txt = new File(['hello'], 'a.txt', { type: 'text/plain' });
    await expectPrepError(prepareFile(txt, ['image', 'pdf']), 'apply.file.wrongType');
  });

  it('compresses a photo to a JPEG under the limit', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 1800;
    const ctx = canvas.getContext('2d')!;
    // Noise compresses badly, so this really tests the size limit.
    const img = ctx.createImageData(2400, 1800);
    for (let i = 0; i < img.data.length; i++) img.data[i] = (i * 2654435761) % 256;
    ctx.putImageData(img, 0, 0);
    const blob: Blob = await new Promise((r) => canvas.toBlob((b) => r(b!), 'image/png'));
    const out = await prepareFile(new File([blob], 'big.png', { type: 'image/png' }), ['image']);
    expect(out.mimeType).toBe('image/jpeg');
    expect(out.name).toBe('big.jpg');
    expect(out.sizeBytes).toBeLessThanOrEqual(300 * 1024);
    expect(out.previewUrl).toMatch(/^blob:/);
    URL.revokeObjectURL(out.previewUrl!);
  }, 20000);

  it('blobToBase64 handles large binary data', async () => {
    const bytes = new Uint8Array(100000).map((_, i) => i % 256);
    const b64 = await blobToBase64(new Blob([bytes]));
    expect(atob(b64).length).toBe(100000);
  });
});

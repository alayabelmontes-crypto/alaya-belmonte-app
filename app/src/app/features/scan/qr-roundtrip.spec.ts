import jsQR from 'jsqr';
import QRCode from 'qrcode';

import { permitCodeFrom, permitQrText } from '../receipt/receipt';

describe('permit QR code', () => {
  it('reads back what the receipt draws', async () => {
    const text = permitQrText('ABP1.AB-00012.AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde', 'https://society.example');
    const canvas = document.createElement('canvas');
    await QRCode.toCanvas(canvas, text, { errorCorrectionLevel: 'M', margin: 1, width: 320 });
    const ctx = canvas.getContext('2d')!;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const read = jsQR(img.data, img.width, img.height);
    expect(read?.data).toBe(text);
    expect(permitCodeFrom(read!.data)).toBe('ABP1.AB-00012.AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde');
  });
});

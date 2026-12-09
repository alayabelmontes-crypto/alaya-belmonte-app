import { Receipt, ReceiptLine, formatDateTime } from './receipt';

/**
 * Draws a receipt as an A4 PDF with jsPDF (loaded only when needed).
 * The built-in PDF fonts cover English text only; the on-screen receipt and
 * Print show every script.
 */
export async function receiptPdf(r: Receipt, qrDataUrl: string | null, generatedLabel: string): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const W = 210;
  const M = 18;
  const navy: [number, number, number] = [30, 58, 95];
  const grey: [number, number, number] = [100, 110, 125];

  // Header band.
  doc.setFillColor(...navy);
  doc.rect(0, 0, W, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(r.society, M, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(r.typeLabel, M, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(r.appNo, W - M, 15, { align: 'right' });
  doc.setFontSize(10);
  doc.text(r.stamp.toUpperCase(), W - M, 22, { align: 'right' });

  let y = 44;
  doc.setTextColor(...navy);
  doc.setFontSize(16);
  const titleLines = doc.splitTextToSize(r.title, qrDataUrl ? 110 : W - 2 * M) as string[];
  doc.text(titleLines, M, y);
  y += titleLines.length * 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...grey);
  const approved = [r.approvedOn ? `${r.dateLabel} ${r.approvedOn}` : '', r.approvedBy].filter(Boolean).join('  |  ');
  if (approved) {
    doc.text(approved, M, y);
    y += 8;
  }

  const qrSize = 48;
  const qrTop = 38;
  if (qrDataUrl) {
    doc.addImage(qrDataUrl, 'PNG', W - M - qrSize, qrTop, qrSize, qrSize);
    doc.setFontSize(8);
    doc.text('Security: scan to check', W - M - qrSize / 2, qrTop + qrSize + 4, { align: 'center' });
  }
  const textWidth = qrDataUrl ? W - 2 * M - qrSize - 6 : W - 2 * M;

  const section = (heading: string, lines: ReceiptLine[]) => {
    if (!lines.length) return;
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...navy);
    doc.text(heading.toUpperCase(), M, y);
    y += 2;
    doc.setDrawColor(210, 218, 230);
    doc.line(M, y, M + textWidth, y);
    y += 6;
    for (const line of lines) {
      const x = line.label ? M + 52 : M;
      const value = doc.splitTextToSize(line.value, line.label ? textWidth - 52 : W - 2 * M) as string[];
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(...grey);
      doc.text(line.label, M, y);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(20, 24, 31);
      doc.text(value, x, y);
      y += Math.max(1, value.length) * 5.5 + 1.5;
    }
  };
  section('Details', r.details);
  y = Math.max(y, qrDataUrl ? qrTop + qrSize + 10 : y);
  section('Payment received', r.payment);
  if (r.remarks) {
    section('Remarks from the committee', [{ label: '', value: r.remarks }]);
  }

  // Footer.
  y = Math.max(y + 8, 250);
  doc.setDrawColor(210, 218, 230);
  doc.line(M, y, W - M, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...grey);
  doc.text(doc.splitTextToSize(r.note, W - 2 * M) as string[], M, y + 6);
  doc.text(`${generatedLabel} ${formatDateTime(new Date().toISOString())}`, M, 285);
  return doc.output('blob');
}

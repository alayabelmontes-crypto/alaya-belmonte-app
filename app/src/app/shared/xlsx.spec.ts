import { strFromU8, unzipSync } from 'fflate';

import { columnName, sheetNames, writeXlsx, xmlEscape } from './xlsx';

describe('xlsx writer', () => {
  it('names columns and sheets', () => {
    expect(columnName(0)).toBe('A');
    expect(columnName(25)).toBe('Z');
    expect(columnName(26)).toBe('AA');
    expect(columnName(701)).toBe('ZZ');
    expect(sheetNames(['Society issue / complaint', 'A'.repeat(40), 'Society issue - complaint', '[x]'])).toEqual([
      'Society issue - complaint',
      'A'.repeat(31),
      'Society issue - complaint (2)',
      'x',
    ]);
  });

  it('escapes XML and drops control characters', () => {
    expect(xmlEscape('a<b>&"c"\u0001')).toBe('a&lt;b&gt;&amp;&quot;c&quot;');
  });

  it('writes a valid workbook: header, numbers, text (never formulas)', () => {
    const bytes = writeXlsx([
      {
        name: 'Payments',
        columns: [{ header: 'Flat' }, { header: 'Amount', format: 'money' }, { header: 'Note' }],
        rows: [
          ['A-101', 1500, '=HYPERLINK("http://x")'],
          ['B-202', 16500, 'two\nlines'],
          ['C-303', null, ''],
        ],
      },
      { name: 'Empty', columns: [], rows: [] },
    ]);
    expect(bytes[0]).toBe(0x50); // PK
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toContain('xl/worksheets/sheet2.xml');
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    const parsed = new DOMParser().parseFromString(sheet, 'application/xml');
    expect(parsed.getElementsByTagName('parsererror').length).toBe(0);
    expect(sheet).toContain('<c r="B2" s="2"><v>1500</v></c>');
    expect(sheet).toContain('t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;http://x&quot;)</t>');
    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('<autoFilter ref="A1:C4"/>');
    expect(sheet).toContain('state="frozen"');
    const wb = strFromU8(files['xl/workbook.xml']);
    expect(new DOMParser().parseFromString(wb, 'application/xml').getElementsByTagName('parsererror').length).toBe(0);
  });
});

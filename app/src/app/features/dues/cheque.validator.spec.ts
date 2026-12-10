import { FormControl, FormGroup } from '@angular/forms';

import { chequeNumberValidator } from './cheque.validator';

describe('chequeNumberValidator', () => {
  const form = (mode: string, reference: string, amount: number | null = 2500) =>
    new FormGroup({ mode: new FormControl(mode), reference: new FormControl(reference), amount: new FormControl(amount) });

  it('needs the 6-digit cheque number for a cheque only', () => {
    expect(chequeNumberValidator()(form('Cheque', ''))).toEqual({ chequeNumber: true });
    expect(chequeNumberValidator()(form('Cheque', '12345'))).toEqual({ chequeNumber: true });
    expect(chequeNumberValidator()(form('Cheque', ' 004512 '))).toBeNull();
    expect(chequeNumberValidator()(form('Cash', ''))).toBeNull();
    expect(chequeNumberValidator()(form('UPI', ''))).toBeNull();
  });

  it('skips an optional fee left empty', () => {
    expect(chequeNumberValidator('mode', 'reference', 'amount')(form('Cheque', '', null))).toBeNull();
    expect(chequeNumberValidator('mode', 'reference', 'amount')(form('Cheque', '', 2500))).toEqual({ chequeNumber: true });
  });
});

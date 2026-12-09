import { Injectable, inject } from '@angular/core';

import { ApiService } from '../../core/api/api.service';

/** What the supervisor sees: flat and vehicle only, never a name, phone, email or document. */
export interface StickerItem {
  appNo: string;
  flatNo: string;
  vehicleType: string;
  vehicleNumber: string;
  makeModel: string;
  colour: string;
  stickerStatus: 'Pending' | 'Issued';
  supervisorRemarks: string;
  approvedAt: string;
  issuedAt: string;
}

@Injectable({ providedIn: 'root' })
export class StickersService {
  private readonly api = inject(ApiService);

  async list(): Promise<StickerItem[]> {
    return (await this.api.call<{ items: StickerItem[] }>('supervisorList', {})).items;
  }

  update(appNo: string, stickerStatus: 'Pending' | 'Issued', remarks?: string): Promise<StickerItem> {
    const data: Record<string, string> = { appNo, stickerStatus };
    if (remarks !== undefined) data['remarks'] = remarks;
    return this.api.call<StickerItem>('updateSticker', data);
  }
}

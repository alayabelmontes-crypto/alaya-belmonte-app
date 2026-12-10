import { Injectable, inject } from '@angular/core';

import { ApiRequestError, ApiService } from '../../core/api/api.service';
import { ArchiveResult, MigrationInfo, MigrationPlanView, MigrationRunResult, planPayload } from './migration.model';

@Injectable({ providedIn: 'root' })
export class MigrationService {
  private readonly api = inject(ApiService);

  get(): Promise<MigrationInfo> {
    return this.api.call<MigrationInfo>('migrationGet', {});
  }

  analyse(source: string): Promise<MigrationInfo> {
    return this.api.call<MigrationInfo>('migrationAnalyse', { source });
  }

  savePlan(plan: MigrationPlanView): Promise<MigrationInfo> {
    return this.api.call<MigrationInfo>('migrationSavePlan', { plan: planPayload(plan) });
  }

  check(): Promise<MigrationRunResult> {
    return this.api.call<MigrationRunResult>('migrationRun', { dryRun: true });
  }

  /**
   * Imports batch after batch until the server says it is done. Each batch
   * takes up to about 40 seconds. Busy or network errors are retried.
   */
  async importAll(onBatch: (r: MigrationRunResult, batch: number) => void, stopped: () => boolean): Promise<MigrationRunResult> {
    let batch = 0;
    let failures = 0;
    for (;;) {
      if (stopped()) throw new MigrationStopped();
      let r: MigrationRunResult;
      try {
        r = await this.api.call<MigrationRunResult>('migrationRun', {});
      } catch (err) {
        const retry = err instanceof ApiRequestError && (err.code === 0 || err.code === 429 || err.code >= 500);
        if (!retry || ++failures > 4) throw err;
        await new Promise((res) => setTimeout(res, 3000 * failures));
        continue;
      }
      failures = 0;
      batch++;
      onBatch(r, batch);
      if (r.done) return r;
    }
  }

  archive(trashUploads: boolean): Promise<ArchiveResult> {
    return this.api.call<ArchiveResult>('migrationArchive', { confirm: 'ARCHIVE', trashUploads });
  }
}

export class MigrationStopped extends Error {
  constructor() {
    super('stopped');
    this.name = 'MigrationStopped';
  }
}

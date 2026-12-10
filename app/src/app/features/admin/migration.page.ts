import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertController,
  IonBackButton,
  IonButton,
  IonButtons,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonProgressBar,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToggle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../core/api/api.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import { APPLICATION_TYPES, formType } from '../applications/form-config';
import { istText } from './admin.model';
import {
  ArchiveResult,
  MigrationInfo,
  MigrationPlanView,
  MigrationProblem,
  MigrationRunResult,
  MigrationTab,
  MigrationTotals,
  TargetOption,
  planProblems,
  rowList,
  statusOptions,
  sumTotals,
  targetOptions,
} from './migration.model';
import { MigrationService, MigrationStopped } from './migration.service';

/**
 * Admin: move the society's old Google Form responses into the app.
 * 1 analyse the old sheet, 2 check the columns, 3 dry run, 4 import, 5 archive.
 */
@Component({
  selector: 'app-migration',
  imports: [
    FormsModule,
    IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonButton, IonIcon, IonInput,
    IonSelect, IonSelectOption, IonToggle, IonCheckbox, IonSpinner, IonProgressBar,
    TranslatePipe,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/admin"></ion-back-button></ion-buttons>
        <ion-title>{{ 'mig.title' | t }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <main class="page-narrow wrap">
        @if (loading()) {
          <div class="center"><ion-spinner></ion-spinner></div>
        }
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }

        @if (archived(); as at) {
          <section class="surface card done" role="status" data-test="mig-archived">
            <h2><ion-icon name="checkmark-circle-outline" aria-hidden="true"></ion-icon>{{ 'mig.archivedTitle' | t }}</h2>
            <p>{{ 'mig.archivedBody' | t: { time: time(at) } }}</p>
          </section>
        }

        <!-- 1. Source -->
        <section class="surface card">
          <h2><span class="step">1</span>{{ 'mig.s1' | t }}</h2>
          <p>{{ 'mig.s1Intro' | t }}</p>
          @if (plan(); as p) {
            <p class="source" data-test="mig-source"><ion-icon name="document-text-outline" aria-hidden="true"></ion-icon>{{ p.sourceName }}</p>
          }
          <form (ngSubmit)="analyse()" class="row">
            <ion-input [(ngModel)]="source" name="source" data-field="mig-source" [label]="'mig.link' | t" labelPlacement="stacked"
              fill="outline" inputmode="url" placeholder="https://docs.google.com/spreadsheets/d/…" maxlength="300"></ion-input>
            <ion-button type="submit" [disabled]="busy() || !source.trim()" data-test="mig-analyse">
              {{ (plan() ? 'mig.analyseAgain' : 'mig.analyse') | t }}
            </ion-button>
          </form>
          <p class="hint">{{ 'mig.s1Hint' | t }}</p>
        </section>

        @if (plan(); as p) {
          <!-- 2. Plan -->
          <section class="surface card">
            <h2><span class="step">2</span>{{ 'mig.s2' | t }}</h2>
            <p>{{ 'mig.s2Intro' | t }}</p>
            @for (tab of p.tabs; track tab.name; let ti = $index) {
              <details class="tab" [open]="tab.type !== 'skip' && ti === openTab()" (toggle)="onToggle($event, ti)" [attr.data-tab]="tab.name">
                <summary>
                  <span class="tname">{{ tab.name }}</span>
                  <span class="tmeta">{{ typeLabel(tab.type) }} · {{ 'mig.rows' | t: { n: tab.rows } }}</span>
                  @if (tab.changed) { <span class="warnchip">{{ 'mig.changed' | t }}</span> }
                </summary>
                <div class="tabbody">
                  <ion-select interface="popover" [ngModel]="tab.type" (ngModelChange)="setType(tab, $event)" [name]="'type' + ti"
                    [label]="'mig.holds' | t" labelPlacement="stacked" fill="outline" data-field="mig-type" [disabled]="locked()">
                    <ion-select-option value="skip">{{ 'mig.type.skip' | t }}</ion-select-option>
                    @for (t of types; track t) {
                      <ion-select-option [value]="t">{{ typeLabel(t) }}</ion-select-option>
                    }
                    <ion-select-option value="column">{{ 'mig.type.column' | t }}</ion-select-option>
                  </ion-select>

                  @if (tab.type === 'column') {
                    <ion-select interface="popover" [ngModel]="tab.typeCol" (ngModelChange)="setTypeCol(tab, $event)" [name]="'typeCol' + ti"
                      [label]="'mig.typeCol' | t" labelPlacement="stacked" fill="outline" [disabled]="locked()">
                      @for (h of tab.headers; track $index) {
                        <ion-select-option [value]="$index">{{ h || ('mig.column' | t: { n: $index + 1 }) }}</ion-select-option>
                      }
                    </ion-select>
                    @if (tab.typeValues?.length) {
                      <p class="label">{{ 'mig.typeValues' | t }}</p>
                      @for (v of tab.typeValues; track v) {
                        <ion-select interface="popover" [ngModel]="tab.typeMap?.[v]" (ngModelChange)="setTypeValue(tab, v, $event)" [name]="'tv' + ti + '-' + $index"
                          [label]="v" labelPlacement="stacked" fill="outline" [disabled]="locked()">
                          <ion-select-option value="skip">{{ 'mig.type.skip' | t }}</ion-select-option>
                          @for (t of types; track t) {
                            <ion-select-option [value]="t">{{ typeLabel(t) }}</ion-select-option>
                          }
                        </ion-select>
                      }
                    }
                  }

                  @if (tab.type !== 'skip') {
                    <ion-select interface="popover" [(ngModel)]="tab.defaultStatus" [name]="'ds' + ti" [label]="'mig.defaultStatus' | t"
                      labelPlacement="stacked" fill="outline" [disabled]="locked()" data-field="mig-default-status">
                      @for (s of statuses(tab); track s) {
                        <ion-select-option [value]="s">{{ ('status.' + s) | t }}</ion-select-option>
                      }
                    </ion-select>
                    <p class="hint">{{ 'mig.defaultStatusHint' | t }}</p>
                    <p class="label">{{ 'mig.columns' | t }}</p>
                    <ol class="cols">
                      @for (h of tab.headers; track $index; let c = $index) {
                        @if (c !== tab.typeCol) {
                          <li>
                            <ion-select interface="popover" [ngModel]="tab.cols[c]" (ngModelChange)="tab.cols[c] = $event; touch()" [name]="'c' + ti + '-' + c"
                              [label]="h || ('mig.column' | t: { n: c + 1 })" labelPlacement="stacked" fill="outline"
                              [attr.data-col]="c" [disabled]="locked()" [class.keep]="tab.cols[c] === 'legacy'">
                              @for (o of options(tab); track o.value) {
                                <ion-select-option [value]="o.value">{{ o.literal ? o.label : (o.label | t) }}</ion-select-option>
                              }
                            </ion-select>
                          </li>
                        }
                      }
                    </ol>
                  }
                </div>
              </details>
            }
            <ion-toggle [(ngModel)]="p.stickersIssued" (ngModelChange)="touch()" justify="space-between" [disabled]="locked()" data-field="mig-stickers">
              {{ 'mig.stickersIssued' | t }}
            </ion-toggle>
            <p class="hint">{{ 'mig.stickersHint' | t }}</p>
            @for (e of problems(); track $index) {
              <p class="error" role="alert">{{ e.key | t: e.params }}</p>
            }
            <ion-button expand="block" (click)="save()" [disabled]="busy() || locked() || problems().length > 0" data-test="mig-save">
              {{ (p.saved && !dirty() ? 'mig.saved' : 'mig.save') | t }}
            </ion-button>
          </section>

          <!-- 3. Check -->
          <section class="surface card" [class.disabled]="!p.saved || dirty()">
            <h2><span class="step">3</span>{{ 'mig.s3' | t }}</h2>
            <p>{{ 'mig.s3Intro' | t }}</p>
            <ion-button expand="block" fill="outline" (click)="check()" [disabled]="busy() || !p.saved || dirty() || locked()" data-test="mig-check">
              {{ 'mig.check' | t }}
            </ion-button>
            @if (checkResult(); as r) {
              <p class="ok" data-test="mig-check-result">{{ 'mig.checkResult' | t: checkSummary() }}</p>
              @if (r.problems.length) {
                <h3>{{ 'mig.toFix' | t }}</h3>
                <ul class="problems">
                  @for (pr of r.problems; track pr.tab + pr.reason) {
                    <li>{{ problemText(pr) }}</li>
                  }
                </ul>
                <p class="hint">{{ 'mig.fixHint' | t }}</p>
              }
            }
          </section>

          <!-- 4. Import -->
          <section class="surface card" [class.disabled]="!checkResult() && !state().doneAt && !state().lastRunAt">
            <h2><span class="step">4</span>{{ 'mig.s4' | t }}</h2>
            <p>{{ 'mig.s4Intro' | t }}</p>
            @if (running()) {
              <div aria-live="polite">
                <p>{{ 'mig.importing' | t: { n: importedNow(), batch: batch() } }}</p>
                <ion-progress-bar type="indeterminate"></ion-progress-bar>
                <p class="hint">{{ 'mig.keepOpen' | t }}</p>
              </div>
              <ion-button expand="block" fill="outline" color="danger" (click)="stop = true" data-test="mig-stop">{{ 'mig.stop' | t }}</ion-button>
            } @else {
              <ion-button expand="block" (click)="runImport()" [disabled]="busy() || !p.saved || dirty() || locked() || (!checkResult() && !state().lastRunAt)" data-test="mig-import">
                {{ (state().doneAt ? 'mig.importAgain' : 'mig.import') | t }}
              </ion-button>
            }
            @if (reportTotals(); as t) {
              <div class="report" data-test="mig-report">
                <h3>{{ 'mig.report' | t }}</h3>
                <table>
                  <caption class="sr-only">{{ 'mig.report' | t }}</caption>
                  <thead><tr><th scope="col">{{ 'mig.tab' | t }}</th><th scope="col" class="num">{{ 'mig.imported' | t }}</th><th scope="col" class="num">{{ 'mig.skipped' | t }}</th><th scope="col" class="num">{{ 'mig.files' | t }}</th></tr></thead>
                  <tbody>
                    @for (row of reportRows(); track row.tab) {
                      <tr><td>{{ row.tab }}</td><td class="num">{{ row.t.imported }}</td><td class="num">{{ row.t.skipped }}</td><td class="num">{{ row.t.files }}@if (row.t.filesFailed) { <span class="bad"> (−{{ row.t.filesFailed }})</span> }</td></tr>
                    }
                    <tr class="total"><th scope="row">{{ 'mig.total' | t }}</th><td class="num">{{ t.imported }}</td><td class="num">{{ t.skipped }}</td><td class="num">{{ t.files }}@if (t.filesFailed) { <span class="bad"> (−{{ t.filesFailed }})</span> }</td></tr>
                  </tbody>
                </table>
                @if (info()?.report?.problems?.length) {
                  <h3>{{ 'mig.notes' | t }}</h3>
                  <ul class="problems">
                    @for (pr of info()!.report.problems; track pr.tab + pr.reason) {
                      <li>{{ problemText(pr) }}</li>
                    }
                  </ul>
                }
                @if (state().doneAt) {
                  <p class="ok">{{ 'mig.doneAt' | t: { time: time(state().doneAt!) } }}</p>
                }
              </div>
            }
          </section>

          <!-- 5. Archive -->
          @if (state().doneAt && !state().archivedAt) {
            <section class="surface card">
              <h2><span class="step">5</span>{{ 'mig.s5' | t }}</h2>
              <p>{{ 'mig.s5Intro' | t }}</p>
              <ul>
                <li>{{ 'mig.s5a' | t }}</li>
                <li>{{ 'mig.s5b' | t }}</li>
                <li>{{ 'mig.s5c' | t }}</li>
              </ul>
              <ion-checkbox [(ngModel)]="trashUploads" labelPlacement="end" justify="start" data-field="mig-trash">{{ 'mig.trash' | t }}</ion-checkbox>
              <p class="hint">{{ 'mig.trashHint' | t }}</p>
              <ion-input [(ngModel)]="confirmText" name="confirm" data-field="mig-confirm" [label]="'mig.typeArchive' | t"
                labelPlacement="stacked" fill="outline" autocapitalize="characters" maxlength="10"></ion-input>
              <ion-button expand="block" color="danger" (click)="archive()" [disabled]="busy() || confirmText.trim() !== 'ARCHIVE'" data-test="mig-archive">
                {{ 'mig.archive' | t }}
              </ion-button>
              @if (archiveResult(); as a) {
                <p class="ok" role="status">{{ 'mig.archivedResult' | t: { name: a.name, n: a.uploadsTrashed } }}</p>
              }
            </section>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { display: flex; flex-direction: column; gap: 14px; }
    .card { padding: 18px; display: flex; flex-direction: column; gap: 8px; }
    .card.disabled { opacity: 0.7; }
    .done { border-left: 4px solid var(--ion-color-success); }
    h2 { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 1.1rem; color: var(--ion-color-primary); }
    h3 { margin: 12px 0 4px; font-size: 1rem; }
    p { margin: 0; }
    .step {
      display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 50%;
      background: var(--ion-color-primary); color: #fff; font-size: 0.95rem; flex: none;
    }
    .row { display: flex; flex-direction: column; gap: 8px; }
    .source { display: flex; align-items: center; gap: 6px; font-weight: 600; }
    .hint { font-size: 0.85rem; color: var(--ion-color-medium-shade); }
    .label { font-weight: 600; margin-top: 8px; }
    .tab { border: 1px solid #e7e7e7; border-radius: 12px; }
    .tab summary { padding: 12px 14px; cursor: pointer; display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; }
    .tab summary:focus-visible { outline: 3px solid var(--ion-color-primary); outline-offset: 2px; }
    .tname { font-weight: 700; }
    .tmeta { font-size: 0.85rem; color: var(--ion-color-medium-shade); }
    .warnchip { font-size: 0.8rem; color: #6b4600; background: #fdf1d8; padding: 1px 8px; border-radius: 8px; }
    .tabbody { padding: 0 14px 14px; display: flex; flex-direction: column; gap: 8px; }
    .cols { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    ion-select.keep { --border-color: #c2c2c2; }
    .problems { margin: 0; padding-left: 20px; line-height: 1.5; }
    .ok { color: var(--ion-color-success-shade); font-weight: 600; }
    .error { color: var(--ion-color-danger); }
    .bad { color: var(--ion-color-danger); }
    table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    th, td { text-align: left; padding: 6px 4px; border-bottom: 1px solid #e7e7e7; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .total th, .total td { font-weight: 700; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .center { display: flex; justify-content: center; padding: 30px 0; }
  `,
})
export class MigrationPage implements OnInit {
  private readonly migration = inject(MigrationService);
  private readonly i18n = inject(I18nService);
  private readonly alerts = inject(AlertController);

  readonly types = APPLICATION_TYPES;
  source = '';
  trashUploads = false;
  confirmText = '';
  stop = false;

  readonly info = signal<MigrationInfo | null>(null);
  readonly plan = signal<MigrationPlanView | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly running = signal(false);
  readonly error = signal<string | null>(null);
  readonly dirty = signal(false);
  readonly version = signal(0);
  readonly openTab = signal(-1);
  readonly checkResult = signal<MigrationRunResult | null>(null);
  readonly importedNow = signal(0);
  readonly batch = signal(0);
  readonly archiveResult = signal<ArchiveResult | null>(null);

  readonly state = computed(() => this.info()?.state ?? {});
  readonly archived = computed(() => this.state().archivedAt ?? '');
  readonly locked = computed(() => !!this.state().archivedAt || this.running());
  readonly problems = computed(() => {
    this.version();
    const p = this.plan();
    return p ? planProblems(p) : [];
  });
  readonly reportRows = computed(() =>
    Object.entries(this.info()?.report.tabs ?? {}).map(([tab, t]) => ({ tab, t })),
  );
  readonly reportTotals = computed<MigrationTotals | null>(() => {
    const tabs = this.info()?.report.tabs ?? {};
    return Object.keys(tabs).length ? sumTotals(tabs) : null;
  });
  readonly checkSummary = computed((): Record<string, number> => {
    const r = this.checkResult();
    const t = r ? sumTotals(r.tabs) : null;
    return t ? { rows: t.rows ?? 0, ok: t.imported, already: t.already ?? 0, skipped: t.skipped, ignored: t.ignored, files: t.files } : {};
  });

  ngOnInit(): void {
    void this.load();
  }

  private apply(info: MigrationInfo): void {
    this.info.set(info);
    const p = info.plan ? structuredClone(info.plan) : null;
    this.plan.set(p);
    if (p) {
      this.openTab.set(p.tabs.findIndex((t) => t.type !== 'skip'));
    }
    if (info.error) this.error.set(info.error);
    this.dirty.set(false);
    this.version.update((v) => v + 1);
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.apply(await this.migration.get());
    } catch (err) {
      this.error.set(this.message(err, 'mig.loadError'));
    } finally {
      this.loading.set(false);
    }
  }

  async analyse(): Promise<void> {
    if (this.plan()?.saved && !(await this.confirm('mig.reanalyseTitle', 'mig.reanalyse'))) return;
    await this.task(async () => {
      this.apply(await this.migration.analyse(this.source.trim()));
      this.checkResult.set(null);
    });
  }

  async save(): Promise<void> {
    const p = this.plan();
    if (!p) return;
    await this.task(async () => {
      this.apply(await this.migration.savePlan(p));
      this.checkResult.set(null);
    });
  }

  async check(): Promise<void> {
    await this.task(async () => this.checkResult.set(await this.migration.check()));
  }

  async runImport(): Promise<void> {
    if (!(await this.confirm('mig.importTitle', 'mig.importConfirm'))) return;
    this.running.set(true);
    this.error.set(null);
    this.stop = false;
    this.importedNow.set(0);
    this.batch.set(0);
    try {
      await this.migration.importAll(
        (r, b) => {
          this.batch.set(b);
          this.importedNow.update((n) => n + sumTotals(r.tabs).imported);
        },
        () => this.stop,
      );
    } catch (err) {
      this.error.set(err instanceof MigrationStopped ? this.i18n.t('mig.stopped') : this.message(err, 'mig.importError'));
    } finally {
      this.running.set(false);
      try {
        this.info.set(await this.migration.get());
      } catch (err) {
        console.error(err);
      }
    }
  }

  async archive(): Promise<void> {
    if (!(await this.confirm('mig.archiveTitle', 'mig.archiveConfirm'))) return;
    await this.task(async () => {
      this.archiveResult.set(await this.migration.archive(this.trashUploads));
      this.apply(await this.migration.get());
    });
  }

  setType(tab: MigrationTab, type: string): void {
    tab.type = type;
    if (type === 'column' && tab.typeCol === undefined) tab.typeCol = -1;
    if (type !== 'skip' && !statusOptions(tab).includes(tab.defaultStatus)) tab.defaultStatus = 'Pending';
    this.touch();
  }

  setTypeCol(tab: MigrationTab, col: number): void {
    const old = tab.typeCol;
    tab.typeCol = col;
    if (old !== undefined && old >= 0 && tab.cols[old] === 'ignore') tab.cols[old] = 'legacy';
    tab.cols[col] = 'ignore';
    this.touch();
  }

  setTypeValue(tab: MigrationTab, value: string, type: string): void {
    tab.typeMap = { ...(tab.typeMap ?? {}), [value]: type };
    this.touch();
  }

  touch(): void {
    this.dirty.set(true);
    this.version.update((v) => v + 1);
  }

  onToggle(event: Event, index: number): void {
    if ((event.target as HTMLDetailsElement).open) this.openTab.set(index);
  }

  options(tab: MigrationTab): TargetOption[] {
    this.version();
    return targetOptions(tab);
  }

  statuses(tab: MigrationTab): string[] {
    return statusOptions(tab);
  }

  typeLabel(type: string): string {
    if (type === 'skip') return this.i18n.t('mig.type.skip');
    if (type === 'column') return this.i18n.t('mig.type.column');
    return formType(type)?.label ?? type;
  }

  problemText(p: MigrationProblem): string {
    const r = rowList(p);
    const rows = r.rows ? this.i18n.t(r.more ? 'mig.rowsMore' : 'mig.rowsList', { rows: r.rows, more: r.more }) : '';
    return `${p.tab}: ${this.reasonText(p.reason)}${rows ? ' (' + rows + ')' : ''}`;
  }

  private reasonText(reason: string): string {
    const key = 'mig.reason.' + reason;
    const t = this.i18n.t(key);
    return t === key ? reason : t;
  }

  time(iso: string): string {
    return istText(iso);
  }

  private async task(fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
    } catch (err) {
      this.error.set(this.message(err, 'mig.error'));
    } finally {
      this.busy.set(false);
    }
  }

  private message(err: unknown, fallback: string): string {
    if (err instanceof ApiRequestError) return err.message;
    console.error(err);
    return this.i18n.t(fallback);
  }

  private async confirm(title: string, message: string): Promise<boolean> {
    const alert = await this.alerts.create({
      header: this.i18n.t(title),
      message: this.i18n.t(message),
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        { text: this.i18n.t('common.confirm'), role: 'confirm' },
      ],
    });
    await alert.present();
    return (await alert.onDidDismiss()).role === 'confirm';
  }
}

import { Component, computed, inject, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AlertController, IonButton, IonIcon, IonSpinner, ToastController } from '@ionic/angular/standalone';

import { ApiRequestError } from '../../../core/api/api.service';
import { I18nService } from '../../../core/i18n/i18n.service';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { SessionStore } from '../../../core/session/session.store';
import { formatDate } from '../../receipt/receipt';
import { ApplicationSummary, IssueAction, ListResult, TO_ACT_FILTERS } from '../application.model';
import { ApplicationsService } from '../applications.service';
import { formType } from '../form-config';

/** One step of the tracker on a card. */
interface Step {
  label: string;
  state: 'done' | 'now' | 'next';
}

type Filter = 'all' | 'approval' | 'issue';

/**
 * "To act on": what the committee still has to do, oldest first.
 * Applications waiting for a decision get Approve / Reject; complaints get
 * Take action (or Add update), Close and Reject. Each card shows where the
 * request is (a small tracker) and how long it has waited; tapping it opens
 * the full details.
 */
@Component({
  selector: 'app-action-queue',
  standalone: true,
  imports: [IonButton, IonIcon, IonSpinner, TranslatePipe],
  template: `
    @if (items(); as list) {
      <div class="sum" role="group" [attr.aria-label]="'act.title' | t">
        <button type="button" [class.on]="filter() === 'all'" (click)="filter.set('all')" data-test="act-all">
          <b>{{ list.length }}</b> {{ 'act.all' | t }}
        </button>
        <button type="button" class="ap" [class.on]="filter() === 'approval'" (click)="filter.set('approval')" data-test="act-apps">
          <b>{{ counts().approval }}</b> {{ 'act.toDecide' | t }}
        </button>
        <button type="button" class="is" [class.on]="filter() === 'issue'" (click)="filter.set('issue')" data-test="act-issues">
          <b>{{ counts().issue }}</b> {{ 'act.openIssues' | t }}
        </button>
      </div>
      @if (!shown().length) {
        <div class="empty surface">
          <ion-icon name="checkmark-done-outline" aria-hidden="true"></ion-icon>
          <strong>{{ 'act.none' | t }}</strong>
        </div>
      }
      <div class="cards">
        @for (a of shown(); track a.appNo) {
          @let issue = isIssue(a);
          <div
            class="card surface"
            [class.issue]="issue"
            [attr.data-act]="a.appNo"
            role="link"
            tabindex="0"
            (click)="open(a, $event)"
            (keydown.enter)="open(a, $event)"
          >
            <div class="head">
              <span class="ico"><ion-icon [name]="icon(a.type)" aria-hidden="true"></ion-icon></span>
              <span class="title">
                <strong>{{ typeLabel(a.type) }}</strong>
                <small>{{ a.appNo }} · {{ 'act.on' | t: { date: date(a.createdAt) } }}</small>
              </span>
              <span class="age" [class.old]="days(a) >= 3">{{ ageText(a) }}</span>
            </div>
            <div class="who">
              <span class="flat"><ion-icon name="business-outline" aria-hidden="true"></ion-icon>{{ a.flatNo || '—' }}</span>
              <span class="name">{{ a.applicantName }}</span>
              @if (a.issueStatus === 'Not Resolved') {
                <span class="tag warn">{{ 'act.reopened' | t }}</span>
              }
              @if (!issue && a.paymentReported && a.paymentStatus === 'Pending') {
                <span class="tag paid" data-test="act-pay-reported">{{ 'act.paymentReported' | t }}</span>
              } @else if (!issue && needsPayment(a)) {
                <span class="tag">{{ 'act.paymentDue' | t }}</span>
              }
            </div>

            <ol class="track" [attr.aria-label]="'act.progress' | t">
              @for (s of steps(a); track $index) {
                <li [class]="s.state">
                  <span class="dot">
                    @if (s.state === 'done') {
                      <ion-icon name="checkmark-outline" aria-hidden="true"></ion-icon>
                    }
                  </span>
                  <span class="lbl">{{ s.label }}</span>
                </li>
              }
            </ol>

            <div class="actions">
              @if (busy() === a.appNo) {
                <ion-spinner name="crescent"></ion-spinner>
              } @else if (issue) {
                <ion-button size="small" (click)="issueAct(a, 'update')" data-test="act-take">
                  <ion-icon slot="start" name="construct-outline" aria-hidden="true"></ion-icon>
                  {{ (a.issueStatus === 'In Progress' ? 'act.addUpdate' : 'act.takeAction') | t }}
                </ion-button>
                <ion-button size="small" color="success" (click)="issueAct(a, 'resolve')" data-test="act-close">
                  <ion-icon slot="start" name="checkmark-circle-outline" aria-hidden="true"></ion-icon>{{ 'act.close' | t }}
                </ion-button>
                <ion-button size="small" fill="outline" color="danger" (click)="issueAct(a, 'reject')" data-test="act-reject">
                  {{ 'act.reject' | t }}
                </ion-button>
              } @else if (waitingForOther(a)) {
                <span class="muted">{{ 'act.waitingOther' | t }}</span>
              } @else {
                <ion-button size="small" color="success" (click)="approve(a)" data-test="act-approve">
                  <ion-icon slot="start" name="checkmark-outline" aria-hidden="true"></ion-icon>{{ 'act.approve' | t }}
                </ion-button>
                <ion-button size="small" fill="outline" color="danger" (click)="reject(a)" data-test="act-reject">
                  <ion-icon slot="start" name="close-outline" aria-hidden="true"></ion-icon>{{ 'act.reject' | t }}
                </ion-button>
              }
              <span class="open">{{ 'inbox.openDetails' | t }} <ion-icon name="chevron-forward-outline" aria-hidden="true"></ion-icon></span>
            </div>
          </div>
        }
      </div>
    } @else if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
      <ion-button size="small" (click)="load()">{{ 'common.retry' | t }}</ion-button>
    } @else {
      <div class="center"><ion-spinner name="crescent"></ion-spinner></div>
    }
  `,
  styles: `
    :host { display: block; padding: 0 16px 24px; }
    .sum { display: flex; gap: 6px; padding: 4px; margin: 4px 0 14px; border-radius: 14px; background: #eef2f7; }
    .sum button {
      flex: 1; padding: 8px 6px; border: 0; border-radius: 10px; background: transparent; font: inherit; font-size: 0.85rem;
      font-weight: 600; color: var(--ion-color-medium-shade); cursor: pointer;
      b { display: block; font-size: 1.25rem; color: var(--ion-text-color); }
      &.on { background: #fff; color: var(--ion-color-primary); box-shadow: 0 2px 8px rgba(20, 40, 80, 0.12); }
      &.ap b { color: var(--ion-color-primary); }
      &.is b { color: var(--ion-color-warning-shade); }
    }
    .empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 28px; text-align: center; color: var(--ion-color-success-shade); ion-icon { font-size: 2.4rem; } }
    .cards { display: grid; gap: 12px; @media (min-width: 900px) { grid-template-columns: 1fr 1fr; } }
    .card {
      display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; border-left: 5px solid var(--ion-color-primary);
      border-radius: 16px; cursor: pointer; transition: transform 0.15s ease, box-shadow 0.2s ease;
      &.issue { border-left-color: var(--ion-color-warning); }
      &:focus-visible { outline: 3px solid var(--ion-color-secondary); outline-offset: 2px; }
      @media (hover: hover) { &:hover { transform: translateY(-1px); box-shadow: 0 8px 22px rgba(20, 40, 80, 0.12); } }
    }
    .head { display: flex; align-items: center; gap: 10px; }
    .ico { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px; background: rgba(var(--ion-color-primary-rgb), 0.1); color: var(--ion-color-primary); font-size: 1.3rem; flex: none; }
    .issue .ico { background: rgba(var(--ion-color-warning-rgb), 0.18); color: var(--ion-color-warning-shade); }
    .title { display: flex; flex-direction: column; min-width: 0; flex: 1; strong { font-size: 1.05rem; } small { color: var(--ion-color-medium-shade); font-size: 0.8rem; } }
    .age { padding: 3px 10px; border-radius: 999px; background: #eef2f7; color: #45566b; font-size: 0.75rem; font-weight: 700; white-space: nowrap; &.old { background: #fdecec; color: var(--ion-color-danger-shade); } }
    .who { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
    .flat { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: 8px; background: var(--ion-color-primary); color: #fff; font-weight: 800; }
    .name { font-weight: 600; }
    .tag { padding: 2px 9px; border-radius: 999px; background: #eef2f7; color: #45566b; font-size: 0.75rem; font-weight: 600; &.warn { background: #fdecec; color: var(--ion-color-danger-shade); } &.paid { background: rgba(var(--ion-color-success-rgb), 0.14); color: var(--ion-color-success-shade); } }
    .track { display: flex; list-style: none; margin: 0; padding: 0; }
    .track li { position: relative; flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; font-size: 0.72rem; color: var(--ion-color-medium-shade); }
    .track li:not(:first-child)::before { content: ''; position: absolute; top: 10px; right: 50%; width: 100%; height: 3px; background: #dfe4ea; z-index: 0; }
    .track li.done:not(:first-child)::before, .track li.now:not(:first-child)::before { background: var(--ion-color-success); }
    .dot { position: relative; z-index: 1; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: #fff; border: 2px solid #cfd6df; color: #fff; font-size: 0.8rem; }
    .done .dot { background: var(--ion-color-success); border-color: var(--ion-color-success); }
    .done .lbl { color: var(--ion-color-success-shade); font-weight: 600; }
    .now .dot { border-color: var(--ion-color-warning); box-shadow: 0 0 0 4px rgba(var(--ion-color-warning-rgb), 0.25); }
    .now .lbl { color: var(--ion-color-warning-shade); font-weight: 700; }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-top: 10px; border-top: 1px solid #eef1f5; ion-button { margin: 0; --border-radius: 10px; } }
    .open { margin-left: auto; display: inline-flex; align-items: center; gap: 2px; font-size: 0.85rem; font-weight: 700; color: var(--ion-color-primary); }
    .muted { font-size: 0.85rem; color: var(--ion-color-medium-shade); }
    .center { display: flex; justify-content: center; padding: 24px; }
    .error { color: var(--ion-color-danger); }
  `,
})
export class ActionQueueComponent {
  private readonly apps = inject(ApplicationsService);
  private readonly i18n = inject(I18nService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);

  /** How many are waiting, after every load (for the tab label). */
  readonly count = output<number>();

  readonly items = signal<ApplicationSummary[] | null>(null);
  readonly error = signal<string | null>(null);
  readonly busy = signal<string | null>(null);
  readonly filter = signal<Filter>('all');

  readonly counts = computed(() => {
    const list = this.items() ?? [];
    const issue = list.filter((a) => this.isIssue(a)).length;
    return { issue, approval: list.length - issue };
  });

  readonly shown = computed(() => {
    const list = this.items() ?? [];
    const f = this.filter();
    if (f === 'all') return list;
    return list.filter((a) => this.isIssue(a) === (f === 'issue'));
  });

  async load(): Promise<void> {
    this.error.set(null);
    // The list last seen in this sign-in shows at once; the fresh one replaces it.
    const last = this.apps.peekList(TO_ACT_FILTERS);
    if (last) this.show(last);
    try {
      this.show(await this.apps.list(TO_ACT_FILTERS));
    } catch (err) {
      if (last) return;
      this.items.set(null);
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    }
  }

  private show(res: ListResult): void {
    this.items.set(res.items.filter((a) => !a.tampered));
    this.count.emit(res.total);
  }

  isIssue(a: ApplicationSummary): boolean {
    return formType(a.type)?.workflow === 'issue';
  }

  typeLabel(type: string): string {
    return formType(type)?.label ?? type;
  }

  icon(type: string): string {
    return formType(type)?.icon ?? 'document-text-outline';
  }

  date(iso: string): string {
    return formatDate(iso);
  }

  days(a: ApplicationSummary): number {
    return Math.max(0, Math.floor((Date.now() - Date.parse(a.createdAt)) / 86400000));
  }

  ageText(a: ApplicationSummary): string {
    const d = this.days(a);
    return d === 0 ? this.i18n.t('act.today') : this.i18n.t('act.days', { n: d });
  }

  /** Money must be entered before approving (an optional fee, like the sticker fee, can be skipped). */
  needsPayment(a: ApplicationSummary): boolean {
    const rule = formType(a.type)?.payment;
    if (rule === 'optional' || rule === 'notRequired') return false;
    return a.paymentStatus === 'Pending' || a.paymentStatus === 'Rejected';
  }

  /** The chairman or secretary already decided (the other one still has to, under the BOTH rule). */
  waitingForOther(a: ApplicationSummary): boolean {
    const role = this.session.role();
    if (role === 'chairman') return !!a.chairmanDecision && a.chairmanDecision !== 'Pending';
    if (role === 'secretary') return !!a.secretaryDecision && a.secretaryDecision !== 'Pending';
    return false;
  }

  steps(a: ApplicationSummary): Step[] {
    const t = (k: string) => this.i18n.t(k);
    if (this.isIssue(a)) {
      const working = a.issueStatus === 'In Progress';
      return [
        { label: t('act.step.reported'), state: 'done' },
        { label: t('act.step.working'), state: working ? 'done' : 'now' },
        { label: t('act.step.closed'), state: working ? 'now' : 'next' },
      ];
    }
    const steps: Step[] = [{ label: t('act.step.submitted'), state: 'done' }];
    const rule = formType(a.type)?.payment;
    const optional = rule === 'optional' || rule === 'notRequired';
    const payment = a.paymentStatus && a.paymentStatus !== 'Not Required' && (!optional || a.paymentStatus === 'Verified');
    if (payment) steps.push({ label: t('act.step.payment'), state: a.paymentStatus === 'Verified' ? 'done' : 'now' });
    const paid = !payment || a.paymentStatus === 'Verified';
    steps.push({ label: t('act.step.decision'), state: paid ? 'now' : 'next' });
    steps.push({ label: t('act.step.done'), state: 'next' });
    return steps;
  }

  open(a: ApplicationSummary, event: Event): void {
    if ((event.target as HTMLElement | null)?.closest('ion-button, button')) return;
    void this.router.navigate(['/applications', a.appNo]);
  }

  /** Approve: when money is still to be collected the detail page asks for it; otherwise a short confirm. */
  async approve(a: ApplicationSummary): Promise<void> {
    if (this.needsPayment(a)) {
      void this.router.navigate(['/applications', a.appNo], { queryParams: { act: 'approve' } });
      return;
    }
    const alert = await this.alerts.create({
      header: this.i18n.t('act.approveTitle', { appNo: a.appNo }),
      message:
        this.i18n.t('act.approveHelp', { type: this.typeLabel(a.type), flat: a.flatNo ?? '' }) +
        (formType(a.type)?.payment === 'optional' && a.paymentStatus === 'Pending'
          ? ' ' + this.i18n.t('act.approveNoFee', { label: formType(a.type)?.paymentLabel ?? '' })
          : ''),
      inputs: [{ name: 'note', type: 'textarea', placeholder: this.i18n.t('detail.remarksOptional'), attributes: { maxlength: 1000 } }],
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        {
          text: this.i18n.t('act.approve'),
          handler: (v: { note?: string }) => {
            const note = (v.note ?? '').trim();
            void this.run(a, () => this.apps.decide({ appNo: a.appNo, decision: 'Approved', ...(note ? { remarks: note } : {}) }), 'act.approved');
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  async reject(a: ApplicationSummary): Promise<void> {
    const note = await this.askNote(this.i18n.t('act.rejectTitle', { appNo: a.appNo }), this.i18n.t('detail.rejectReason'), this.i18n.t('act.reject'));
    if (note) await this.run(a, () => this.apps.decide({ appNo: a.appNo, decision: 'Rejected', remarks: note }), 'act.rejected');
  }

  /** Complaint steps: each asks for a short note the resident sees. */
  async issueAct(a: ApplicationSummary, action: IssueAction): Promise<void> {
    const keys: Record<string, [string, string, string]> = {
      update: ['act.takeTitle', 'act.takeNote', 'act.updated'],
      resolve: ['act.closeTitle', 'act.closeNote', 'act.closed'],
      reject: ['act.rejectTitle', 'act.rejectIssueNote', 'act.rejected'],
    };
    const [title, hint, done] = keys[action];
    const note = await this.askNote(this.i18n.t(title, { appNo: a.appNo }), this.i18n.t(hint), this.i18n.t('act.save'));
    if (note) await this.run(a, () => this.apps.issueUpdate(a.appNo, action, note), done);
  }

  /** Asks for a required note; null when cancelled. */
  private async askNote(header: string, placeholder: string, ok: string): Promise<string | null> {
    const alert = await this.alerts.create({
      header,
      message: placeholder,
      inputs: [{ name: 'note', type: 'textarea', placeholder, attributes: { maxlength: 1000 } }],
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        {
          text: ok,
          role: 'confirm',
          handler: (v: { note?: string }) => {
            if (!(v.note ?? '').trim()) {
              void this.toast(this.i18n.t('act.noteRequired'), 'warning');
              return false;
            }
            return true;
          },
        },
      ],
    });
    await alert.present();
    const res = await alert.onDidDismiss<{ values?: { note?: string } }>();
    return res.role === 'confirm' ? (res.data?.values?.note ?? '').trim() || null : null;
  }

  private async run(a: ApplicationSummary, call: () => Promise<unknown>, doneKey: string): Promise<void> {
    this.busy.set(a.appNo);
    try {
      await call();
      await this.toast(this.i18n.t(doneKey, { appNo: a.appNo }), 'success');
      await this.load();
    } catch (err) {
      await this.toast(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'), 'danger');
    } finally {
      this.busy.set(null);
    }
  }

  private async toast(message: string, color: string): Promise<void> {
    const t = await this.toasts.create({ message, color, duration: 3000, position: 'top' });
    await t.present();
  }
}

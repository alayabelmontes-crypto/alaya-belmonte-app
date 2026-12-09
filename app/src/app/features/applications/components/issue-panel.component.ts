import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonIcon,
  IonModal,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
  ToastController,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../../core/api/api.service';
import { I18nService } from '../../../core/i18n/i18n.service';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { ApplicationDetail, IssueAction, IssueStep } from '../application.model';
import { ApplicationsService } from '../applications.service';

/** The stages shown in the tracker at the top of a complaint. */
const STAGES = ['Pending', 'In Progress', 'Resolved'] as const;

/**
 * Complaint tracker: progress, every action step with its note, the
 * committee's actions (add update, resolve, reject with a reason, re-open)
 * and the resident's feedback (solved with a rating, or not solved).
 */
@Component({
  selector: 'app-issue-panel',
  imports: [
    DatePipe,
    FormsModule,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    IonButton,
    IonButtons,
    IonIcon,
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonTextarea,
    IonSpinner,
    TranslatePipe,
  ],
  templateUrl: './issue-panel.component.html',
  styleUrl: './issue-panel.component.scss',
})
export class IssuePanelComponent {
  private readonly apps = inject(ApplicationsService);
  private readonly i18n = inject(I18nService);
  private readonly toasts = inject(ToastController);

  readonly app = input.required<ApplicationDetail>();
  readonly changed = output<ApplicationDetail>();

  readonly stages = STAGES;
  readonly saving = signal(false);
  /** Committee dialog. */
  readonly action = signal<IssueAction | null>(null);
  note = '';
  readonly noteError = signal(false);
  /** Resident feedback: null until they pick yes / no. */
  readonly solved = signal<boolean | null>(null);
  readonly rating = signal(0);
  comment = '';
  readonly feedbackError = signal<string | null>(null);

  readonly status = computed(() => this.app().issueStatus || 'Pending');
  readonly open = computed(() => ['Pending', 'In Progress', 'Not Resolved'].includes(this.status()));
  readonly steps = computed(() => [...(this.app().steps ?? [])].reverse());
  /** Index of the current stage (Not Resolved counts as In Progress). */
  readonly stageIndex = computed(() => {
    const s = this.status();
    return s === 'Resolved' ? 2 : s === 'Pending' ? 0 : 1;
  });
  readonly rejected = computed(() => this.status() === 'Rejected');
  readonly rejectReason = computed(() => {
    const steps = this.app().steps ?? [];
    for (let i = steps.length - 1; i >= 0; i--) if (steps[i].action === 'reject') return steps[i].note;
    return '';
  });
  readonly lastFeedback = computed(() => {
    const f = this.app().feedbacks ?? [];
    return f.length ? f[f.length - 1] : null;
  });

  stepIcon(step: IssueStep): string {
    switch (step.action) {
      case 'resolve':
        return 'checkmark-circle-outline';
      case 'reject':
        return 'close-circle-outline';
      case 'reopen':
      case 'notResolved':
        return 'refresh-outline';
      case 'feedback':
        return 'star-outline';
      default:
        return 'construct-outline';
    }
  }

  stepTone(step: IssueStep): string {
    return step.action === 'resolve' || step.action === 'feedback'
      ? 'ok'
      : step.action === 'reject' || step.action === 'notResolved'
        ? 'bad'
        : 'info';
  }

  stars(n: number | null): number[] {
    return [1, 2, 3, 4, 5].map((i) => (n && i <= n ? 1 : 0));
  }

  openAction(action: IssueAction): void {
    this.note = '';
    this.noteError.set(false);
    this.action.set(action);
  }

  async submitAction(): Promise<void> {
    const action = this.action();
    if (!action || this.saving()) return;
    if (!this.note.trim()) {
      this.noteError.set(true);
      return;
    }
    const ok = await this.run(() => this.apps.issueUpdate(this.app().appNo, action, this.note.trim()), 'issue.saved.' + action);
    if (ok) this.action.set(null);
  }

  chooseSolved(value: boolean): void {
    this.solved.set(value);
    this.feedbackError.set(null);
  }

  async submitFeedback(): Promise<void> {
    const solved = this.solved();
    if (solved === null || this.saving()) return;
    if (solved && !this.rating()) {
      this.feedbackError.set(this.i18n.t('issue.feedback.needRating'));
      return;
    }
    if (!solved && !this.comment.trim()) {
      this.feedbackError.set(this.i18n.t('issue.feedback.needComment'));
      return;
    }
    const ok = await this.run(
      () => this.apps.issueFeedback(this.app().appNo, solved, solved ? this.rating() : null, this.comment.trim()),
      solved ? 'issue.feedback.thanks' : 'issue.feedback.reopened',
    );
    if (ok) {
      this.solved.set(null);
      this.rating.set(0);
      this.comment = '';
    }
  }

  private async run(call: () => Promise<ApplicationDetail>, doneKey: string): Promise<boolean> {
    this.saving.set(true);
    try {
      this.changed.emit(await call());
      await this.toast(this.i18n.t(doneKey), 'success');
      return true;
    } catch (err) {
      await this.toast(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'), 'danger');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  private async toast(message: string, color: string): Promise<void> {
    const t = await this.toasts.create({ message, color, duration: 3000, position: 'top' });
    await t.present();
  }
}

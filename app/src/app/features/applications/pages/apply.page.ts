import { Component, OnDestroy, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
  ToastController,
} from '@ionic/angular/standalone';

import { ApiRequestError } from '../../../core/api/api.service';
import { I18nService } from '../../../core/i18n/i18n.service';
import { TranslatePipe } from '../../../core/i18n/translate.pipe';
import { SessionStore } from '../../../core/session/session.store';
import { PreparedFile } from '../application.model';
import { AppPaymentComponent } from '../components/app-payment.component';
import { ApplicationsService } from '../applications.service';
import { FilePrepError, acceptAttribute, prepareFile } from '../file-prep';
import { FIELD_PATTERNS, FieldSpec, FileSpec, FormType, addDays, formType, todayIst } from '../form-config';
import { formatRupees } from '../../receipt/receipt';
import { choosePhotosNative, nativePhotos, takePhotoNative } from '../photo-source';
import {
  emailValidator,
  formatVehicle,
  mobileValidator,
  maskMobile,
  normaliseMobile,
  normaliseVehicle,
  vehicleValidator,
} from '../../../core/society/formats';
import { InputMaskDirective } from '../../../shared/input-mask.directive';

/** Date must be on or after today + n days (India time). */
function minDateValidator(days: number): ValidatorFn {
  return (c: AbstractControl): ValidationErrors | null =>
    c.value && c.value < addDays(todayIst(), days) ? { minDate: true } : null;
}

/** Cross-field date rules from the form config (after / notBefore). */
function dateOrderValidator(fields: FieldSpec[]): ValidatorFn {
  return (group: AbstractControl): ValidationErrors | null => {
    const v = (group as FormGroup).getRawValue() as Record<string, string>;
    for (const f of fields) {
      if (f.after && v[f.key] && v[f.after] && !(v[f.key] > v[f.after])) {
        return { dateOrder: f.key };
      }
      if (f.notBefore && v[f.key] && v[f.notBefore] && v[f.key] < v[f.notBefore]) {
        return { dateOrder: f.key };
      }
    }
    return null;
  };
}
@Component({
  selector: 'app-apply',
  imports: [
    AppPaymentComponent,
    InputMaskDirective,
    ReactiveFormsModule,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonContent,
    IonCard,
    IonCardContent,
    IonInput,
    IonTextarea,
    IonSelect,
    IonSelectOption,
    IonButton,
    IonIcon,
    IonSpinner,
    TranslatePipe,
  ],
  templateUrl: './apply.page.html',
  styleUrl: './apply.page.scss',
})
export class ApplyPage implements OnDestroy {
  private readonly apps = inject(ApplicationsService);
  private readonly i18n = inject(I18nService);
  private readonly toasts = inject(ToastController);
  private readonly router = inject(Router);
  readonly user = inject(SessionStore).user;

  /** Route parameter :type. */
  readonly type = input.required<string>();
  readonly form = computed<FormType | null>(() => formType(this.type()));
  /** What the resident pays and when (the lift deposit amount comes from the society settings). */
  /** Fee paid with the application: the lift deposit (required) or the sticker fee (optional). */
  readonly payConfig = computed(() => {
    const f = this.form();
    if (!f) return null;
    const deposit = this.user()?.society?.liftDeposit;
    if (f.payment === 'setting:liftDeposit' && deposit !== 0) {
      return { label: f.paymentLabel, amount: deposit ?? null, optional: true };
    }
    if (f.payment === 'optional') return { label: f.paymentLabel, amount: null, optional: true };
    return null;
  });
  readonly upi = computed(() => this.user()?.society?.upi ?? null);
  private readonly payment = viewChild(AppPaymentComponent);

  readonly paymentNote = computed(() => {
    const f = this.form();
    if (!f || this.payConfig()) return null;
    const deposit = this.user()?.society?.liftDeposit;
    if (f.payment === 'setting:liftDeposit') {
      if (deposit === 0) return null;
      return deposit
        ? this.i18n.t('apply.depositNote', { label: f.paymentLabel, amount: formatRupees(deposit) })
        : this.i18n.t('apply.feeNote', { label: f.paymentLabel });
    }
    if (f.payment === 'optional') return this.i18n.t('apply.feeOptional', { label: f.paymentLabel });
    return f.payment === 'required' ? this.i18n.t('apply.feeNote', { label: f.paymentLabel }) : null;
  });
  readonly group = signal<FormGroup | null>(null);
  readonly files = signal<Record<string, PreparedFile[]>>({});
  readonly fileErrors = signal<Record<string, string>>({});
  readonly preparing = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly progress = signal<{ done: number; total: number } | null>(null);
  readonly error = signal<string | null>(null);
  readonly submitted = signal(false);
  readonly native = nativePhotos();
  readonly today = todayIst();

  constructor() {
    effect(() => {
      const form = this.form();
      // Only the form type is tracked; resetting the state must not re-run this effect.
      untracked(() => this.reset(form));
    });
  }

  private reset(form: FormType | null): void {
    this.releasePreviews();
    this.files.set({});
    this.fileErrors.set({});
    this.error.set(null);
    this.submitted.set(false);
    this.group.set(form ? this.buildGroup(form) : null);
  }

  private buildGroup(form: FormType): FormGroup {
    const controls: Record<string, FormControl<string>> = {};
    for (const f of form.fields) {
      const validators: ValidatorFn[] = [];
      if (f.required) validators.push(Validators.required);
      validators.push(Validators.maxLength(f.maxLength ?? (f.type === 'textarea' ? 1000 : 200)));
      if (f.type === 'mobile') validators.push(mobileValidator);
      else if (f.type === 'vehicleNo') validators.push(vehicleValidator);
      else if (f.type === 'email') validators.push(emailValidator);
      else if (f.type === 'personName') validators.push(Validators.pattern(FIELD_PATTERNS.personName!));
      if (f.minDaysFromToday !== undefined) validators.push(minDateValidator(f.minDaysFromToday));
      controls[f.key] = new FormControl('', { nonNullable: true, validators });
    }
    return new FormGroup(controls, { validators: dateOrderValidator(form.fields) });
  }

  label(typeKey: string, f: { key: string; label: string }): string {
    const key = `form.${typeKey}.${f.key}`;
    const t = this.i18n.t(key);
    return t === key ? f.label : t;
  }

  /** Tidies a value when the person leaves the field: "gj01ab1234" -> "GJ 01 AB 1234". */
  tidy(f: FieldSpec): void {
    const c = this.group()?.get(f.key);
    if (!c?.value) return;
    if (f.type === 'vehicleNo') c.setValue(formatVehicle(c.value));
    if (f.type === 'mobile') {
      const m = normaliseMobile(c.value);
      if (/^\d{10}$/.test(m)) c.setValue(maskMobile(m));
    }
    if (f.type === 'email') c.setValue(String(c.value).trim().toLowerCase());
  }

  minDate(f: FieldSpec): string | undefined {
    return f.minDaysFromToday !== undefined ? addDays(this.today, f.minDaysFromToday) : undefined;
  }

  fieldError(f: FieldSpec): string | null {
    const g = this.group();
    const c = g?.get(f.key);
    if (!g || !c || !(c.touched || this.submitted())) return null;
    if (c.hasError('required')) return this.i18n.t('apply.error.required');
    if (c.hasError('maxlength')) return this.i18n.t('apply.error.tooLong');
    if (c.hasError('pattern')) return this.i18n.t('apply.error.pattern.' + f.type);
    if (c.hasError('minDate')) return this.i18n.t('apply.error.pastDate');
    if (g.errors?.['dateOrder'] === f.key) return this.i18n.t('apply.error.dateOrder');
    return null;
  }

  filesFor(key: string): PreparedFile[] {
    return this.files()[key] ?? [];
  }

  accept(spec: FileSpec): string {
    return acceptAttribute(spec.accept);
  }

  async onFilesChosen(spec: FileSpec, event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const chosen = Array.from(inputEl.files ?? []);
    inputEl.value = '';
    await this.addFiles(spec, chosen);
  }

  async takePhoto(spec: FileSpec): Promise<void> {
    const file = await takePhotoNative();
    if (file) await this.addFiles(spec, [file]);
  }

  async chooseFromGallery(spec: FileSpec): Promise<void> {
    const room = spec.max - this.filesFor(spec.key).length;
    if (room > 0) await this.addFiles(spec, await choosePhotosNative(room));
  }

  private setFileError(key: string, message: string | null): void {
    const next = { ...this.fileErrors() };
    if (message) next[key] = message;
    else delete next[key];
    this.fileErrors.set(next);
  }

  private async addFiles(spec: FileSpec, chosen: File[]): Promise<void> {
    if (chosen.length === 0) return;
    this.setFileError(spec.key, null);
    const room = spec.max - this.filesFor(spec.key).length;
    if (chosen.length > room) {
      this.setFileError(spec.key, this.i18n.t('apply.file.tooMany', { max: spec.max }));
      chosen = chosen.slice(0, Math.max(room, 0));
    }
    this.preparing.set(spec.key);
    try {
      for (const file of chosen) {
        try {
          const prepared = await prepareFile(file, spec.accept);
          this.files.set({ ...this.files(), [spec.key]: [...this.filesFor(spec.key), prepared] });
        } catch (err) {
          this.setFileError(spec.key, this.i18n.t(err instanceof FilePrepError ? err.key : 'apply.file.unreadable'));
        }
      }
    } finally {
      this.preparing.set(null);
    }
  }

  removeFile(spec: FileSpec, index: number): void {
    const list = [...this.filesFor(spec.key)];
    const [removed] = list.splice(index, 1);
    if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
    this.files.set({ ...this.files(), [spec.key]: list });
  }

  sizeLabel(bytes: number): string {
    return bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  async submit(): Promise<void> {
    const form = this.form();
    const g = this.group();
    if (!form || !g || this.submitting()) return;
    this.submitted.set(true);
    this.error.set(null);
    g.markAllAsTouched();
    let missingFile = false;
    for (const spec of form.files) {
      if (spec.required && this.filesFor(spec.key).length === 0) {
        this.setFileError(spec.key, this.i18n.t('apply.file.required'));
        missingFile = true;
      }
    }
    const pay = this.payment();
    const payOk = !pay || pay.check();
    if (g.invalid || missingFile || !payOk) {
      this.error.set(this.i18n.t(payOk ? 'apply.error.fix' : 'appPay.fix'));
      return;
    }
    const values = g.getRawValue() as Record<string, string>;
    const fields: Record<string, string> = {};
    for (const f of form.fields) {
      let v = (values[f.key] ?? '').trim();
      if (!v) continue;
      if (f.type === 'mobile') v = normaliseMobile(v);
      if (f.type === 'vehicleNo') v = normaliseVehicle(v);
      if (f.type === 'email') v = v.toLowerCase();
      fields[f.key] = v;
    }
    this.submitting.set(true);
    try {
      const result = await this.apps.submit(this.type(), fields, this.files(), (p) => this.progress.set(p), pay?.value() ?? null);
      this.releasePreviews();
      this.files.set({});
      const toast = await this.toasts.create({
        message: this.i18n.t('apply.sent', { appNo: result.appNo }),
        duration: 3500,
        color: 'success',
        position: 'top',
      });
      await toast.present();
      await this.router.navigate(['/applications', result.appNo], { replaceUrl: true });
    } catch (err) {
      this.error.set(err instanceof ApiRequestError ? err.message : this.i18n.t('error.generic'));
    } finally {
      this.submitting.set(false);
      this.progress.set(null);
    }
  }

  private releasePreviews(): void {
    for (const list of Object.values(this.files())) {
      for (const f of list) {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      }
    }
  }

  ngOnDestroy(): void {
    this.releasePreviews();
  }
}

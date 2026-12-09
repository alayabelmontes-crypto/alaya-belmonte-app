import { Component, computed, forwardRef, input, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonModal,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonLabel,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';

import { TranslatePipe } from '../core/i18n/translate.pipe';
import { FLOORS, SOCIETY, flatMatches } from '../core/society/society';

/**
 * Searchable flat picker: a field that opens a full-screen chooser with the
 * blocks as tabs and every floor as a row of flats (top floor first, like a
 * lift panel). Typing "1203" or "B12" filters across all blocks.
 * Works with formControlName like any input.
 */
@Component({
  selector: 'app-flat-picker',
  imports: [
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonSearchbar,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonIcon,
    TranslatePipe,
  ],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => FlatPickerComponent), multi: true }],
  template: `
    <button
      type="button"
      class="field"
      [class.invalid]="invalid()"
      [class.empty]="!value()"
      [disabled]="disabled()"
      (click)="openPicker()"
      [attr.aria-label]="label() + ': ' + (value() || ('flat.choose' | t))"
    >
      <span class="label">{{ label() }}{{ required() ? ' *' : '' }}</span>
      <span class="value">
        <ion-icon name="business-outline" aria-hidden="true"></ion-icon>
        {{ value() || ('flat.choose' | t) }}
      </span>
      <ion-icon class="chev" name="chevron-down-outline" aria-hidden="true"></ion-icon>
    </button>

    <ion-modal [isOpen]="open()" (didDismiss)="close()">
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-title>{{ 'flat.title' | t }}</ion-title>
            <ion-buttons slot="end">
              <ion-button (click)="close()">{{ 'common.close' | t }}</ion-button>
            </ion-buttons>
          </ion-toolbar>
          <ion-toolbar class="search">
            <ion-searchbar
              [value]="query()"
              (ionInput)="query.set($any($event.target).value ?? '')"
              [placeholder]="'flat.search' | t"
              inputmode="text"
              [debounce]="0"
            ></ion-searchbar>
          </ion-toolbar>
          @if (!query()) {
            <ion-toolbar class="blocks">
              <ion-segment [value]="block()" (ionChange)="block.set($any($event.detail.value))">
                @for (b of blocks; track b) {
                  <ion-segment-button [value]="b">
                    <ion-label>{{ 'flat.block' | t: { block: b } }}</ion-label>
                  </ion-segment-button>
                }
              </ion-segment>
            </ion-toolbar>
          }
        </ion-header>
        <ion-content class="ion-padding">
          @for (f of visibleFloors(); track f.block + f.floor) {
            <div class="floor">
              <span class="floor-label">
                @if (query()) { {{ f.block }} · }{{ 'flat.floor' | t: { floor: f.floor } }}
              </span>
              <div class="flats">
                @for (flat of f.flats; track flat) {
                  @if (!query() || matches(flat)) {
                    <button type="button" class="flat" [class.selected]="flat === value()" (click)="choose(flat)">
                      {{ flat }}
                    </button>
                  }
                }
              </div>
            </div>
          } @empty {
            <p class="none">{{ 'flat.none' | t }}</p>
          }
        </ion-content>
      </ng-template>
    </ion-modal>
  `,
  styles: `
    :host { display: block; width: 100%; padding: 6px 0; }
    .field {
      position: relative; width: 100%; text-align: left; font: inherit; cursor: pointer;
      display: flex; flex-direction: column; gap: 4px; min-height: 56px; padding: 8px 44px 10px 16px;
      background: #fff; border: 1px solid #b8c2cc; border-radius: 12px; color: var(--ion-text-color);
    }
    .field:focus-visible { outline: 3px solid #2f75b5; outline-offset: 2px; }
    .field.invalid { border-color: var(--ion-color-danger); }
    .field:disabled { opacity: 0.6; cursor: default; }
    .label { font-size: 0.8rem; color: var(--ion-color-medium-shade); }
    .value { display: flex; align-items: center; gap: 8px; font-size: 1.1rem; font-weight: 600; color: var(--ion-color-primary); }
    .empty .value { color: var(--ion-color-medium); font-weight: 400; }
    .chev { position: absolute; right: 16px; top: 50%; transform: translateY(-50%); color: var(--ion-color-medium); }
    .floor { display: grid; grid-template-columns: 84px 1fr; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid #edf0f4; }
    .floor-label { font-size: 0.85rem; color: var(--ion-color-medium-shade); }
    .flats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
    .flat {
      min-height: 48px; border-radius: 10px; border: 1px solid #d5dce4; background: #fff; font: inherit;
      font-weight: 600; color: var(--ion-color-primary); cursor: pointer;
    }
    .flat:hover { background: #eef4fb; }
    .flat.selected { background: var(--ion-color-primary); color: #fff; border-color: var(--ion-color-primary); }
    .flat:focus-visible { outline: 3px solid #2f75b5; outline-offset: 2px; }
    .none { text-align: center; color: var(--ion-color-medium-shade); }
    ion-toolbar.search, ion-toolbar.blocks { --background: #fff; --color: var(--ion-text-color); }
  `,
})
export class FlatPickerComponent implements ControlValueAccessor {
  readonly label = input('Flat number');
  readonly required = input(false);
  readonly invalid = input(false);

  readonly blocks = SOCIETY.blocks;
  readonly value = signal('');
  readonly disabled = signal(false);
  readonly open = signal(false);
  readonly query = signal('');
  readonly block = signal(SOCIETY.blocks[0]);

  readonly visibleFloors = computed(() => {
    const q = this.query();
    if (q) {
      return FLOORS.filter((f) => f.flats.some((flat) => flatMatches(flat, q)));
    }
    return FLOORS.filter((f) => f.block === this.block());
  });

  private onChange: (v: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  matches(flat: string): boolean {
    return flatMatches(flat, this.query());
  }

  openPicker(): void {
    const current = this.value();
    if (current) this.block.set(current.charAt(0));
    this.query.set('');
    this.open.set(true);
  }

  choose(flat: string): void {
    this.value.set(flat);
    this.onChange(flat);
    this.close();
  }

  close(): void {
    if (this.open()) {
      this.open.set(false);
      this.onTouched();
    }
  }

  writeValue(v: string | null): void {
    this.value.set(v ?? '');
  }

  registerOnChange(fn: (v: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }
}

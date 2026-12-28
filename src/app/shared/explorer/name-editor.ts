import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { nameProblem } from './explorer-logic';

/** The name of a folder, edited in place: Enter or leaving the field keeps it, Esc does not. */
@Component({
  selector: 'app-name-edit',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <input
      #field
      class="input"
      type="text"
      autocomplete="off"
      spellcheck="false"
      [attr.aria-label]="label()"
      [attr.aria-invalid]="shown() ? true : null"
      [attr.aria-describedby]="shown() ? 'ex-name-problem' : null"
      [value]="text()"
      (input)="text.set(field.value); touched.set(true)"
      (keydown)="onKey($event)"
      (blur)="leave()"
      (click)="$event.stopPropagation()"
      (dblclick)="$event.stopPropagation()"
    />
    @if (shown(); as p) {
      <span class="problem" id="ex-name-problem" role="alert">{{ p }}</span>
    }
  `,
  styles: `
    :host { position: relative; display: block; flex: 1; min-width: 0; max-width: 420px; }
    .input { width: 100%; min-height: 28px; padding: 0 var(--s-2); border-color: var(--accent); border-radius: var(--r-sm); font-size: var(--fs-small); }
    .input[aria-invalid] { border-color: var(--notice-dark); box-shadow: 0 0 0 1px var(--notice-dark); }
    .problem {
      position: absolute; top: calc(100% + 4px); left: 0; z-index: 5; width: max-content; max-width: min(320px, 70vw); padding: 4px 8px;
      border-radius: var(--r-sm); background: var(--notice-dark); color: var(--white); font-size: var(--fs-tiny); line-height: var(--lh-tiny); white-space: normal;
    }
  `,
})
export class NameEditor {
  readonly value = input.required<string>();
  readonly siblings = input<readonly string[]>([]);
  readonly label = input('Όνομα φακέλου');
  readonly done = output<string>();
  readonly cancelled = output<void>();

  protected readonly text = linkedSignal(() => this.value());
  protected readonly touched = signal(false);
  protected readonly problem = computed(() => nameProblem(this.text(), this.siblings()));
  protected readonly shown = computed(() => (this.touched() ? this.problem() : null));

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private closed = false;

  constructor() {
    afterNextRender(() => {
      this.field().nativeElement.focus();
      this.field().nativeElement.select();
    });
  }

  protected onKey(event: KeyboardEvent): void {
    event.stopPropagation(); // the list has keys of its own (Delete, letters, arrows)
    if (event.key === 'Escape') {
      event.preventDefault();
      this.finish(null);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (this.problem()) this.touched.set(true);
      else this.finish(this.text().trim());
    }
  }

  /** Leaving with a name that cannot be used gives the edit up. */
  protected leave(): void {
    this.finish(this.problem() ? null : this.text().trim());
  }

  private finish(name: string | null): void {
    if (this.closed) return;
    this.closed = true;
    if (name === null) this.cancelled.emit();
    else this.done.emit(name);
  }
}

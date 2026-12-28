import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { PersonValue, RegSignatureChainField, SignatureChainRequest } from '../../../core/documents-models';
import { Session } from '../../../core/session';
import { RegisterStore } from './register-store';
import { SignatureSteps } from './signature-steps';

/** The signatures the new draft will get, from what the registration form holds now. */
@Component({
  selector: 'app-signature-chain',
  imports: [SignatureSteps],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-signature-steps [request]="request()" />`,
  styles: `:host { display: block; }`,
})
export class SignatureChain {
  private readonly store = inject(RegisterStore);
  private readonly session = inject(Session);

  readonly field = input.required<RegSignatureChainField>();

  private readonly people = (key: string | null | undefined): PersonValue[] =>
    key ? ((this.store.values()[key] ?? []) as PersonValue[]) : [];

  protected readonly request = computed<SignatureChainRequest | null>(() => {
    const from = this.field().From;
    const groupId = this.session.groupId();
    if (!groupId) return null;
    return {
      GroupId: groupId,
      Finals: this.people(from.Finals),
      Extra: this.people(from.Extra),
      CoAuthors: this.people(from.CoAuthors),
      Ratifiers: this.people(from.Ratifiers),
    };
  });
}

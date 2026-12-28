import { ActionField, ActionValue } from '../../../core/documents-models';

const isEmpty = (v: ActionValue | undefined): boolean =>
  v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length);

/** Today as YYYY-MM-DD, in the user's time zone. */
const todayIso = (now = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** Fields that only show something: neither checked nor sent. */
export const isDisplay = (f: ActionField): boolean => ['info', 'warning', 'preview', 'chain'].includes(f.Kind);

/** Whether a field applies now (ShowIf); hidden fields are neither checked nor sent. */
export const isShown = (f: ActionField, values: Record<string, ActionValue | undefined>): boolean =>
  (f.ShowIf ?? []).every((c) => values[c.Key] === c.Value);

/**
 * What the Razor views check in the browser before posting an action: required fields (always, or
 * while another field has a value), dates not after (or before) today, the type of a file. One message per field.
 */
export function fieldErrors(fields: ActionField[], values: Record<string, ActionValue>, today = todayIso()): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of fields) {
    if (isDisplay(f) || f.Kind === 'checkbox' || !isShown(f, values)) continue;
    const v = values[f.Key];
    const required = f.Required || (f.RequiredIf && values[f.RequiredIf.Key] === f.RequiredIf.Value);
    if (required && isEmpty(v)) {
      errors[f.Key] = f.RequiredMessage || `Συμπληρώστε το πεδίο «${f.Label}».`;
    } else if (f.Kind === 'date' && f.NotFuture && typeof v === 'string' && v > today) {
      errors[f.Key] = 'Η ημερομηνία δεν μπορεί να είναι μελλοντική.';
    } else if (f.Kind === 'date' && f.NotPast && typeof v === 'string' && v && v < today) {
      errors[f.Key] = 'Η ημερομηνία δεν μπορεί να είναι παρελθοντική.';
    } else if (f.Kind === 'files' && f.AcceptIf && values[f.AcceptIf.Key] === f.AcceptIf.Value) {
      const allowed = f.AcceptIf.Accept.toLowerCase().split(',').map((x) => x.trim());
      const names = (Array.isArray(v) ? v : []).map((x) => (typeof x === 'object' && 'Name' in x ? x.Name.toLowerCase() : ''));
      if (names.some((n) => !allowed.some((ext) => n.endsWith(ext)))) errors[f.Key] = f.AcceptIf.Message;
    }
  }
  return errors;
}

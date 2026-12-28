import { IconName } from '../../../ui/icon';

/** Types registered here: all four of test-new (8α Εισερχόμενο, 8β Σχέδιο, 8γ Εξερχόμενο, Υποστηρικτικά). */
export const IN_APP_TYPES = new Set([1, 6, 7, 5]);

/** Icon and one line for each document type of «Νέο έγγραφο», by its title. */
const TYPE_INFO: { prefix: string; icon: IconName; text: string }[] = [
  { prefix: 'σχέδι', icon: 'draft', text: 'Κείμενο που θα υπογραφεί και θα πάρει αριθμό πρωτοκόλλου αργότερα.' },
  { prefix: 'εισερχ', icon: 'incoming', text: 'Έγγραφο που έλαβε η υπηρεσία από αποστολέα.' },
  { prefix: 'εξερχ', icon: 'outgoing', text: 'Έγγραφο που στέλνει η υπηρεσία, με αριθμό πρωτοκόλλου.' },
  { prefix: 'εσωτερ', icon: 'internal', text: 'Σημείωμα μέσα στην υπηρεσία.' },
  { prefix: 'υποστηρ', icon: 'file', text: 'Συνοδευτικό υλικό, χωρίς πρωτοκόλληση.' },
];

export function typeInfo(title: string): { icon: IconName; text: string | null } {
  const t = title.toLocaleLowerCase('el');
  const hit = TYPE_INFO.find((x) => t.startsWith(x.prefix));
  return hit ? { icon: hit.icon, text: hit.text } : { icon: 'file', text: null };
}

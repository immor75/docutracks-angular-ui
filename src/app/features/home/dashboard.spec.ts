import { describe, expect, it } from 'vitest';
import { greeting } from './dashboard';

describe('greeting', () => {
  it('says good morning until noon', () => {
    expect(greeting(8)).toBe('Καλημέρα');
    expect(greeting(11)).toBe('Καλημέρα');
  });
  it('says good evening from noon and through the night', () => {
    expect(greeting(12)).toBe('Καλησπέρα');
    expect(greeting(23)).toBe('Καλησπέρα');
    expect(greeting(2)).toBe('Καλησπέρα');
  });
});

describe('myWorkFolders', () => {
  it('finds the work folders by label, in order, and skips those the user lacks', async () => {
    const { myWorkFolders } = await import('./dashboard');
    const tree = [
      { Label: 'Κύρια', Key: '0.0.GroupOwned' },
      { Label: 'Εισερχόμενα', Children: [{ Label: 'Εκκρεμή', Key: '1.11.GroupOwned' }] },
      { Label: 'Σχέδια', Children: [{ Label: 'Προς υπογραφή από εμένα', Key: '3.23.Global' }] },
    ];
    expect(myWorkFolders(tree).map((t) => t.key)).toEqual(['1.11.GroupOwned', '3.23.Global']);
  });
});

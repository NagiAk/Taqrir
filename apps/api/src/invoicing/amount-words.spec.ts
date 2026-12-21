import { describe, expect, it } from 'vitest';
import { amountInWords, numberToFrench } from './amount-words.js';

describe('numberToFrench', () => {
  it.each([
    [0, 'zéro'],
    [1, 'un'],
    [17, 'dix-sept'],
    [21, 'vingt et un'],
    [71, 'soixante et onze'],
    [77, 'soixante-dix-sept'],
    [80, 'quatre-vingts'],
    [81, 'quatre-vingt-un'],
    [91, 'quatre-vingt-onze'],
    [100, 'cent'],
    [200, 'deux cents'],
    [201, 'deux cent un'],
    [1000, 'mille'],
    [1250, 'mille deux cent cinquante'],
    [80_000, 'quatre-vingt mille'],
    [200_000, 'deux cent mille'],
    [2_000_000, 'deux millions'],
  ])('%i → %s', (n, words) => expect(numberToFrench(n)).toBe(words));
});

describe('amountInWords', () => {
  it('writes dirhams and centimes', () => {
    expect(amountInWords(125_050)).toBe(
      'Mille deux cent cinquante dirhams et cinquante centimes',
    );
    expect(amountInWords(100)).toBe('Un dirham');
    expect(amountInWords(30_000)).toBe('Trois cents dirhams');
  });
});

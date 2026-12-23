import { toCsv } from './csv.js';

describe('toCsv', () => {
  it('quotes separators and defuses formulas, but not amounts or phone numbers', () => {
    const line = (v: string) => toCsv([[v]]).slice(1, -2);
    expect(line('Alami; "Rim"')).toBe('"Alami; ""Rim"""');
    expect(line('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(line('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(line('-12,50')).toBe('-12,50');
    expect(line('+212 6 12 34 56 78')).toBe('+212 6 12 34 56 78');
  });
});

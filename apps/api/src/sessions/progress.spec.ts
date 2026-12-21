import type { TemplateDefinition } from '../db/schema.js';
import { buildProgress, changeBetween, comparisonLines } from './progress.js';

const definition = (
  label: string,
  higherIsBetter = true,
): TemplateDefinition => ({
  sections: [
    {
      key: 's',
      title: { fr: 'Lecture' },
      fields: [
        {
          key: 'x',
          type: 'number',
          label: { fr: label },
          norms: {
            higherIsBetter,
            bands: [{ fromMonths: 0, toMonths: 200, mean: 10, sd: 2 }],
          },
        },
        { key: 'notes', type: 'long_text', label: { fr: 'Notes' } },
      ],
    },
  ],
  report: { sections: ['s'] },
});
const session = (
  id: string,
  date: string,
  value: number | undefined,
  label = 'Temps de lecture',
  higher = false,
) => ({
  id,
  date: new Date(date),
  ageMonths: 96,
  definition: definition(label, higher),
  answers: value === undefined ? { notes: 'x' } : { x: value, notes: 'x' },
});

describe('score progress', () => {
  it('matches measures by label across templates and orders points by date', () => {
    const measures = buildProgress([
      session('b', '2026-06-01', 11, 'TEMPS de lecture'),
      session('a', '2025-06-01', 16),
    ]);
    expect(measures).toHaveLength(1);
    expect(measures[0].label).toBe('TEMPS de lecture'); // latest wording
    expect(measures[0].points.map((p) => [p.sessionId, p.z, p.level])).toEqual([
      ['a', 3, 'deficit'], // a time: high is weak
      ['b', 0.5, 'normal'],
    ]);
    expect(
      changeBetween(measures[0], measures[0].points[0], measures[0].points[1]),
    ).toBe('better');
    expect(comparisonLines(measures, 'b')).toEqual([
      'TEMPS de lecture : 16 (+3,00 ET, zone déficitaire) le 1 juin 2025 → 11 (+0,50 ET, dans la norme) ; en progrès.',
    ]);
    expect(comparisonLines(measures, 'a')).toEqual([]);
  });

  it('leaves out measures never answered and reads raw scores without norms', () => {
    expect(buildProgress([session('a', '2025-01-01', undefined)])).toEqual([]);
    const m = {
      key: 'k',
      label: 'K',
      section: '',
      higherIsBetter: null,
      points: [],
    };
    const p = (value: number) => ({
      sessionId: 'x',
      date: '',
      ageMonths: null,
      value,
      max: null,
      z: null,
      percentile: null,
      level: null,
    });
    expect(changeBetween(m, p(1), p(2))).toBeNull(); // direction unknown
    expect(changeBetween({ ...m, higherIsBetter: true }, p(1), p(2))).toBe(
      'better',
    );
  });
});

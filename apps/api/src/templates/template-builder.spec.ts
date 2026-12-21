import { reidentifyStream } from '../reports/reports.service.js';
import { toDefinition, type BuilderOutput } from './template-builder.js';

const field = (
  over: Partial<BuilderOutput['sections'][number]['fields'][number]>,
) => ({
  label: 'Q',
  type: 'short_text' as const,
  help: '',
  required: false,
  options: [],
  option_sentences: [],
  sentence: '',
  sentence_no: '',
  max: 0,
  ...over,
});

describe('template builder output', () => {
  it('makes keys, keeps wording and fixes fields that would be invalid', () => {
    const { definition, title } = toDefinition({
      title: 'Bilan',
      description: 'd',
      sections: [
        {
          title: 'Évaluation',
          in_report: true,
          fields: [
            field({
              label: 'Lexique — interprétation',
              type: 'single_choice',
              options: ['Normal', 'Fragile', 'Normal'],
              option_sentences: ['{prénom} va bien.', ''],
            }),
            field({
              label: 'Lexique — interprétation',
              type: 'single_choice',
              options: ['Seul'],
            }), // one option → text
            field({ label: 'Score', type: 'score', max: 0 }), // no max → number
            field({
              label: 'Audition',
              type: 'boolean',
              sentence: 'Oui.',
              sentence_no: 'Non.',
            }),
          ],
        },
        {
          title: 'Administratif',
          in_report: false,
          fields: [
            field({ label: 'Date', type: 'date', sentence_no: 'ignored' }),
          ],
        },
      ],
    });
    expect(title).toBe('Bilan');
    const [a, b, c, d] = definition.sections[0].fields;
    expect(a.key).toBe('lexique_interpretation');
    expect(a.options).toEqual([
      {
        key: 'normal',
        label: { fr: 'Normal' },
        sentence: { fr: '{prénom} va bien.' },
      },
      { key: 'fragile', label: { fr: 'Fragile' } },
    ]);
    expect(b).toMatchObject({
      key: 'lexique_interpretation_2',
      type: 'short_text',
    });
    expect(b.options).toBeUndefined();
    expect(c.type).toBe('number');
    expect(d).toMatchObject({
      sentence: { fr: 'Oui.' },
      sentenceNo: { fr: 'Non.' },
    });
    expect(definition.sections[1].fields[0].sentenceNo).toBeUndefined();
    expect(definition.report.sections).toEqual(['evaluation']);
  });
});

describe('streamed re-identification', () => {
  it('waits for a placeholder split across pieces', () => {
    const out: string[] = [];
    const s = reidentifyStream(
      { firstName: 'Lina', lastName: 'Alaoui', relatives: [] },
      (t) => out.push(t),
    );
    s.push('Bonjour [PRÉ');
    s.push('NOM], voici [');
    s.push('NOM] et [x');
    s.end();
    expect(out.join('')).toBe('Bonjour Lina, voici Alaoui et [x');
    expect(out[0]).toBe('Bonjour ');
  });
});

describe('template builder without AI', () => {
  it('makes one section per item of the description, skipping its title', async () => {
    const { offlineTemplate } = await import('./template-builder.js');
    const out = offlineTemplate({
      profession: 'speech_therapy',
      description:
        'Bilan dyslexie : anamnèse, lecture, orthographe, conclusion',
    });
    expect(out.sections.map((s) => s.title)).toEqual([
      'Anamnèse',
      'Lecture',
      'Orthographe',
      'Conclusion',
    ]);
  });
});

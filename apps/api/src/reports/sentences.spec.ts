import type { TemplateDefinition, TemplateField } from '../db/schema.js';
import { ageInMonths, applyNorms, describeNorm } from '../templates/norms.js';
import { PLACEHOLDER } from './anonymize.js';
import { formatAnswer, offlineStepText } from './report-prompt.js';
import { answerSentence, fillSentence } from './sentences.js';

const P = PLACEHOLDER.firstName;
const girl = { sex: 'female' as const, ageMonths: 63, lang: 'fr' as const };

describe('report sentences', () => {
  it('fills placeholders and agrees with the patient’s sex', () => {
    const tpl = '{prénom} a été {évalué|évaluée} avec {réponse}';
    expect(fillSentence(tpl, girl, { answer: 'EVALO 2-6' })).toBe(
      `${P} a été évaluée avec EVALO 2-6.`,
    );
    expect(
      fillSentence(tpl, { ...girl, sex: 'male' }, { answer: 'EVALO 2-6' }),
    ).toBe(`${P} a été évalué avec EVALO 2-6.`);
    expect(fillSentence(tpl, { ...girl, sex: null }, { answer: 'X' })).toBe(
      `${P} a été évalué/évaluée avec X.`,
    );
    expect(fillSentence('{reponse} à {age}', girl, { answer: 'vu' })).toBe(
      'Vu à 5 ans.',
    );
    expect(fillSentence('{inconnu} reste', girl, { answer: '' })).toBe(
      '{inconnu} reste.',
    );
  });

  it('uses the wording of the chosen option, of yes or no, or of the question', () => {
    const level: TemplateField = {
      key: 'level',
      type: 'single_choice',
      label: { fr: 'Niveau' },
      options: [
        {
          key: 'ok',
          label: { fr: 'Bon' },
          sentence: { fr: '{prénom} réussit bien.', ar: 'ينجح {prénom} جيدا.' },
        },
        { key: 'low', label: { fr: 'Faible' } },
      ],
      sentence: { fr: 'Niveau jugé {réponse}' },
    };
    expect(answerSentence(level, 'ok', 'bon', girl)).toBe(`${P} réussit bien.`);
    expect(answerSentence(level, 'ok', 'bon', { ...girl, lang: 'ar' })).toBe(
      `ينجح ${P} جيدا.`,
    );
    expect(answerSentence(level, 'low', 'faible', girl)).toBe(
      'Niveau jugé faible.',
    );

    const hearing: TemplateField = {
      key: 'h',
      type: 'boolean',
      label: { fr: 'Audition' },
      sentence: { fr: 'Audition vérifiée' },
      sentenceNo: { fr: 'Audition à vérifier' },
    };
    expect(answerSentence(hearing, true, 'oui', girl)).toBe(
      'Audition vérifiée.',
    );
    expect(answerSentence(hearing, false, 'non', girl)).toBe(
      'Audition à vérifier.',
    );
    expect(
      answerSentence(
        { ...hearing, sentence: undefined, sentenceNo: undefined },
        true,
        'oui',
        girl,
      ),
    ).toBeNull();
  });
});

describe('test norms', () => {
  const field: TemplateField = {
    key: 'score',
    type: 'score',
    label: { fr: 'Lexique — score' },
    max: 30,
    norms: {
      higherIsBetter: true,
      bands: [{ fromMonths: 60, toMonths: 71, mean: 24, sd: 4 }],
    },
    sentence: { fr: '{prénom} obtient {réponse}, soit {ET} ({zone})' },
  };

  it('computes the age in months on the session day', () => {
    expect(ageInMonths('2020-03-15', new Date('2025-06-14'))).toBe(62);
    expect(ageInMonths('2020-03-15', new Date('2025-06-15'))).toBe(63);
    expect(ageInMonths(null, new Date())).toBeNull();
  });

  it('places a score in its age band', () => {
    const r = applyNorms(field.norms, 18, 63)!;
    expect(r.z).toBeCloseTo(-1.5);
    expect(Math.round(r.percentile)).toBe(7);
    expect(r.level).toBe('fragile');
    expect(describeNorm(r)).toBe('−1,50 ET ; percentile 7 ; zone de fragilité');
    expect(applyNorms(field.norms, 15, 63)!.level).toBe('deficit');
    expect(applyNorms(field.norms, 22, 63)!.level).toBe('normal');
    expect(applyNorms(field.norms, 18, 80)).toBeNull(); // no band for this age
    expect(applyNorms(field.norms, 18, null)).toBeNull();
  });

  it('reads errors and times the other way round', () => {
    const errors = { ...field.norms!, higherIsBetter: false };
    expect(applyNorms(errors, 30, 63)!.level).toBe('fragile'); // 1.5 SD more errors than the mean
    expect(applyNorms(errors, 34, 63)!.level).toBe('deficit');
    expect(applyNorms(errors, 18, 63)!.level).toBe('normal');
  });

  it('writes the norms into the answer and the sentence', () => {
    expect(formatAnswer(field, 18, 63)).toBe(
      '18 / 30 (−1,50 ET ; percentile 7 ; zone de fragilité)',
    );
    expect(formatAnswer(field, 18, null)).toBe('18 / 30');
    expect(answerSentence(field, 18, '18 / 30', girl)).toBe(
      `${P} obtient 18 / 30, soit −1,50 ET (zone de fragilité).`,
    );
    const plain = { ...field, sentence: { fr: 'Score : {réponse}' } };
    expect(answerSentence(plain, 18, '18 / 30', girl)).toBe(
      'Score : 18 / 30 (−1,50 ET ; percentile 7 ; zone de fragilité).',
    );
  });

  it('builds the questionnaire text from the practitioner’s wording first', () => {
    const definition: TemplateDefinition = {
      sections: [
        {
          key: 'lex',
          title: { fr: 'Lexique' },
          fields: [
            {
              key: 'test',
              type: 'short_text',
              label: { fr: 'Lexique — épreuve utilisée' },
            },
            field,
            { key: 'obs', type: 'long_text', label: { fr: 'Remarques' } },
          ],
        },
      ],
      report: { sections: ['lex'] },
    };
    const text = offlineStepText(
      {
        definition,
        answers: { test: 'EVALO 2-6', score: 18, obs: 'Très coopérante' },
        identity: { firstName: 'Lina', lastName: 'Alaoui', relatives: [] },
        sex: 'female',
        ageMonths: 63,
        reportLanguage: 'fr',
      },
      'lex',
    );
    expect(text).toEqual([
      `Lexique : évaluée avec EVALO 2-6. ${P} obtient 18 / 30, soit −1,50 ET (zone de fragilité).`,
      'Remarques : Très coopérante.',
    ]);
  });
});

import { anonymizeText, reidentify, type Identity } from './anonymize.js';
import { buildReportPrompt } from './report-prompt.js';
import { BUILTIN_TEMPLATES } from '../templates/builtin.js';

const identity: Identity = {
  firstName: 'Yassine',
  lastName: 'El Amrani',
  relatives: ['Nadia Benjelloun'],
};

describe('anonymizeText', () => {
  it('replaces names as whole words, ignoring case and accents', () => {
    expect(
      anonymizeText(
        'YASSINE parle avec sa mère, Mme Benjellôun. Famille El Amrani.',
        identity,
      ),
    ).toBe('[PRÉNOM] parle avec sa mère, Mme [PROCHE]. Famille [NOM].');
    expect(anonymizeText('Nadia Benjelloun accompagne Yassine', identity)).toBe(
      '[PROCHE] accompagne [PRÉNOM]',
    );
  });

  it('leaves words that only contain a name untouched', () => {
    expect(anonymizeText('Yassines, amranite, nadiaX', identity)).toBe(
      'Yassines, amranite, nadiaX',
    );
  });

  it('removes phone numbers and e-mails but keeps dates and scores', () => {
    const text =
      'Appeler le 06 12 34 56 78 ou +212 661-234567, nadia.b@gmail.com. Né le 03/09/2019, score 12/20.';
    expect(anonymizeText(text, identity)).toBe(
      'Appeler le [TÉLÉPHONE] ou [TÉLÉPHONE], [EMAIL]. Né le 03/09/2019, score 12/20.',
    );
  });

  it('puts the first name back', () => {
    expect(
      reidentify('[PRÉNOM] coopère. [PROCHE] est présente.', identity),
    ).toBe('Yassine coopère. le parent est présente.');
  });
});

describe('buildReportPrompt', () => {
  it('sends no names, phone numbers or birth date to the provider', () => {
    const template = BUILTIN_TEMPLATES.find(
      (t) => t.profession === 'speech_therapy',
    )!;
    const { system, user, sections } = buildReportPrompt({
      definition: template.definition,
      answers: {
        reason:
          'Yassine El Amrani est adressé par l’école. Sa mère Nadia Benjelloun (0612345678) est inquiète.',
        referred_by: 'school',
        home_languages: ['ary', 'fr'],
      },
      identity,
      profession: 'speech_therapy',
      kind: 'initial_assessment',
      age: 7,
      sex: 'male',
      spokenLanguages: ['ary', 'fr'],
      reportLanguage: 'fr',
    });
    const prompt = system + user;
    for (const secret of [
      'Yassine',
      'Amrani',
      'Nadia',
      'Benjelloun',
      '0612345678',
    ])
      expect(prompt).not.toContain(secret);
    expect(user).toContain('[PRÉNOM] [NOM] est adressé');
    expect(user).toContain('Sa mère [PROCHE] ([TÉLÉPHONE])');
    expect(user).toContain('7 years old');
    expect(sections.map((s) => s.key)).toEqual(
      template.definition.report.sections,
    );
  });

  it('adds the session transcript, anonymized, after the notes', () => {
    const template = BUILTIN_TEMPLATES.find(
      (t) => t.profession === 'speech_therapy',
    )!;
    const base = {
      definition: template.definition,
      answers: { referred_by: 'school' },
      identity,
      profession: 'speech_therapy' as const,
      kind: 'initial_assessment' as const,
      age: 7,
      sex: 'male' as const,
      spokenLanguages: ['ary' as const, 'fr' as const],
      reportLanguage: 'fr' as const,
    };
    expect(buildReportPrompt(base).user).not.toContain('Session transcript');

    const { user } = buildReportPrompt({
      ...base,
      transcript: 'Yassine: bghit nl3eb. Mama Nadia kat3iyet 0612345678.',
    });
    expect(user).toContain('Session transcript (automatic speech-to-text)');
    expect(user).toContain('[PRÉNOM]: bghit nl3eb');
    for (const secret of ['Yassine', 'Nadia', '0612345678'])
      expect(user).not.toContain(secret);

    const long = buildReportPrompt({
      ...base,
      transcript: 'a'.repeat(70_000),
    }).user;
    expect(long).toContain('[… transcription tronquée]');
    expect(long.length).toBeLessThan(65_000);
  });
});

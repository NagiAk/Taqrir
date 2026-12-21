/**
 * The fictional clinic a visitor gets when they open the demo. Every name, date and number here is
 * made up; dates are counted from the moment the demo is opened, so the agenda is never empty.
 */

export const DEMO_EMAIL_DOMAIN = 'demo.taqrir.invalid';

export const DEMO_CLINIC = {
  name: 'Cabinet de démonstration',
  kind: 'solo_practice' as const,
  city: 'Rabat',
  address: '12, avenue Imaginaire, Agdal',
  phone: '0537 00 00 00',
};

export const DEMO_PRACTITIONER = {
  firstName: 'Sara',
  lastName: 'Idrissi',
  professionalTitle: 'Orthophoniste',
};

const DAY = 86_400_000;

export function at(now: Date, days: number, hour: number, minute = 0): Date {
  const d = new Date(now.getTime() + days * DAY);
  d.setUTCHours(hour - 1, minute, 0, 0);
  return d;
}

export function bornAgo(now: Date, years: number, months = 0): string {
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() - years, d.getUTCMonth() - months, 12);
  return d.toISOString().slice(0, 10);
}

export const ADAM_ANSWERS = {
  reason:
    'Les parents s’inquiètent car Adam est peu compris en dehors de la famille. L’enseignante signale qu’il participe peu en classe.',
  referred_by: 'pediatrician',
  home_languages: ['ary', 'fr'],
  dominant_language: 'ary',
  schooling: 'preschool',
  school_language: 'Français et arabe',
  language_milestones:
    'Babillage vers 8 mois, premiers mots vers 18 mois, premières associations de deux mots vers 3 ans.',
  medical_history:
    'Grossesse et naissance sans particularité. Otites à répétition entre 2 et 3 ans, aérateurs posés à 3 ans.',
  hearing_checked: true,
  previous_care: 'Aucune.',
  behaviour:
    'Enfant souriant, d’abord réservé, qui se détend après quelques minutes de jeu.',
  attention: 'fluctuating',
  communication:
    'Bon contact visuel, appétence à communiquer, utilise beaucoup le geste pour se faire comprendre.',
  oral_motor: 'Praxies linguales imprécises, souffle correct.',
  phonology_test: 'une épreuve de dénomination d’images',
  phonology_result: '−2 écarts-types',
  phonology_level: 'deficit',
  phonology_notes:
    'Substitutions /s/ → /t/ et /ch/ → /s/, réduction des groupes consonantiques.',
  receptive_lexicon_test: 'une épreuve de désignation d’images',
  receptive_lexicon_result: 'percentile 40',
  receptive_lexicon_level: 'normal',
  expressive_lexicon_test: 'une épreuve de dénomination',
  expressive_lexicon_result: '−1,2 écart-type',
  expressive_lexicon_level: 'fragile',
  syntax_level: 'fragile',
  syntax_notes: 'Énoncés de deux à trois mots, peu de mots outils.',
  narrative_level: 'not_assessed',
  bilingual_notes:
    'Évaluation menée en français avec reprises en darija : les difficultés phonologiques sont présentes dans les deux langues.',
  summary:
    'Adam présente un trouble des sons de la parole, avec un lexique et une syntaxe encore fragiles, dans un contexte d’otites à répétition.',
  diagnosis:
    'Trouble phonologique, à confirmer par l’évolution en rééducation.',
  therapy_indicated: true,
  frequency: '2_week',
  goals:
    'Production des sons /s/ et /ch/, enrichissement du lexique, allongement des énoncés.',
  referrals: ['ent'],
  advice:
    'Reformuler sans faire répéter, lire des imagiers en darija et en français, valoriser chaque tentative.',
};

export const ADAM_REPORT: Record<string, string> = {
  anamnesis:
    'Adam, 6 ans, nous est adressé par son pédiatre. Ses parents s’inquiètent car il est peu compris en dehors de la famille, et son enseignante signale qu’il participe peu en classe. Adam grandit entre la darija, langue dominante, et le français. Les premiers mots sont apparus vers 18 mois. On note des otites à répétition entre 2 et 3 ans ; un bilan auditif a été réalisé.',
  observation:
    'Adam s’est d’abord montré réservé puis s’est détendu au fil du jeu. Son attention a été fluctuante. Le contact visuel est bon et l’appétence à communiquer réelle ; il s’appuie beaucoup sur le geste. Les praxies linguales sont imprécises.',
  assessment:
    'Articulation et phonologie : les performances sont déficitaires (−2 écarts-types), avec des substitutions /s/ → /t/ et /ch/ → /s/ et une réduction des groupes consonantiques. Le lexique en réception se situe dans la norme ; le lexique en expression et la morphosyntaxe sont fragiles, avec des énoncés de deux à trois mots. Les difficultés phonologiques sont présentes en français comme en darija.',
  conclusion:
    'Adam présente un trouble des sons de la parole, avec un lexique et une syntaxe encore fragiles, dans un contexte d’otites à répétition. L’hypothèse d’un trouble phonologique sera à confirmer par l’évolution en rééducation.',
  plan: 'Une prise en charge orthophonique est indiquée, à raison de deux séances par semaine. Axes : production des sons /s/ et /ch/, enrichissement du lexique, allongement des énoncés. Un contrôle ORL est conseillé. Nous recommandons aux parents de reformuler sans faire répéter et de lire des imagiers dans les deux langues.',
};

export const LINA_ANSWERS = {
  reason: 'Lina parle peu à la crèche et ne fait pas encore de phrases.',
  referred_by: 'parents',
  home_languages: ['ary', 'ar'],
  dominant_language: 'ary',
  schooling: 'nursery',
};

export const ADAM_GOALS = [
  {
    title: 'Produire le son /s/ en début de mot',
    target: '80 % de réussite en dénomination',
    scale: 'percent' as const,
  },
  {
    title: 'Utiliser des phrases de trois mots',
    target: 'Spontanément, en jeu',
    scale: 'level' as const,
  },
];
export const ADAM_SCORES: ([number, number] | null)[] = [
  [20, 1],
  [30, 1],
  null,
  [45, 2],
  [55, 2],
  [65, 3],
];
export const ADAM_NOTES = [
  'Discrimination auditive /s/ – /t/ en jeu de loto.',
  'Production isolée du /s/ obtenue avec appui visuel.',
  null,
  '/s/ produit en syllabes, quelques réussites en mots.',
  'Bonne participation ; phrases de trois mots avec modèle.',
  'Premiers /s/ spontanés ; la maman reprend les jeux à la maison.',
];

export const ADAM_EXERCISES = [
  {
    goal: 0,
    title: 'Le serpent qui siffle',
    instructions:
      'Cinq minutes par jour, en jouant : faire siffler le serpent « sss », puis dire « sac, sel, soupe, sirop » devant le miroir. Féliciter chaque essai, ne pas corriger.',
    timesPerWeek: 5,
    daysAgo: [0, 1, 3, 4],
    note: { 1: 'Il a demandé à le refaire avec sa sœur.' } as Record<
      number,
      string
    >,
  },
  {
    goal: 1,
    title: 'Raconter le goûter',
    instructions:
      'Pendant le goûter, poser une question ouverte (« Qu’est-ce que tu manges ? ») et attendre. Reformuler sa réponse en une phrase de trois mots : « Adam mange pomme » → « Adam mange une pomme ».',
    timesPerWeek: 3,
    daysAgo: [2, 5],
    note: {} as Record<number, string>,
  },
];

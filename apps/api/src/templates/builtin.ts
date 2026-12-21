import type {
  Profession,
  TemplateDefinition,
  TemplateField,
} from '../db/schema.js';

/**
 * Built-in assessment templates shipped with Taqrir (organization_id = NULL).
 * DRAFT content: to be reviewed with practising speech therapists and psychologists.
 * Changing a definition here publishes a new version at the next API start; sessions
 * already created keep the version they used.
 */
export type BuiltinTemplate = {
  slug: string;
  profession: Profession;
  title: string;
  description: string;
  definition: TemplateDefinition;
};

const fr = (text: string) => ({ fr: text });

const longText = (
  key: string,
  label: string,
  help?: string,
  required = false,
): TemplateField => ({
  key,
  type: 'long_text',
  label: fr(label),
  ...(help ? { help: fr(help) } : {}),
  ...(required ? { required } : {}),
});

const shortText = (
  key: string,
  label: string,
  help?: string,
): TemplateField => ({
  key,
  type: 'short_text',
  label: fr(label),
  ...(help ? { help: fr(help) } : {}),
});

const choice = (
  key: string,
  label: string,
  options: [string, string][],
  multi = false,
  help?: string,
): TemplateField => ({
  key,
  type: multi ? 'multi_choice' : 'single_choice',
  label: fr(label),
  options: options.map(([k, l]) => ({ key: k, label: fr(l) })),
  ...(help ? { help: fr(help) } : {}),
});

const yesNo = (
  key: string,
  label: string,
  yes?: string,
  no?: string,
): TemplateField => ({
  key,
  type: 'boolean',
  label: fr(label),
  ...(yes ? { sentence: fr(yes) } : {}),
  ...(no ? { sentenceNo: fr(no) } : {}),
});

const say = (
  field: TemplateField,
  sentence: string | Record<string, string>,
): TemplateField =>
  typeof sentence === 'string'
    ? { ...field, sentence: fr(sentence) }
    : {
        ...field,
        options: field.options?.map((o) =>
          sentence[o.key] ? { ...o, sentence: fr(sentence[o.key]) } : o,
        ),
      };

const LANGUAGES: [string, string][] = [
  ['ary', 'Darija'],
  ['fr', 'Français'],
  ['ar', 'Arabe classique'],
  ['zgh', 'Amazigh'],
  ['en', 'Anglais'],
  ['es', 'Espagnol'],
];

const SCHOOLING: [string, string][] = [
  ['none', 'Non scolarisé'],
  ['nursery', 'Crèche'],
  ['preschool', 'Préscolaire'],
  ['primary', 'Primaire'],
  ['middle', 'Collège'],
  ['high', 'Lycée'],
];

const INTERPRETATION: [string, string][] = [
  ['normal', 'Dans la norme'],
  ['fragile', 'Fragile'],
  ['deficit', 'Déficitaire'],
  ['not_assessed', 'Non évalué'],
];

const domain = (prefix: string, name: string): TemplateField[] => {
  const area = name.charAt(0).toLowerCase() + name.slice(1);
  return [
    say(
      shortText(
        `${prefix}_test`,
        `${name} — épreuve utilisée`,
        'Nom de l’épreuve ou du subtest, version et étalonnage.',
      ),
      `${name} : {prénom} a été {évalué|évaluée} avec {réponse}.`,
    ),
    say(
      shortText(
        `${prefix}_result`,
        `${name} — résultat`,
        'Score brut, note standard, percentile ou écart-type.',
      ),
      'Résultat obtenu : {réponse}.',
    ),
    say(choice(`${prefix}_level`, `${name} — interprétation`, INTERPRETATION), {
      normal: `Les performances en ${area} se situent dans la norme attendue pour son âge.`,
      fragile: `Les performances en ${area} sont fragiles.`,
      deficit: `Les performances en ${area} sont déficitaires.`,
      not_assessed: `Ce domaine (${area}) n’a pas été évalué lors de ce bilan.`,
    }),
    say(
      longText(`${prefix}_notes`, `${name} — observations qualitatives`),
      '{réponse}',
    ),
  ];
};

const speechTherapyChild: BuiltinTemplate = {
  slug: 'bilan-orthophonique-langage-oral-enfant',
  profession: 'speech_therapy',
  title: 'Bilan orthophonique initial — langage oral (enfant)',
  description:
    'Anamnèse, contexte plurilingue, évaluation du langage oral par domaine, conclusion et projet thérapeutique.',
  definition: {
    sections: [
      {
        key: 'anamnesis',
        title: fr('Anamnèse'),
        fields: [
          longText(
            'reason',
            'Motif de consultation',
            'Plainte telle que formulée par la famille ou l’adresseur.',
            true,
          ),
          say(
            choice('referred_by', 'Adressé par', [
              ['parents', 'Parents'],
              ['pediatrician', 'Pédiatre'],
              ['ent', 'ORL'],
              ['school', 'École / enseignant'],
              ['neuropediatrician', 'Neuropédiatre'],
              ['other', 'Autre'],
            ]),
            {
              parents:
                '{prénom} est {venu|venue} en consultation à l’initiative de ses parents.',
              pediatrician:
                '{prénom} nous est {adressé|adressée} par son pédiatre.',
              ent: '{prénom} nous est {adressé|adressée} par son ORL.',
              school: '{prénom} nous est {adressé|adressée} par son école.',
              neuropediatrician:
                '{prénom} nous est {adressé|adressée} par son neuropédiatre.',
            },
          ),
          choice(
            'home_languages',
            'Langues parlées à la maison',
            LANGUAGES,
            true,
          ),
          choice(
            'dominant_language',
            'Langue dominante de l’enfant',
            LANGUAGES,
          ),
          choice('schooling', 'Scolarisation', SCHOOLING),
          shortText('school_language', 'Langue(s) de scolarisation'),
          longText(
            'language_milestones',
            'Développement du langage',
            'Babillage, premiers mots, premières phrases, âges approximatifs.',
          ),
          longText(
            'medical_history',
            'Antécédents médicaux',
            'Grossesse, naissance, otites, audition, hospitalisations, traitements.',
          ),
          yesNo(
            'hearing_checked',
            'Bilan auditif réalisé',
            'Un bilan auditif a été réalisé.',
            'Aucun bilan auditif n’a encore été réalisé.',
          ),
          longText('previous_care', 'Prises en charge antérieures'),
        ],
      },
      {
        key: 'observation',
        title: fr('Observation clinique'),
        fields: [
          longText('behaviour', 'Comportement pendant le bilan'),
          say(
            choice('attention', 'Attention', [
              ['good', 'Bonne'],
              ['fluctuating', 'Fluctuante'],
              ['poor', 'Faible'],
            ]),
            {
              good: '{prénom} s’est montré{|e} {attentif|attentive} tout au long du bilan.',
              fluctuating:
                'L’attention de {prénom} a été fluctuante au cours du bilan.',
              poor: '{prénom} a eu du mal à maintenir son attention pendant le bilan.',
            },
          ),
          longText(
            'communication',
            'Communication et interaction',
            'Contact visuel, tours de parole, gestes, appétence à communiquer.',
          ),
          longText('oral_motor', 'Praxies bucco-faciales et souffle'),
        ],
      },
      {
        key: 'assessment',
        title: fr('Évaluation du langage oral'),
        fields: [
          ...domain('phonology', 'Articulation et phonologie'),
          ...domain('receptive_lexicon', 'Lexique en réception'),
          ...domain('expressive_lexicon', 'Lexique en expression'),
          ...domain('syntax', 'Morphosyntaxe'),
          ...domain('narrative', 'Discours et récit'),
          longText(
            'bilingual_notes',
            'Observations liées au plurilinguisme',
            'Comparaison entre les langues, alternance codique, langue de l’évaluation.',
          ),
        ],
      },
      {
        key: 'conclusion',
        title: fr('Conclusion'),
        fields: [
          longText('summary', 'Synthèse du bilan', undefined, true),
          longText('diagnosis', 'Hypothèse diagnostique orthophonique'),
        ],
      },
      {
        key: 'plan',
        title: fr('Projet thérapeutique et recommandations'),
        fields: [
          yesNo(
            'therapy_indicated',
            'Prise en charge orthophonique indiquée',
            'Une prise en charge orthophonique est indiquée.',
            'Une prise en charge orthophonique n’est pas indiquée à ce jour.',
          ),
          say(
            choice('frequency', 'Fréquence proposée', [
              ['1_week', '1 séance / semaine'],
              ['2_week', '2 séances / semaine'],
              ['3_week', '3 séances / semaine'],
              ['monitoring', 'Surveillance / contrôle'],
            ]),
            {
              '1_week': 'Nous proposons une séance par semaine.',
              '2_week': 'Nous proposons deux séances par semaine.',
              '3_week': 'Nous proposons trois séances par semaine.',
              monitoring:
                'Nous proposons une surveillance, avec un contrôle de l’évolution.',
            },
          ),
          longText('goals', 'Axes thérapeutiques'),
          choice(
            'referrals',
            'Orientations complémentaires',
            [
              ['ent', 'ORL / audiométrie'],
              ['neuropediatrician', 'Neuropédiatre'],
              ['psychologist', 'Psychologue'],
              ['psychomotor', 'Psychomotricien'],
              ['occupational', 'Ergothérapeute'],
            ],
            true,
          ),
          longText('advice', 'Conseils aux parents et à l’école'),
        ],
      },
    ],
    report: {
      sections: [
        'anamnesis',
        'observation',
        'assessment',
        'conclusion',
        'plan',
      ],
    },
  },
};

const psychologyChild: BuiltinTemplate = {
  slug: 'bilan-psychologique-enfant-adolescent',
  profession: 'psychology',
  title: 'Bilan psychologique initial — enfant et adolescent',
  description:
    'Anamnèse familiale et scolaire, observation clinique, évaluation cognitive et affective, conclusion et orientations.',
  definition: {
    sections: [
      {
        key: 'anamnesis',
        title: fr('Anamnèse'),
        fields: [
          longText(
            'reason',
            'Motif de consultation',
            'Demande telle que formulée, par qui, et depuis quand.',
            true,
          ),
          choice('requested_by', 'Demande initiée par', [
            ['parents', 'Parents'],
            ['school', 'École'],
            ['doctor', 'Médecin'],
            ['patient', 'Le patient lui-même'],
            ['other', 'Autre'],
          ]),
          longText(
            'family_context',
            'Contexte familial',
            'Composition de la famille, événements de vie, mode de garde.',
          ),
          choice(
            'home_languages',
            'Langues parlées à la maison',
            LANGUAGES,
            true,
          ),
          choice('schooling', 'Scolarisation', SCHOOLING),
          longText(
            'school_history',
            'Parcours scolaire',
            'Résultats, redoublements, relations avec les pairs et les enseignants.',
          ),
          longText('development', 'Développement psychomoteur et langagier'),
          longText('medical_history', 'Antécédents médicaux et traitements'),
          longText('sleep_eating', 'Sommeil et alimentation'),
        ],
      },
      {
        key: 'observation',
        title: fr('Observation clinique'),
        fields: [
          longText('presentation', 'Présentation et contact'),
          choice('engagement', 'Engagement dans la séance', [
            ['easy', 'Contact aisé'],
            ['reserved', 'Réservé puis adapté'],
            ['difficult', 'Contact difficile'],
          ]),
          longText('mood', 'Humeur et affects'),
          longText('behaviour', 'Comportement, agitation, inhibition'),
          longText('language_thought', 'Langage et cours de la pensée'),
        ],
      },
      {
        key: 'assessment',
        title: fr('Évaluation'),
        fields: [
          longText(
            'tools',
            'Outils utilisés',
            'Tests, questionnaires, entretiens, épreuves projectives.',
          ),
          ...domain('cognitive', 'Efficience intellectuelle'),
          ...domain('attention_exec', 'Attention et fonctions exécutives'),
          longText('affective', 'Fonctionnement affectif et émotionnel'),
          longText('social', 'Adaptation sociale et relationnelle'),
        ],
      },
      {
        key: 'conclusion',
        title: fr('Conclusion'),
        fields: [
          longText('summary', 'Synthèse', undefined, true),
          longText('hypotheses', 'Hypothèses de compréhension'),
          shortText('strengths', 'Points d’appui'),
        ],
      },
      {
        key: 'plan',
        title: fr('Recommandations'),
        fields: [
          yesNo(
            'follow_up_indicated',
            'Suivi psychologique indiqué',
            'Un suivi psychologique est indiqué.',
            'Un suivi psychologique n’est pas indiqué à ce jour.',
          ),
          choice('follow_up_type', 'Type de suivi', [
            ['individual', 'Individuel'],
            ['family', 'Familial'],
            ['group', 'Groupe'],
            ['parent_guidance', 'Guidance parentale'],
          ]),
          choice(
            'referrals',
            'Orientations complémentaires',
            [
              ['child_psychiatrist', 'Pédopsychiatre'],
              ['speech_therapist', 'Orthophoniste'],
              ['psychomotor', 'Psychomotricien'],
              ['neuropediatrician', 'Neuropédiatre'],
            ],
            true,
          ),
          longText('school_advice', 'Recommandations pour l’école'),
          longText('family_advice', 'Recommandations pour la famille'),
        ],
      },
    ],
    report: {
      sections: [
        'anamnesis',
        'observation',
        'assessment',
        'conclusion',
        'plan',
      ],
    },
  },
};

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  speechTherapyChild,
  psychologyChild,
];

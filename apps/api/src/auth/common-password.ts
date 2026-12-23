// What people really pick once 10 characters are required: one of these with digits or symbols
// around it. shortcut: a short list, switch to a leaked-password database if accounts get broken into.
const WORDS = new Set(
  `password passwort motdepasse monmotdepasse mdp pass passe secret admin administrateur
  administrator root user test demo login welcome bienvenue changeme letmein azerty azertyuiop
  qwerty qwertyuiop qwertz asdfgh asdfghjkl qsdfgh qsdfghjklm wxcvbn zxcvbn zxcvbnm abcd abcde
  abcdef abcdefg iloveyou jetaime monamour amour bonjour salut hello soleil sunshine princess
  princesse dragon monkey football baseball superman batman michael jordan liverpool barcelona
  realmadrid chocolat doudou loulou marseille france maroc morocco casablanca rabat marrakech
  tanger agadir fes wydad raja hamdoullah hamdoulillah bismillah inchallah allah mohamed mohammed
  muhammad fatima taqrir orthophonie orthophoniste psychologie psychologue cabinet clinique
  patient docteur`.split(/\s+/),
);

const RUNS = [
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiopasdfghjklzxcvbnm',
  'azertyuiopqsdfghjklmwxcvbn',
  '1qaz2wsx3edc4rfv5tgb6yhn',
  '1q2w3e4r5t6y7u8i9o0p',
  '1a2z3e4r5t6y7u8i9o0p',
  '!@#$%^&*()_+',
];

const LEET: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '@': 'a',
  $: 's',
  '!': 'i',
};

/** True for the passwords an attacker tries first. */
export function isCommonPassword(password: string): boolean {
  const p = password.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  // aaaaaaaaaa, 1212121212
  if (new Set(p).size < 5) return true;
  // Dates, phone numbers, 1234567890
  if (/^[\d\s.+/-]+$/.test(p)) return true;
  const reversed = p.split('').reverse().join('');
  if (RUNS.some((r) => r.includes(p) || r.includes(reversed))) return true;

  // "Motdepasse2026!" and "P@ssw0rd123" are still the bare word; "azertyazerty" is it twice.
  const word = p
    .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')
    .replace(/[01345@$!]/g, (c) => LEET[c])
    .replace(/[^\p{L}]/gu, '')
    .replace(/^(.{3,}?)\1+$/u, '$1');
  return WORDS.has(word);
}

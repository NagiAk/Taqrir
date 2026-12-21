import { createHash } from 'node:crypto';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const LONG_NUMBER = /\d{6,}/g;
const PHONE = /(\+212|0)[\s.-]?[5-7](?:[\s.-]?\d{2}){4}/g;

/**
 * An error message without what could identify a person: SQL parameters (a failed query prints
 * them), e-mails, phone numbers, long numbers (CIN, membership numbers) and ids.
 */
export function scrubMessage(message: string) {
  return message
    .split(/\n?\s*params:/)[0]
    .replace(EMAIL, '<email>')
    .replace(PHONE, '<tel>')
    .replace(UUID, ':id')
    .replace(LONG_NUMBER, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

const V8_FRAME = /^\s*at\s/;
const FIREFOX_FRAME = /^[^\s@]*@\S+:\d+:\d+$/;
const ROOTS =
  /^(?:.*[\\/])?((?:src|test|app|node_modules|\.next|_next|webpack-internal)[\\/].*)$/;

const relative = (path: string) => {
  const m = ROOTS.exec(path.replace(/^file:\/+/, ''));
  return (m ? m[1] : (path.split(/[\\/]/).pop() ?? path)).replace(/\\/g, '/');
};

export function scrubStack(stack: string | undefined) {
  if (!stack) return null;
  const frames = stack
    .split('\n')
    .filter((l) => V8_FRAME.test(l) || FIREFOX_FRAME.test(l.trim()))
    .slice(0, 30)
    .map((l) =>
      l
        .replace(
          /(\(|\bat (?:async )?|^[^\s@()]*@)([^()]*?\.(?:[cm]?[jt]sx?))(?=:\d+:\d+)/g,
          (_m, lead: string, path: string) => lead + relative(path.trim()),
        )
        .replace(/https?:\/\/[^/\s]+/g, '')
        .replace(/\?[^\s:)]*/g, '')
        .replace(UUID, ':id')
        .replace(EMAIL, '<email>'),
    );
  return frames.length ? frames.join('\n').slice(0, 8000) : null;
}

export function scrubPath(path: string) {
  return path
    .split(/[?#]/)[0]
    .replace(UUID, ':id')
    .replace(/\/\d+(?=\/|$)/g, '/:n')
    .slice(0, 300);
}

/** Same error, same place → same group: name, message without numbers, first frame of our code. */
export function fingerprint(
  source: string,
  name: string,
  message: string,
  stack: string | null,
) {
  const frame =
    stack
      ?.split('\n')
      .find((l) => /src\/|app\//.test(l) && !l.includes('node_modules'))
      ?.replace(/:\d+(:\d+)?\)?$/, '')
      .trim() ?? '';
  const normalized = message.replace(/\d+/g, '#').replace(/'[^']*'/g, "'?'");
  return createHash('sha256')
    .update(`${source}|${name}|${normalized}|${frame}`)
    .digest('hex');
}

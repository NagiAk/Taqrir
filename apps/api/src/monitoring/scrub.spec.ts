import { fingerprint, scrubMessage, scrubPath, scrubStack } from './scrub.js';

describe('error scrubbing', () => {
  it('removes personal data and SQL parameters from messages', () => {
    expect(
      scrubMessage(
        'Failed query: insert into `patients` values (?, ?)\nparams: Rayan,Alami',
      ),
    ).toBe('Failed query: insert into `patients` values (?, ?)');
    expect(
      scrubMessage(
        'No user samira.b@example.ma, tel 06 61 23 45 67 / +212661234567, CIN 123456789, id 01a28510-aaaa-7bbb-8ccc-123456789abc',
      ),
    ).toBe('No user <email>, tel <tel> / <tel>, CIN #, id :id');
  });

  it('keeps only call frames, relative to the project', () => {
    const stack = [
      'TypeError: no patient samira@example.ma',
      '    at BoomController.boom (C:\\Users\\SETUP GAME\\Desktop\\taqrir\\apps\\api\\src\\patients\\x.ts:30:11)',
      '    at C:\\Users\\SETUP GAME\\taqrir\\apps\\api\\node_modules\\@nestjs\\core\\router.js:38:29',
      '    at async file:///home/deploy/taqrir/apps/api/dist/src/main.js:1:2',
      '    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)',
      'render@https://taqrir.ma/_next/static/chunks/app/page-abc.js?v=1:10:5',
    ].join('\n');
    const out = scrubStack(stack)!;
    expect(out).not.toMatch(/Users|SETUP|home\/deploy|samira|taqrir\.ma|\?v=/);
    expect(out.split('\n')).toEqual([
      '    at BoomController.boom (src/patients/x.ts:30:11)',
      '    at node_modules/@nestjs/core/router.js:38:29',
      '    at async src/main.js:1:2',
      '    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)',
      'render@/_next/static/chunks/app/page-abc.js:10:5',
    ]);
  });

  it('strips ids and queries from paths, and groups the same error together', () => {
    expect(
      scrubPath('/app/patients/01a28510-aaaa-7bbb-8ccc-123456789abc/x?tab=1'),
    ).toBe('/app/patients/:id/x');
    const a = fingerprint(
      'api',
      'TypeError',
      'row 12 missing',
      'at f (src/a.ts:1:2)',
    );
    const b = fingerprint(
      'api',
      'TypeError',
      'row 99 missing',
      'at f (src/a.ts:8:9)',
    );
    expect(a).toBe(b);
    expect(fingerprint('web', 'TypeError', 'row 12 missing', null)).not.toBe(a);
  });
});

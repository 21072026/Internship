import fs from 'node:fs';
import path from 'node:path';

const DIR = path.join('src', 'services', 'email');

/** The mail service's files, relative to the repo root (src/services/emailService.ts only re-exports them). */
export const mailServiceFiles = (): string[] =>
  fs
    .readdirSync(path.join(process.cwd(), DIR))
    .filter((f) => f.endsWith('.ts'))
    .sort()
    .map((f) => path.join(DIR, f));

/** The whole mail service as one text, for the specs that scan its source. */
export const mailServiceSource = (): string =>
  mailServiceFiles()
    .map((f) => fs.readFileSync(path.join(process.cwd(), f), 'utf8'))
    .join('\n');

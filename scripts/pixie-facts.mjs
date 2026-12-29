// Uploads Amir's personal facts for Pixel Amir from his private notes to the private D1
// table, so they never have to be in this public repo. Takes effect on the next message.
//
//     npm run pixie:facts               upload
//     npm run pixie:facts -- --dry      only print what would be uploaded
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { privateText } from './pixie-private.mjs';

const text = privateText('personal_facts');
if (text.length < 100) throw new Error('The note looks empty, so nothing was uploaded.');
console.log(text);
if (!process.argv.includes('--dry')) {
  const quoted = (value) => `'${value.replaceAll("'", "''")}'`;
  const file = join(mkdtempSync(join(tmpdir(), 'pixie-facts-')), 'facts.sql');
  writeFileSync(file, `INSERT INTO private_notes (key, value, updated) VALUES ('personal_facts', ${quoted(text)}, ${quoted(new Date().toISOString())})
ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated = excluded.updated;`);
  const { status } = spawnSync('npx', ['--no-install', 'wrangler', 'd1', 'execute', 'pixie-chats', '--remote', '--yes', '--file', file], { stdio: 'inherit' });
  process.exitCode = status ?? 1;
}

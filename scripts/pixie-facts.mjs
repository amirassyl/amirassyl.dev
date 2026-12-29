// Uploads Amir's personal facts and approved message pool for Pixel Amir from his private
// notes to the private D1 table, so they never have to be in this public repo. Takes effect on the next message.
//
//     npm run pixie:facts               upload
//     npm run pixie:facts -- --dry      only print what would be uploaded
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { messagePool, privateText } from './pixie-private.mjs';

const values = { personal_facts: privateText('personal_facts') };
if (values.personal_facts.length < 100) throw new Error('The facts note looks empty, so nothing was uploaded.');
const pool = messagePool();
if (pool) values.message_pool = pool;
else console.log('(message pool not approved yet: leaving it alone)\n');
for (const [key, value] of Object.entries(values)) console.log(`=== ${key}\n${value}\n`);
if (!process.argv.includes('--dry')) {
  const quoted = (value) => `'${value.replaceAll("'", "''")}'`;
  const file = join(mkdtempSync(join(tmpdir(), 'pixie-facts-')), 'facts.sql');
  const rows = Object.entries(values).map(([key, value]) => `(${quoted(key)}, ${quoted(value)}, ${quoted(new Date().toISOString())})`);
  writeFileSync(file, `INSERT INTO private_notes (key, value, updated) VALUES ${rows.join(', ')}
ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated = excluded.updated;`);
  const { status } = spawnSync('npx', ['--no-install', 'wrangler', 'd1', 'execute', 'pixie-chats', '--remote', '--yes', '--file', file], { stdio: 'inherit' });
  process.exitCode = status ?? 1;
}

// Finds Pixel Amir's private files on Amir's computer. None of them belong in this public repo.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const notes = process.env.PIXIE_NOTES ?? join(homedir(), 'ai-obsidian/01_Projects/CAREER/personal-portfolio');
const FILES = {
  personal_facts: join(notes, 'pixel-amir-personal-facts.md'),
  message_pool: join(notes, 'pixel-amir-message-pool.md'),
};

// A note's text without its frontmatter.
export function privateText(key) {
  if (!existsSync(FILES[key])) throw new Error(`${FILES[key]} is missing`);
  return readFileSync(FILES[key], 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '').trim();
}

// The message pool: ticked lines only, under their headings. Empty until Amir sets the
// note's status to approved (pass `draft` to read it anyway, for local tests).
export function messagePool({ draft = false } = {}) {
  if (!existsSync(FILES.message_pool)) return '';
  const raw = readFileSync(FILES.message_pool, 'utf8');
  if (!draft && !/^status: approved$/m.test(raw)) return '';
  const groups = privateText('message_pool').split(/^## /m).slice(1).map((group) => {
    const [title, ...lines] = group.split('\n');
    return { title: title.trim(), lines: lines.filter((line) => /^- \[x\] /i.test(line)).map((line) => `- ${line.slice(6).trim()}`) };
  });
  return groups.filter(({ lines }) => lines.length).map(({ title, lines }) => `${title}:\n${lines.join('\n')}`).join('\n');
}

// Extra test cases that mention private facts.
export const privateCases = process.env.PIXIE_CASES ?? join(homedir(), 'amirassyl-voice/pixie/cases.mjs');

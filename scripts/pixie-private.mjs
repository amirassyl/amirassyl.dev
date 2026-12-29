// Finds Pixel Amir's private files on Amir's computer. None of them belong in this public repo.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const notes = process.env.PIXIE_NOTES ?? join(homedir(), 'ai-obsidian/01_Projects/CAREER/personal-portfolio');
const FILES = { personal_facts: join(notes, 'pixel-amir-personal-facts.md') };

// A note's text without its frontmatter.
export function privateText(key) {
  if (!existsSync(FILES[key])) throw new Error(`${FILES[key]} is missing`);
  return readFileSync(FILES[key], 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '').trim();
}

// Extra test cases that mention private facts.
export const privateCases = process.env.PIXIE_CASES ?? join(homedir(), 'amirassyl-voice/pixie/cases.mjs');

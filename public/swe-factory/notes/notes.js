const LEGACY = 'notes.v1';
const RECORD = 'notes.v2.record:';
const DELETED = 'notes.v2.deleted:';

export function hasTitle(title) {
  return typeof title === 'string' && title.trim().length > 0;
}

function validateFields(title, body) {
  if (!hasTitle(title)) throw new Error('Enter a title.');
  if (typeof body !== 'string') throw new TypeError('Expected a text body.');
}

function readLegacy() {
  const raw = localStorage.getItem(LEGACY);
  if (raw === null) return [];
  const notes = JSON.parse(raw);
  const ids = new Set();
  if (!Array.isArray(notes)) throw new Error('Invalid note collection.');
  for (const note of notes) {
    if (!note || typeof note.id !== 'string' || ids.has(note.id)) throw new Error('Invalid note record.');
    validateFields(note.title, note.body);
    ids.add(note.id);
  }
  return notes;
}

function entries() {
  const byId = new Map(readLegacy().map((note, order) => [note.id, {note, order}]));
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(RECORD)) continue;
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    const {note, order} = JSON.parse(raw);
    if (note?.id !== key.slice(RECORD.length) || !Number.isSafeInteger(order)) throw new Error('Invalid note record.');
    validateFields(note.title, note.body);
    // An edited legacy note keeps its position even after the array shrinks.
    byId.set(note.id, {note, order: byId.get(note.id)?.order ?? order});
  }
  return Array.from(byId.values())
    .filter(({note}) => localStorage.getItem(DELETED + note.id) === null)
    .sort((a, b) => a.order - b.order || a.note.id.localeCompare(b.note.id));
}

export function listNotes() {
  return entries().map(entry => entry.note);
}

function indexOfNote(notes, id) {
  const index = notes.findIndex(note => note.id === id);
  if (index === -1) throw new Error('Note not found.');
  return index;
}

export function replaceById(notes, record) {
  const index = indexOfNote(notes, record.id);
  return notes.map((note, i) => i === index ? record : note);
}

export function removeById(notes, id) {
  const index = indexOfNote(notes, id);
  return notes.filter((_, i) => i !== index);
}

function newId(rows) {
  let id;
  do {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  } while (rows.some(({note}) => note.id === id) || localStorage.getItem(DELETED + id) !== null);
  return id;
}

export function saveNote(id, title, body) {
  validateFields(title, body);
  const rows = entries();
  let order;
  if (id === null) {
    id = newId(rows);
    order = (rows.at(-1)?.order ?? -1) + 1;
  } else {
    const current = rows.find(({note}) => note.id === id);
    if (!current) throw new Error('Note not found.');
    order = current.order;
  }
  const note = {id, title, body};
  localStorage.setItem(RECORD + id, JSON.stringify({note, order}));
  return note;
}

function storeRemainingLegacyNotes(remaining) {
  if (remaining.length === 0) localStorage.removeItem(LEGACY);
  else localStorage.setItem(LEGACY, JSON.stringify(remaining));
}

function purgeDeletedLegacyNotes() {
  const notes = readLegacy();
  const remaining = notes.filter(note => localStorage.getItem(DELETED + note.id) === null);
  if (remaining.length !== notes.length) storeRemainingLegacyNotes(remaining);
}

export function deleteNote(id) {
  indexOfNote(listNotes(), id);
  const record = RECORD + id;
  const marker = DELETED + id;
  try {
    localStorage.setItem(marker, '1');
  } catch (error) {
    if (error.name !== 'QuotaExceededError') throw error;
    // Reclaim the target's storage before retrying the smaller marker write.
    if (localStorage.getItem(record) !== null) localStorage.removeItem(record);
    else storeRemainingLegacyNotes(removeById(readLegacy(), id));
    localStorage.setItem(marker, '1');
  }
  // Saves never clear the marker, even if another tab writes during deletion.
  localStorage.removeItem(record);
  purgeDeletedLegacyNotes();
}

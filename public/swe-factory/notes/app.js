import {listNotes, saveNote, deleteNote} from './notes.js';

const el = id => document.getElementById(id);
const list = el('note-list');
const dialog = el('confirm-delete');
const wide = window.matchMedia('(min-width: 720px)');
let selected = null;

function syncIndexVisibility() {
  const indexHidden = !wide.matches && !el('reader').hidden;
  el('library-heading').hidden = indexHidden;
  list.closest('nav').hidden = indexHidden;
}
wide.addEventListener('change', syncIndexVisibility);

function show(screen) {
  el('library').hidden = screen === 'editor';
  el('editor').hidden = screen !== 'editor';
  el('reader').hidden = screen !== 'reader';
  document.querySelector('.prompt').hidden = screen !== 'library';
  syncIndexVisibility();
  el('status').textContent = '';
}

function loadNotes() {
  try { return listNotes(); } catch { return null; }
}

function renderIndex(notes) {
  list.replaceChildren();
  el('empty-state').hidden = true;
  if (notes === null) {
    el('status').textContent = 'Couldn’t load notes from this browser.';
    return [];
  }
  el('empty-state').hidden = notes.length !== 0;
  return notes.map(note => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.noteId = note.id;
    button.setAttribute('aria-label', note.title);
    if (selected?.id === note.id) button.setAttribute('aria-current', 'true');
    button.textContent = note.title;
    const excerpt = note.body.trim().split(/\r?\n/, 1)[0];
    if (excerpt) {
      const preview = document.createElement('small');
      preview.style.display = 'block';
      preview.style.fontFamily = 'system-ui, sans-serif';
      preview.textContent = excerpt.length > 65 ? excerpt.slice(0, 64) + '…' : excerpt;
      button.append(preview);
    }
    button.addEventListener('click', () => read(button.dataset.noteId));
    item.append(button);
    list.append(item);
    return button;
  });
}

function library(focusId, fallbackIndex = 0, notes = loadNotes()) {
  selected = null;
  show('library');
  const buttons = renderIndex(notes);
  if (focusId !== undefined) (buttons.find(b => b.dataset.noteId === focusId) ?? buttons[Math.min(fallbackIndex, buttons.length - 1)] ?? el('new-note')).focus();
}

function read(id) {
  const notes = loadNotes();
  const note = notes?.find(record => record.id === id);
  if (!note) {
    library(id, 0, notes);
    return false;
  }
  selected = note;
  show('reader');
  renderIndex(notes);
  el('read-title').textContent = note.title;
  el('read-body').textContent = note.body;
  el('read-title').focus();
  return true;
}

function clearError() {
  el('title').setAttribute('aria-describedby', 'title-hint');
  el('title-error').hidden = true;
  el('title').removeAttribute('aria-invalid');
}

function edit(note) {
  selected = note;
  show('editor');
  el('editor-heading').textContent = note ? 'Edit note' : 'New note';
  el('title').value = note?.title ?? '';
  el('body').value = note?.body ?? '';
  clearError();
  el('title').focus();
}

el('new-note').onclick = () => edit(null);
el('edit').onclick = () => edit(selected);
el('back').onclick = () => library(selected.id);
el('cancel').onclick = () => {
  if (selected) read(selected.id);
  else { library(); el('new-note').focus(); }
};
el('title').oninput = () => { if (el('title').value.trim()) clearError(); };
el('editor').onsubmit = event => {
  event.preventDefault();
  const title = el('title').value;
  if (!title.trim()) {
    el('title-error').hidden = false;
    el('title').setAttribute('aria-invalid', 'true');
    el('title').setAttribute('aria-describedby', 'title-hint title-error');
    el('title').focus();
    return;
  }
  let record;
  try { record = saveNote(selected?.id ?? null, title, el('body').value); } catch {
    el('status').textContent = 'Couldn’t save this note in this browser. Your text is still here.';
    return;
  }
  if (read(record.id)) el('status').textContent = 'Note saved';
};

el('delete').onclick = () => {
  el('delete-title').textContent = selected.title;
  el('delete-body').textContent = selected.body;
  dialog.showModal();
  el('cancel-delete').focus();
};
el('cancel-delete').onclick = () => dialog.close();
dialog.onclose = () => { if (!el('reader').hidden) el('delete').focus(); };
el('confirm-remove').onclick = () => {
  const id = selected.id;
  const index = Array.from(list.querySelectorAll('button')).findIndex(button => button.dataset.noteId === id);
  try { deleteNote(id); } catch {
    dialog.close();
    el('status').textContent = 'Couldn’t delete this note in this browser.';
    return;
  }
  dialog.close();
  library(id, Math.max(index, 0));
};

library();

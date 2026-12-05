(function () {
  'use strict';

  function officialSource(value) {
    if (typeof value !== 'string') return null;
    try {
      const link = new URL(value);
      if (link.protocol !== 'https:' || link.username || link.password) return null;
      const trusted = ['gov.kz', 'egov.kz'].some(domain =>
        link.hostname === domain || link.hostname.endsWith('.' + domain));
      return trusted ? link.href : null;
    } catch {
      return null;
    }
  }

  const styles = `
    .prep-checklist { box-sizing: border-box; display: grid; gap: .55em; min-width: 0; max-width: 100%; padding: clamp(.65em, 2vw, 1em); border: 1px solid currentColor; border-radius: .45em; font: inherit; color: inherit; overflow-wrap: anywhere; }
    .prep-checklist > h2 { margin: 0; font-family: inherit; color: inherit; font-size: 1.12em; }
    .prep-checklist > .prep-progress { margin: 0; font-variant-numeric: tabular-nums; }
    .prep-checklist > .prep-items { list-style: none; margin: 0; padding: 0; }
    .prep-checklist > .prep-items label { display: flex; align-items: baseline; gap: .55em; padding-block: .3em; cursor: pointer; }
    .prep-checklist > .prep-items input { flex: none; margin: 0; }
    .prep-checklist > .prep-source { justify-self: start; max-width: 100%; color: inherit; text-decoration: underline; }
  `;

  window.renderChecklist = function renderChecklist(container, { title, items, url } = {}) {
    const make = tag => container.ownerDocument.createElement(tag);
    const panel = make('section');
    panel.className = 'prep-checklist';
    const style = make('style');
    style.textContent = styles;
    panel.append(style);
    if (typeof title === 'string' && title) {
      const heading = make('h2');
      heading.textContent = title;
      panel.append(heading);
    }

    const progress = make('p');
    progress.className = 'prep-progress';
    progress.setAttribute('role', 'status');
    progress.setAttribute('aria-live', 'polite');
    progress.setAttribute('aria-atomic', 'true');
    const list = make('ul');
    list.className = 'prep-items';
    const boxes = [];
    for (const item of Array.isArray(items) ? items : []) {
      if (typeof item !== 'string') continue;
      const row = make('li');
      const label = make('label');
      const box = make('input');
      box.type = 'checkbox';
      box.autocomplete = 'off';
      const caption = make('span');
      caption.textContent = item;
      label.append(box, caption);
      row.append(label);
      list.append(row);
      boxes.push(box);
    }
    function updateCount() {
      progress.textContent = boxes.filter(box => box.checked).length + ' of ' + boxes.length + ' checked';
    }
    list.addEventListener('change', updateCount);
    updateCount();
    panel.append(progress, list);

    const href = officialSource(url);
    if (href) {
      const source = make('a');
      source.className = 'prep-source';
      source.href = href;
      source.textContent = href;
      panel.append(source);
    }
    container.replaceChildren(panel);
  };
})();

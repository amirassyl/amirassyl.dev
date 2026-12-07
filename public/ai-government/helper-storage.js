(() => {
  const frames = new WeakMap();
  const prefix = 'ai-government.helper.';
  // Each browser area is limited to 32 helpers, each with 32K UTF-16 code units.
  const maxRuns = 32, maxKeys = 128, maxChars = 32768;

  const retention = 24*60*60*1000;
  const temporary = {localStorage:new Map(),sessionStorage:new Map()};

  function read(area, key) {
    const record = JSON.parse(area.getItem(key));
    if (!record) return new Map();
    if (record.expires <= Date.now()) {
      area.removeItem(key);
      return new Map();
    }
    return new Map(record.items);
  }
  // Only inspect this feature's records, and only on admission of a new one.
  function activeRecords(store) {
    let active = 0;
    for (let i=store.length-1;i>=0;i--) {
      const key = store.key(i);
      if (!key?.startsWith(prefix)) continue;
      if (read(store,key).size) active++;
    }
    return active;
  }
  function contents(area,key) {
    const cached=temporary[area].get(key);
    return cached ? new Map(cached) : read(window[area],key);
  }
  function write(area,key,entries) {
    const store = window[area];
    if (!entries.size) store.removeItem(key);
    else {
      if (store.getItem(key) === null && activeRecords(store) >= maxRuns) throw Error('Helper storage full');
      store.setItem(key,JSON.stringify({expires:Date.now()+retention,items:[...entries]}));
    }
    temporary[area].delete(key);
  }
  function remember(area,key,entries) {
    const cache=temporary[area];
    // A failed clear must also shadow an older durable value until this page closes.
    if (cache.has(key) || cache.size < maxRuns) cache.set(key,entries);
  }
  function withinQuota(entries) {
    let size = 0;
    for (const [key,value] of entries) size += key.length + value.length;
    return entries.size <= maxKeys && size <= maxChars;
  }
  function unavailable(frame) {
    const panel = frame.parentElement;
    if (!panel || panel.querySelector('.helper-storage-status')) return;
    const message = document.createElement('p');
    message.className = 'helper-storage-status';
    message.setAttribute('role','status');
    message.textContent = 'This browser could not save changes. You can keep using the helper, but changes may be lost when you leave this page.';
    panel.append(message);
  }

  window.attachHelperStorage = (frame,src) => {
    const run = src.split('/')[3];
    if (frame.contentWindow) frames.set(frame.contentWindow, {
      frame, key:prefix+run, capability:src.slice(0,-'index.html'.length),
    });
  };
  window.addEventListener('message', event => {
    const data = event.data;
    if (event.origin !== 'null' || !data ||
        (data.type !== 'helper-storage-open' && data.type !== 'helper-storage-change')) return;
    const entry = frames.get(event.source);
    if (!entry?.frame.isConnected || entry.frame.contentWindow !== event.source ||
        data.capability !== entry.capability) return;
    const {key,frame} = entry;
    if (data.type === 'helper-storage-open') {
      const port = event.ports[0];
      if (!port) return;
      const saved = {};
      for (const area of ['localStorage','sessionStorage']) {
        try {
          saved[area] = [...contents(area,key)];
        } catch { saved[area] = []; unavailable(frame); }
      }
      port.postMessage(saved);port.close();
      return;
    }
    if (!['localStorage','sessionStorage'].includes(data.area)) return;
    let entries;
    try { entries=contents(data.area,key); }
    catch { entries=new Map(); }
    try {
      if (data.op === 'clear') entries.clear();
      else if (typeof data.key === 'string' && data.key.length <= maxChars) {
        if (data.op === 'remove') entries.delete(data.key);
        else if (data.op === 'set' && typeof data.value === 'string' && data.value.length <= maxChars)
          entries.set(data.key,data.value);
        else return;
      } else return;
      if (!withinQuota(entries)) { unavailable(frame); return; }
      write(data.area,key,entries);
    } catch { remember(data.area,key,entries); unavailable(frame); }
  });
})();

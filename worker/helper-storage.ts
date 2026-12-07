// The first script in a storage-using release must see its saved state, including
// during synchronous initialization. Hold the original document until then and
// let the HTML parser execute it normally (including relative/deferred modules).
export function withHelperStorage(html: string): string {
  const documentSource = JSON.stringify(html).replace(/</g, '\\u003c');
  return `<!doctype html><meta charset="utf-8"><script>(() => {
    const capability = location.pathname.split('/').slice(0, 5).join('/') + '/';
    const host = new URL(location.href).origin;
    const port = new MessageChannel();
    const maxChars = 32768, maxKeys = 128;
    function storage(area, entries, connected) {
      const pairs = new Map(entries);
      function change(op, key, value) {
        if (connected) parent.postMessage({type:'helper-storage-change', capability, area, op, key, value}, host);
      }
      const api = Object.assign(Object.create(null), {
        getItem(key) { return pairs.get(String(key)) ?? null; },
        key(index) { return Array.from(pairs.keys())[Number(index) >>> 0] ?? null; },
        setItem(key,value) {
          key = String(key); value = String(value);
          if (pairs.get(key) === value) return;
          let size = key.length + value.length;
          for (const [name,text] of pairs) if (name !== key) size += name.length + text.length;
          if (size > maxChars || (!pairs.has(key) && pairs.size >= maxKeys))
            throw new DOMException('This helper’s storage is full.', 'QuotaExceededError');
          pairs.set(key,value); change('set',key,value);
        },
        removeItem(key) {
          key = String(key);
          pairs.delete(key); change('remove',key);
        },
        clear() { pairs.clear(); change('clear'); },
      });
      // Implement named keys as well as the standard Storage methods.
      return new Proxy(Object.create(null), {
        get(_,key) {
          if (key === 'length') return pairs.size;
          return Object.hasOwn(api,key) ? api[key] : pairs.get(key);
        },
        set(_,key,value) { if(typeof key !== 'string') return false; api.setItem(key,value); return true; },
        has(_,key) { return key === 'length' || Object.hasOwn(api,key) || pairs.has(key); },
        deleteProperty(_,key) { api.removeItem(key); return true; },
        ownKeys() { return [...pairs.keys()]; },
        getOwnPropertyDescriptor(_,key) {
          if(pairs.has(key)) return {configurable:true,enumerable:true,writable:true,value:pairs.get(key)};
        },
      });
    }
    let started = false;
    function start(saved) {
      if (started) return;
      started = true;
      clearTimeout(timeout); port.port1.close();
      document.open();
      for (const area of ['localStorage','sessionStorage']) {
        const connected = Array.isArray(saved?.[area]);
        Object.defineProperty(window,area,{configurable:true,value:storage(area,connected ? saved[area] : [],connected)});
      }
      document.write(${documentSource});
      document.close();
      if (!saved && document.body) {
        const note=document.createElement('p');
        note.setAttribute('role','status');
        note.textContent='Changes will last only while this helper is open.';
        document.body.append(note);
      }
    }
    const timeout = setTimeout(() => start(null),1500);
    port.port1.onmessage = e => start(e.data);
    parent.postMessage({type:'helper-storage-open', capability}, host, [port.port2]);
  })()</script>`;
}

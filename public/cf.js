/* Conecta la página con el servidor (Cloudflare).
   - Visitantes: solo leen el portfolio.
   - Vos: entrás con  tusitio/?editar  y la contraseña. Para salir: tusitio/?salir  */
(() => {
  const KEY = 'pf_pass';
  let pass = null;
  try { pass = localStorage.getItem(KEY) } catch (e) {}
  const q = new URLSearchParams(location.search);
  const clean = () => history.replaceState(null, '', location.pathname + location.hash);

  if (q.has('salir')) { try { localStorage.removeItem(KEY) } catch (e) {} pass = null; clean() }

  const check = async p => { try { return (await fetch('/api/check', { headers: { 'x-admin': p } })).ok } catch (e) { return false } };

  const adminP = (async () => {
    if (q.has('editar')) {
      clean();
      const p = prompt('Contraseña del editor');
      if (p && await check(p)) { pass = p; try { localStorage.setItem(KEY, p) } catch (e) {} }
      else if (p) alert('Contraseña incorrecta');
    } else if (pass && !(await check(pass))) pass = null;
    if (pass) document.documentElement.classList.add('admin');
    return !!pass;
  })();

  const H = () => ({ 'x-admin': pass || '' });
  const err = async r => ({ code: r.status === 401 ? 'invalid_argument' : r.status === 413 ? 'quota_exceeded' : 'unavailable', message: await r.text() });
  const snap = docs => ({
    docs: docs.map(d => ({ id: d.id, exists: true, data: () => d.data, metadata: { hasPendingWrites: false, fromCache: false } })),
    size: docs.length, empty: !docs.length, docChanges: () => [],
    metadata: { fromCache: false, hasPendingWrites: false }
  });
  const getCol = async col => {
    const r = await fetch('/api/data/' + encodeURIComponent(col), { cache: 'no-store' });
    if (!r.ok) throw await err(r);
    return (await r.json()).docs || [];
  };

  const db = {
    collection(col) {
      return {
        onSnapshot(next, onErr) {
          let live = true;
          getCol(col).then(d => { if (live) next(snap(d)) }).catch(e => { if (live && onErr) onErr(e) });
          return () => { live = false };
        },
        async get() { return snap(await getCol(col)) },
        doc(id) { return db.doc(col + '/' + id) }
      };
    },
    doc(path) {
      const [col, id] = path.split('/');
      const url = '/api/data/' + encodeURIComponent(col) + '/' + encodeURIComponent(id);
      return {
        id, path,
        async set(data) {
          const r = await fetch(url, { method: 'PUT', headers: { ...H(), 'content-type': 'application/json' }, body: JSON.stringify(data) });
          if (!r.ok) throw await err(r);
        },
        async update(data) { return this.set(data) },
        async delete() { const r = await fetch(url, { method: 'DELETE', headers: H() }); if (!r.ok) throw await err(r) },
        async get() { const d = (await getCol(col)).find(x => x.id === id); return { id, exists: !!d, data: () => d && d.data, metadata: { fromCache: false, hasPendingWrites: false } } }
      };
    }
  };

  const assets = {
    async upload(file) {
      const r = await fetch('/api/files?type=' + encodeURIComponent(file.type || 'application/octet-stream'), { method: 'PUT', headers: H(), body: file });
      if (!r.ok) throw await err(r);
      return r.json();
    },
    async list() { const r = await fetch('/api/files', { headers: H() }); if (!r.ok) throw await err(r); return r.json() },
    async delete(id) { const r = await fetch('/api/files/' + encodeURIComponent(id), { method: 'DELETE', headers: H() }); if (!r.ok) throw await err(r) }
  };

  window.claude = {
    use: async name => {
      const admin = await adminP;
      if (name === 'db') return db;
      if (name === 'assets') return admin ? assets : null;
      return null;
    }
  };
})();

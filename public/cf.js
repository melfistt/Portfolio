/* Conecta la página con el servidor (Cloudflare).
   - Visitantes: solo leen el portfolio.
   - Vos: entrás con  tusitio/editar  (o tusitio/?editar) y la contraseña. Para salir: tusitio/?salir  */
(() => {
  const KEY = 'pf_pass';
  let pass = null;
  try { pass = localStorage.getItem(KEY) } catch (e) {}
  const q = new URLSearchParams(location.search);
  const clean = () => history.replaceState(null, '', location.pathname + location.hash);

  if (q.has('salir')) { try { localStorage.removeItem(KEY) } catch (e) {} pass = null; clean() }

  const check = async p => { try { return (await fetch('/api/check', { headers: { 'x-admin': p } })).ok } catch (e) { return false } };

  const wantsLogin = q.has('editar') || /^\/editar\/?$/.test(location.pathname);

  // Cajita para poner la contraseña (en vez del cartel del navegador)
  const askPass = () => new Promise(res => {
    const show = () => {
      const box = document.createElement('div');
      box.innerHTML = `<form style="position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.7);font:16px system-ui,sans-serif">
        <div style="background:#03123a;color:#f5f1c4;border:2px solid #ff2b2b;border-radius:10px;padding:24px;width:min(90vw,340px);display:flex;flex-direction:column;gap:12px">
          <b style="font-size:18px">Entrar al editor</b>
          <input type="password" autocomplete="current-password" placeholder="Contraseña" style="font-size:16px;padding:10px;border-radius:6px;border:1px solid #555;background:#111;color:#fff">
          <span class="msg" style="color:#ff6b6b;font-size:14px;min-height:1em"></span>
          <div style="display:flex;gap:8px;justify-content:flex-end">
            <button type="button" class="no" style="padding:10px 14px;border-radius:6px;border:1px solid #555;background:none;color:#f5f1c4;cursor:pointer">Cancelar</button>
            <button type="submit" style="padding:10px 14px;border-radius:6px;border:0;background:#ff2b2b;color:#fff;font-weight:700;cursor:pointer">Entrar</button>
          </div></div></form>`;
      document.body.append(box);
      const form = box.querySelector('form'), inp = box.querySelector('input'), msg = box.querySelector('.msg');
      inp.focus();
      box.querySelector('.no').onclick = () => { box.remove(); res(null) };
      form.onsubmit = async e => {
        e.preventDefault(); msg.textContent = 'Revisando…';
        const p = inp.value;
        const r = await fetch('/api/check', { headers: { 'x-admin': p } }).catch(() => null);
        if (r && r.ok) { box.remove(); res(p) }
        else if (r && r.status === 401) msg.textContent = 'Contraseña incorrecta';
        else msg.textContent = 'No se pudo conectar con el servidor' + (r ? ` (${r.status})` : '');
      };
    };
    if (document.body) show(); else addEventListener('DOMContentLoaded', show);
  });

  const adminP = (async () => {
    if (wantsLogin) {
      history.replaceState(null, '', '/' + location.hash);
      const p = await askPass();
      if (p) { pass = p; try { localStorage.setItem(KEY, p) } catch (e) {} }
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
      const r = await fetch('/api/files?type=' + encodeURIComponent(file.type || 'application/octet-stream') + '&name=' + encodeURIComponent(file.name || ''), { method: 'PUT', headers: H(), body: file });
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

// API del portfolio: datos del editor (D1) y archivos (R2 o Cloudinary).
// Variables en Cloudflare Pages > Settings:
//   DB                (binding D1)        obligatorio
//   ADMIN_PASSWORD    (secreto)           obligatorio, contraseña del editor
//   FILES             (binding R2)        opcional, para guardar archivos en R2
//   CLOUDINARY_CLOUD, CLOUDINARY_KEY, CLOUDINARY_SECRET   opcional, si no usás R2

const R2_MAX = 10 * 1024 ** 3; // 10 GB gratis de R2
let tableReady = false;

const json = (o, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const isAdmin = (req, env) => !!env.ADMIN_PASSWORD && req.headers.get('x-admin') === env.ADMIN_PASSWORD;
const hasCld = env => !!(env.CLOUDINARY_CLOUD && env.CLOUDINARY_KEY && env.CLOUDINARY_SECRET);

async function init(env) {
  if (tableReady) return;
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER, PRIMARY KEY (col, id))'
  ).run();
  tableReady = true;
}

// La primera vez carga lo que armaste en el prototipo (public/seed.json)
async function seedIfNeeded(env, req) {
  const done = await env.DB.prepare("SELECT 1 FROM docs WHERE col='_meta' AND id='seeded'").first();
  if (done) return;
  const r = await env.ASSETS.fetch(new URL('/seed.json', req.url));
  if (r.ok) {
    const seed = await r.json(), st = [];
    for (const [col, docs] of Object.entries(seed))
      for (const d of docs)
        st.push(env.DB.prepare('INSERT OR IGNORE INTO docs (col, id, data, updated) VALUES (?, ?, ?, ?)').bind(col, d.id, JSON.stringify(d.data), Date.now()));
    for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
  }
  await env.DB.prepare("INSERT OR REPLACE INTO docs (col, id, data, updated) VALUES ('_meta', 'seeded', '{}', ?)").bind(Date.now()).run();
}

/* ---------- Cloudinary ---------- */
const b64u = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const cldId = (type, publicId, url) => 'c_' + b64u(JSON.stringify([type, publicId, url]));
async function sha1hex(s) {
  const h = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function signed(env, params) {
  const ts = Math.floor(Date.now() / 1000);
  const p = { ...params, timestamp: ts };
  const str = Object.keys(p).sort().map(k => `${k}=${p[k]}`).join('&');
  const fd = new FormData();
  for (const [k, v] of Object.entries(p)) fd.append(k, String(v));
  fd.append('api_key', env.CLOUDINARY_KEY);
  fd.append('signature', await sha1hex(str + env.CLOUDINARY_SECRET));
  return fd;
}
const cldAuth = env => 'Basic ' + btoa(env.CLOUDINARY_KEY + ':' + env.CLOUDINARY_SECRET);
function decodeCld(id) {
  const s = id.slice(2).replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(decodeURIComponent(escape(atob(s + '==='.slice((s.length + 3) % 4)))));
}

export async function apiHandler({ request: req, env, params }) {
  const p = params.path || [], m = req.method;
  if (!env.DB) return json({ error: 'Falta conectar la base de datos (binding DB)' }, 500);
  await init(env);

  if (p[0] === 'check') return isAdmin(req, env) ? json({ ok: true }) : json({ ok: false }, 401);
  if (p[0] === 'config') return json({ store: env.FILES ? 'r2' : hasCld(env) ? 'cloudinary' : 'none' });

  /* ----- datos del editor ----- */
  if (p[0] === 'data') {
    const col = p[1], id = p[2];
    if (!col || !/^[\w-]+$/.test(col) || col === '_meta') return json({ error: 'colección inválida' }, 400);
    if (m === 'GET' && !id) {
      await seedIfNeeded(env, req);
      const { results } = await env.DB.prepare('SELECT id, data FROM docs WHERE col = ?').bind(col).all();
      return json({ docs: results.map(r => ({ id: r.id, data: JSON.parse(r.data) })) });
    }
    if (!isAdmin(req, env)) return json({ error: 'no autorizado' }, 401);
    if (!id || !/^[\w.~:@+-]+$/.test(id)) return json({ error: 'id inválido' }, 400);
    if (m === 'PUT') {
      const body = await req.text();
      if (body.length > 256 * 1024) return json({ error: 'documento muy grande' }, 413);
      try { JSON.parse(body) } catch { return json({ error: 'JSON inválido' }, 400) }
      await env.DB.prepare('INSERT OR REPLACE INTO docs (col, id, data, updated) VALUES (?, ?, ?, ?)').bind(col, id, body, Date.now()).run();
      return json({ ok: true });
    }
    if (m === 'DELETE') {
      await env.DB.prepare('DELETE FROM docs WHERE col = ? AND id = ?').bind(col, id).run();
      return json({ ok: true });
    }
    return json({ error: 'método no permitido' }, 405);
  }

  /* ----- archivos ----- */
  if (p[0] === 'files') {
    if (!isAdmin(req, env)) return json({ error: 'no autorizado' }, 401);

    if (env.FILES) {
      const list = async () => {
        const out = []; let cursor;
        do {
          const r = await env.FILES.list({ cursor, include: ['httpMetadata', 'customMetadata'] });
          for (const o of r.objects) out.push({ id: o.key, sizeBytes: o.size, contentType: o.httpMetadata?.contentType || '', name: o.customMetadata?.name || '', uploaded: o.uploaded });
          cursor = r.truncated ? r.cursor : null;
        } while (cursor);
        return out;
      };
      if (m === 'PUT') {
        const sp = new URL(req.url).searchParams;
        const type = sp.get('type') || req.headers.get('content-type') || 'application/octet-stream';
        const name = (sp.get('name') || '').slice(0, 200);
        const len = +req.headers.get('content-length') || 0;
        const used = (await list()).reduce((t, a) => t + a.sizeBytes, 0);
        if (used + len > R2_MAX) return json({ error: 'No queda espacio (10 GB)' }, 413);
        const id = crypto.randomUUID().replace(/-/g, '');
        const obj = await env.FILES.put(id, req.body, { httpMetadata: { contentType: type }, customMetadata: { name } });
        return json({ id, url: '/_blob/' + id, sizeBytes: obj.size, contentType: type, name });
      }
      if (m === 'GET') {
        const assets = await list();
        return json({ assets, usage: { bytes: assets.reduce((t, a) => t + a.sizeBytes, 0), maxBytes: R2_MAX } });
      }
      if (m === 'DELETE' && p[1]) { await env.FILES.delete(p[1]); return json({ ok: true }) }
      return json({ error: 'método no permitido' }, 405);
    }

    if (hasCld(env)) {
      const base = `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD}`;
      if (m === 'PUT') {
        const type = new URL(req.url).searchParams.get('type') || 'application/octet-stream';
        const fd = await signed(env, { folder: 'portfolio' });
        fd.append('file', new Blob([await req.arrayBuffer()], { type }));
        const r = await fetch(`${base}/auto/upload`, { method: 'POST', body: fd });
        const j = await r.json();
        if (!r.ok) return json({ error: j.error?.message || 'Cloudinary rechazó el archivo' }, 502);
        return json({ id: cldId(j.resource_type, j.public_id, j.secure_url), url: j.secure_url, sizeBytes: j.bytes, contentType: type });
      }
      if (m === 'GET') {
        const assets = [];
        for (const t of ['image', 'video', 'raw']) {
          let cursor = '';
          do {
            const r = await fetch(`${base}/resources/${t}?type=upload&prefix=portfolio/&max_results=500${cursor ? '&next_cursor=' + cursor : ''}`, { headers: { Authorization: cldAuth(env) } });
            if (!r.ok) break;
            const j = await r.json();
            for (const x of j.resources || []) assets.push({ id: cldId(t, x.public_id, x.secure_url), sizeBytes: x.bytes, contentType: t + '/' + x.format, name: x.display_name || x.public_id.split('/').pop(), uploaded: x.created_at });
            cursor = j.next_cursor || '';
          } while (cursor);
        }
        return json({ assets, usage: { bytes: assets.reduce((t, a) => t + a.sizeBytes, 0), maxBytes: 0 } });
      }
      if (m === 'DELETE' && p[1]) {
        const [t, publicId] = decodeCld(p[1]);
        const fd = await signed(env, { public_id: publicId });
        await fetch(`${base}/${t}/destroy`, { method: 'POST', body: fd });
        return json({ ok: true });
      }
      return json({ error: 'método no permitido' }, 405);
    }

    return json({ error: 'No hay dónde guardar archivos: conectá R2 (FILES) o Cloudinary' }, 500);
  }

  return json({ error: 'no encontrado' }, 404);
}

// Sirve los archivos subidos desde el editor.
// R2: los entrega directo (con soporte de rangos para que los videos se puedan adelantar).
// Cloudinary (ids que empiezan con "c_"): redirige al archivo en Cloudinary.

function decodeCld(id) {
  const s = id.slice(2).replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(decodeURIComponent(escape(atob(s + '==='.slice((s.length + 3) % 4)))));
}

export async function onRequestGet({ request, env, params }) {
  const id = params.id;

  if (id.startsWith('c_')) {
    try {
      const [, , url] = decodeCld(id);
      if (/^https:\/\/res\.cloudinary\.com\//.test(url)) return Response.redirect(url, 301);
    } catch {}
    return new Response('No encontrado', { status: 404 });
  }

  if (!env.FILES) return new Response('No encontrado', { status: 404 });

  const range = request.headers.get('range');
  let opts = {};
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      const start = m[1] ? +m[1] : undefined, end = m[2] ? +m[2] : undefined;
      if (start !== undefined) opts.range = end !== undefined ? { offset: start, length: end - start + 1 } : { offset: start };
      else if (end !== undefined) opts.range = { suffix: end };
    }
  }
  const obj = await env.FILES.get(id, opts);
  if (!obj) return new Response('No encontrado', { status: 404 });

  const h = new Headers();
  obj.writeHttpMetadata(h);
  h.set('etag', obj.httpEtag);
  h.set('accept-ranges', 'bytes');
  h.set('cache-control', 'public, max-age=31536000, immutable');

  if (opts.range && obj.range) {
    const off = obj.range.offset ?? (obj.size - obj.range.suffix);
    const len = obj.range.length ?? (obj.size - off);
    h.set('content-range', `bytes ${off}-${off + len - 1}/${obj.size}`);
    h.set('content-length', String(len));
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('content-length', String(obj.size));
  return new Response(obj.body, { headers: h });
}

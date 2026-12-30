// Punto de entrada del Worker: /api/* y /_blob/* los maneja el código,
// todo lo demás son los archivos de /public (la página y las imágenes).
import { apiHandler } from './api.js';
import { blobHandler } from './blob.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    try {
      if (parts[0] === 'api') return await apiHandler({ request, env, params: { path: parts.slice(1) } });
      if (parts[0] === '_blob' && parts[1] && request.method === 'GET') return await blobHandler({ request, env, params: { id: parts[1] } });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e && e.message || e) }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
    if (parts.length === 1 && parts[0] === 'editar') return env.ASSETS.fetch(new Request(new URL('/', url), request));
    return env.ASSETS.fetch(request);
  }
};

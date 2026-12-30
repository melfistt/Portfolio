# Portfolio Melfist

Sitio de Delfina Moldes. Cloudflare Worker con archivos estáticos.

- `public/` → la página (`index.html`), las imágenes migradas del prototipo (`media/`) y los datos iniciales (`seed.json`).
- `src/` → el Worker: `api.js` guarda y lee capas, proyectos y archivos; `blob.js` entrega los archivos subidos.
- `wrangler.jsonc` → conexiones con la base D1 (`DB`) y el bucket R2 (`FILES`).

## Editar
- Entrá a `https://<tu-sitio>.pages.dev/?editar` y poné la contraseña.
- Para cerrar sesión: `https://<tu-sitio>.pages.dev/?salir`.

## Configuración en Cloudflare
- Las conexiones (D1 y R2) están en `wrangler.jsonc`.
- La contraseña del editor va como secreto `ADMIN_PASSWORD` en el Worker → Settings → Variables and Secrets.

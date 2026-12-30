# Portfolio Melfist

Sitio de Delfina Moldes. Página estática + funciones de Cloudflare Pages.

- `public/` → la página (`index.html`), las imágenes migradas del prototipo (`media/`) y los datos iniciales (`seed.json`).
- `functions/api/` → guarda y lee las capas y proyectos (base de datos D1) y los archivos (R2 o Cloudinary).
- `functions/_blob/` → entrega los archivos subidos desde el editor.

## Editar
- Entrá a `https://<tu-sitio>.pages.dev/?editar` y poné la contraseña.
- Para cerrar sesión: `https://<tu-sitio>.pages.dev/?salir`.

## Configuración en Cloudflare (Pages → tu proyecto → Settings)
- **Build**: framework *None*, build command vacío, output directory `public`.
- **Bindings**:
  - D1 database → nombre de variable `DB`
  - R2 bucket → nombre de variable `FILES` (opcional, necesita medio de pago cargado)
- **Variables y secretos**:
  - `ADMIN_PASSWORD` (secreto): la contraseña del editor
  - Si no usás R2: `CLOUDINARY_CLOUD`, `CLOUDINARY_KEY`, `CLOUDINARY_SECRET` (secretos)

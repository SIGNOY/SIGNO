# Signo Consultorio — instrucciones para Claude

Programa de una sola página (HTML autocontenido) del Dr. Yassir Dumani (Signo · Medicina Integral, Guayaquil). Publicado con GitHub Pages en la raíz de este repo.

- **No editar `index.html` a mano.** Se genera: `python3 fuente/app/build.py` → crea `fuente/app/Signo Consultorio.html`; copiarlo a `index.html` en la raíz.
- Después de cada cambio: actualizar la versión en `sw.js` (const CACHE) para que los equipos reciban la nueva versión, y probar con Playwright (Chromium en /opt/pw-browsers/chromium).
- Fuentes: `fuente/app/` (template.html, atencion.js, ficha.js, growth.js, sive.js, xlsx.js, labcat.js (cartera de exámenes e indicaciones), lab.js, send.js, build.py), `fuente/msp/` (msp.js motor de formularios, gen.py genera forms.json desde las plantillas oficiales `src/*.xlsx`), `fuente/who/growth.json` (LMS OMS).
- Los datos de pacientes viven solo en localStorage (clave `signo_consultorio_v1`) del navegador; nunca subir datos de pacientes al repo. Mantener compatibilidad hacia atrás del formato de datos.
- Usuario hispanohablante, médico, no programador: explicar en español sencillo.
- Librerías en `fuente/app/vendor/package/` (no se suben al repo): `qrcode.js` (qrcode-generator, el mismo que va dentro de index.html), `html2canvas.min.js` (html2canvas 1.4.1) y `jspdf.umd.min.js` (jsPDF 4.2.1). Si faltan: `npm i qrcode-generator html2canvas jspdf` y copiar desde node_modules (el qrcode se puede extraer del index.html publicado).
- PDF en el celular (send.js): en iPhone/iPad «Imprimir / Guardar PDF» y «WhatsApp/Correo» generan el PDF dentro de la app (html2canvas + jsPDF) y abren el menú «Compartir». `pdfFix` cambia `zoom` y `writing-mode` (que html2canvas no entiende) en la copia de los formularios MSP.

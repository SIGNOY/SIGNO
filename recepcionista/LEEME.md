# Asistente IA de Signo (WhatsApp) — modo asistente

El número de Signo (096 841 8680) sigue en la app WhatsApp Business del Dr. Dumani. El asistente solo ayuda:

- **Si el Dr. no responde en 3 minutos**, el asistente atiende al paciente (datos, precio, ubicación) y le avisa al Dr. en su número personal.
- **En cuanto el Dr. escribe en ese chat desde la app**, el asistente se retira de esa conversación por 24 h.
- **Palabras de alarma** (falta de aire, dolor de pecho, desmayo, convulsión…): aviso inmediato y **llamada** al celular del Dr., aunque él ya esté atendiendo.
- Desde su número personal, el Dr. puede escribir al 096: `apagar bot`, `encender bot`, `estado`.
- Instrucciones, precios y tono: `src/prompt.js`. Minutos de espera: variable `ESPERA_MIN`.

## Piezas
- **Telnyx** con **coexistencia** de WhatsApp (el número sigue en la app). Webhook: `https://signo-recepcionista.yassirjosue.workers.dev/?k=WEBHOOK_KEY`.
- **Cloudflare Worker** `signo-recepcionista` + KV `signo-kv` + **Cron Trigger** cada minuto (`* * * * *`).
- **Claude API** (Haiku 5.5).

## Variables (Cloudflare → Settings → Variables and secrets)
Secretos (los pone el Dr.): `TELNYX_API_KEY`, `ANTHROPIC_API_KEY`, `WEBHOOK_KEY`.
Opcionales: `TELNYX_CONNECTION_ID` y `ALERTA_DESDE` (número de voz de Telnyx para la llamada de alarma), `NTFY_TEMA` (alerta urgente por la app ntfy), `ESPERA_MIN` (por defecto 3).
Plantilla de WhatsApp `aviso_medico` (Utilidad): `Aviso de Signo: {{1}}` — para avisos cuando el Dr. no ha escrito al 096 en 24 h.

## Despliegue
`worker.js` es el archivo único que se pega en el editor de Cloudflare (contiene `src/prompt.js` + `src/index.js`).

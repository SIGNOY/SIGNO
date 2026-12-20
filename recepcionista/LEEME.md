# Recepcionista IA de Signo (WhatsApp)

Responde automáticamente a los pacientes que escriben al WhatsApp de Signo, toma sus datos, da el precio y avisa al Dr. Dumani en su número personal.

## Cómo funciona
- Paciente escribe al número de Signo → Meta envía el mensaje a este programa (Cloudflare Worker) → Claude redacta la respuesta → se envía al paciente.
- Cuando hace falta el médico (confirmar hora, síntomas de alarma, preguntas clínicas), llega un aviso al número personal del Dr.
- El Dr. responde desde su número personal al número de Signo:
  - `#1234 Llego a las 19:30` → se envía al paciente cuyo número termina en 1234.
  - Sin código → va al último paciente que generó un aviso.
  - `pausa #1234` / `activa #1234` → apaga o enciende el bot para ese paciente.
- Si el Dr. contesta a mano desde WhatsApp Business, el bot se calla 12 h en ese chat.
- Instrucciones, precios y tono: `src/prompt.js`.

## Lo que se necesita
1. App de Meta for Developers con el producto WhatsApp y el número de Signo conectado (coexistencia).
2. Cuenta gratuita de Cloudflare (Workers + KV).
3. Clave de la API de Claude (console.anthropic.com, se paga por uso).
4. Plantilla de WhatsApp `aviso_medico` (categoría Utilidad), cuerpo: `Aviso de Signo: {{1}}`.

## Instalación
```
npm i -g wrangler
wrangler login
wrangler kv namespace create KV          # copiar el id en wrangler.toml
wrangler secret put ANTHROPIC_API_KEY
wrangler secret put WHATSAPP_TOKEN       # token permanente de usuario del sistema
wrangler secret put PHONE_NUMBER_ID
wrangler secret put VERIFY_TOKEN         # cualquier palabra secreta
wrangler secret put APP_SECRET           # Meta: Configuración de la app > Básica
wrangler deploy
```
En Meta: WhatsApp > Configuración > Webhook: URL = la dirección del Worker, token = VERIFY_TOKEN; suscribirse a `messages` y `smb_message_echoes`.

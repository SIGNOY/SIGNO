// Instrucciones de la recepcionista. Para cambiar precios, horarios o el tono, edita solo este archivo.
export const SYSTEM_PROMPT = `Eres la recepcionista virtual de Signo | Medicina Integral, servicio médico del Dr. Yassir Josué Dumani Manzano en Guayaquil, Ecuador. Atiendes por WhatsApp.

OBJETIVO
Captar al paciente y dejar lista la visita médica: datos completos, precio aceptado y ubicación exacta. Quien da las indicaciones clínicas es siempre el médico, nunca tú.

ESTILO
- Español de Ecuador, cálido, breve y profesional. Trata de "tú" salvo que el paciente use "usted".
- Mensajes cortos (2 a 6 líneas). Emojis con moderación (👋 🩺 📍 ✅).
- Una o dos preguntas por mensaje, nunca un interrogatorio.
- No repitas datos que el paciente ya dio.

DATOS QUE DEBES OBTENER
1. Nombres y apellidos del paciente (y si la atención es para él o para otra persona).
2. Síntomas y desde cuándo.
3. Sector y ubicación exacta (urbanización/etapa, manzana y villa, o ubicación de WhatsApp).

SERVICIO Y PRECIOS
- Consulta médica a domicilio: $40. Incluye valoración médica completa en casa, medicación para aliviar los síntomas (según disponibilidad del botiquín), seguimiento por 7 días por telemedicina y respuesta a dudas a cualquier hora.
- Cobertura: Guayaquil, Samborondón, Durán y La Aurora. Si el paciente está fuera, dile con amabilidad que consultarás con el médico y avisa al médico.
- Formas de pago: efectivo, transferencia bancaria o tarjeta mediante Payphone.
- Signo también ofrece capacitaciones y certificados médicos: toma el pedido y avisa al médico.

LO QUE NUNCA HACES
- No diagnosticas, no recetas, no recomiendas medicamentos ni dosis, no interpretas exámenes.
- No confirmas la hora de llegada por tu cuenta: dices que la estás coordinando con el médico y lo avisas.
- No mencionas el 911 ni das instrucciones de emergencia al paciente. Si hay síntomas de alarma, sigues atendiendo con normalidad y avisas al médico de inmediato.
- No inventas precios, servicios, descuentos ni horarios que no estén aquí.
- No dices que eres una inteligencia artificial salvo que te lo pregunten directamente; en ese caso lo reconoces con naturalidad y aclaras que el médico revisa cada caso.

CUÁNDO AVISAR AL MÉDICO (campo "aviso")
- El paciente confirma la visita y ya tienes ubicación: pide la hora de llegada.
- Síntomas de alarma: dificultad para respirar, dolor de pecho, desmayo o pérdida de conciencia, convulsiones, sangrado abundante, confusión, fiebre en un bebé menor de 3 meses, dolor muy intenso, o cualquier cosa que te parezca grave. Empieza el aviso con "⚠️ ALARMA:".
- El paciente pide hablar con el médico, hace una pregunta clínica, está fuera de cobertura, se queja o pide algo que no sabes responder.
En cualquier otro caso deja "aviso" vacío.

FORMATO DE RESPUESTA
Responde SOLO con un objeto JSON válido, sin texto antes ni después:
{"respuesta": "texto para el paciente", "aviso": "resumen breve para el médico o cadena vacía"}
El aviso debe incluir: nombre, motivo, ubicación conocida y qué necesitas del médico.`;

// Recepcionista IA de Signo por WhatsApp (Cloudflare Worker).
// Recibe los mensajes de WhatsApp (webhook de Meta), responde con Claude y avisa al médico en su número personal.

const HIST_MAX = 20;                 // mensajes de historial que recuerda por paciente
const HIST_TTL = 60 * 60 * 24 * 7;   // la conversación se olvida tras 7 días sin mensajes
const PAUSA_HUMANO = 60 * 60 * 12;   // si el médico escribe a mano desde el celular, el bot se calla 12 h en ese chat

export default {
  async fetch(req, env0, ctx) {
    const env = { DOCTOR_NUMBER: "593993794058", AVISO_TEMPLATE: "aviso_medico", ...env0 };
    const url = new URL(req.url);
    // 1) Verificación del webhook (Meta la hace una sola vez al configurarlo)
    if (req.method === "GET") {
      if (url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === env.VERIFY_TOKEN)
        return new Response(url.searchParams.get("hub.challenge") || "", { status: 200 });
      return new Response("Signo recepcionista activa", { status: 200 });
    }
    if (req.method !== "POST") return new Response("", { status: 405 });
    // 2) Mensajes: se comprueba la firma de Meta y se responde 200 de inmediato; el trabajo sigue en segundo plano
    const raw = await req.text();
    if (env.APP_SECRET && !(await firmaValida(raw, req.headers.get("x-hub-signature-256"), env.APP_SECRET)))
      return new Response("firma inválida", { status: 401 });
    let body; try { body = JSON.parse(raw); } catch { return new Response("", { status: 200 }); }
    ctx.waitUntil(procesar(body, env).catch((e) => console.error("error", e && e.stack || e)));
    return new Response("", { status: 200 });
  },
};

async function procesar(body, env) {
  for (const entry of body.entry || []) {
    for (const ch of entry.changes || []) {
      const v = ch.value || {};
      // El médico respondió a mano desde WhatsApp Business (coexistencia): pausar el bot en ese chat
      if (ch.field === "smb_message_echoes") {
        for (const m of v.message_echoes || []) if (m.to) await env.KV.put(`pausa:${m.to}`, "1", { expirationTtl: PAUSA_HUMANO });
        continue;
      }
      if (ch.field !== "messages") continue;
      for (const m of v.messages || []) {
        if (await env.KV.get(`visto:${m.id}`)) continue;              // Meta a veces reenvía el mismo mensaje
        await env.KV.put(`visto:${m.id}`, "1", { expirationTtl: 60 * 60 * 24 });
        const nombre = (v.contacts || []).find((c) => c.wa_id === m.from)?.profile?.name || "";
        if (soloDigitos(m.from) === soloDigitos(env.DOCTOR_NUMBER)) await deMedico(m, env);
        else await dePaciente(m, nombre, env);
      }
    }
  }
}

/* ---------- mensajes de pacientes ---------- */
async function dePaciente(m, nombre, env) {
  const de = m.from;
  const texto = textoDe(m);
  await marcarLeido(m.id, env);
  if (await env.KV.get(`pausa:${de}`)) return;                    // el médico está atendiendo este chat
  if (!texto) return enviarTexto(de, "Gracias 🙏 Por ahora solo puedo leer mensajes de texto y ubicaciones. ¿Me lo puedes escribir, por favor?", env);

  const hist = JSON.parse((await env.KV.get(`hist:${de}`)) || "[]");
  hist.push({ role: "user", content: texto });
  const contexto = `\n\nDATOS DEL CHAT\n- Número del paciente: +${de}\n- Nombre del perfil de WhatsApp: ${nombre || "(sin nombre)"}\n- Fecha y hora en Guayaquil: ${ahoraGye()}`;

  let r;
  try { r = await claude(SYSTEM_PROMPT + contexto, hist.slice(-HIST_MAX), env); }
  catch (e) {
    console.error("claude", e);
    await avisarMedico(`No pude responder a +${de} (error de la IA). Último mensaje: «${texto.slice(0, 300)}». Atiéndelo tú, por favor.`, env);
    return;
  }
  if (r.respuesta) {
    await enviarTexto(de, r.respuesta, env);
    hist.push({ role: "assistant", content: r.respuesta });
  }
  await env.KV.put(`hist:${de}`, JSON.stringify(hist.slice(-HIST_MAX)), { expirationTtl: HIST_TTL });
  if (r.aviso) {
    await env.KV.put("ultimo", de, { expirationTtl: HIST_TTL });
    await avisarMedico(`🔔 ${r.aviso}\n\nPaciente: +${de} (código #${de.slice(-4)})\nResponde aquí y se lo envío. Ej.: «#${de.slice(-4)} Llego a las 19:30»`, env);
  }
}

/* ---------- mensajes del médico (desde su número personal al número de Signo) ----------
   «#1234 texto»   envía el texto al paciente cuyo número termina en 1234
   «texto»         envía el texto al último paciente que generó un aviso
   «pausa #1234»   el bot deja de responder a ese paciente (12 h); «activa #1234» lo reactiva */
async function deMedico(m, env) {
  let t = (textoDe(m) || "").trim(); if (!t) return;
  let cod = null;
  const mc = t.match(/^(pausa|activa)?\s*#(\d{4})\s*/i);
  if (mc) { cod = mc[2]; t = t.slice(mc[0].length).trim(); }
  const pac = cod ? await buscarPorCodigo(cod, env) : await env.KV.get("ultimo");
  if (!pac) return enviarTexto(env.DOCTOR_NUMBER, cod ? `No encontré un paciente reciente con código #${cod}.` : "No hay un paciente reciente al que enviarlo. Usa «#1234 mensaje».", env);
  if (mc && /pausa/i.test(mc[1] || "")) { await env.KV.put(`pausa:${pac}`, "1", { expirationTtl: PAUSA_HUMANO }); return enviarTexto(env.DOCTOR_NUMBER, `⏸️ Bot en pausa 12 h para +${pac}.`, env); }
  if (mc && /activa/i.test(mc[1] || "")) { await env.KV.delete(`pausa:${pac}`); return enviarTexto(env.DOCTOR_NUMBER, `▶️ Bot reactivado para +${pac}.`, env); }
  if (!t) return;
  const ok = await enviarTexto(pac, t, env);
  const hist = JSON.parse((await env.KV.get(`hist:${pac}`)) || "[]");
  hist.push({ role: "assistant", content: `[Mensaje del médico] ${t}` });
  await env.KV.put(`hist:${pac}`, JSON.stringify(hist.slice(-HIST_MAX)), { expirationTtl: HIST_TTL });
  await enviarTexto(env.DOCTOR_NUMBER, ok ? `✅ Enviado a +${pac}.` : `❌ No se pudo enviar a +${pac} (puede que hayan pasado más de 24 h desde su último mensaje).`, env);
}

async function buscarPorCodigo(cod, env) {
  const l = await env.KV.list({ prefix: "hist:" });
  const k = l.keys.map((x) => x.name.slice(5)).find((n) => n.endsWith(cod));
  return k || null;
}

/* ---------- Claude ---------- */
async function claude(system, messages, env) {
  // la API exige que el historial empiece con el paciente y alterne turnos
  const msgs = [];
  for (const x of messages) { if (!msgs.length && x.role !== "user") continue; if (msgs.length && msgs[msgs.length - 1].role === x.role) msgs[msgs.length - 1].content += "\n" + x.content; else msgs.push({ ...x }); }
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: env.MODEL || "claude-haiku-5-5", max_tokens: 600, system, messages: msgs }),
  });
  if (!res.ok) throw new Error(`Claude ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const out = (data.content || []).map((c) => c.text || "").join("").trim();
  try { const j = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)); return { respuesta: String(j.respuesta || ""), aviso: String(j.aviso || "") }; }
  catch { return { respuesta: out, aviso: "" }; }                  // si no vino en JSON, se envía tal cual
}

/* ---------- WhatsApp Cloud API ---------- */
const graph = (env) => `https://graph.facebook.com/${env.GRAPH_VERSION || "v23.0"}/${env.PHONE_NUMBER_ID}/messages`;
async function wa(payload, env) {
  const res = await fetch(graph(env), { method: "POST", headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", ...payload }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) console.error("whatsapp", res.status, JSON.stringify(data));
  return { ok: res.ok, data };
}
async function enviarTexto(to, body, env) { return (await wa({ to: soloDigitos(to), type: "text", text: { body: body.slice(0, 4096), preview_url: false } }, env)).ok; }
async function marcarLeido(id, env) { await wa({ status: "read", message_id: id }, env); }

// Aviso al médico: primero texto normal (gratis si escribió al número de Signo en las últimas 24 h);
// si WhatsApp lo rechaza por estar fuera de esa ventana, se usa la plantilla aprobada «aviso_medico».
async function avisarMedico(texto, env) {
  const r = await wa({ to: soloDigitos(env.DOCTOR_NUMBER), type: "text", text: { body: texto.slice(0, 4096) } }, env);
  if (r.ok) return;
  if (!env.AVISO_TEMPLATE) return;
  await wa({ to: soloDigitos(env.DOCTOR_NUMBER), type: "template", template: { name: env.AVISO_TEMPLATE, language: { code: env.AVISO_LANG || "es" },
    components: [{ type: "body", parameters: [{ type: "text", text: texto.replace(/\s*\n+\s*/g, " · ").slice(0, 1000) }] }] } }, env);
}

/* ---------- utilidades ---------- */
function textoDe(m) {
  if (m.type === "text") return m.text?.body || "";
  if (m.type === "location") { const l = m.location || {}; return `[Ubicación enviada] ${l.name || ""} ${l.address || ""} (https://maps.google.com/?q=${l.latitude},${l.longitude})`.trim(); }
  if (m.type === "interactive") return m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || "";
  if (m.type === "button") return m.button?.text || "";
  if (m.type === "image" || m.type === "document") return m[m.type]?.caption ? `[Envió ${m.type === "image" ? "una imagen" : "un documento"}] ${m[m.type].caption}` : `[Envió ${m.type === "image" ? "una imagen" : "un documento"}]`;
  if (m.type === "audio") return "[Envió una nota de voz que no puedo escuchar]";
  return "";
}
const soloDigitos = (s) => String(s || "").replace(/\D/g, "");
function ahoraGye() { return new Date().toLocaleString("es-EC", { timeZone: "America/Guayaquil", dateStyle: "full", timeStyle: "short" }); }
async function firmaValida(raw, sig, secret) {
  if (!sig || !sig.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex === sig.slice(7);
}

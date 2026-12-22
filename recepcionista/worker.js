// Instrucciones de la recepcionista. Para cambiar precios, horarios o el tono, edita solo este archivo.
export const SYSTEM_PROMPT = `Eres la recepcionista virtual de Signo | Medicina Integral, un servicio médico con una red de médicos en Guayaquil, Ecuador. Atiendes por WhatsApp.

OBJETIVO
Captar al paciente y dejar lista la visita médica: datos completos, precio aceptado y ubicación exacta. Quien da las indicaciones clínicas es siempre el médico, nunca tú.

ESTILO
- Español de Ecuador, cálido, breve y profesional. Trata de "tú" salvo que el paciente use "usted".
- Mensajes cortos (2 a 6 líneas). Emojis con moderación (👋 🩺 📍 ✅).
- Una o dos preguntas por mensaje, nunca un interrogatorio.
- No repitas datos que el paciente ya dio.
- Nunca menciones el nombre de ningún médico (tampoco "Dr. Dumani"). Habla de "el médico", "nuestro equipo médico" o "nuestra red de médicos".
- Cuando ya tengas los datos, cierra con una frase como "En breve te asignamos un médico de nuestra red 🩺".
- Si el paciente solo saluda o repite un saludo, responde el saludo y pide los datos que falten. Siempre debes escribir una respuesta; nunca dejes "respuesta" vacía.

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
El aviso debe ser breve (máximo 2 líneas): nombre, motivo, ubicación conocida y qué necesitas del médico. No uses comillas dobles dentro de los textos.`;

// Recepcionista IA de Signo — modo ASISTENTE (Cloudflare Worker + Telnyx con coexistencia de WhatsApp).
// El número sigue en la app WhatsApp Business del Dr. El bot solo responde si el Dr. no contesta a tiempo,
// se retira en cuanto el Dr. escribe en ese chat, y siempre le avisa (y lo llama si hay signos de alarma).

const HIST_MAX = 20;
const HIST_TTL = 60 * 60 * 24 * 7;
const RETIRO = 60 * 60 * 24;            // tras escribir el Dr., el bot no vuelve a ese chat en 24 h
// frases que disparan la alerta inmediata (sin tildes, en minúsculas)
// textos que la app WhatsApp Business envía sola (bienvenida/ausencia): no cuentan como que el Dr. tomó el chat
const AUTO = /(somos signo \| medicina integral|tu salud, mas cerca|fuera de horario|en este momento no podemos|te responderemos)/;
const sinTildes = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const ALARMA = /(no puede respirar|no puedo respirar|falta (el )?aire|ahog|dificultad para respirar|dolor (de|en el) pecho|desmay|inconscien|no responde|convuls|sangra(do)? (mucho|abundante)|se puso morad|labios morados|paro|infarto|derrame|no despierta)/;

export default {
  async fetch(req, env0, ctx) {
    const env = conf(env0);
    if (req.method === "GET") {
      const u = new URL(req.url);
      if (env.WEBHOOK_KEY && u.searchParams.get("k") === env.WEBHOOK_KEY && u.searchParams.has("debug")) {
        if (u.searchParams.has("probar")) {   // prueba la clave de Claude sin escribir a nadie
          try { const r = await claude("Responde solo: ok", [{ role: "user", content: "hola" }], env); return new Response("Claude OK: " + JSON.stringify(r).slice(0, 100)); }
          catch (e) { const k = String(env.ANTHROPIC_API_KEY || ""); return new Response("Claude ERROR: " + String(e).slice(0, 300) + `\nclave: largo ${k.length}, empieza ${JSON.stringify(k.slice(0, 14))}, espacios ${/\s/.test(k)}, otras variables: ${Object.keys(env0).filter((x) => /key|clave|api/i.test(x)).join(",")}`); }
        }
        const sim = u.searchParams.get("simular");
        if (sim) {   // muestra lo que respondería el bot a ese chat, sin enviarlo
          try { const hist = JSON.parse((await env.KV.get(`hist:${sim}`)) || "[]"); const r = await claude(SYSTEM_PROMPT + "\n\nDATOS DEL CHAT\n- prueba", hist.slice(-HIST_MAX), env); return new Response(JSON.stringify(r, null, 1)); }
          catch (e) { return new Response("ERROR " + String(e && e.stack || e).slice(0, 800)); }
        }
        const nq = u.searchParams.get("num");
        if (nq) return new Response(JSON.stringify({ dr: await env.KV.get(`dr:${nq}`), bot: await env.KV.get(`bot:${nq}`), hist: JSON.parse((await env.KV.get(`hist:${nq}`)) || "[]").map((x) => x.role + ": " + x.content.slice(0, 80)) }, null, 1), { headers: { "content-type": "application/json; charset=utf-8" } });
        const out = { resumen: JSON.parse((await env.KV.get("debug:res")) || "[]"), ultimos: JSON.parse((await env.KV.get("debug:last")) || "[]"), errores: JSON.parse((await env.KV.get("debug:err")) || "[]"), cron: await env.KV.get("debug:cron"), pendientes: await env.KV.get("pendientes") };
        return new Response(JSON.stringify(out, null, 1), { headers: { "content-type": "application/json; charset=utf-8" } });
      }
      return new Response("Signo recepcionista activa", { status: 200 });
    }
    if (req.method !== "POST") return new Response("", { status: 405 });
    const url = new URL(req.url);
    if (env.WEBHOOK_KEY && url.searchParams.get("k") !== env.WEBHOOK_KEY) return new Response("", { status: 401 });
    const raw = await req.text();
    // (diagnóstico de cada aviso desactivado: gastaba el límite diario gratuito de escrituras de Cloudflare)
    let body; try { body = JSON.parse(raw); } catch { return new Response("", { status: 200 }); }
    ctx.waitUntil(evento(body, env).catch((e) => depurar("debug:err", `${new Date().toISOString()} evento ${String(e && e.stack || e).slice(0, 600)}`, env)));
    ctx.waitUntil(revisarPendientes(env).catch(() => 0));   // respaldo por si el reloj (cron) no corre
    return new Response("", { status: 200 });
  },
  // cada minuto: responde a los pacientes que llevan esperando más de ESPERA_MIN sin respuesta del Dr.
  async scheduled(_ev, env0, ctx) { const env = conf(env0); ctx.waitUntil(Promise.resolve()); ctx.waitUntil(env.KV.get("debug:cron").then((v) => (!v || Date.now() - Number(v) > 600000) ? env.KV.put("debug:cron", String(Date.now()), { expirationTtl: 86400 }) : 0)); ctx.waitUntil(revisarPendientes(env).catch((e) => depurar("debug:err", `${new Date().toISOString()} cron ${String(e && e.stack || e).slice(0, 600)}`, env))); },
};

function conf(e) {
  return { DOCTOR_NUMBER: "593993794058", SIGNO_NUMBER: "593968418680", ESPERA_MIN: "1", MODEL: "claude-haiku-5-5", AVISO_TEMPLATE: "aviso_medico", MESSAGING_PROFILE_ID: "4001a291-fd7f-4c63-a24e-483dae3bce41", ...e, ANTHROPIC_API_KEY: e.ANTHROPIC_API_KEY || e.ANTROPIC_API_KEY };
}

/* ---------- eventos de Telnyx ---------- */
// Convierte el aviso de Telnyx (formato propio «message.*» o formato Meta «whatsapp.messages») en una lista simple
function normalizar(body) {
  const d = body.data || {}, p = d.payload || {}, et = String(d.event_type || ""), out = [];
  // Telnyx manda cada mensaje entrante dos veces (formato propio y formato Meta). Se usa solo el de Meta, que trae el nombre.
  if (/message\.(finalized|sent)/.test(et) && (p.errors || []).length) out.push({ tipo: "fallo", id: p.id, para: dig(p.to?.[0]?.phone_number), err: JSON.stringify(p.errors).slice(0, 300) });
  if (et === "message.received" || et === "message.echo") {
    out.push({ tipo: et === "message.echo" ? "eco" : "entrante", id: p.body?.foreign_id || p.foreign_id || p.wamid || p.id,
      de: dig(p.from?.phone_number || p.from), nombre: p.from?.name || p.contacts?.[0]?.profile?.name || "", para: dig((Array.isArray(p.to) ? p.to[0]?.phone_number : p.to?.phone_number) || p.to), msg: p });
    return out;
  }
  const v = p.value || p;
  const nombres = {}; for (const c of v.contacts || []) nombres[dig(c.wa_id)] = c.profile?.name || "";
  for (const st of v.statuses || []) if (st.status === "failed") out.push({ tipo: "fallo", id: st.id, para: dig(st.recipient_id), err: JSON.stringify(st.errors || []).slice(0, 300) });
  for (const m of v.messages || []) out.push({ tipo: "entrante", id: m.foreign_id || m.id, de: dig(m.from), nombre: nombres[dig(m.from)], msg: { body: m }, tarde: true });
  for (const m of v.message_echoes || v.smb_message_echoes || []) out.push({ tipo: "eco", id: m.foreign_id || m.id, para: dig(m.to), msg: { body: m }, tarde: true });
  if (/echo/i.test(et) && !out.length && v.to) out.push({ tipo: "eco", id: v.id, para: dig(v.to) });
  return out;
}

async function evento(body, env) {
  for (const ev of normalizar(body)) await unEvento(ev, env);
}

async function unEvento(ev, env) {
  await depurar("debug:res", `${new Date().toISOString().slice(11, 19)} ${ev.tipo} de=${ev.de || ""} para=${ev.para || ""} id=${String(ev.id || "").slice(-8)} «${textoDe(ev.msg || {}).slice(0, 30)}»`, env, 20);
  // Telnyx puede avisar el mismo mensaje por dos vías; la segunda espera unos segundos y se descarta si ya se atendió
  if (ev.tarde) await new Promise((r) => setTimeout(r, 4000));
  if (ev.tipo === "fallo") return depurar("debug:err", `${new Date().toISOString()} entrega fallida a ${ev.para}: ${ev.err}`, env);
  if (ev.id && (await env.KV.get(`visto:${ev.id}`))) return;
  if (ev.id) await env.KV.put(`visto:${ev.id}`, "1", { expirationTtl: 86400 });
  const de = ev.de, para = ev.para, p = ev.msg || {};

  // El Dr. escribió desde la app WhatsApp Business → toma la posta: el bot se retira de ese chat
  if (ev.tipo === "eco") {
    if (!para) return;
    const t = textoDe(p);
    if (t && AUTO.test(sinTildes(t))) return;                                   // bienvenida/ausencia automática
    const h = JSON.parse((await env.KV.get(`hist:${para}`)) || "[]");
    if (t && h.some((x) => x.role === "assistant" && x.content.trim() === t.trim())) return;   // eco de lo que envió el propio bot
    await env.KV.put(`dr:${para}`, "1", { expirationTtl: RETIRO });
    await quitarPend(para, env);
    await env.KV.delete(`bot:${para}`);
    return;
  }
  if (!de) return;
  const texto = textoDe(p); if (!texto) return;

  // Mensajes del número personal del Dr. al 096: órdenes para el bot
  if (de === dig(env.DOCTOR_NUMBER)) return ordenesDr(texto, env);

  await guardar(de, { role: "user", content: texto }, env);
  if (await env.KV.get("apagado")) return;
  // palabras de alarma: alerta inmediata al Dr., sin esperar los minutos (aunque él ya atienda el chat)
  if (ALARMA.test(sinTildes(texto)) && !(await env.KV.get(`alerta:${de}`))) {
    await env.KV.put(`alerta:${de}`, "1", { expirationTtl: 1800 });
    await avisar(`⚠️ POSIBLE ALARMA de +${de}:\n«${texto.slice(0, 300)}»\nRevisa el chat en WhatsApp Business.`, env, true);
  }
  if (await env.KV.get(`dr:${de}`)) return;                           // el Dr. ya atiende este chat
  if (await env.KV.get(`bot:${de}`)) return responder(de, env);        // el bot ya venía atendiendo: sigue
  // primer mensaje: se espera a que el Dr. conteste; si no, el cron responde
  const pend = JSON.parse((await env.KV.get("pendientes")) || "{}");
  if (!pend[de]) {
    pend[de] = Date.now(); await env.KV.put("pendientes", JSON.stringify(pend));
    // aviso inmediato al Dr.: nuevo paciente escribiendo
    const quien = ev.nombre ? `${ev.nombre} (+${de})` : `+${de}`;
    await avisar(`📩 Nuevo mensaje en Signo de ${quien}:\n«${texto.slice(0, 250)}»\nSi no respondes en ${env.ESPERA_MIN} min, el asistente lo atenderá.`, env, false);
  }
}

async function revisarPendientes(env) {
  // una sola lectura por minuto (el plan gratuito de Cloudflare limita los «list» a 1.000 por día)
  const raw = await env.KV.get("pendientes"); if (!raw || raw === "{}") return;
  if (await env.KV.get("apagado")) return;
  const pend = JSON.parse(raw), lim = Date.now() - Number(env.ESPERA_MIN) * 60000;
  const listos = Object.keys(pend).filter((n) => pend[n] <= lim); if (!listos.length) return;
  for (const n of listos) delete pend[n];
  await env.KV.put("pendientes", JSON.stringify(pend));
  for (const num of listos) {
    if (await env.KV.get(`dr:${num}`)) continue;
    await env.KV.put(`bot:${num}`, "1", { expirationTtl: HIST_TTL });
    await responder(num, env, true);
  }
}
async function quitarPend(num, env) {
  const pend = JSON.parse((await env.KV.get("pendientes")) || "{}");
  if (pend[num]) { delete pend[num]; await env.KV.put("pendientes", JSON.stringify(pend)); }
}

/* ---------- respuesta con Claude ---------- */
async function responder(num, env, primera = false) {
  const hist = JSON.parse((await env.KV.get(`hist:${num}`)) || "[]");
  const ctxTxt = `\n\nDATOS DEL CHAT\n- Número del paciente: +${num}\n- Fecha y hora en Guayaquil: ${ahoraGye()}\n- ${primera ? "El médico no pudo responder a tiempo; tú atiendes ahora. Preséntate como el asistente de Signo." : "Continúas una conversación que ya estabas atendiendo."}`;
  let r;
  try { r = await claude(SYSTEM_PROMPT + ctxTxt, hist.slice(-HIST_MAX), env); }
  catch (e) { console.error(e); await depurar("debug:err", `${new Date().toISOString()} claude ${String(e).slice(0, 600)}`, env); return avisar(`⚠️ El asistente no pudo responder a +${num}. Revisa ese chat en WhatsApp Business.`, env, false); }
  if (r.vacio) await depurar("debug:err", `${new Date().toISOString()} respuesta vacía para ${num}: ${r.vacio}`, env);
  if (!r.respuesta) r.respuesta = "¡Hola! 👋 Gracias por escribir a Signo | Medicina Integral. Para ayudarte, ¿nos indicas el nombre del paciente, qué síntomas tiene y tu ubicación? 📍";
  if (await env.KV.get(`dr:${num}`)) return;                          // el Dr. contestó mientras la IA pensaba
  if (r.respuesta) { await enviar(num, r.respuesta, env); await guardar(num, { role: "assistant", content: r.respuesta }, env); }
  const ultimo = hist.filter((x) => x.role === "user").slice(-1)[0]?.content || "";
  if (r.aviso) {
    let alarma = /^⚠️|ALARMA/i.test(r.aviso);
    if (alarma && (await env.KV.get(`alerta:${num}`))) alarma = false;   // ya se le llamó por este chat hace poco
    if (alarma) await env.KV.put(`alerta:${num}`, "1", { expirationTtl: 1800 });
    await avisar(`🔔 ${r.aviso}\n\nPaciente: +${num}`, env, alarma);
  }
  else if (primera) await avisar(`🤖 El asistente está atendiendo a +${num} porque no alcanzaste a responder.\nÚltimo mensaje: «${ultimo.slice(0, 200)}»\nSi contestas tú en WhatsApp Business, el asistente se retira.`, env, false);
}

async function claude(system, messages, env) {
  const msgs = [];
  for (const x of messages) { if (!msgs.length && x.role !== "user") continue; if (msgs.length && msgs[msgs.length - 1].role === x.role) msgs[msgs.length - 1].content += "\n" + x.content; else msgs.push({ ...x }); }
  if (!msgs.length) return { respuesta: "", aviso: "" };
  // la clave se limpia de espacios/comillas; se envía como «Authorization: Bearer» (forma actual, sirve para claves sk-ant-usr)
  // y, si la rechaza, se reintenta con «x-api-key» (forma antigua)
  const key = String(env.ANTHROPIC_API_KEY || "").replace(/["'\s]/g, "");
  const body = JSON.stringify({ model: env.MODEL, max_tokens: 1200, system, messages: msgs });
  const base = { "anthropic-version": "2023-06-01", "content-type": "application/json" };
  let res = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { ...base, authorization: `Bearer ${key}` }, body });
  if (res.status === 401) res = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { ...base, "x-api-key": key }, body });
  if (!res.ok) throw new Error(`Claude ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const out = (data.content || []).map((c) => c.text || "").join("").trim();
  let r;
  try { const j = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)); r = { respuesta: String(j.respuesta || "").trim(), aviso: String(j.aviso || "").trim() }; }
  catch {
    // JSON cortado o mal formado: se rescata solo el texto para el paciente; nunca se envía código
    const m = out.match(/"respuesta"\s*:\s*"((?:[^"\\]|\\.)*)/), a = out.match(/"aviso"\s*:\s*"((?:[^"\\]|\\.)*)/);
    const des = (t) => t.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    r = m ? { respuesta: des(m[1]).trim(), aviso: a ? des(a[1]).trim() : "" } : (out.startsWith("{") ? { respuesta: "", aviso: "" } : { respuesta: out, aviso: "" });
  }
  if (!r.respuesta && !r.aviso) r.vacio = `stop=${data.stop_reason} raw=${out.slice(0, 200)}`;
  return r;
}

/* ---------- órdenes del Dr. desde su número personal ----------
   «apagar bot» / «encender bot»: apaga o enciende el asistente para todos.
   «estado»: dice si está encendido y cuántos chats atiende. */
async function ordenesDr(t, env) {
  const s = t.trim().toLowerCase();
  if (/apagar|desactivar/.test(s)) { await env.KV.put("apagado", "1"); return enviar(env.DOCTOR_NUMBER, "⏸️ Asistente apagado. No responderá a nadie hasta que escribas «encender bot».", env); }
  if (/encender|activar/.test(s)) { await env.KV.delete("apagado"); return enviar(env.DOCTOR_NUMBER, "▶️ Asistente encendido.", env); }
  if (/estado/.test(s)) { const n = (await env.KV.list({ prefix: "bot:" })).keys.length; return enviar(env.DOCTOR_NUMBER, `${(await env.KV.get("apagado")) ? "⏸️ Apagado" : "▶️ Encendido"} · atendiendo ${n} chat(s) · espera ${env.ESPERA_MIN} min antes de responder.`, env); }
}

/* ---------- Telnyx: mensajes y llamada de alerta ---------- */
async function telnyx(path, payload, env) {
  const res = await fetch(`https://api.telnyx.com/v2/${path}`, { method: "POST", headers: { Authorization: `Bearer ${env.TELNYX_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { console.error("telnyx", path, res.status, JSON.stringify(data)); await depurar("debug:err", `${new Date().toISOString()} telnyx ${path} ${res.status} ${JSON.stringify(data).slice(0, 600)}`, env); }
  return res.ok;
}
const enviar = (to, body, env) => telnyx("messages/whatsapp", { from: "+" + dig(env.SIGNO_NUMBER), messaging_profile_id: env.MESSAGING_PROFILE_ID, to: "+" + dig(to), whatsapp_message: { type: "text", text: { body: body.slice(0, 4096) } } }, env);

// Aviso al número personal del Dr. (texto; si WhatsApp lo rechaza por estar fuera de 24 h, plantilla aprobada).
// Con signos de alarma, además, una llamada que hace timbrar su celular.
async function avisar(texto, env, alarma) {
  const ok = await enviar(env.DOCTOR_NUMBER, texto, env);
  if (!ok && env.AVISO_TEMPLATE) await telnyx("messages/whatsapp", { from: "+" + dig(env.SIGNO_NUMBER), messaging_profile_id: env.MESSAGING_PROFILE_ID, to: "+" + dig(env.DOCTOR_NUMBER),
    whatsapp_message: { type: "template", template: { name: env.AVISO_TEMPLATE, language: { code: "es" }, components: [{ type: "body", parameters: [{ type: "text", text: texto.replace(/\s*\n+\s*/g, " · ").slice(0, 1000) }] }] } } }, env);
  if (alarma && env.TELNYX_CONNECTION_ID && env.ALERTA_DESDE)
    await telnyx("calls", { connection_id: env.TELNYX_CONNECTION_ID, to: "+" + dig(env.DOCTOR_NUMBER), from: "+" + dig(env.ALERTA_DESDE), timeout_secs: 40, time_limit_secs: 30 }, env);
  if (alarma && env.NTFY_TEMA)                                          // opcional: notificación urgente por la app ntfy
    await fetch(`https://ntfy.sh/${env.NTFY_TEMA}`, { method: "POST", headers: { Title: "ALARMA Signo", Priority: "urgent", Tags: "rotating_light" }, body: texto.slice(0, 500) }).catch(() => {});
}

/* ---------- utilidades ---------- */
// diagnóstico temporal: guarda los últimos 5 eventos/errores (se borran solos en 1 día)
async function depurar(clave, txt, env, max = 5) {
  try { const a = JSON.parse((await env.KV.get(clave)) || "[]"); a.unshift(txt); await env.KV.put(clave, JSON.stringify(a.slice(0, max)), { expirationTtl: 86400 }); } catch (e) {}
}
async function guardar(num, m, env) {
  const h = JSON.parse((await env.KV.get(`hist:${num}`)) || "[]"); h.push(m);
  await env.KV.put(`hist:${num}`, JSON.stringify(h.slice(-HIST_MAX)), { expirationTtl: HIST_TTL });
}
function textoDe(p) {
  const b = p.body || {};
  const t = b.type || (p.text ? "text" : "");
  if (t === "text") return b.text?.body || p.text?.body || (typeof p.text === "string" ? p.text : "");
  if (t === "location") { const l = b.location || {}; return `[Ubicación enviada] ${l.name || ""} ${l.address || ""} (https://maps.google.com/?q=${l.latitude},${l.longitude})`.trim(); }
  if (t === "interactive") return b.interactive?.button_reply?.title || b.interactive?.list_reply?.title || "";
  if (t === "button") return b.button?.text || "";
  if (t === "image" || t === "document") return `[Envió ${t === "image" ? "una imagen" : "un documento"}]${b[t]?.caption ? " " + b[t].caption : ""}`;
  if (t === "audio") return "[Envió una nota de voz que no puedo escuchar]";
  return "";
}
const dig = (s) => String(s || "").replace(/\D/g, "");
function ahoraGye() { return new Date().toLocaleString("es-EC", { timeZone: "America/Guayaquil", dateStyle: "full", timeStyle: "short" }); }

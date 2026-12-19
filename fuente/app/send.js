/* ---------- envío de documentos por WhatsApp o correo ---------- */
function waNum(t) {
  let d = String(t || "").replace(/\D/g, "");
  if (d.startsWith("593")) return d;
  if (d.startsWith("0") && d.length === 10) return "593" + d.slice(1);
  if (d.length === 9 && d[0] === "9") return "593" + d;
  return d;
}
function sendInfo() {
  const s = DB.settings;
  let p, folio, tipo, fecha, extra = "", em = "emitido";
  if (PVMODE === "msp") {
    const at = PVPAGES && (PVPAGES.at || PVPAGES._at); p = at && at.patient; if (!p) return null;
    folio = at.id || ""; fecha = at.fecha || today(); tipo = at.kind === "ocup" ? "su certificado de evaluación médica ocupacional" : "sus formularios de atención médica"; em = at.kind === "ocup" ? "emitido" : "emitidos";
  } else {
    if (!CUR) return null; p = CUR.patient; folio = CUR.folio; fecha = CUR.date;
    const t = CUR.type;
    tipo = t === "RX" ? "su receta médica" : t === "OL" ? "su orden de exámenes de laboratorio" : t === "CM" ? "su " + CUR.data.tipo.toLowerCase() : t === "IE" ? "su certificado médico (IESS)" : "su certificado médico";
    if (t === "RX" || t === "OL") em = "emitida";
    if (t === "RX") extra = ` La receta es válida por ${s.validezRx || 30} días desde su emisión.`;
    if (t === "OL" && CUR.data.prep) extra = " Revise las indicaciones de preparación que constan en la orden.";
  }
  const pd = DB.patients[p.cedula] || {}, nom = (p.nombre || "").split(/\s+/)[0] || "";
  const sal = p.sexo === "Masculino" ? "Estimado" : p.sexo === "Femenino" ? "Estimada" : "Estimado/a";
  const nombreCap = nom ? nom.charAt(0) + nom.slice(1).toLowerCase() : "";
  const msg = `${sal} ${nombreCap}: le envío ${tipo}${folio ? " con folio " + folio : ""}, ${em} el ${fmt(fecha)} por el ${s.nombre}.${extra} Puede verificar su autenticidad escaneando el código QR del documento o escribiendo al ${s.tel}.\nSigno · Medicina Integral`;
  return { tel: p.tel || pd.tel || "", email: pd.email || p.email || "", msg, folio, tipo, nombre: p.nombre };
}
function sendDialog(via) {
  const i = sendInfo(); if (!i) return toast("Este documento no tiene un paciente asociado.");
  const box = $("#senddlg");
  const num = waNum(i.tel);
  box.innerHTML = `<div class="sdbox"><b>${via === "wa" ? "Enviar por WhatsApp" : "Enviar por correo"}</b>
    ${PDF_SHARE ? pdfBlock(via === "wa" ? "WhatsApp" : "Correo") + `<p class="hint" style="margin:10px 0 0"><b>Otra forma</b> (en la computadora):</p>` : ""}
    <ol>
      <li><button class="btn s sm" id="sd1">1. Guardar PDF</button> <span class="hint">En la ventana de impresión elige «Guardar como PDF». Si va con firma electrónica, fírmalo en FirmaEC antes de enviarlo.</span></li>
      <li>${via === "wa" ? `<label>Número de WhatsApp<input id="sdnum" value="${esc(i.tel)}" placeholder="099 123 4567"></label>` : `<label>Correo del paciente<input id="sdmail" value="${esc(i.email)}" placeholder="paciente@correo.com"></label>`}
        <label>Mensaje<textarea id="sdmsg" style="min-height:96px">${esc(i.msg)}</textarea></label>
        <button class="btn p sm" id="sd2">2. ${via === "wa" ? "Abrir WhatsApp" : "Abrir correo"}</button> <span class="hint">Luego adjunta el PDF guardado${via === "wa" ? " (clip ➜ Documento)" : ""}.</span></li>
    </ol>
    ${navigator.canShare ? `<p class="hint">En el celular también puedes usar <button class="btn s sm" id="sd3">Compartir…</button> para elegir WhatsApp, correo u otra app.</p>` : ""}
    <div class="row" style="justify-content:flex-end"><button class="btn s sm" id="sdx">Cerrar</button></div></div>`;
  box.style.display = "flex";
  $("#sd1").onclick = () => printDoc();
  pdfWire(i.msg);
  $("#sdx").onclick = () => (box.style.display = "none");
  $("#sd2").onclick = () => {
    const msg = $("#sdmsg").value;
    if (via === "wa") {
      const n = waNum($("#sdnum").value); if (n.length < 11) return toast("Revisa el número de WhatsApp.");
      const c = DB.patients[i.folio && CUR ? CUR.patient.cedula : ""]; if (c && !c.tel) { c.tel = $("#sdnum").value.trim(); save(); }
      window.open(`https://wa.me/${n}?text=${encodeURIComponent(msg)}`, "_blank");
    } else {
      const m = $("#sdmail").value.trim(); if (!/^\S+@\S+\.\S+$/.test(m)) return toast("Revisa el correo del paciente.");
      const ced = PVMODE === "msp" ? (PVPAGES.at || {}).patient && PVPAGES.at.patient.cedula : CUR && CUR.patient.cedula;
      if (ced && DB.patients[ced] && DB.patients[ced].email !== m) { DB.patients[ced].email = m; save(); }
      location.href = `mailto:${encodeURIComponent(m)}?subject=${encodeURIComponent(`${i.tipo.replace(/^su /, "").replace(/^\w/, (x) => x.toUpperCase())}${i.folio ? " · " + i.folio : ""} · Signo Medicina Integral`)}&body=${encodeURIComponent(msg)}`;
    }
  };
  const s3 = $("#sd3"); if (s3) s3.onclick = () => navigator.share({ title: "Signo Medicina Integral", text: $("#sdmsg").value }).catch(() => {});
}

/* ---------- PDF generado dentro de la app ----------
   En iPhone/iPad la ventana de impresión no ofrece «Guardar como PDF» y, abierta desde el ícono de inicio, a veces ni aparece.
   Aquí cada hoja se dibuja como imagen (html2canvas) y se arma el PDF (jsPDF); luego se abre el menú «Compartir» del celular con el PDF ya adjunto. */
const IOS_PDF = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const PDF_SHARE = IOS_PDF || (/Android/.test(navigator.userAgent) && !!navigator.canShare);
function pdfName(t) { return String(t || "documento").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").slice(0, 80) + ".pdf"; }
function pdfPages() {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-20000px;top:0;background:#fff;pointer-events:none;z-index:-1";
  let name;
  if (PVMODE === "msp") {
    captureManual();
    const ps = $$("#pv .mspp"); if (!ps.length) return null;
    ps.forEach((p) => { const c = p.cloneNode(true); c.classList.remove("edit"); Object.assign(c.style, { zoom: "", margin: "0", boxShadow: "none" }); host.appendChild(c); });
    const at = PVPAGES && PVPAGES.at;
    name = at ? `${at.id}_${at.patient.nombre || ""}_${at.kind === "ocup" ? "EMO" : "HCU"}` : "Formularios_MSP";
    document.body.appendChild(host);
  } else {
    if (!CUR) return null;
    host.innerHTML = renderDoc(CUR, $("#sigmode").value);
    document.body.appendChild(host);
    fitRx(host);
    name = `${CUR.folio}_${CUR.patient.nombre || ""}`;
  }
  $$(".page,.mspp", host).forEach((p) => { p.style.boxShadow = "none"; p.style.margin = "0"; });
  pdfFix(host);
  return { host, pages: [...host.children], name: pdfName(name) };
}
// html2canvas no entiende «zoom» ni el texto vertical (writing-mode) de los formularios MSP: en la copia se cambian por transformaciones equivalentes
function pdfFix(host) {
  $$("[style*='zoom']", host).forEach((el) => {
    const z = parseFloat(el.style.zoom); el.style.zoom = "";
    if (z && z !== 1) { el.style.transformOrigin = "0 0"; el.style.transform = `scale(${z})${el.style.transform && el.style.transform !== "none" ? " " + el.style.transform : ""}`; }
  });
  $$(".c.r90,.c.r270", host).forEach((el) => {
    const w = el.offsetWidth, h = el.offsetHeight, txt = el.innerHTML; if (!w || !h) return;
    Object.assign(el.style, { writingMode: "horizontal-tb", transform: "none", position: "relative", overflow: "hidden", width: w + "px", height: h + "px", boxSizing: "border-box" });
    el.innerHTML = "";
    const d = document.createElement("div"); d.innerHTML = txt;
    Object.assign(d.style, { position: "absolute", left: "50%", top: "50%", width: h + "px", textAlign: "center", whiteSpace: "normal", transform: `translate(-50%,-50%) rotate(${el.classList.contains("r90") ? -90 : 90}deg)` });
    el.appendChild(d);
  });
}
async function makePdf() {
  const r = pdfPages(); if (!r) return null;
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await Promise.all($$("img", r.host).map((im) => (im.complete ? 0 : new Promise((ok) => { im.onload = im.onerror = ok; }))));
    const { jsPDF } = window.jspdf; let pdf = null;
    for (const el of r.pages) {
      const w = el.offsetWidth, h = el.offsetHeight; if (!w || !h) continue;
      const land = w > h, fw = land ? 297 : 210, fh = land ? 210 : 297;
      const cv = await html2canvas(el, { scale: 2, backgroundColor: "#ffffff", logging: false, useCORS: true, windowWidth: Math.max(w, 1200) });
      const img = cv.toDataURL("image/jpeg", 0.9); cv.width = cv.height = 0;
      if (!pdf) pdf = new jsPDF({ orientation: land ? "l" : "p", unit: "mm", format: "a4", compress: true });
      else pdf.addPage("a4", land ? "l" : "p");
      const k = Math.min(fw / w, fh / h), iw = w * k, ih = h * k;
      pdf.addImage(img, "JPEG", (fw - iw) / 2, (fh - ih) / 2, iw, ih);
    }
    if (!pdf) return null;
    return new File([pdf.output("blob")], r.name, { type: "application/pdf" });
  } finally { r.host.remove(); }
}
function pdfBlock(dest) {
  return `<div class="sdpdf"><button class="btn p" id="sdpdf">📄 Preparar PDF${dest ? " para " + dest : ""}</button>
    <p class="hint" id="sdpdfh">Se crea el PDF aquí mismo y se abre el menú «Compartir» del celular con el documento ya adjunto: elige WhatsApp, Correo, Guardar en Archivos o Imprimir. Si lleva firma electrónica: «Guardar en Archivos», fírmalo en FirmaEC y luego envíalo.</p></div>`;
}
function pdfWire(msg) {
  const b = $("#sdpdf"); if (!b) return;
  let file = null;
  b.onclick = async () => {
    if (file) return sharePdf(file, msg);
    b.disabled = true; b.textContent = "Preparando PDF…";
    try { file = await makePdf(); } catch (e) { console.error(e); file = null; }
    b.disabled = false;
    if (!file) { b.textContent = "📄 Intentar de nuevo"; return toast("No se pudo crear el PDF. Intenta otra vez o usa la computadora."); }
    // el celular exige un toque nuevo para abrir «Compartir» después de preparar el archivo
    b.textContent = "📤 Compartir PDF ahora";
    $("#sdpdfh").textContent = `Listo: ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB). Toca «Compartir PDF ahora».${msg ? " El mensaje para el paciente se copia solo: pégalo en el chat después del PDF." : ""}`;
  };
}
async function sharePdf(file, msg) {
  if (msg && navigator.clipboard) navigator.clipboard.writeText(msg).catch(() => {});
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: file.name }); return; }
    catch (e) { if (e && e.name === "AbortError") return; console.error(e); }
  }
  // sin menú «Compartir» (computadora): se descarga el PDF
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast("PDF descargado.");
}
function pdfDialog() {
  if (PVMODE !== "msp" && !CUR) return;
  const box = $("#senddlg");
  box.innerHTML = `<div class="sdbox"><b>Guardar, imprimir o enviar el PDF</b>${pdfBlock("")}
    <p class="hint">¿Prefieres la ventana de impresión del iPhone? <button class="btn s sm" id="sdprint">Imprimir</button></p>
    <div class="row" style="justify-content:flex-end"><button class="btn s sm" id="sdx">Cerrar</button></div></div>`;
  box.style.display = "flex";
  $("#sdx").onclick = () => (box.style.display = "none");
  $("#sdprint").onclick = () => { box.style.display = "none"; printDoc(); };
  pdfWire("");
}

// @ts-nocheck
/**
 * Workflows ported from the team's Lacoste release 5d7231399004172d736587ef7b30166b938495d4.
 * Keep the original calculation and event semantics while the typed platform owns I/O
 * and React owns the workspace, view mounting and document viewer.
 */
import type { Selection } from '../catalogue/Drawings';
import { cutListUrl, getPilotMarks, savePilotMark } from '../catalogue/api';
import { applyRouting, associateCnc, eligibleOperationPoles, materialLabels as TIPO_LBL, materialType as tipoMaterial, mergeCutRows, operationPoleBadge, pieceSteps } from './routingRules';
import type { MarkSelection } from './MarkActions';
import cutListLogo from "./famo-cut-list-logo.png?inline";
import { createPickGestures, type PickGesture } from './pickGestures';
import type { Platform } from './platform';
import { fileUrl } from './platform';
import { putMarkup } from './markup';
import { operationalModule, workspacePage } from './workspaceRoutes';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export interface WorkspaceViewer {
  reference: string;
  selection: Selection;
  print: (index: number, element: HTMLButtonElement) => void;
}

interface WorkflowOptions {
  platform: Platform;
  canWrite: boolean;
  auditedShipments: boolean;
  actions?: string[];
  myId: string;
  showContent: (html: string) => void;
  showViewer: (viewer: WorkspaceViewer) => void;
  showMarks: (selection: MarkSelection, gesture: PickGesture) => void;
}

export function mountWorkflows({ platform, canWrite, auditedShipments, actions, myId, showContent, showViewer, showMarks }: WorkflowOptions) {
  const scope = new AbortController();
  const timers = new Set<number>();
  const pickGestures = createPickGestures();
  const listen = (target: EventTarget, name: string, handler: EventListener) =>
    target.addEventListener(name, handler, { signal: scope.signal });
  const later = (callback: () => void, delay: number) => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      if (!scope.signal.aborted) callback();
    }, delay);
    timers.add(timer);
    return timer;
  };

const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num = v => { const n = parseFloat(String(v ?? "").replace(",", ".")); return isFinite(n) ? n : 0; };
const fmt = n => (Math.round(n*100)/100).toLocaleString("pt-PT");
const blobUrl = fileUrl;

const ESTADOS = [
  {k:"Orçamento", c:"p-orc"},
  {k:"Em preparação", c:"p-prep"},
  {k:"Em produção", c:"p-prod"},
  {k:"Pronta", c:"p-pronta"},
  {k:"Expedida", c:"p-exp"},
];
const estadoClass = e => (ESTADOS.find(x => x.k === e) || ESTADOS[1]).c;
// Lista de corte — mesma ordem e colunas da folha CORTE
const COLS = [
  {k:"qtd", t:"Q", n:true, w:"46px"},
  {k:"cf", t:"C", n:true, w:"62px", g:"fin"}, {k:"lf", t:"L", n:true, w:"62px", g:"fin"}, {k:"ef", t:"E", n:true, w:"48px", g:"fin"},
  {k:"cc", t:"C", n:true, w:"62px", g:"cor"}, {k:"lc", t:"L", n:true, w:"62px", g:"cor"}, {k:"ec", t:"E", n:true, w:"48px", g:"cor"},
  {k:"peca", t:"Peça", mono:true, w:"130px"},
  {k:"programa", t:"Programa CNC", mono:true, w:"130px"},
  {k:"modulo", t:"Módulo", w:"178px", c:true},
  {k:"obs", t:"Observações", w:"220px"},
  {k:"placa", t:"Tipo de placa", w:"190px"},
  {k:"cnc", t:"CNC", w:"46px", c:true},
  {k:"c1", t:"C1", w:"42px", g:"orl", c:true}, {k:"c2", t:"C2", w:"42px", g:"orl", c:true}, {k:"l1", t:"L1", w:"42px", g:"orl", c:true}, {k:"l2", t:"L2", w:"42px", g:"orl", c:true},
  {k:"veio", t:"Veio", w:"52px", c:true},
];
// máquinas CNC onde a peça tem programa (coluna "Módulo" da lista de corte)
const MAQUINAS = ["BIESSE","M600","LASER","UX200"];
const EXT_MAQ = {pgmx:"UX200", mpr:"LASER", pgm:"M600", cix:"BIESSE"};
const maqsOf = v => { const t = String(v||"").toUpperCase(); return MAQUINAS.filter(m => new RegExp("(^|[^A-Z0-9])" + m + "([^A-Z0-9]|$)").test(t)); };
const maqHtml = (r, i) => { const on = maqsOf(r.modulo), cnc = /x/i.test(r.cnc||"");
  return `<div class="maqs ${cnc || on.length ? "" : "off"}" title="${cnc ? "Máquinas com programa CNC" : "Sem X em CNC — ao escolher uma máquina, marca CNC"}">${MAQUINAS.map(m => `<button type="button" class="maq ${on.includes(m) ? "on" : ""}" data-act="maq" data-i="${i}" data-m="${m}">${m}</button>`).join("")}</div>`; };
const GRUPOS = {fin:"Dimensões finais (mm)", cor:"Dimensões de corte (mm)", orl:"Orlas"};
function colHeads(extraLeft = "", extraRight = "", orl = "Orlas", orlEdit = false){
  let r1 = extraLeft ? `<th rowspan="2" style="width:36px">#</th>` : "", r2 = "";
  for (let i = 0; i < COLS.length; i++){
    const c = COLS[i];
    if (!c.g){ r1 += `<th rowspan="2" class="ch" style="width:${c.w}">${c.t}</th>`; continue; }
    if (i === 0 || COLS[i-1].g !== c.g){ const n = COLS.filter(x => x.g === c.g).length; const lab = c.g === "orl" ? (orlEdit ? `<input class="thin" id="m-orl-${Math.random().toString(36).slice(2,7)}" value="${esc(orl)}" data-hold data-act="meta" data-f="orlaLabel" aria-label="Título das orlas">` : esc(orl)) : GRUPOS[c.g];
      r1 += `<th colspan="${n}" class="ch ${c.g==="cor"?"hl":""}">${lab}</th>`; }
    r2 += `<th class="ch ${c.g==="cor"?"hl":""}" style="width:${c.w}">${c.t}</th>`;
  }
  return `<tr>${r1}${extraRight}</tr><tr>${r2}</tr>`;
}
const dims = (r, k) => [r[k[0]], r[k[1]], r[k[2]]].some(Boolean) ? `${r[k[0]]||"?"}×${r[k[1]]||"?"}×${r[k[2]]||"?"}` : "";
const orlas = r => ["c1","c2","l1","l2"].map(k => r[k] ? `${k.toUpperCase()}:${r[k]}` : "").filter(Boolean).join(" ");

// Ordem da fábrica (cobre as 3 sequências): melamina = corte›orlagem›furação›montagem›embalagem;
// folha = corte›folha›esquadrejadora›orlagem›furação›marcenaria›polimento›montagem›embalagem; MDF/Valchromat = corte›furação›marcenaria›polimento›montagem›embalagem
let SETORES = [["corte","Corte","COR"],["folha","Folha","FOL"],["esquadrejadora","Esquadrejadora","ESQ"],["orlagem","Orlagem","ORL"],["maquinacao","Maquinação / furação","MAQ"],["marcenaria","Marcenaria","MAR"],["polimento","Polimento","POL"],["montagem","Montagem","MON"],["embalagem","Embalagem","EMB"]].map(([k,t,a])=>({k,t,a}));
const setorT = k => (SETORES.find(x=>x.k===k)||{t:k}).t;
const rid = () => Math.random().toString(36).slice(2,9) + Date.now().toString(36).slice(-4);
const pickId = (lojaId, itemUid, setor) => `${lojaId}~${itemUid}~${setor}`;
const sortSet = arr => [...SETORES.map(step => step.k).filter(key => (arr || []).includes(key)),
  ...new Set((arr || []).filter(key => !SETORES.some(step => step.k === key)))];
function compsOf(a){
  const out = (a.codigos||[]).map((r,i) => ({uid: r.uid || ("r"+i), nome: [r.peca, r.obs].filter(Boolean).join(" · ") || ("Linha "+(i+1)), qtd: num(r.qtd)||1, processo: r.processo||[]}));
  if ((a.processoArtigo||[]).length) out.push({uid:"__art", nome:"Artigo completo (conjunto)", qtd:1, processo:a.processoArtigo, conjunto:true});
  return out;
}
function rotaOf(a){ const u = new Set(); compsOf(a).forEach(c => c.processo.forEach(k => u.add(k))); return sortSet([...u]); }
function articleForItem(item){
  if (!item) return null;
  const historyId = item.revisionId || item.legacySnapshotId;
  if (!historyId) return platform.hasRevisionHistory() ? null : S.artigos[item.artigoId];
  const revision = platform.revisionArticle(historyId);
  return revision ? { ...revision, id: item.artigoId, revisionId: historyId } : null;
}
function revisionLabel(item, article){
  if (!item.revisionId) return '<span class="muted">Revisão não comprovada</span>';
  const current = S.artigos[item.artigoId]?.approvedRevisionId;
  return `<span class="muted">Rev. ${esc(article?.revisao || "—")}${current && current !== item.revisionId ? " · existe revisão mais recente" : ""}</span>`;
}
function projectArticleNotice(item, article){
  if (!S.artigos[item.artigoId]) return '<span class="muted" style="color:var(--bad)">Artigo removido da biblioteca</span>';
  return article ? "" : '<span class="muted">Dados técnicos históricos indisponíveis</span>';
}
function itemStatus(lojaId, it){
  const a = articleForItem(it); if (!a) return null;
  const comps = compsOf(a); const per = {}; let tot = 0, done = 0, fase = null;
  for (const st of SETORES){
    const need = comps.filter(c => c.processo.includes(st.k));
    const p = S.picks[pickId(lojaId, it.uid, st.k)]; const cm = (p && p.comps) || {};
    const d = need.filter(c => cm[c.uid]).length;
    per[st.k] = {need:need.length, done:d, st: !need.length ? "na" : d === need.length ? "done" : d ? "part" : "pend"};
    tot += need.length; done += d;
    if (!fase && need.length && d < need.length) fase = st.k;
  }
  return {per, tot, done, pct: tot ? done/tot : 0, fase: !tot ? "sem" : (fase || "concluido")};
}
// data em que o artigo ficou concluído no projeto: a última picagem que fechou todos os setores
function concluidoEm(lojaId, it){
  const st = itemStatus(lojaId, it); if (!st || st.fase !== "concluido") return null;
  let max = "";
  for (const x of SETORES){ const p = S.picks[pickId(lojaId, it.uid, x.k)]; if (!p) continue; const cm = p.comps || {}; let got = false;
    for (const v of Object.values(cm)){ const e = v && (v.em || (typeof v === "string" ? v : "")); if (e && !isNaN(Date.parse(e))){ got = true; if (e > max) max = e; } }
    const u = p.atualizadoEm && (typeof p.atualizadoEm === "string" ? p.atualizadoEm : ""); if (!got && u && u > max) max = u; }
  const d = max ? new Date(max) : null; return d && !isNaN(d) ? d : null;
}
function lojaProg(l){ let t = 0, d = 0; (l.itens||[]).forEach(it => { const s = itemStatus(l.id, it); if (s){ t += s.tot; d += s.done; } }); return {t, d, pct: t ? d/t : 0}; }
function faseHtml(st){
  if (!st) return "";
  if (st.fase === "sem") return `<span class="pill p-orc">Sem gama operatória</span>`;
  if (st.fase === "concluido") return `<span class="pill p-pronta">Concluído</span>`;
  return st.done ? `<span class="pill p-prod">Em ${esc(setorT(st.fase))}</span>` : `<span class="pill p-prep">Por iniciar · ${esc(setorT(st.fase))}</span>`;
}
const progHtml = p => `<span class="progw"><span class="prog"><i style="width:${Math.round(p*100)}%"></i></span>${Math.round(p*100)}%</span>`;
function rotaHtml(arr){ const r = sortSet(arr); return r.length ? `<span class="route">${r.map(k=>`<span class="st" title="${esc(setorT(k))}">${esc(SETORES.find(x=>x.k===k)?.a || k)}</span>`).join('<span class="ar">›</span>')}</span>` : `<span class="muted">—</span>`; }
// Automatic and CNC flows use the configuration delivered in the workspace snapshot.
const processoAuto = r => platform.routing() ? pieceSteps(platform.routing(), r) : [];
const aplicarRegras = (article, onlyEmpty) => applyRouting(platform.routing(), article, onlyEmpty);
const manualSteps = (target, key, steps) => {
  target[key] = steps; target.gamaManual = true; delete target.gamaId;
};

function placasModal(){
  const map = new Map();
  for (const a of Object.values(S.artigos)) for (const r of (a.codigos||[])){
    const k = String(r.placa || "").trim() || "(vazio)";
    if (!map.has(k)) map.set(k, {placa:k, tipo:TIPO_LBL[tipoMaterial(r)], pecas:0, refs:new Set()});
    const e = map.get(k); e.pecas += num(r.qtd) || 1; e.refs.add(a.ref);
  }
  const rows = [...map.values()].sort((x,y) => x.tipo.localeCompare(y.tipo) || x.placa.localeCompare(y.placa, "pt"));
  const m = openModal(`<header><h2>Tipos de placa nas listas de corte</h2><button class="btn ghost" data-close>✕</button></header>
  <div class="body">
    <div class="bar"><span class="muted">${rows.length} tipos diferentes em ${Object.keys(S.artigos).length} artigos</span><span class="grow"></span><button class="btn sm" id="pl-copy">Copiar lista</button></div>
    <div class="tw" style="max-height:60vh;overflow:auto"><table>
      <thead><tr><th>Tipo de placa</th><th>Material (regras)</th><th class="num">Peças/un.</th><th class="num">Artigos</th><th>Exemplos</th></tr></thead>
      <tbody>${rows.map(e=>`<tr><td><b>${esc(e.placa)}</b></td><td><span class="tag">${esc(e.tipo)}</span></td><td class="num">${fmt(e.pecas)}</td><td class="num">${e.refs.size}</td><td class="muted mono" style="font-size:11.5px">${[...e.refs].slice(0,4).map(esc).join(", ")}${e.refs.size>4?" …":""}</td></tr>`).join("")}</tbody>
    </table></div>
  </div>`, "wide");
  $("#pl-copy", m).onclick = () => copyText(["Tipo de placa\tMaterial\tPeças\tArtigos\tReferências", ...rows.map(e => [e.placa, e.tipo, e.pecas, e.refs.size, [...e.refs].join(", ")].join("\t"))].join("\n"));
}
async function regrasModal(selected){
  const config = platform.routing();
  if (!config) return toast("As definições de gamas ainda não estão disponíveis.");
  const ids = selected ? [selected.id] : Object.keys(S.artigos);
  const articles = () => ids.map(id => S.artigos[id]).filter(Boolean);
  const calculate = onlyEmpty => articles().map(article => applyRouting(config, article, onlyEmpty)).filter(row => row.changed);
  const m = openModal(`<header><h2>Gama operatória automática</h2><button class="btn ghost" data-close>✕</button></header>
  <div class="body">
    <div class="bar"><label><input type="radio" name="rg-m" value="vazios" checked> Preencher só vazios</label><label><input type="radio" name="rg-m" value="todos"> Substituir gamas existentes</label></div>
    <div id="rg-res" role="status"></div>
  </div>
  <footer><button class="btn" data-close>Cancelar</button><button class="btn pri" id="rg-ok">Aplicar</button></footer>`, "wide");
  const onlyEmpty = () => $('input[name="rg-m"]:checked', m).value === "vazios";
  const draw = () => {
    const changed = calculate(onlyEmpty());
    const pieces = changed.reduce((total, row) => total + row.pieces, 0);
    const assembly = changed.filter(row => row.assembly).length;
    const counts = Object.fromEntries(SETORES.map(operation => [operation.k, 0]));
    for (const { article } of changed) {
      for (const component of compsOf(article)) for (const step of component.processo) {
        if (step in counts) counts[step]++;
      }
    }
    putMarkup($("#rg-res", m), `<p><b>${changed.length}</b> artigos com alterações · <b>${pieces}</b> peças · <b>${assembly}</b> conjuntos</p>
      <div class="tw"><table><thead><tr>${SETORES.map(step=>`<th>${esc(step.t)}</th>`).join("")}</tr></thead>
      <tbody><tr>${SETORES.map(step=>`<td>${counts[step.k]}</td>`).join("")}</tr></tbody></table></div>`);
    $("#rg-ok", m).disabled = !changed.length;
  };
  draw(); $$('input[name="rg-m"]', m).forEach(input => input.onchange = draw);
  $("#rg-ok", m).onclick = async () => {
    if (platform.routing()?.revision !== config.revision) {
      return toast("As regras mudaram. Reabra a pré-visualização antes de aplicar.");
    }
    const empty = onlyEmpty();
    if (!empty && !window.confirm("Substituir as gamas existentes, incluindo as manuais?")) return;
    $("#rg-ok", m).disabled = true;
    let saved = 0, failed = 0;
    for (const { article } of calculate(empty)) {
      try { await saveArtigo(article, true); saved++; }
      catch { failed++; }
    }
    closeModal(); render(true);
    toast(`Gamas guardadas em ${saved} artigos.${failed ? ` Houve ${failed} gravações com falha.` : ""}`);
  };
}
function parseProc(v){
  const toks = String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().split(/[^a-z]+/).filter(t => t.length >= 3);
  return sortSet(toks.map(t => (SETORES.find(x => x.k.startsWith(t.slice(0,3))) || {}).k).filter(Boolean));
}

const { db, assets, downloads, user } = platform;
const S = {
  artigos: {}, lojas: {}, picks: {}, envios: {}, loaded: {a:false, l:false, p:false, e:false},
  received: {a:false, l:false, p:false, e:false}, loadError: false,
  fabMode: "loja", fabLoja: null, fabSetor: "corte", fabPole: "", fabDone: false,
  view: "lojas", id: null, artTab: "geral", artView: "grid", artSel: new Set(), ro: !canWrite,
  q: "", qLoja: "", fEstado: "", fProjectType: "", fCustomer: "", fCat: "", fArtCustomer: "", fArtZone: "", fArtScope: "", fLojaZona: "",
  prodSel: new Set(), prodExcl: new Set(), prodMode: "consolidado", prodPole: "", prodSector: "",
};
const dirty = new Set();          // paths being edited locally
const queue = {}, busy = {}, writes = {};      // one write at a time per document
const thumbCache = {};            // pdf asset id -> dataURL

/* ---------- writes ---------- */
function clean(o){ return JSON.parse(JSON.stringify(o)); }
function saveDoc(path, data){
  queue[path] = clean(data);
  if (!busy[path]) writes[path] = flush(path);
  return writes[path];
}
async function flush(path){
  busy[path] = true;
  try{
    while (queue[path]){
      const d = queue[path]; delete queue[path];
      try { await db.doc(path).set(d); }
      catch(initialError){
        let e = initialError;
        if (e && e.code === "unavailable"){ await new Promise(r=>later(r, 600+Math.random()*800)); try{ await db.doc(path).set(d); continue; }catch(e2){ e = e2; } }
        toast(e && e.code === "invalid_argument" ? "Sem permissão para gravar alterações." : "Não foi possível gravar: " + (e && e.message || e));
      }
    }
  } finally { busy[path] = false; dirty.delete(path); }
}
async function removeDoc(path){
  try { await db.doc(path).delete(); } catch(e){ toast("Não foi possível apagar: " + (e && e.message || e)); }
}
function saveArtigo(article, confirmed = false) {
  const previous = S.artigos[article.id]?.codigos || [];
  (article.codigos || []).forEach((row, index) => {
    const old = previous[index];
    if (!row.uid) row.uid = old && !old.uid && normPeca(old.peca) === normPeca(row.peca) ? `r${index}` : rid();
    if (!row.processo) row.processo = [];
  });
  article.atualizadoEm = new Date().toISOString();
  const { id, ...data } = article;
  const path = "artigos/" + id;
  if (confirmed) return db.doc(path).set(data);
  S.artigos[id] = article;
  return saveDoc(path, data);
}
function saveLoja(shop, confirmed = false, requireProjectType = false) {
  (shop.itens || []).forEach(item => { if (!item.uid) item.uid = rid(); });
  shop.atualizadoEm = new Date().toISOString();
  const { id, ...data } = shop;
  const path = "lojas/" + id;
  if (confirmed) return db.doc(path).set(data, requireProjectType);
  S.lojas[id] = shop;
  return saveDoc(path, data);
}
function newId(col){ return db.collection(col).doc().id; }

/* ---------- ui helpers ---------- */
let toastT;
function toast(msg){
  let t = $(".toast"); if (!t){ t = document.createElement("div"); t.className="toast"; t.setAttribute("role","status"); document.body.appendChild(t); }
  t.textContent = msg; clearTimeout(toastT); toastT = later(()=>t.remove(), 3500);
}
const MOBILE = () => window.matchMedia("(max-width:720px)").matches;
const RO_OK = new Set(["arttab","art-view","copiar-cad","copiar-prod","criar-lista","desenho-pdf","envios","export-codigos","export-prod","fab-loja","fabtab","fhist","falta-copy","fcat","f-art-customer","f-art-zone","f-art-scope","f-customer","f-loja-zona","f-project-type","fdone","festado","floja","fmode","fsetor","fab-pole","prod-pole","prod-sector","item-fab","lojastab","lojatab","pdf-codigos","pick","pick-all","pinc","pinc-all","pinc-none","pmode","prod-loja","psel","psel-all","psel-none","qart","qloja","ver","ver-geral"]);
async function authorizeCutExport() {
  try { await platform.api("/cut-export"); return true; }
  catch { toast("Sem permissão para exportar a lista de corte."); return false; }
}
const CUT_ACTIONS = new Set(["centros-maq","copiar-prod","criar-lista","export-codigos","export-prod","falta-copy","pdf-codigos"]);
const ACTION_REQUIRES = {
  "nova-loja": ["projects.edit"],
  "editar-loja": ["projects.edit"],
  "duplicar-loja": ["projects.edit"],
  "apagar-loja": ["projects.delete"],
  "estado-loja": ["projects.state", "projects.edit"],
  "gerir-zonas": ["projects.zones", "projects.edit"],
  "add-artigos": ["projects.items", "projects.edit"],
  "item": ["projects.items", "projects.edit"],
  "rm-item": ["projects.items", "projects.edit"],
  "falta-add": ["projects.items", "projects.edit"],
  "falta-addall": ["projects.items", "projects.edit"],
  "falta-rm": ["projects.items", "projects.edit"],
  "novo-artigo": ["technical.edit"],
  "editar-artigo": ["technical.edit"],
  "apagar-artigo": ["technical.edit"],
  "art-bulk-customer": ["technical.edit"],
  "art-sel": ["technical.edit"],
  "art-sel-all": ["technical.edit"],
  "import-pasta": ["library.import"],
  "import-artigos": ["library.import"],
  "add-cod": ["library.bom", "technical.edit"],
  "rm-cod": ["library.bom", "technical.edit"],
  "cod": ["library.bom", "technical.edit"],
  "placas": ["routing.manage", "library.bom"],
  "regras": ["routing.manage", "library.bom"],
  "auto-proc": ["library.bom", "technical.edit"],
  "proc-col": ["library.bom", "technical.edit"],
  "proc": ["library.bom", "technical.edit"],
  "maq": ["library.bom", "technical.edit"],
  "rm-dw": ["drawings.manage", "technical.edit"],
  "up-dw": ["drawings.manage", "technical.edit"],
  "centros-maq": ["cnc.search", "cut.export"],
  "copiar-prod": ["cut.export"],
  "criar-lista": ["cut.export"],
  "export-codigos": ["cut.export"],
  "export-prod": ["cut.export"],
  "falta-copy": ["cut.export"],
  "pdf-codigos": ["cut.export"],
  "pick-all": ["marks.record"],
};
const hasAnyAction = required => !actions || required.some(key => actions.includes(key));
const roBloq = act => {
  if (!act) return false;
  if (S.view === "artigo" && S.artigos[S.id]?.revisionStatus === "approved"
      && !RO_OK.has(act) && act !== "duplicar-artigo") return true;
  if (actions && ACTION_REQUIRES[act]) return !hasAnyAction(ACTION_REQUIRES[act]);
  return Boolean(S.ro && !RO_OK.has(act));
};
const roAviso = () => toast("Só consulta: esta conta não pode gravar alterações.");
// esconde os botões de edição e bloqueia os campos fora do Fabrico
function aplicarRO(){
  if (!S.ro && !actions && !(S.view === "artigo" && S.artigos[S.id]?.revisionStatus === "approved")) return;
  document.querySelectorAll("[data-act]").forEach(el => { if (!roBloq(el.dataset.act) || el.dataset.roDone) return; el.dataset.roDone = "1";
    if (el.matches("input,select,textarea")) el.disabled = true; else el.style.display = "none"; });
  if (S.ro) document.querySelectorAll(".lojadrop-hint, [data-lojadrop] > .bar .muted").forEach(el => el.style.display = "none");
}

try{ listen(window.matchMedia("(max-width:720px)"), "change", () => render(true)); }catch(e){}
// tabelas "rt": em ecrã pequeno passam a cartões; cada célula leva o título da coluna
const WIDE_COLS = new Set(["projeto","artigo","peça","observações","tipo de placa","componentes"]);
function labelTables(root){
  (root || document).querySelectorAll("table.rt").forEach(t => {
    const hr = t.tHead && t.tHead.rows[t.tHead.rows.length-1]; if (!hr) return;
    const heads = [...hr.cells].flatMap(th => Array(th.colSpan || 1).fill(th));
    [...t.tBodies].forEach(tb => [...tb.rows].forEach(tr => { let ci = 0; [...tr.cells].forEach(td => { const th = heads[ci] || null; ci += td.colSpan || 1;
      if (td.dataset.label !== undefined) return;
      const lab = th ? th.textContent.trim() : ""; td.dataset.label = lab;
      if (!lab) td.classList.add("nolab"); else if (WIDE_COLS.has(lab.toLowerCase())) td.classList.add("wide");
      if (th && th.classList.contains("pc")) td.classList.add("sc"); if (th && th.classList.contains("stripe")) td.classList.add("nolab"); }); }));
  });
}

let onModalClose;
function dismissModal(){
  const dismiss = onModalClose;
  onModalClose = undefined;
  dismiss?.();
}
function openModal(html, cls="", onClose){
  dismissModal();
  onModalClose = onClose;
  const root = $("#modal-root");
  putMarkup(root, `<div class="mback" data-close-back><div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div></div>`);
  const f = $("input,select,textarea", root); if (f && !MOBILE()) later(()=>f.focus(), 30);
  return $(".modal", root);
}
function closeModal(){ dismissModal(); putMarkup($("#modal-root"), ""); if (pendingRender) render(); }
function confirmBox(msg, ok="Apagar"){
  return new Promise(res => {
    const m = openModal(`<header><h2>Confirmar</h2></header><div class="body"><p style="margin:0">${msg}</p></div>
      <footer><button class="btn" id="cb-no">Cancelar</button><button class="btn pri" id="cb-ok">${esc(ok)}</button></footer>`);
    $("#cb-no", m).onclick = () => { closeModal(); res(false); };
    $("#cb-ok", m).onclick = () => { closeModal(); res(true); };
  });
}
const vendor = "/vendor/lacoste/";
const vendorUrl = (file, publicUrl) => vendor ? vendor + file : publicUrl;
const scriptsLoading = new Map();
function loadScript(src){
  if (!scriptsLoading.has(src)) {
    scriptsLoading.set(src, new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => {
        scriptsLoading.delete(src);
        script.remove();
        reject(new Error("Falha a carregar " + src));
      };
      document.head.appendChild(script);
    }));
  }
  return scriptsLoading.get(src);
}
const XLSX_SRC = vendorUrl("xlsx.js", "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js");
async function needXLSX(){ await loadScript(XLSX_SRC); return window.XLSX; }
const PDFJS_ROOT = vendor || "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/";
const PDF_OPTIONS = {
  cMapUrl: PDFJS_ROOT + "cmaps/", cMapPacked: true,
  standardFontDataUrl: PDFJS_ROOT + "standard_fonts/",
  wasmUrl: PDFJS_ROOT + "wasm/", iccUrl: PDFJS_ROOT + "iccs/",
  isEvalSupported: false, enableScripting: false
};
let pdfReady = null;
function needPdf(){
  if (!pdfReady) pdfReady = (async () => {
    const lib = await import("pdfjs-dist");
    lib.GlobalWorkerOptions.workerSrc = workerUrl;
    return lib;
  })().catch(error => { pdfReady = null; throw error; });
  return pdfReady;
}
async function openPdf(id){
  const lib = await needPdf();
  return lib.getDocument({...PDF_OPTIONS, url: blobUrl(id)}).promise;
}
async function renderPdfPage(pdf, n, width){
  const page = await pdf.getPage(n);
  const v1 = page.getViewport({scale:1});
  const scale = width / v1.width;
  const vp = page.getViewport({scale});
  const c = document.createElement("canvas");
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0,0,c.width,c.height);
  await page.render({canvas: c, canvasContext: ctx, viewport: vp}).promise;
  return c;
}
async function hydrateThumbs(){
  for (const el of $$("[data-pdfthumb]")){
    const id = el.dataset.pdfthumb; el.removeAttribute("data-pdfthumb");
    try{
      if (!thumbCache[id]){
        const pdf = await openPdf(id);
        const c = await renderPdfPage(pdf, 1, 520);
        thumbCache[id] = c.toDataURL("image/jpeg", .85);
      }
      const img = new Image(); img.src = thumbCache[id]; img.alt = el.getAttribute("aria-label") || "";
      if (el.isConnected) el.replaceWith(img);
    }catch(e){ if (el.isConnected) putMarkup(el, `<span class="ph">PDF</span>`); }
  }
}
function drawingThumb(d, cls=""){
  if (!d) return `<span class="ph">sem desenho</span>`;
  if (d.tipo === "pdf"){
    if (thumbCache[d.id]) return `<img class="${cls}" src="${thumbCache[d.id]}" alt="${esc(d.nome)}">`;
    return `<span class="ph" data-pdfthumb="${esc(d.id)}" aria-label="${esc(d.nome)}">PDF…</span>`;
  }
  return `<img class="${cls}" src="${blobUrl(d.id)}" alt="${esc(d.nome)}" loading="lazy">`;
}
function miniThumb(a){
  const d = a && (a.desenhosGerais||[])[0];
  if (!d) return `<div class="miniph"></div>`;
  if (d.tipo === "pdf") return thumbCache[d.id] ? `<img class="mini" src="${thumbCache[d.id]}" alt="">` : `<div class="miniph" data-pdfthumb="${esc(d.id)}"></div>`;
  return `<img class="mini" src="${blobUrl(d.id)}" alt="" loading="lazy">`;
}
function daysTo(dateStr){
  if (!dateStr) return null;
  const d = new Date(dateStr + "T00:00:00"); const t = new Date(); t.setHours(0,0,0,0);
  return Math.round((d - t) / 86400000);
}
function dueInfo(l){
  const n = daysTo(l.dataEntrega);
  if (n === null) return {cls:"far", txt:"sem data"};
  if (l.estado === "Expedida") return {cls:"far", txt:"expedida"};
  if (n < 0) return {cls:"late", txt:`atrasada ${-n} d`};
  if (n === 0) return {cls:"late", txt:"hoje"};
  if (n <= 7) return {cls:"soon", txt:`faltam ${n} d`};
  return {cls:"far", txt:`faltam ${n} d`};
}
const fmtDate = s => s ? new Date(s+"T00:00:00").toLocaleDateString("pt-PT",{day:"2-digit",month:"2-digit",year:"numeric"}) : "—";
const artCount = l => (l.itens||[]).reduce((s,i)=>s+num(i.qtd),0);
const sortedArtigos = () => Object.values(S.artigos).sort((a,b)=>String(a.ref||"").localeCompare(String(b.ref||""),"pt",{numeric:true}));
const sortedLojas = () => Object.values(S.lojas).sort((a,b)=>(a.dataEntrega||"9999").localeCompare(b.dataEntrega||"9999") || String(a.nome).localeCompare(String(b.nome)));

/* ---------- routing & render ---------- */
let pendingRender = false;
function route(){
  pickGestures.clear();
  if (workspacePage(location.hash)) return;
  const h = location.hash.slice(1);
  if (h.startsWith("artigo-")){ S.view = "artigo"; S.id = h.slice(7); }
  else if (h.startsWith("loja-")){ S.view = "loja"; S.id = h.slice(5); }
  else { S.view = operationalModule(location.hash); S.id = null; }
  render(true);
}
function editingNow(){
  const a = document.activeElement;
  return a && a.dataset && a.dataset.hold !== undefined && $("#main").contains(a);
}
function render(force){
  if (workspacePage(location.hash)) return;
  if (!force && (editingNow() || $("#modal-root").children.length)) { pendingRender = true; return; }
  pendingRender = false;
  const active = document.activeElement, aid = active && active.id, sel = active && active.selectionStart;

  if (!db){ showContent(`<div class="card empty"><h3>Sem acesso aos dados</h3><p>Verifique a sessão e a ligação ao servidor.</p></div>`); return; }
  if ((S.view === "fabrico" || S.view === "producao") && S.loadError && !Object.values(S.received).every(Boolean)){
    showContent(`<div class="card empty" role="alert"><h3>Não foi possível carregar os dados.</h3><p>Verifique a ligação. A tentar novamente…</p></div>`); return;
  }
  if (!(S.loaded.a && S.loaded.l && S.loaded.p && S.loaded.e)){ showContent(`<div class="empty"><h3>A carregar dados…</h3></div>`); return; }
  const v = {lojas:vLojas, fabrico:vFabrico, biblioteca:vBiblioteca, producao:vProducao, artigo:vArtigo, loja:vLoja}[S.view] || vLojas;
  showContent(v());
  if (aid){ const el = document.getElementById(aid); if (el){ el.focus(); try{ if (sel!=null) el.setSelectionRange(sel, sel); }catch(e){} } }
  aplicarRO();
  labelTables();
  hydrateThumbs();
}
listen(document, "focusout", () => later(() => { if (!editingNow()) dirty.clear(); if (pendingRender && !editingNow() && !$("#modal-root").children.length) render(); }, 0));

/* ---------- view: Projetos ---------- */
function lojaEnviada(l){
  const its = (l.itens||[]).filter(it => articleForItem(it));
  if (!its.length) return false;
  return its.every(it => { const st = itemStatus(l.id, it); return (st && st.fase === "concluido") || (num(it.qtd) > 0 && enviado(l.id, it.uid) >= num(it.qtd)); });
}
const projectStateLabel = value => value === "Expedida" ? "Expedido" : value;
const estadoLojaHtml = l => lojaEnviada(l) ? `<span class="pill p-env" title="Todos os artigos concluídos">✓ Enviado</span>` : `<span class="pill ${estadoClass(l.estado)}">${esc(projectStateLabel(l.estado||"Em preparação"))}</span>`;
// separadores da lista de projetos: em curso / enviadas (todos os artigos concluídos)
function lojasTabHtml(all){
  const nEnv = all.filter(lojaEnviada).length, nCur = all.length - nEnv, tab = S.lojasTab === "enviadas" ? "enviadas" : "curso";
  return `<div class="subtabs" role="tablist"><button class="${tab==="curso"?"on":""}" data-act="lojastab" data-t="curso" role="tab">Em curso<span class="cnt">${nCur}</span></button><button class="${tab==="enviadas"?"on":""}" data-act="lojastab" data-t="enviadas" role="tab">Enviados<span class="cnt">${nEnv}</span></button></div>`;
}
const lojasDoTab = ls => ls.filter(l => (S.lojasTab === "enviadas") === lojaEnviada(l));
const projectTypeName = project => {
  const type = platform.projectTypes().find(row => row.id === project.projectTypeId);
  return type ? type.name + (type.active ? "" : " (arquivado)") : "Sem tipo";
};
function projectTypeFilter() {
  const options = [["", "Todos os tipos"], ["!sem-tipo", "Sem tipo"],
    ...platform.projectTypes().map(type => [type.id, type.name + (type.active ? "" : " (arquivado)")])];
  return `<select class="in" data-act="f-project-type" aria-label="Filtrar por tipo de projeto">${options.map(([id, name]) =>
    `<option value="${esc(id)}" ${id === S.fProjectType ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>`;
}
const matchesProjectType = project => !S.fProjectType
  || (S.fProjectType === "!sem-tipo" ? !project.projectTypeId : project.projectTypeId === S.fProjectType);
const customerName = (entity, emptyLabel = "Sem cliente") => {
  const customer = platform.customers().find(row => row.id === entity?.customerId);
  return customer ? customer.name + (customer.active ? "" : " (arquivado)") : emptyLabel;
};
function customerFilter(action, selected, emptyLabel) {
  const options = [["", "Todos os clientes"], ["!sem-cliente", emptyLabel],
    ...platform.customers().map(row => [row.id, row.name + (row.active ? "" : " (arquivado)")])];
  return `<select class="in" data-act="${action}" aria-label="Filtrar por cliente">${options.map(([id, name]) =>
    `<option value="${esc(id)}" ${id === selected ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>`;
}
const matchesCustomer = (entity, selected) => !selected
  || (selected === "!sem-cliente" ? !entity.customerId : entity.customerId === selected);
function orderedZones(zonas) {
  const list = Array.isArray(zonas) ? zonas.filter(z => z && z.id && z.nome) : [];
  const byId = new Map(list.map(z => [z.id, z]));
  const children = new Map();
  for (const z of list) {
    const parent = z.parentId && byId.has(z.parentId) && z.parentId !== z.id ? z.parentId : "";
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(z);
  }
  const out = [];
  const visited = new Set();
  const walk = (parentId, depth, trail) => {
    for (const z of children.get(parentId) || []) {
      if (visited.has(z.id)) continue;
      visited.add(z.id);
      const nextTrail = [...trail, z.nome];
      out.push({ ...z, parentId: parentId || "", depth, pathLabel: nextTrail.join(" › ") });
      walk(z.id, depth + 1, nextTrail);
    }
  };
  walk("", 0, []);
  return out;
}
const zoneDescendants = (zonas, rootId) => {
  const result = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const z of zonas || []) {
      if (z.parentId && result.has(z.parentId) && !result.has(z.id)) {
        result.add(z.id);
        grew = true;
      }
    }
  }
  return result;
};
function vLojasM(){
  const all = sortedLojas();
  const q = S.qLoja.toLowerCase();
  const list = lojasDoTab(all).filter(l => matchesProjectType(l) && matchesCustomer(l, S.fCustomer) && (!S.fEstado || l.estado === S.fEstado) && (!q || [l.nome,l.codigo,l.cidade,l.pais,customerName(l,"")].join(" ").toLowerCase().includes(q)));
  return `
  <div class="mhead">
    <button class="btn pri" data-act="nova-loja">+ Novo projeto</button>
    <input class="in search" id="q-loja" type="search" placeholder="Procurar projeto…" value="${esc(S.qLoja)}" data-act="qloja">
  </div>
  <div class="mfilters">
    ${projectTypeFilter()}
    ${customerFilter("f-customer", S.fCustomer, "Sem cliente")}
  </div>
  ${lojasTabHtml(all)}
  ${list.length ? `<div class="mlist">${list.map(l => { const d = dueInfo(l), pg = lojaProg(l), n = (l.itens||[]).length; return `
    <a class="mcard ${lojaEnviada(l) ? "mc-env" : ""}" href="#loja-${esc(l.id)}">
      <div class="mrow"><b class="mt">${esc(l.nome)}</b>${estadoLojaHtml(l)}</div>
      <span class="msub">${esc(projectTypeName(l))}${l.customerId ? ` · ${esc(customerName(l))}` : ""}</span>
      <div class="mrow msub" style="margin-top:6px"><span>Entrega ${fmtDate(l.dataEntrega)} <span class="due ${d.cls}">· ${d.txt}</span></span><span>${n} artigo${n===1?"":"s"}</span></div>
      ${pg.t ? `<div class="mprog"><span class="prog"><i style="width:${Math.round(pg.pct*100)}%"></i></span><b>${Math.round(pg.pct*100)}%</b></div>` : ""}
    </a>`; }).join("")}</div>`
  : `<div class="mempty">${!all.length ? "Ainda não há projetos." : S.lojasTab === "enviadas" ? "Ainda não há projetos enviados." : "Nenhum projeto com estes filtros."}</div>`}`;
}
function syncEstadosLojas(){
  const pend = Object.values(S.lojas).filter(l => ESTADOS_ANTES.includes(l.estado || "") && lojaCortada(l));
  if (pend.length) later(() => { pend.forEach(marcarEmProducao); render(); }, 0);
}
function vLojas(){
  syncEstadosLojas();
  if (MOBILE()) return vLojasM();
  const all = sortedLojas();
  const q = S.qLoja.toLowerCase();
  const list = lojasDoTab(all).filter(l => matchesProjectType(l) && matchesCustomer(l, S.fCustomer) && (!S.fEstado || l.estado === S.fEstado) && (!q || [l.nome,l.codigo,l.cidade,l.pais,customerName(l,"")].join(" ").toLowerCase().includes(q)));
  // as lojas enviadas (todos os artigos concluídos) já não contam como ativas nem em produção
  const ativos = all.filter(l => l.estado !== "Expedida" && !lojaEnviada(l));
  const late = ativos.filter(l => { const n = daysTo(l.dataEntrega); return n !== null && n < 0; }).length;
  const week = ativos.filter(l => { const n = daysTo(l.dataEntrega); return n !== null && n >= 0 && n <= 7; }).length;
  const prod = ativos.filter(l => l.estado === "Em produção").length;
  return `
  <div class="tiles">
    <div class="card tile"><div class="k">Projetos ativos</div><div class="v">${ativos.length}</div></div>
    <div class="card tile t-info"><div class="k">Em produção</div><div class="v">${prod}</div></div>
    <div class="card tile t-warn"><div class="k">Entrega ≤ 7 dias</div><div class="v" style="color:var(--warn)">${week}</div></div>
    <div class="card tile ${late?"t-bad":"t-mut"}"><div class="k">Atrasados</div><div class="v" style="color:${late?'var(--bad)':'inherit'}">${late}</div></div>
  </div>
  <div class="bar">
    ${lojasTabHtml(all)}
    <span class="grow"></span>
    <input class="in search" id="q-loja" placeholder="Procurar projeto, nº, cidade…" value="${esc(S.qLoja)}" data-act="qloja">
    <select class="in" id="f-estado" data-act="festado"><option value="">Todos os estados</option>${ESTADOS.map(e=>`<option value="${esc(e.k)}" ${S.fEstado===e.k?"selected":""}>${esc(projectStateLabel(e.k))}</option>`).join("")}</select>
    ${projectTypeFilter()}
    ${customerFilter("f-customer", S.fCustomer, "Sem cliente")}
    <button class="btn pri" data-act="nova-loja">+ Novo projeto</button>
  </div>
  ${list.length ? `<div class="card tw"><table class="rt">
    <thead><tr><th class="stripe"></th><th>Projeto</th><th>Cliente</th><th>Tipo de projeto</th><th>Nº encomenda</th><th>Local</th><th>Entrega</th><th>Estado</th><th>Fabrico</th><th class="num">Artigos</th><th class="num">Peças</th><th></th></tr></thead>
    <tbody>${list.map(l => { const d = dueInfo(l); const pg = lojaProg(l); return `
      <tr class="click ${lojaEnviada(l) ? "row-env" : ""}" data-go="#loja-${esc(l.id)}">
        <td class="stripe ${lojaEnviada(l) ? "env" : d.cls}"></td>
        <td><span class="storecell"><span class="av" aria-hidden="true">${esc(String(l.nome||"?").trim().slice(0,2).toUpperCase())}</span><b>${esc(l.nome)}</b></span></td>
        <td>${esc(customerName(l))}</td>
        <td>${esc(projectTypeName(l))}</td>
        <td class="mono">${esc(l.codigo||"—")}</td>
        <td>${esc([l.cidade,l.pais].filter(Boolean).join(", ")||"—")}</td>
        <td>${fmtDate(l.dataEntrega)} <span class="due ${d.cls}">· ${d.txt}</span></td>
        <td>${estadoLojaHtml(l)}</td>
        <td>${pg.t ? progHtml(pg.pct) : '<span class="muted">—</span>'}</td>
        <td class="num">${(l.itens||[]).length}</td>
        <td class="num">${fmt(artCount(l))}</td>
        <td><button class="btn sm" data-act="prod-loja" data-id="${esc(l.id)}" title="Lista de produção">Lista ▸</button></td>
      </tr>`; }).join("")}</tbody></table></div>`
  : `<div class="card empty"><h3>${!all.length ? "Ainda não há projetos" : S.lojasTab === "enviadas" && !all.some(lojaEnviada) ? "Ainda não há projetos enviados" : "Nenhum projeto com estes filtros"}</h3><p>${all.length ? "Ajuste a pesquisa, o estado, o cliente ou o tipo." : "Crie o primeiro projeto e depois adicione-lhe artigos da biblioteca."}</p>${all.length?"":`<button class="btn pri" data-act="nova-loja">+ Novo projeto</button>`}</div>`}`;
}

/* ---------- view: Projeto ---------- */
function vLoja(){
  const l = S.lojas[S.id];
  if (!l) return `<div class="card empty"><h3>Projeto não encontrado</h3><a class="btn" href="#lojas">Voltar aos projetos</a></div>`;
  const d = dueInfo(l);
  const itens = l.itens || [];
  const zonas = orderedZones(l.zonas);
  const validZoneIds = new Set(zonas.map(z => z.id));
  if (S.fLojaZona && S.fLojaZona !== "!sem-zona" && !validZoneIds.has(S.fLojaZona)) S.fLojaZona = "";
  // separadores: em curso / concluídos (fase "concluido"); mantém o índice original de cada item
  const todos = itens.map((it, i) => ({it, i, done: !!articleForItem(it) && (itemStatus(l.id, it)||{}).fase === "concluido"}));
  const byZone = todos.filter(({it}) => !S.fLojaZona || (S.fLojaZona === "!sem-zona" ? !it.zonaId : it.zonaId === S.fLojaZona));
  const nConc = byZone.filter(x => x.done).length, nCurso = byZone.length - nConc;
  const tab = S.lojaTab === "concluido" ? "concluido" : "curso";
  const vis = byZone.filter(x => tab === "concluido" ? x.done : !x.done);
  if (MOBILE()) return vLojaM(l, d, itens, vis, tab, nCurso, nConc, zonas);
  return `
  <div class="crumbs"><a href="#lojas">Projetos</a> / ${esc(l.nome)}</div>
  <div class="card pad head">
    <div class="info">
      <div class="bar"><h1>${esc(l.nome)}</h1><span class="pill ${estadoClass(l.estado)}">${esc(projectStateLabel(l.estado||"Em preparação"))}</span></div>
      <div class="kv">
        <span><b>Cliente</b>${esc(customerName(l))}</span>
        <span><b>Tipo</b>${esc(projectTypeName(l))}</span>
        <span><b>Nº encomenda</b><span class="mono">${esc(l.codigo||"—")}</span></span>
        <span><b>Local</b>${esc([l.cidade,l.pais].filter(Boolean).join(", ")||"—")}</span>
        <span><b>Entrega</b>${fmtDate(l.dataEntrega)} <span class="due ${d.cls}">· ${d.txt}</span></span>
        <span><b>Zonas</b>${zonas.length}</span>
        <span><b>Artigos</b>${itens.length} · ${fmt(artCount(l))} peças</span>
      </div>
      ${l.notas ? `<p class="muted" style="margin:4px 0 0;white-space:pre-wrap">${esc(l.notas)}</p>` : ""}
    </div>
    <div class="bar">
      <select class="in" id="estado-loja" data-act="estado-loja" aria-label="Estado">${ESTADOS.map(e=>`<option value="${esc(e.k)}" ${l.estado===e.k?"selected":""}>${esc(projectStateLabel(e.k))}</option>`).join("")}</select>
      <button class="btn" data-act="editar-loja">Editar</button>
      <button class="btn" data-act="duplicar-loja">Duplicar</button>
      <button class="btn danger ghost" data-act="apagar-loja">Apagar</button>
    </div>
  </div>
  <div class="lojadrop" data-lojadrop="${esc(l.id)}">
  <div class="bar"><h2>Artigos do projeto</h2><span class="muted" style="font-size:12.5px">Arraste para aqui as pastas das referências (ex.: <span class="mono">CLL002X17F - 2UN</span>)</span><span class="grow"></span>
    <button class="btn" data-act="gerir-zonas">Zonas (${zonas.length})</button>
    <button class="btn" data-act="fab-loja" data-id="${esc(l.id)}">Fabrico ▸</button>
    <button class="btn" data-act="prod-loja" data-id="${esc(l.id)}">Lista de produção ▸</button>
    <button class="btn pri" data-act="add-artigos">+ Adicionar da biblioteca</button></div>
  ${(itens.length || zonas.length) ? `<div class="bar">
    ${itens.length ? `<div class="subtabs" role="tablist"><button class="${tab==="curso"?"on":""}" data-act="lojatab" data-t="curso" role="tab">Em curso<span class="cnt">${nCurso}</span></button><button class="${tab==="concluido"?"on":""}" data-act="lojatab" data-t="concluido" role="tab">Concluído<span class="cnt">${nConc}</span></button></div>` : ""}
    ${zonas.length ? `<select class="in" data-act="f-loja-zona" aria-label="Filtrar por zona">
      <option value="">Todas as zonas (${itens.length})</option>
      <option value="!sem-zona" ${S.fLojaZona==="!sem-zona"?"selected":""}>Sem zona (${itens.filter(it => !it.zonaId).length})</option>
      ${zonas.map(z => `<option value="${esc(z.id)}" ${S.fLojaZona===z.id?"selected":""}>${esc(z.pathLabel)} (${itens.filter(it => it.zonaId===z.id).length})</option>`).join("")}
    </select>` : ""}
  </div>` : ""}
  ${itens.length && !vis.length ? `<div class="card empty"><h3>${S.fLojaZona ? "Sem artigos nesta zona" : tab==="concluido" ? "Ainda não há artigos concluídos" : "Todos os artigos deste projeto estão concluídos"}</h3><p>${S.fLojaZona ? "Escolha outra zona ou atribua artigos a esta zona na tabela." : tab==="concluido" ? "Os artigos passam para aqui quando ficam concluídos em todos os setores." : "Veja-os no separador Concluído."}</p></div>` : ""}
  ${vis.length ? `<div class="card tw"><table class="rt">
    <thead><tr><th style="width:64px"></th><th>Referência</th><th>Artigo</th>${zonas.length ? "<th>Zona</th>" : ""}<th style="width:90px" class="num">Qtd</th><th style="width:130px">Concluído em</th><th>Observações</th><th>Fase</th><th></th></tr></thead>
    <tbody>${vis.map(({it, i}) => { const a = articleForItem(it); return `
      <tr>
        <td>${miniThumb(a)}</td>
        <td class="mono">${a ? `${a.revisionId ? artLink(a.id, a.ref||"—", a.revisionId) : `<a href="#artigo-${esc(a.id)}">${esc(a.ref||"—")}</a>`}<br>${revisionLabel(it, a)}` : "—"}</td>
        <td>${a ? esc(a.nome) : ""}${a && !S.artigos[it.artigoId] ? "<br>" : ""}${projectArticleNotice(it, a)}</td>
        ${zonas.length ? `<td class="cell"><select class="in" id="it-z-${i}" data-act="item" data-i="${i}" data-f="zonaId" aria-label="Zona"><option value="">Sem zona</option>${zonas.map(z => `<option value="${esc(z.id)}" ${it.zonaId===z.id?"selected":""}>${esc(z.pathLabel)}</option>`).join("")}</select></td>` : ""}
        <td class="cell"><input class="n" id="it-q-${i}" type="number" min="0" step="1" value="${esc(it.qtd)}" data-hold data-act="item" data-i="${i}" data-f="qtd" aria-label="Quantidade"></td>
        <td>${(() => { const d = a ? concluidoEm(l.id, it) : null; return d ? `<b style="color:var(--ok)">${d.toLocaleDateString("pt-PT")}</b>` : `<span class="muted">—</span>`; })()}</td>
        <td class="cell"><input id="it-o-${i}" value="${esc(it.obs||"")}" placeholder="—" data-hold data-act="item" data-i="${i}" data-f="obs" aria-label="Observações"></td>
        <td>${a ? faseHtml(itemStatus(l.id, it)) : ""}</td>
        <td><button class="btn sm ghost danger" data-act="rm-item" data-i="${i}" title="Retirar do projeto">✕</button></td>
      </tr>`; }).join("")}</tbody></table></div>`
  : itens.length ? "" : `<div class="card empty"><h3>Este projeto ainda não tem artigos</h3><p>Escolha os móveis da biblioteca e indique as quantidades.</p><button class="btn pri" data-act="add-artigos">+ Adicionar da biblioteca</button><p class="muted" style="margin:10px 0 0;font-size:12.5px">ou arraste para aqui as pastas das referências (<span class="mono">REFERÊNCIA - 2UN</span>): a quantidade sai do nome e o resto vem da biblioteca.</p></div>`}
  <div class="lojadrop-hint">Largue as pastas para adicionar ao projeto</div></div>
  ${emFaltaHtml(l)}`;
}
function vLojaM(l, d, itens, vis, tab, nCurso, nConc, zonas = []){
  const pg = lojaProg(l);
  return `
  <div class="crumbs"><a href="#lojas">‹ Projetos</a></div>
  <div class="mcard">
    <div class="mrow"><b class="mt" style="font-size:20px">${esc(l.nome)}</b><span class="pill ${estadoClass(l.estado)}">${esc(projectStateLabel(l.estado||"Em preparação"))}</span></div>
    <div class="mrow msub" style="margin-top:4px"><span>${esc(customerName(l))} · ${esc(projectTypeName(l))}</span><span>${zonas.length} zona${zonas.length===1?"":"s"}</span></div>
    <div class="mrow msub" style="margin-top:6px"><span>Entrega ${fmtDate(l.dataEntrega)} <span class="due ${d.cls}">· ${d.txt}</span></span><span>${itens.length} artigos · ${fmt(artCount(l))} peças</span></div>
    ${pg.t ? `<div class="mprog"><span class="prog"><i style="width:${Math.round(pg.pct*100)}%"></i></span><b>${Math.round(pg.pct*100)}%</b></div>` : ""}
    <div class="mbtns" style="margin-top:12px"><button class="btn pri" data-act="fab-loja" data-id="${esc(l.id)}">Fabrico ▸</button><button class="btn" data-act="prod-loja" data-id="${esc(l.id)}">Lista de produção ▸</button></div>
    <details class="mmore" style="margin-top:6px"><summary>Mais opções ▾</summary>
      <div class="mbtns" style="margin-top:6px">
        <select class="in mfull" id="estado-loja" data-act="estado-loja" aria-label="Estado">${ESTADOS.map(e=>`<option value="${esc(e.k)}" ${l.estado===e.k?"selected":""}>${esc(projectStateLabel(e.k))}</option>`).join("")}</select>
        <button class="btn" data-act="gerir-zonas">Zonas (${zonas.length})</button><button class="btn" data-act="add-artigos">+ Adicionar artigos</button><button class="btn" data-act="editar-loja">Editar</button><button class="btn" data-act="duplicar-loja">Duplicar</button><button class="btn danger" data-act="apagar-loja">Apagar</button>
      </div></details>
  </div>
  ${zonas.length ? `<select class="in mfull" data-act="f-loja-zona" aria-label="Filtrar por zona">
    <option value="">Todas as zonas (${itens.length})</option>
    <option value="!sem-zona" ${S.fLojaZona==="!sem-zona"?"selected":""}>Sem zona (${itens.filter(it => !it.zonaId).length})</option>
    ${zonas.map(z => `<option value="${esc(z.id)}" ${S.fLojaZona===z.id?"selected":""}>${esc(z.pathLabel)} (${itens.filter(it => it.zonaId===z.id).length})</option>`).join("")}
  </select>` : ""}
  ${itens.length ? `<div class="subtabs" role="tablist"><button class="${tab==="curso"?"on":""}" data-act="lojatab" data-t="curso">Em curso<span class="cnt">${nCurso}</span></button><button class="${tab==="concluido"?"on":""}" data-act="lojatab" data-t="concluido">Concluído<span class="cnt">${nConc}</span></button></div>` : ""}
  ${!itens.length ? `<div class="mempty">Este projeto ainda não tem artigos.<br><br><button class="btn pri" data-act="add-artigos">+ Adicionar da biblioteca</button></div>`
    : !vis.length ? `<div class="mempty">${S.fLojaZona ? "Sem artigos nesta zona." : tab==="concluido" ? "Ainda não há artigos concluídos." : "Todos os artigos estão concluídos."}</div>`
    : `<div class="mlist">${vis.map(({it, i}) => { const a = articleForItem(it); const cd = a ? concluidoEm(l.id, it) : null; return `
      <div class="mcard">
        <div class="mi-top">${miniThumb(a)}<div class="mi-txt">${a ? `${a.revisionId ? artLink(a.id, a.ref||"—", a.revisionId) : `<a class="ref" href="#artigo-${esc(a.id)}">${esc(a.ref||"—")}</a>`}<div>${revisionLabel(it, a)}</div><div class="mi-nome">${esc(a.nome)}</div>` : ""}${projectArticleNotice(it, a)}</div>
          <label class="mqty">Qtd<input id="it-q-${i}" type="number" inputmode="numeric" min="0" step="1" value="${esc(it.qtd)}" data-hold data-act="item" data-i="${i}" data-f="qtd"></label></div>
        <div class="mrow">${a ? faseHtml(itemStatus(l.id, it)) : ""}${cd ? `<span class="due far">em ${cd.toLocaleDateString("pt-PT")}</span>` : ""}<span style="flex:1"></span><button class="btn sm ghost danger" data-act="rm-item" data-i="${i}" title="Retirar do projeto">✕</button></div>
        ${zonas.length ? `<select class="in mfull" style="margin-top:6px" id="it-z-${i}" data-act="item" data-i="${i}" data-f="zonaId" aria-label="Zona"><option value="">Sem zona</option>${zonas.map(z => `<option value="${esc(z.id)}" ${it.zonaId===z.id?"selected":""}>${esc(z.pathLabel)}</option>`).join("")}</select>` : ""}
        <input class="mobs" id="it-o-${i}" value="${esc(it.obs||"")}" placeholder="Observações" data-hold data-act="item" data-i="${i}" data-f="obs">
      </div>`; }).join("")}</div>`}
  ${emFaltaHtml(l)}`;
}
function emFaltaHtml(l){
  const fl = (l.emFalta || []); if (!fl.length) return "";
  const byRef = articlesByReference(l.id);
  const prontas = fl.filter(f => byRef[String(f.ref).toLowerCase()]).length;
  return `<div class="bar" style="margin-top:6px"><h2>Referências fora da biblioteca</h2><span class="pill p-atraso" style="background:var(--bad-soft,#fde8e8);color:var(--bad)">${fl.length}</span><span class="muted" style="font-size:12.5px">Importe a pasta destas referências na Biblioteca e depois adicione-as ao projeto.</span><span class="grow"></span>
    ${prontas ? `<button class="btn pri" data-act="falta-addall">Adicionar as ${prontas} que já estão na biblioteca</button>` : ""}<button class="btn" data-act="falta-copy">Copiar lista</button></div>
  <div class="card tw"><table class="rt"><thead><tr><th>Referência</th><th>Pasta</th><th class="num">Qtd</th><th>Registada em</th><th>Estado</th><th></th></tr></thead>
  <tbody>${fl.map((f,i) => { const a = byRef[String(f.ref).toLowerCase()]; return `<tr>
    <td class="mono"><b>${esc(f.ref)}</b></td><td class="muted">${esc(f.pasta||"")}</td><td class="num"><b>${fmt(num(f.qtd))}</b></td><td>${f.em ? new Date(f.em).toLocaleDateString("pt-PT") : "—"}</td>
    <td>${a ? `<span class="pill p-pronta">Já na biblioteca</span> <button class="btn sm pri" data-act="falta-add" data-i="${i}">Adicionar ao projeto</button>` : `<span style="color:var(--bad);font-size:12.5px;font-weight:600">Não está na biblioteca</span>`}</td>
    <td style="text-align:right"><button class="btn sm ghost danger" data-act="falta-rm" data-i="${i}" title="Retirar da lista">✕</button></td></tr>`; }).join("")}</tbody></table></div>`;
}
function faltaParaLoja(l, idxs){
  const c = clean(l); c.id = l.id; c.itens = c.itens || []; c.emFalta = c.emFalta || [];
  const byRef = articlesByReference(l.id);
  let n = 0;
  c.emFalta = c.emFalta.filter((f, i) => { if (!idxs.includes(i)) return true; const a = byRef[String(f.ref).toLowerCase()]; if (!a) return true;
    const ex = c.itens.find(it => it.artigoId === a.id && (it.revisionId || null) === (a.approvedRevisionId || null) && !it.dataEntrega);
    if (ex) ex.qtd = num(ex.qtd) + num(f.qtd); else c.itens.push({uid: rid(), artigoId: a.id, qtd: num(f.qtd), dataEntrega: "", obs: ""});
    n++; return false; });
  saveLoja(c); render(true); toast(`${n} referência(s) adicionadas ao projeto.`);
}

/* ---------- view: Biblioteca ---------- */
function articlesByReference(projectId = null) {
  const result = {};
  const rows = Object.values(S.artigos);
  rows.filter(a => !a.projectId).forEach(a => result[String(a.ref || "").toLowerCase()] = a);
  if (projectId) rows.filter(a => a.projectId === projectId).forEach(a => result[String(a.ref || "").toLowerCase()] = a);
  return result;
}
const articleScope = a => a.projectId ? `Projeto ${S.lojas[a.projectId]?.nome || a.projectId}` : "Global";
function libraryZoneOptions() {
  const options = [];
  for (const l of sortedLojas()) {
    if (S.fArtCustomer && S.fArtCustomer !== "!sem-cliente" && l.customerId !== S.fArtCustomer) continue;
    for (const z of orderedZones(l.zonas)) {
      options.push({ key: `${l.id}~${z.id}`, label: `${l.nome} · ${z.pathLabel}` });
    }
  }
  return options;
}
function matchesArtZone(a) {
  if (!S.fArtZone) return true;
  if (S.fArtZone === "!sem-zona") {
    return !Object.values(S.lojas).some(l => (l.itens || []).some(it => it.artigoId === a.id && it.zonaId));
  }
  const sep = S.fArtZone.indexOf("~");
  if (sep < 0) return true;
  const lojaId = S.fArtZone.slice(0, sep), zonaId = S.fArtZone.slice(sep + 1);
  const l = S.lojas[lojaId];
  return Boolean(l && (l.itens || []).some(it => it.artigoId === a.id && it.zonaId === zonaId));
}
function vBiblioteca(){
  const arts = sortedArtigos();
  const cats = [...new Set(arts.map(a=>a.categoria).filter(Boolean))].sort();
  const customers = platform.customers();
  const hasCustomers = customers.length > 0;
  const zoneOptions = libraryZoneOptions();
  if (S.fArtZone && S.fArtZone !== "!sem-zona" && !zoneOptions.some(opt => opt.key === S.fArtZone)) S.fArtZone = "";
  const q = S.q.toLowerCase();
  const list = arts.filter(a => (!S.fCat || a.categoria === S.fCat)
    && (!S.fArtScope || (S.fArtScope === "!global" ? !a.projectId : a.projectId === S.fArtScope))
    && matchesCustomer(a, S.fArtCustomer) && matchesArtZone(a) && (!q || [a.ref,a.nome,a.categoria,a.descricao,customerName(a,"")].join(" ").toLowerCase().includes(q) || (a.codigos||[]).some(c => [c.peca,c.programa].join(" ").toLowerCase().includes(q))));
  const used = {}; Object.values(S.lojas).forEach(l => (l.itens||[]).forEach(i => used[i.artigoId] = (used[i.artigoId]||0)+1));
  const artIds = new Set(arts.map(a => a.id));
  for (const id of [...S.artSel]) if (!artIds.has(id)) S.artSel.delete(id);
  const toolsMenu = `<details class="bib-tools">
    <summary class="btn">Importar / Ferramentas ▾</summary>
    <div class="bib-tools-menu" role="menu">
      ${assets ? `<button type="button" class="btn ghost" role="menuitem" data-act="import-pasta" title="Escolha a pasta com uma subpasta por referência para importar listas de corte e desenhos">Importar pasta de referências</button>` : ""}
      <button type="button" class="btn ghost" role="menuitem" data-act="import-artigos">Importar Excel</button>
      <button type="button" class="btn ghost" role="menuitem" data-act="placas">Tipos de placa</button>
      <button type="button" class="btn ghost" role="menuitem" data-act="regras">Gama operatória automática</button>
      ${!S.ro ? `<a class="btn ghost" role="menuitem" href="#definicoes/clientes">Gerir clientes</a>` : ""}
    </div>
  </details>`;
  const viewSwitch = `<div class="subtabs" role="group" aria-label="Vista da biblioteca">
    <button type="button" class="${S.artView !== "list" ? "on" : ""}" data-act="art-view" data-m="grid">Grelha</button>
    <button type="button" class="${S.artView === "list" ? "on" : ""}" data-act="art-view" data-m="list">Lista</button>
  </div>`;
  const canBulk = hasCustomers && !S.ro && S.artView === "list";
  const visibleSelected = list.filter(a => S.artSel.has(a.id)).length;
  const allVisibleSelected = list.length > 0 && visibleSelected === list.length;
  const activeCustomers = customers.filter(c => c.active);
  const bulkBar = canBulk && S.artSel.size > 0 ? `<div class="card pad bar bib-bulk">
    <b>${S.artSel.size} ${S.artSel.size === 1 ? "artigo selecionado" : "artigos selecionados"}</b>
    <select class="in" id="bulk-art-customer" aria-label="Cliente a atribuir">
      <option value="">Geral (sem cliente)</option>
      ${activeCustomers.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}
    </select>
    <button type="button" class="btn pri sm" data-act="art-bulk-customer">Atribuir cliente</button>
    <span class="grow"></span>
    <button type="button" class="btn sm ghost" data-act="art-sel-clear">Limpar seleção</button>
  </div>` : "";
  const content = !list.length
    ? `<div class="card empty"><h3>${arts.length ? "Nenhum artigo encontrado" : "A biblioteca está vazia"}</h3><p>${arts.length ? "Experimente outra pesquisa ou filtro." : "Crie artigos um a um ou importe a listagem em Excel (referência, designação, categoria)."}</p></div>`
    : S.artView === "list"
      ? `<div class="card tw"><table class="rt">
          <thead><tr>
            ${canBulk ? `<th style="width:36px"><input type="checkbox" data-act="art-sel-all" ${allVisibleSelected ? "checked" : ""} aria-label="Selecionar todos os artigos visíveis"></th>` : ""}
            <th style="width:64px"></th><th>Referência</th><th>Artigo</th>${hasCustomers ? "<th>Cliente</th>" : ""}<th>Categoria</th><th class="num">Componentes</th><th class="num">Projetos</th>
          </tr></thead>
          <tbody>${list.map(a => `<tr class="click" data-go="#artigo-${esc(a.id)}">
            ${canBulk ? `<td><input type="checkbox" data-act="art-sel" data-id="${esc(a.id)}" ${S.artSel.has(a.id) ? "checked" : ""} aria-label="Selecionar ${esc(a.ref || a.nome)}"></td>` : ""}
            <td>${miniThumb(a)}</td>
            <td class="mono"><b>${esc(a.ref || "sem ref.")}</b><br><span class="muted">${esc(articleScope(a))}</span></td>
            <td class="${a.nome ? "" : "muted"}">${esc(a.nome || "Designação por preencher")}</td>
            ${hasCustomers ? `<td><span class="tag">${esc(customerName(a, "Geral"))}</span></td>` : ""}
            <td class="muted">${esc(a.categoria || "—")}</td>
            <td class="num">${(a.codigos || []).length}</td>
            <td class="num">${used[a.id] || 0}</td>
          </tr>`).join("")}</tbody>
        </table></div>`
      : `<div class="grid">${list.map(a => `
        <div class="card art" data-go="#artigo-${esc(a.id)}" tabindex="0">
          <div class="thumb">${drawingThumb((a.desenhosGerais||[])[0])}</div>
          <div class="meta">
            <span class="ref">${esc(a.ref||"sem ref.")}</span><span class="muted">${esc(articleScope(a))}</span>
            <span class="nm ${a.nome?"":"muted"}">${esc(a.nome||"Designação por preencher")}</span>
            <span class="ft">${hasCustomers ? `<span>${esc(customerName(a, "Geral"))}</span>` : ""}<span>${(a.codigos||[]).length} componentes</span><span>${used[a.id]||0} projetos</span>${a.categoria?`<span>${esc(a.categoria)}</span>`:""}</span>
          </div>
        </div>`).join("")}</div>`;
  return `
  <div class="bar bib-head">
    <button class="btn pri" data-act="novo-artigo">+ Novo artigo</button>
    <span class="grow"></span>
    ${toolsMenu}
  </div>
  <div class="bar bib-filters">
    <input class="in search" id="q-art" placeholder="Procurar referência, nome ou peça…" value="${esc(S.q)}" data-act="qart">
    ${customerFilter("f-art-customer", S.fArtCustomer, "Geral (sem cliente)")}
    <select class="in" data-act="f-art-scope" aria-label="Filtrar por âmbito">
      <option value="">Todos os âmbitos</option><option value="!global" ${S.fArtScope === "!global" ? "selected" : ""}>Global</option>
      ${sortedLojas().map(l => `<option value="${esc(l.id)}" ${S.fArtScope === l.id ? "selected" : ""}>${esc(l.nome)}</option>`).join("")}
    </select>
    <select class="in" id="f-art-zone" data-act="f-art-zone" aria-label="Filtrar por zona">
      <option value="">Todas as zonas</option>
      <option value="!sem-zona" ${S.fArtZone === "!sem-zona" ? "selected" : ""}>Sem zona</option>
      ${zoneOptions.map(opt => `<option value="${esc(opt.key)}" ${S.fArtZone === opt.key ? "selected" : ""}>${esc(opt.label)}</option>`).join("")}
    </select>
    <select class="in" id="f-cat" data-act="fcat" aria-label="Filtrar por categoria"><option value="">Todas as categorias</option>${cats.map(c=>`<option ${S.fCat===c?"selected":""}>${esc(c)}</option>`).join("")}</select>
    <span class="muted bib-count">${list.length === arts.length ? `${arts.length} artigos` : `${list.length} de ${arts.length} artigos`}</span>
    <span class="grow"></span>
    ${viewSwitch}
  </div>
  ${bulkBar}
  ${content}`;
}

/* ---------- view: Artigo ---------- */
function vArtigo(){
  const a = S.artigos[S.id];
  if (!a) return `<div class="card empty"><h3>Artigo não encontrado</h3><a class="btn" href="#biblioteca">Voltar à biblioteca</a></div>`;
  const usadas = Object.values(S.lojas).filter(l => (l.itens||[]).some(i => i.artigoId === a.id));
  const t = S.artTab;
  const tabs = [["geral","Desenho geral",(a.desenhosGerais||[]).length],["comp","Componentes",(a.codigos||[]).length],["codigos","Lista de corte",(a.codigos||[]).length],["processo","Gama operatória",rotaOf(a).length],["lojas","Projetos",usadas.length]];
  let body;
  if (t === "geral") body = drawingsPanel(a, "desenhosGerais");
  else if (t === "comp") body = compPanel(a);
  else if (t === "codigos") body = codesPanel(a);
  else if (t === "processo") body = procPanel(a);
  else body = usadas.length ? `<div class="card tw"><table class="rt"><thead><tr><th>Projeto</th><th>Entrega</th><th>Estado</th><th class="num">Qtd</th></tr></thead><tbody>${usadas.map(l=>`<tr class="click" data-go="#loja-${esc(l.id)}"><td>${esc(l.nome)}</td><td>${fmtDate(l.dataEntrega)}</td><td><span class="pill ${estadoClass(l.estado)}">${esc(l.estado)}</span></td><td class="num">${fmt((l.itens||[]).filter(i=>i.artigoId===a.id).reduce((s,i)=>s+num(i.qtd),0))}</td></tr>`).join("")}</tbody></table></div>` : `<div class="card empty"><h3>Ainda não está em nenhuma loja</h3></div>`;
  return `
  <div class="crumbs"><a href="#biblioteca">Biblioteca</a> / ${esc(a.ref||a.nome)}</div>
  <div class="card pad head">
    <div class="hthumb thumb">${drawingThumb((a.desenhosGerais||[])[0])}</div>
    <div class="info">
      <span class="mono" style="color:var(--accent);font-weight:600">${esc(a.ref||"sem referência")}</span>
      <h1 class="${a.nome?"":"muted"}">${esc(a.nome||"Designação por preencher")}</h1>
      <div class="kv">
        <span><b>Âmbito</b>${esc(articleScope(a))}</span>
        <span><b>Revisão</b>${esc(a.revisionCode || a.revisao || "R0")} · ${a.revisionStatus === "approved" ? "Aprovada" : "Rascunho"}</span>
        <span><b>Cliente</b>${esc(customerName(a, "Geral"))}</span>
        ${a.categoria?`<span><b>Categoria</b>${esc(a.categoria)}</span>`:""}
        <span><b>Gama operatória</b>${rotaHtml(rotaOf(a))}</span>
        ${a.dimensoes?`<span><b>Dimensões</b><span class="mono">${esc(a.dimensoes)}</span></span>`:""}
        <span><b>Atualizado</b>${a.atualizadoEm ? new Date(a.atualizadoEm).toLocaleDateString("pt-PT") : "—"}</span>
      </div>
      ${a.descricao?`<p class="muted" style="margin:0;white-space:pre-wrap">${esc(a.descricao)}</p>`:""}
      ${a.pastaCAD?`<div class="bar" style="gap:6px"><b class="muted" style="font-size:13px;font-weight:500">Pasta CAD</b><span class="mono" style="word-break:break-all">${esc(a.pastaCAD)}</span><button class="btn sm" data-act="copiar-cad">Copiar caminho</button></div>`:""}
    </div>
    <div class="bar">${(a.desenhosGerais||[]).length ? `<button class="btn pri" data-act="desenho-pdf" title="Descarregar o desenho geral em PDF para imprimir">🖨 Imprimir desenho (PDF)</button>` : ""}<a class="btn" href="#biblioteca/bom-e-revisoes?artigo=${encodeURIComponent(a.id)}">Revisões</a><button class="btn" data-act="editar-artigo">Editar</button><button class="btn" data-act="duplicar-artigo">Duplicar</button><button class="btn danger ghost" data-act="apagar-artigo">Apagar</button></div>
  </div>
  <div class="subtabs" role="tablist">${tabs.map(([k,l,n])=>`<button role="tab" class="${t===k?"on":""}" data-act="arttab" data-t="${k}">${l}<span class="cnt">${n}</span></button>`).join("")}</div>
  ${body}`;
}
function drawingsPanel(a, field){
  const list = a[field] || [];
  const label = field === "desenhosGerais" ? "desenho geral" : "desenho de componente";
  return `
  ${assets && !S.ro && a.revisionStatus !== "approved" ? `<div class="drop" data-drop="${field}">Arraste para aqui imagens ou PDF do ${label}, ou <button class="btn sm" data-act="upload" data-f="${field}">escolher ficheiros</button><input type="file" id="file-${field}" accept="image/*,application/pdf" multiple hidden data-act="file" data-f="${field}"></div>`
           : `<div class="notice">${a.revisionStatus === "approved" ? "A revisão aprovada é imutável. Crie uma nova revisão para editar." : "Só quem pode editar esta página consegue carregar desenhos."}</div>`}
  ${list.length ? `<div class="dgrid">${list.map((d,i)=>`
    <div class="card dcard">
      <div class="thumb" data-act="ver" data-f="${field}" data-i="${i}" title="Abrir">${drawingThumb(d)}</div>
      <div class="row">
        <span class="tag">${d.tipo==="pdf"?"PDF":"IMG"}</span>
        <input id="dn-${field}-${i}" value="${esc(d.nome)}" data-hold data-act="dnome" data-f="${field}" data-i="${i}" aria-label="Nome do desenho">
        ${i>0?`<button class="btn sm ghost" data-act="dup" data-f="${field}" data-i="${i}" title="Mover para a frente">◂</button>`:""}
        <button class="btn sm ghost danger" data-act="rm-desenho" data-f="${field}" data-i="${i}" title="Apagar desenho">✕</button>
      </div>
    </div>`).join("")}</div>` : `<div class="card empty"><h3>Sem ${field==="desenhosGerais"?"desenho geral":"desenhos de componentes"}</h3><p>${field==="desenhosGerais"?"O primeiro desenho geral é usado como miniatura do artigo.":"Junte um desenho por componente e dê-lhe o nome da peça."}</p></div>`}`;
}
const grupoOf = r => r.grupo || r.placa || "";
// Componentes: vem da lista de corte (Peça / Observações / Tipo de placa / Qtd)
function compPanel(a){
  const rows = a.codigos || [];
  const tot = rows.reduce((s,r)=>s+num(r.qtd),0);
  return `
  <div class="bar"><span class="muted">${rows.length} componentes · ${fmt(tot)} peças · retirados da lista de corte</span><span class="grow"></span>
    <button class="btn" data-act="arttab" data-t="codigos">Editar na lista de corte</button></div>
  ${rows.length ? `<div class="card tw"><table class="rt">
    <thead><tr><th>Peça</th><th>Observações</th><th>Tipo de placa</th><th class="num" style="width:70px">Qtd</th><th style="width:90px">Desenho</th></tr></thead>
    <tbody>${rows.map(r=>{ const di = compDoDesenho(a, r.peca); return `<tr><td class="mono"><b>${esc(r.peca||"—")}</b></td><td>${esc(r.obs)}</td><td>${esc(r.placa)}</td><td class="num">${esc(r.qtd)}</td><td>${di >= 0 ? `<button class="btn sm" data-act="ver" data-f="componentes" data-i="${di}">Ver ${a.componentes[di].tipo==="pdf"?"PDF":"imagem"}</button>` : `<span class="muted">—</span>`}</td></tr>`; }).join("")}</tbody>
    <tfoot><tr><td colspan="3">Total</td><td class="num">${fmt(tot)}</td><td></td></tr></tfoot>
  </table></div>`
  : `<div class="card empty"><h3>Sem componentes</h3><p>Os componentes aparecem aqui quando o artigo tiver lista de corte.</p></div>`}
  <h3 style="margin-top:8px">Desenhos de componentes</h3>
  ${drawingsPanel(a, "componentes")}`;
}
function codesPanel(a){
  const rows = a.codigos || [];
  const tot = rows.reduce((s,r)=>s+num(r.qtd),0);
  const groups = [];
  rows.forEach((r,i) => { const gr = grupoOf(r); if (!groups.length || groups[groups.length-1].g !== gr) groups.push({g:gr, items:[]}); groups[groups.length-1].items.push([r,i]); });
  const rowHtml = ([r,i]) => {
    return `<tr><td class="muted mono">${i+1}</td>${COLS.map(c=> c.k === "modulo" ? `<td class="cell">${maqHtml(r, i)}</td>` : `<td class="cell ${c.g==="cor"?"hl":""}"><input id="c-${i}-${c.k}" class="${c.mono?"mono":""} ${c.n?"n":""} ${c.c?"c":""}" value="${esc(r[c.k]??"")}" data-hold data-act="cod" data-i="${i}" data-f="${c.k}" ${c.n?'inputmode="decimal"':""} aria-label="${c.g?GRUPOS[c.g]+" ":""}${c.t} linha ${i+1}"></td>`).join("")}<td><button class="btn sm ghost" data-act="arttab" data-t="processo" title="Definir gama operatória">${rotaHtml(r.processo)}</button></td><td><button class="btn sm ghost danger" data-act="rm-codigo" data-i="${i}" title="Apagar linha">✕</button></td></tr>`;
  };
  const tables = groups.map(({g, items}) => `
    <div class="grpt"><input id="g-${items[0][1]}" value="${esc(g)}" placeholder="Material (ex.: MDF 19 mm + folha de freixo nas 2 faces)" data-hold data-act="grupo" data-from="${esc(g)}" aria-label="Material"></div>
    <div class="tw"><table class="corte" style="min-width:1500px">
      <thead>${colHeads(true, `<th rowspan="2" class="ch">Gama operatória</th><th rowspan="2" style="width:40px"></th>`, a.orlaLabel || "Orlas", true)}</thead>
      <tbody>${items.map(rowHtml).join("")}</tbody>
    </table></div>`).join("");
  return `
  <div class="bar">
    <span class="muted">${rows.length} linhas · ${fmt(tot)} peças para ${fmt(num(a.qtdMoveis)||1)} móvel(eis)</span><span class="grow"></span>
    <button class="btn" data-act="colar-codigos">Colar do Excel</button>
    <button class="btn" data-act="import-codigos" title="Lista de corte em PDF (… - LISTA DE CORTE_Famo.pdf) ou Excel">Importar PDF / Excel</button>
    <button class="btn pri" data-act="add-codigo">+ Linha</button>
    <span class="muted" style="margin-left:6px">Imprimir:</span>
    <button class="btn" data-act="export-codigos" ${rows.length?"":"disabled"}>Excel</button>
    <button class="btn" data-act="pdf-codigos" ${rows.length?"":"disabled"}>PDF</button>
  </div>
  <div class="card fl">
    <div class="fl-grid">
      <div class="fl-ref">${esc(a.ref||"")}</div>
      <div class="fl-qm"><span>Qtd móveis</span><input id="m-qm" inputmode="decimal" value="${esc(a.qtdMoveis ?? 1)}" data-hold data-act="meta" data-f="qtdMoveis" aria-label="Quantidade de móveis"></div>
      <div class="fl-logo" role="img" aria-label="FAMO"></div>
      <div class="fl-bib">BIBLIOTECA LACOSTE - LISTA DE CORTE FAMO</div>
      <div class="fl-desc"><input id="m-desc" value="${esc(a.nome||"")}" placeholder="Descrição (ex.: Painel inferior T2 | 1 peça por móvel)" data-hold data-act="meta" data-f="nome" aria-label="Descrição"></div>
      <div class="fl-lab fl-last">Data</div>
      <div class="fl-last"><input class="thin" id="m-data" value="${esc(a.dataLista||"")}" placeholder="dd/mm/aaaa" data-hold data-act="meta" data-f="dataLista" aria-label="Data"></div>
      <div class="fl-rev fl-last">Revisão <input class="thin" id="m-rev" style="width:70px" value="${esc(a.revisao||"")}" placeholder="01" data-hold data-act="meta" data-f="revisao" aria-label="Revisão"></div>
    </div>
    <h2 class="fl-corte">CORTE</h2>
    ${(a.progArtigo||[]).length ? `<div style="text-align:center;margin:-6px 0 6px;font-size:13px">Programa CNC do artigo completo: ${a.progArtigo.map(x => `<span class="maq on" style="cursor:default">${x}</span>`).join(" ")} <span class="muted mono" style="font-size:11px">${esc(Object.values(a.progArtigoFicheiros||{}).join(", "))}</span></div>` : ""}
    ${rows.length ? tables
    : `<div class="empty"><h3>Sem lista de corte</h3><p>No Excel, selecione a folha de corte inteira (cabeçalho com referência, Qtd móveis, descrição, data e revisão, e a tabela) e use “Colar do Excel”, ou importe o ficheiro .xlsx.</p></div>`}
  </div>`;
}
function procPanel(a){
  const rows = a.codigos || [];
  const pa = a.processoArtigo || [];
  const templates = platform.routing()?.templates ?? [];
  const chooseTemplate = (row, index, label) => templates.length ? `<select class="in" data-act="gama-template" data-i="${index}" aria-label="Gama reutilizável — ${esc(label)}">
    <option value="">Gama personalizada</option>
    ${templates.filter(template => template.active || template.id === row.gamaId).map(template =>
      `<option value="${esc(template.id)}" ${template.id === row.gamaId ? "selected" : ""} ${!template.active ? "disabled" : ""}>${esc(template.name)}${template.active ? "" : " (arquivada)"}</option>`).join("")}</select>` : "";
  const colAll = k => rows.length && rows.every(r => (r.processo||[]).includes(k));
  return `
  <div class="bar"><button class="btn" data-act="regras-art">Aplicar regras automáticas</button><span class="muted">Marque os setores por onde passa cada componente. A última linha serve para etapas do conjunto (ex.: montagem, embalagem). Clique no nome de um setor para marcar ou desmarcar a coluna toda.</span></div>
  <div class="card tw"><table class="mx">
    <thead><tr><th>Componente</th><th class="num">Qtd</th>${SETORES.map(x=>`<th title="${esc(x.t)}"><button data-act="proc-col" data-s="${x.k}">${esc(x.t)}</button></th>`).join("")}</tr></thead>
    <tbody>
      ${rows.map((r,i)=>`<tr><td><span class="tag" title="${esc(r.placa||"")}">${TIPO_LBL[tipoMaterial(r)]}</span> <span class="mono">${esc(r.peca||"—")}</span> <span class="muted">${esc(r.placa||"")}</span> ${chooseTemplate(r, i, r.peca || `linha ${i+1}`)}</td><td class="num">${esc(r.qtd)}</td>${SETORES.map(x=>`<td><input type="checkbox" id="px-${i}-${x.k}" data-act="proc" data-i="${i}" data-s="${x.k}" ${(r.processo||[]).includes(x.k)?"checked":""} aria-label="${esc(x.t)} — ${esc(r.peca||"linha "+(i+1))}"></td>`).join("")}</tr>`).join("")}
      ${rows.length ? "" : `<tr><td colspan="${SETORES.length+2}" class="muted">Ainda não há peças: carregue primeiro a lista de corte.</td></tr>`}
      <tr class="artrow"><td><b>Artigo completo (conjunto)</b> ${chooseTemplate(a, -1, "artigo completo")}</td><td class="num">1</td>${SETORES.map(x=>`<td><input type="checkbox" id="px-a-${x.k}" data-act="proc" data-i="-1" data-s="${x.k}" ${pa.includes(x.k)?"checked":""} aria-label="${esc(x.t)} — artigo completo"></td>`).join("")}</tr>
    </tbody>
    <tfoot><tr><td colspan="2">Componentes por setor</td>${SETORES.map(x=>`<td class="mono">${rows.filter(r=>(r.processo||[]).includes(x.k)).length + (pa.includes(x.k)?1:0) || "·"}</td>`).join("")}</tr></tfoot>
  </table></div>
  <div class="bar"><b>Gama operatória do artigo:</b> ${rotaHtml(rotaOf(a))}</div>`;
}

/* ---------- view: Fabrico ---------- */
const poleName = id => platform.routing()?.poles.find(pole => pole.id === id)?.name || id;
const locate = (project, item, sector) => platform.operationPole(project, item, sector);
const operationPoleText = (project, item, sector) =>
  poleName(locate(project, item, sector)) || "Atribuição de polo pendente";
function usesOperationMarks(project) {
  return auditedShipments || platform.projectPole(project) || S.lojas[project]?.estado === "Em produção";
}
const poleMatches = (filter, pole) => !filter || (filter === "pending" ? !pole : filter === pole);
const poleFilter = (action, selected) => `<select class="in" data-act="${action}" aria-label="Filtrar polo">
  <option value="">Todos os polos</option>
  ${(platform.routing()?.poles || []).map(pole => `<option value="${esc(pole.id)}" ${pole.id === selected ? "selected" : ""}>${esc(pole.name)}</option>`).join("")}
  <option value="pending" ${selected === "pending" ? "selected" : ""}>Atribuição pendente</option>
</select>`;
function pickButton(l, it, c, sector, label, style = ""){
  const pole = locate(l.id, it.uid, sector);
  const badge = operationPoleBadge(pole, poleName(pole), eligibleOperationPoles(platform.routing(), sector));
  const name = `${setorT(sector)}: ${c.done} de ${c.need} componentes · ${badge.description}`;
  const id = "pick-" + encodeURIComponent(JSON.stringify([l.id, it.uid, sector]));
  return `<span class="operation-pick"><span class="operation-pole" title="${esc(badge.description)}">${esc(badge.label)}</span>
    <button id="${id}" class="sb ${c.st} ${style}" data-act="pick" data-l="${esc(l.id)}" data-u="${esc(it.uid)}" data-s="${sector}" title="${esc(name)}" aria-label="${esc(name)}">${label}</button></span>`;
}
function sectorCell(l, it, st, k){
  const c = st.per[k];
  if (c.st === "na") return `<td class="pc na">·</td>`;
  return `<td class="pc">${pickButton(l, it, c, k, c.st === "done" ? "✓" : `${c.done}/${c.need}`)}</td>`;
}
// Projeto 100% enviada para o Polo 1: todos os artigos com a quantidade toda enviada
function lojaFab100(l){
  const its = (l.itens||[]).filter(it => articleForItem(it));
  return its.length > 0 && its.every(it => num(it.qtd) > 0 && enviado(l.id, it.uid) >= num(it.qtd));
}
function lojaUltEnvio(l){
  let m = ""; for (const it of (l.itens||[])) for (const e of envList(l.id, it.uid)) if (num(e.qtd) > 0 && String(e.em||"") > m) m = String(e.em||"");
  return m;
}
function vFabrico(){
  const todas = sortedLojas();
  const hist = S.fabHist === true;
  const nHist = todas.filter(lojaFab100).length;
  const all = todas.filter(l => hist === lojaFab100(l));
  if (!todas.length) return `<div class="card empty"><h3>Ainda não há projetos</h3><a class="btn pri" href="#lojas">Ir para Projetos</a></div>`;
  const ativas = all.filter(l => l.estado !== "Expedida");
  const histTabs = `<div class="subtabs" role="tablist"><button class="${!hist?"on":""}" data-act="fhist" data-h="0" role="tab">Em curso<span class="cnt">${todas.length - nHist}</span></button><button class="${hist?"on":""}" data-act="fhist" data-h="1" role="tab">Histórico Fabrico<span class="cnt">${nHist}</span></button></div>`;
  const modeTabs = hist ? "" : `<div class="subtabs" role="group" aria-label="Vista"><button class="${S.fabMode==="loja"?"on":""}" data-act="fmode" data-m="loja">Por projeto</button><button class="${S.fabMode==="setor"?"on":""}" data-act="fmode" data-m="setor">Por setor (picagem)</button></div>`;
  const mTopTabs = `<div class="mfab-tabs"><div class="subtabs" role="tablist"><button class="${!hist?"on":""}" data-act="fhist" data-h="0" role="tab">Em curso<span class="cnt">${todas.length - nHist}</span></button><button class="${hist?"on":""}" data-act="fhist" data-h="1" role="tab">Histórico<span class="cnt">${nHist}</span></button></div>${hist ? "" : `<div class="subtabs" role="group" aria-label="Vista"><button class="${S.fabMode==="loja"?"on":""}" data-act="fmode" data-m="loja">Por projeto</button><button class="${S.fabMode==="setor"?"on":""}" data-act="fmode" data-m="setor">Por setor</button></div>`}</div>`;
  const titleBar = "";
  if (!all.length) return titleBar + (MOBILE() ? mTopTabs : `<div class="bar">${histTabs}<span class="grow"></span>${modeTabs}</div>`) + `<div class="card empty"><h3>${hist ? "Ainda não há projetos no histórico" : "Todos os projetos já foram enviados"}</h3><p>${hist ? "Um projeto passa para aqui quando todos os artigos estiverem 100% enviados para o Polo 1." : "Veja-as no Histórico Fabrico."}</p></div>`;
  if (S.fabMode === "setor" && !hist){
    const rows = [];
    const pend = {}; SETORES.forEach(x => pend[x.k] = 0);
    for (const l of ativas) for (const it of (l.itens||[])){
      const st = itemStatus(l.id, it); if (!st) continue;
      SETORES.forEach(x => { if (st.per[x.k].need && st.per[x.k].st !== "done") pend[x.k]++; });
      const c = st.per[S.fabSetor];
      if (c.need && poleMatches(S.fabPole, locate(l.id, it.uid, S.fabSetor)) && (S.fabDone || c.st !== "done"))
        rows.push({l, it, a:articleForItem(it), c, st});
    }
    if (MOBILE()) return titleBar + mTopTabs + `
    <div class="bar">${poleFilter("fab-pole", S.fabPole)}</div>
    <div class="chips">${SETORES.map(x=>`<button class="chip ${S.fabSetor===x.k?"on":""}" data-act="fsetor" data-s="${x.k}">${esc(x.t)} <span class="tag">${pend[x.k]}</span></button>`).join("")}</div>
    <div class="mrow"><b style="flex:1">${esc(setorT(S.fabSetor))} · ${rows.filter(r=>r.c.st!=="done").length} por fazer</b><label class="muted" style="font-size:13px"><input type="checkbox" id="f-done" data-act="fdone" ${S.fabDone?"checked":""}> Concluídos</label></div>
    ${rows.length ? `<div class="mlist">${rows.map(r => { const d = dueInfo(r.l); return `
      <div class="mcard">
        <button class="mi-top" data-act="item-fab" data-l="${esc(r.l.id)}" data-u="${esc(r.it.uid)}">${miniThumb(r.a)}<div class="mi-txt"><span class="ref">${esc(r.a.ref)}</span><div class="mi-nome">${esc(r.a.nome)}</div><div class="due ${d.cls}">${esc(r.l.nome)} · ${fmtDate(r.it.dataEntrega||r.l.dataEntrega)}</div></div><span class="mqtyb">×${fmt(num(r.it.qtd))}</span></button>
        <div class="mrow">${pickButton(r.l, r.it, r.c, S.fabSetor, r.c.st === "done" ? "✓" : `${r.c.done}/${r.c.need}`)}<span style="flex:1"></span>
          ${r.c.st==="done" ? `<span class="pill p-pronta">Concluído</span>` : !locate(r.l.id, r.it.uid, S.fabSetor)
          ? '' : `<button class="btn pri" data-act="pick-all" data-l="${esc(r.l.id)}" data-u="${esc(r.it.uid)}" data-s="${S.fabSetor}">✓ Concluir</button>`}</div>
      </div>`; }).join("")}</div>` : `<div class="mempty">Nada pendente em ${esc(setorT(S.fabSetor))}.</div>`}`;
    return titleBar + `
    <div class="bar">${histTabs}${poleFilter("fab-pole", S.fabPole)}<span class="grow"></span>${modeTabs}</div>
    <div class="chips">${SETORES.map(x=>`<button class="chip ${S.fabSetor===x.k?"on":""}" data-act="fsetor" data-s="${x.k}">${esc(x.t)} <span class="tag">${pend[x.k]}</span></button>`).join("")}</div>
    <div class="bar"><h3>${esc(setorT(S.fabSetor))}</h3><span class="muted">${rows.filter(r=>r.c.st!=="done").length} artigos por concluir · ordenado por data de entrega</span><span class="grow"></span>
      <label class="muted"><input type="checkbox" id="f-done" data-act="fdone" ${S.fabDone?"checked":""}> Mostrar concluídos</label></div>
    ${rows.length ? `<div class="card tw"><table class="rt">
      <thead><tr><th style="width:64px"></th><th>Projeto</th><th>Entrega</th><th>Artigo</th><th class="num">Qtd</th><th>Componentes</th><th>Fase atual</th><th></th></tr></thead>
      <tbody>${rows.map(r=>{ const d = dueInfo(r.l); return `<tr>
        <td>${miniThumb(r.a)}</td><td><b>${esc(r.l.nome)}</b></td><td>${fmtDate(r.it.dataEntrega||r.l.dataEntrega)} <span class="due ${d.cls}">· ${d.txt}</span></td>
        <td><button class="linkbtn" data-act="item-fab" data-l="${esc(r.l.id)}" data-u="${esc(r.it.uid)}"><span class="mono">${esc(r.a.ref)}</span> ${esc(r.a.nome)}</button></td><td class="num">${fmt(num(r.it.qtd))}</td>
        <td>${pickButton(r.l, r.it, r.c, S.fabSetor, `${r.c.done}/${r.c.need}`)}</td>
        <td>${faseHtml(r.st)}</td>
        <td style="text-align:right">${r.c.st==="done" ? `<span class="pill p-pronta">Concluído</span>` : !locate(r.l.id, r.it.uid, S.fabSetor)
          ? '' : `<button class="btn pri" data-act="pick-all" data-l="${esc(r.l.id)}" data-u="${esc(r.it.uid)}" data-s="${S.fabSetor}">✓ Concluir</button>`}</td></tr>`; }).join("")}</tbody></table></div>`
      : `<div class="card empty"><h3>Nada pendente em ${esc(setorT(S.fabSetor))}</h3><p>Os artigos dos projetos ativos que passam por este setor já estão picados, ou ainda não têm processo definido.</p></div>`}`;
  }
  if (!S.fabLoja || !S.lojas[S.fabLoja] || !all.includes(S.lojas[S.fabLoja])) S.fabLoja = (ativas[0] || all[0]).id;
  const l = S.lojas[S.fabLoja]; const pg = lojaProg(l); const d = dueInfo(l);
  const itens = (l.itens||[]).map(it => ({it, a:articleForItem(it), st:itemStatus(l.id, it)})).filter(x => x.a);
  const concl = itens.filter(x => x.st.fase === "concluido").length;
  // separadores: em fabrico / enviados (quantidade do projeto toda enviada para o Polo 1)
  itens.forEach(x => x.env = num(x.it.qtd) > 0 && enviado(l.id, x.it.uid) >= num(x.it.qtd));
  const nEnv = itens.filter(x => x.env).length, nFab = itens.length - nEnv;
  const ftab = hist ? "enviados" : S.fabTab === "enviados" ? "enviados" : "fabrico";
  const vis = hist ? itens : itens.filter(x => ftab === "enviados" ? x.env : !x.env);
  const ult = hist ? lojaUltEnvio(l) : "";
  if (MOBILE()) return titleBar + mTopTabs + `
  <select class="in mfull" id="f-loja" data-act="floja" aria-label="Projeto">${all.map(x=>`<option value="${esc(x.id)}" ${x.id===l.id?"selected":""}>${esc(x.nome)} — ${fmtDate(x.dataEntrega)}</option>`).join("")}</select>
  <div class="mcard">
    <div class="mrow msub"><span>Entrega ${fmtDate(l.dataEntrega)} <span class="due ${d.cls}">· ${d.txt}</span></span><span>${concl}/${itens.length} concluídos</span></div>
    <div class="mprog"><span class="prog"><i style="width:${Math.round(pg.pct*100)}%"></i></span><b>${Math.round(pg.pct*100)}%</b></div>
  </div>
  ${hist ? `<div class="mrow"><span class="pill p-env">✓ 100% enviada para o Polo 1</span>${ult ? `<span class="muted" style="font-size:13px">Último envio ${fmtDT(ult)}</span>` : ""}</div>` : ""}
  ${itens.length && !hist ? `<div class="subtabs" role="tablist"><button class="${ftab==="fabrico"?"on":""}" data-act="fabtab" data-t="fabrico">Em fabrico<span class="cnt">${nFab}</span></button><button class="${ftab==="enviados"?"on":""}" data-act="fabtab" data-t="enviados">Enviados<span class="cnt">${nEnv}</span></button></div>` : ""}
  ${!itens.length ? `<div class="mempty">Este projeto ainda não tem artigos.</div>` : !vis.length ? `<div class="mempty">${ftab==="enviados" ? "Ainda não há artigos enviados." : "Todos os artigos já foram enviados."}</div>` : `
  <p class="mhint">1 toque abre · 2 toques conclui · 3 toques anula.</p>
  <div class="mlist">${vis.map(({it,a,st}) => { const ls = envList(l.id, it.uid), e = enviado(l.id, it.uid), u = ls.filter(x => num(x.qtd) > 0).pop(); return `
    <div class="mcard">
      <button class="mi-top" data-act="item-fab" data-l="${esc(l.id)}" data-u="${esc(it.uid)}">${miniThumb(a)}<div class="mi-txt"><span class="ref">${esc(a.ref)}</span><div class="mi-nome">${esc(a.nome)}</div></div><span class="mqtyb">×${fmt(num(it.qtd))}</span></button>
      <div class="mrow">${faseHtml(st)}${ls.length ? `<button class="envbtn due ${e >= num(it.qtd) ? "far" : "soon"}" data-act="envios" data-l="${esc(l.id)}" data-u="${esc(it.uid)}">Polo 1: ${fmt(e)}/${fmt(num(it.qtd))}${u ? " · " + fmtDT(u.em) : ""} ▸</button>` : ""}</div>
      ${st.tot ? `<div class="mprog"><span class="prog"><i style="width:${Math.round(st.pct*100)}%"></i></span><b>${Math.round(st.pct*100)}%</b></div>` : ""}
      <div class="mchips">${SETORES.filter(x => st.per[x.k].st !== "na").map(x => {
        const c = st.per[x.k];
        return pickButton(l, it, c, x.k, `<span class="k">${esc(x.a)}</span><span class="v">${c.st === "done" ? "✓" : c.done + "/" + c.need}</span>`, "mchip");
      }).join("")}</div>
    </div>`; }).join("")}</div>`}`;
  return titleBar + `
  <div class="bar">
    ${histTabs}
    <select class="in" id="f-loja" data-act="floja" aria-label="Projeto">${all.map(x=>`<option value="${esc(x.id)}" ${x.id===l.id?"selected":""}>${esc(x.nome)} — ${fmtDate(x.dataEntrega)}${x.estado==="Expedida"?" (expedido)":""}</option>`).join("")}</select>
    ${hist ? `<span class="pill p-env">✓ 100% enviada para o Polo 1</span>${ult ? `<span class="muted">Último envio ${fmtDT(ult)}</span>` : ""}` : `<span class="pill ${estadoClass(l.estado)}">${esc(l.estado)}</span><span class="due ${d.cls}">Entrega ${fmtDate(l.dataEntrega)} · ${d.txt}</span>`}
    <span class="grow"></span><a class="btn" href="#loja-${esc(l.id)}">Abrir projeto</a>
  </div>
  <div class="tiles">
    <div class="card tile"><div class="k">Avanço</div><div class="v">${Math.round(pg.pct*100)}%</div>${progHtml(pg.pct)}</div>
    <div class="card tile"><div class="k">Artigos concluídos</div><div class="v">${concl} / ${itens.length}</div></div>
    <div class="card tile"><div class="k">Picagens feitas</div><div class="v">${pg.d} / ${pg.t}</div></div>
  </div>
  ${!hist ? `<div class="bar">${itens.length ? `<div class="subtabs" role="tablist"><button class="${ftab==="fabrico"?"on":""}" data-act="fabtab" data-t="fabrico" role="tab">Em fabrico<span class="cnt">${nFab}</span></button><button class="${ftab==="enviados"?"on":""}" data-act="fabtab" data-t="enviados" role="tab">Enviados<span class="cnt">${nEnv}</span></button></div>` : ""}<span class="grow"></span>${modeTabs}</div>` : ""}
  ${itens.length && !vis.length ? `<div class="card empty"><h3>${ftab==="enviados" ? "Ainda não há artigos enviados" : "Todos os artigos deste projeto já foram enviados"}</h3><p>${ftab==="enviados" ? "Um artigo passa para aqui quando a quantidade do projeto estiver toda enviada para o Polo 1." : "Veja-os no separador Enviados."}</p></div>` : ""}
  ${vis.length ? `<div class="card tw"><table class="rt">
    <thead><tr><th style="width:64px"></th><th>Artigo</th><th class="num">Qtd</th><th>Fase atual</th><th>Avanço</th>${SETORES.map(x=>`<th class="pc" title="${esc(x.t)}">${esc(x.a)}</th>`).join("")}</tr></thead>
    <tbody>${vis.map(({it,a,st})=>`<tr>
      <td>${miniThumb(a)}</td><td><button class="linkbtn" data-act="item-fab" data-l="${esc(l.id)}" data-u="${esc(it.uid)}" title="Abrir componentes e gama operatória"><span class="mono">${esc(a.ref)}</span><br>${esc(a.nome)}</button></td><td class="num">${fmt(num(it.qtd))}</td>
      <td>${faseHtml(st)}${(() => { const ls = envList(l.id, it.uid); if (!ls.length) return ""; const e = enviado(l.id, it.uid), u = ls.filter(x => num(x.qtd) > 0).pop();
        return `<div style="margin-top:4px"><button class="envbtn due ${e >= num(it.qtd) ? "far" : "soon"}" data-act="envios" data-l="${esc(l.id)}" data-u="${esc(it.uid)}" title="Ver envios, imprimir etiqueta ou anular">Polo 1: ${fmt(e)}/${fmt(num(it.qtd))} enviados${u ? " · " + fmtDT(u.em) : ""} ▸</button></div>`; })()}</td><td>${st.tot ? progHtml(st.pct) : ""}</td>
      ${SETORES.map(x=>sectorCell(l, it, st, x.k)).join("")}</tr>`).join("")}</tbody>
  </table></div>
  <p class="muted" style="margin:0">Clique numa célula para picar os componentes desse setor. ✓ = setor concluído · 2/5 = componentes concluídos · ponto = não passa por esse setor.</p>`
  : itens.length ? "" : `<div class="card empty"><h3>Este projeto ainda não tem artigos</h3></div>`}`;
}
// Fabrico por loja: componentes do artigo + gama operatória de cada um, com marcação do que já foi executado
function itemFabModal(lojaId, uid){
  const l = S.lojas[lojaId], it = findItem(lojaId, uid); if (!l || !it) return;
  const a = articleForItem(it); if (!a) return;
  const comps = compsOf(a);
  const rowsCorte = a.codigos || [];
  const qItem = num(it.qtd);
  const savedMeta = {};
  const saved = new Map();
  SETORES.forEach(x => {
    const compsSaved = (S.picks[pickId(lojaId, uid, x.k)] || {}).comps || {};
    savedMeta[x.k] = { ...compsSaved };
    saved.set(x.k, new Set(Object.keys(compsSaved)));
  });
  const draft = new Map();
  const opsBySector = new Map();
  let opsLoaded = false;
  let busy = false;
  const defaultHint = "Selecione os setores a marcar e clique em Gravar picagens. Para corrigir ou anular picagens já gravadas, use Gerir picagens.";
  let notice = { text: defaultHint, tone: "" };
  const fmtTs = ts => { const d = new Date(ts); return isNaN(d) ? "" : d.toLocaleString("pt-PT",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}); };
  const isSaved = (k, compUid) => Boolean(saved.get(k)?.has(compUid));
  const isDraft = (k, compUid) => Boolean(draft.get(k)?.has(compUid));
  const canRecordSector = k => {
    if (!opsLoaded) return !S.ro;
    const op = opsBySector.get(k);
    return Boolean(op && (op.can_record || op.can_record_all));
  };
  const recordBlockedReason = k => {
    const op = opsBySector.get(k);
    if (op && !op.pole) return `${setorT(k)} precisa de polo atribuído em Gerir picagens antes de picar.`;
    return `Sem permissão para registar picagens em ${setorT(k)}.`;
  };
  const eligiblePendingSteps = () => {
    const list = [];
    for (const c of comps) {
      for (const k of c.processo) {
        if (!isSaved(k, c.uid) && canRecordSector(k)) list.push({ k, compUid: c.uid });
      }
    }
    return list;
  };
  const skippedPoleSectors = () => {
    if (!opsLoaded) return [];
    const missing = new Set();
    for (const c of comps) {
      for (const k of c.processo) {
        if (isSaved(k, c.uid)) continue;
        const op = opsBySector.get(k);
        if (op && !op.pole) missing.add(setorT(k));
      }
    }
    return [...missing];
  };
  const draftCount = () => {
    let total = 0;
    for (const set of draft.values()) total += set.size;
    return total;
  };
  const syncOperations = operations => {
    opsBySector.clear();
    for (const op of operations) {
      opsBySector.set(op.sector, op);
      const set = new Set(op.completed || []);
      saved.set(op.sector, set);
      const pendingDraft = draft.get(op.sector);
      if (pendingDraft) {
        for (const id of [...pendingDraft]) {
          if (set.has(id) || !(op.can_record || op.can_record_all)) pendingDraft.delete(id);
        }
        if (!pendingDraft.size) draft.delete(op.sector);
      }
    }
    opsLoaded = true;
  };
  const sentCount = enviado(lojaId, uid);
  const fullySent = (qItem > 0 && sentCount >= qItem) || lojaFab100(l);
  const canShip = hasAnyAction(["shipments.record"]);
  const m = openModal(`<header><h2><span class="mono">${esc(a.ref)}</span> · ${esc(l.nome)}</h2><button class="btn ghost" data-close>✕</button></header>
  <div class="body">
    <div class="bar"><span class="muted">${esc(a.nome||"")} · <b>${fmt(qItem)}</b> un. neste projeto · entrega ${fmtDate(it.dataEntrega||l.dataEntrega)}</span><span class="grow"></span>${(a.desenhosGerais||[]).length ? `<button class="btn sm" id="if-geral">Ver desenho geral</button>` : ""}<span id="if-prog"></span></div>
    <div class="ifab" id="if-list"></div>
    <div class="ifab-hint"><button type="button" class="btn sm" id="if-select-all">Selecionar todos</button><p class="ifab-msg" id="if-msg" role="status"></p></div>
  </div>
  <footer><button class="btn pri" id="if-marks">Gerir picagens</button>${fullySent || !canShip ? "" : '<button class="btn pri" id="if-envio">Envio para Polo 1</button>'}${sentCount ? `<span class="muted ifab-sent">Já enviados: <b>${fmt(sentCount)}</b> de ${fmt(qItem)}</span>` : ""}${canShip ? '<button class="btn pri" id="if-etq" title="Etiqueta A5 do artigo ou só de alguns componentes">🖨 Imprimir etiqueta</button>' : ""}${fullySent || !canShip ? "" : '<button class="btn" id="if-reg" title="Regista como enviado para o Polo 1, sem imprimir etiqueta">✓ Só registar</button>'}${envList(lojaId, uid).length ? `<button class="btn" id="if-hist">Envios</button>` : ""}<span style="flex:1"></span><button class="btn" id="if-close" data-close>Fechar</button><button class="btn pri" id="if-save" disabled>Gravar picagens</button></footer>`, "wide");
  const draw = () => {
    if (!m.isConnected) return;
    let tot = 0, done = 0;
    putMarkup($("#if-list", m), comps.map(c => {
      const r = rowsCorte.find(x => (x.uid || "") === c.uid) || {};
      const steps = c.processo;
      const nDone = steps.filter(k => isSaved(k, c.uid) || isDraft(k, c.uid)).length; tot += steps.length; done += nDone;
      const di = c.conjunto ? -1 : compDoDesenho(a, r.peca);
      return `<div class="ifab-row ${c.conjunto?"conj":""} ${steps.length && nDone===steps.length?"done":""}">
        <div><div class="pn">${c.conjunto ? "Artigo completo (conjunto)" : esc(r.peca || c.nome)}</div>
          <div class="ps">${c.conjunto ? `${fmt(qItem)} un.` : `${esc(r.obs||"")}${r.obs?" · ":""}${esc(r.placa||"")}${maqsOf(r.modulo).length ? ` · <b>CNC: ${maqsOf(r.modulo).join(" / ")}</b>` : ""} · ${fmt(c.qtd)}/un. → <b>${fmt(c.qtd * qItem)}</b> peças${(() => { const ce = compEnviado(lojaId, uid, c.uid); return ce ? ` · <span style="color:var(--accent);font-weight:600">Polo 1: ${fmt(ce)} enviadas</span>` : ""; })()}`}</div></div>
        <div class="steps">${steps.length ? steps.map((k,j) => {
            const savedOn = isSaved(k, c.uid);
            const draftOn = isDraft(k, c.uid);
            const on = savedOn || draftOn;
            const blocked = opsLoaded && !savedOn && !canRecordSector(k);
            const meta = savedMeta[k]?.[c.uid];
            const info = savedOn && meta?.em ? fmtTs(meta.em) : draftOn ? "Por gravar" : blocked ? recordBlockedReason(k) : "";
            return `${j?'<span class="ar">›</span>':""}<button type="button" class="step ${on?"on":""} ${draftOn?"chg":""} ${blocked?"step-blocked":""}" data-k="${k}" data-c="${esc(c.uid)}" aria-pressed="${on}" title="${esc(setorT(k))}${info?" · "+esc(info):""}"><span class="ck">${on?"✓":""}</span>${esc(setorT(k))}</button>`;
          }).join("")
          : `<span class="muted">Sem gama operatória definida</span>`}</div>
        <div>${di >= 0 ? `<button class="btn sm" data-dw="${di}">Ver desenho</button>` : `<span class="muted" style="font-size:11.5px">${c.conjunto ? "" : "sem desenho"}</span>`}</div>
      </div>`; }).join("") || `<div class="empty">Este artigo ainda não tem lista de corte.</div>`);
    putMarkup($("#if-prog", m), tot ? progHtml(done/tot) : "");
    const eligible = eligiblePendingSteps();
    const allSelected = eligible.length > 0 && eligible.every(({ k, compUid }) => isDraft(k, compUid));
    const selectAllBtn = $("#if-select-all", m);
    selectAllBtn.textContent = allSelected ? "Limpar seleção" : "Selecionar todos";
    selectAllBtn.disabled = busy || eligible.length === 0;
    const msgEl = $("#if-msg", m);
    msgEl.textContent = notice.text;
    msgEl.className = "ifab-msg" + (notice.tone ? " " + notice.tone : "");
    msgEl.setAttribute("role", notice.tone === "error" || notice.tone === "warn" ? "alert" : "status");
    const pendingTotal = draftCount();
    const saveBtn = $("#if-save", m);
    saveBtn.disabled = busy || pendingTotal === 0;
    saveBtn.textContent = busy ? "A gravar…" : pendingTotal > 0 ? `Gravar picagens (${pendingTotal})` : "Gravar picagens";
    $("#if-close", m).textContent = pendingTotal > 0 ? "Cancelar" : "Fechar";
  };
  draw();
  getPilotMarks(lojaId, uid, scope.signal).then(operations => {
    if (!m.isConnected || scope.signal.aborted) return;
    syncOperations(operations);
    draw();
  }).catch(() => {});
  $("#if-list", m).addEventListener("click", e => {
    const b = e.target.closest(".step");
    if (b) {
      if (busy) return;
      const k = b.dataset.k, compUid = b.dataset.c;
      if (isSaved(k, compUid)) {
        notice = { text: "Picagem já gravada. Para corrigir ou anular com motivo, use Gerir picagens.", tone: "warn" };
        draw();
        return;
      }
      if (opsLoaded && !canRecordSector(k)) {
        notice = { text: recordBlockedReason(k), tone: "warn" };
        draw();
        return;
      }
      let set = draft.get(k);
      if (set?.has(compUid)) {
        set.delete(compUid);
        if (!set.size) draft.delete(k);
      } else {
        if (!set) { set = new Set(); draft.set(k, set); }
        set.add(compUid);
      }
      const n = draftCount();
      notice = n > 0
        ? { text: `${n} ${n === 1 ? "picagem selecionada" : "picagens selecionadas"}. Clique em Gravar picagens para guardar.`, tone: "" }
        : { text: defaultHint, tone: "" };
      draw();
      return;
    }
    const d = e.target.closest("[data-dw]"); if (d) viewDrawing("componentes", +d.dataset.dw, a.id, a);
  });
  $("#if-select-all", m).onclick = () => {
    if (busy) return;
    const eligible = eligiblePendingSteps();
    const allSelected = eligible.length > 0 && eligible.every(({ k, compUid }) => isDraft(k, compUid));
    if (allSelected) {
      draft.clear();
      notice = { text: defaultHint, tone: "" };
    } else {
      for (const { k, compUid } of eligible) {
        let set = draft.get(k);
        if (!set) { set = new Set(); draft.set(k, set); }
        set.add(compUid);
      }
      const n = draftCount();
      const missingPoles = skippedPoleSectors();
      notice = missingPoles.length
        ? { text: `${n === 1 ? "Selecionada 1 picagem elegível" : `Selecionadas ${n} picagens elegíveis`}. ${missingPoles.join(", ")} ${missingPoles.length === 1 ? "precisa" : "precisam"} de polo atribuído em Gerir picagens.`, tone: "warn" }
        : { text: `Selecionadas todas as picagens pendentes (${n}). Clique em Gravar picagens para guardar.`, tone: "" };
    }
    draw();
  };
  $("#if-save", m).onclick = async () => {
    if (busy || draftCount() === 0) return;
    busy = true;
    notice = { text: "A gravar picagens…", tone: "" };
    draw();
    let savedSectors = 0;
    const errors = [];
    try {
      const freshOps = await getPilotMarks(lojaId, uid, scope.signal);
      if (!m.isConnected || scope.signal.aborted) return;
      syncOperations(freshOps);
      const orderedSectors = [
        ...SETORES.map(x => x.k).filter(k => draft.has(k)),
        ...[...draft.keys()].filter(k => !SETORES.some(x => x.k === k)),
      ];
      const now = new Date().toISOString();
      for (const k of orderedSectors) {
        const selected = [...(draft.get(k) || [])].filter(id => !isSaved(k, id));
        if (!selected.length) { draft.delete(k); continue; }
        const op = opsBySector.get(k);
        if (!op) { errors.push(`${setorT(k)}: operação indisponível.`); continue; }
        const validIds = new Set((op.components || []).map(c => c.id));
        const toRecord = selected.filter(id => validIds.has(id) && !(op.completed || []).includes(id));
        if (!toRecord.length) { draft.delete(k); continue; }
        const pendingOp = (op.components || []).map(c => c.id).filter(id => !(op.completed || []).includes(id));
        try {
          if (op.can_record) {
            await savePilotMark(lojaId, uid, k, { action: "record", components: toRecord, version: op.version });
          } else if (op.can_record_all && pendingOp.every(id => toRecord.includes(id))) {
            await savePilotMark(lojaId, uid, k, { action: "record_all", components: [], version: op.version });
          } else if (!op.pole) {
            errors.push(recordBlockedReason(k));
            continue;
          } else if (op.can_record_all) {
            errors.push(`${setorT(k)}: o seu perfil só permite gravar todos os componentes do setor em conjunto.`);
            continue;
          } else {
            errors.push(recordBlockedReason(k));
            continue;
          }
          savedSectors++;
          let savedSet = saved.get(k);
          if (!savedSet) { savedSet = new Set(); saved.set(k, savedSet); }
          if (!savedMeta[k]) savedMeta[k] = {};
          for (const id of toRecord) {
            savedSet.add(id);
            savedMeta[k][id] = { em: now, por: myId };
          }
          draft.delete(k);
        } catch (err) {
          errors.push(`${setorT(k)}: ${err instanceof Error ? err.message : "não foi possível gravar."}`);
        }
      }
      if (savedSectors > 0) {
        void platform.poll(true);
        try {
          const updatedOps = await getPilotMarks(lojaId, uid, scope.signal);
          if (m.isConnected && !scope.signal.aborted) syncOperations(updatedOps);
        } catch {}
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "Não foi possível carregar o estado das picagens.");
    } finally {
      busy = false;
      if (m.isConnected && !scope.signal.aborted) {
        if (!errors.length) {
          notice = { text: savedSectors === 1 ? "Picagem gravada." : "Picagens gravadas.", tone: "ok" };
          toast(notice.text);
        } else if (savedSectors > 0) {
          notice = { text: `Parte das picagens foi gravada. ${errors.join(" ")}`, tone: "warn" };
        } else {
          notice = { text: errors.join(" "), tone: "error" };
        }
        draw();
      }
    }
  };
  if ($("#if-envio", m)) $("#if-envio", m).onclick = () => envioDialog(lojaId, uid);
  if ($("#if-geral", m)) $("#if-geral", m).onclick = () => { const ds = a.desenhosGerais || []; const i = Math.max(0, ds.findIndex(d => d.tipo === "pdf" && /^10\./.test(d.nome || ""))); viewDrawing("desenhosGerais", i, a.id, a); };
  if ($("#if-etq", m)) $("#if-etq", m).onclick = () => envioDialog(lojaId, uid, true);
  if ($("#if-reg", m)) $("#if-reg", m).onclick = () => envioDialog(lojaId, uid, false, true);
  if ($("#if-hist", m)) $("#if-hist", m).onclick = () => enviosDialog(lojaId, uid);
  $("#if-marks", m).onclick = () => pickModal(lojaId, uid);
}
// ---- Envio para Polo 1 ----
const IMPRESSORA = "HP Logistica";   // impressora das folhas de envio (A5)
const envList = (lojaId, uid) => Object.values(S.envios).filter(e => e.lojaId === lojaId && e.itemUid === uid).sort((x,y) => String(x.em||"").localeCompare(String(y.em||"")));
const fmtDT = ts => { const d = new Date(ts); return ts && !isNaN(d) ? d.toLocaleString("pt-PT",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}) : "—"; };
const enviado = (lojaId, uid) => Object.values(S.envios).filter(e => e.lojaId === lojaId && e.itemUid === uid).reduce((s,e) => s + num(e.qtd), 0);
const compEnviado = (lojaId, uid, cu) => Object.values(S.envios).filter(e => e.lojaId === lojaId && e.itemUid === uid && e.comps).reduce((s,e) => s + (e.comps.filter(x => x.uid === cu).reduce((t,x) => t + num(x.qtd), 0)) * (e.tipo === "anulacao" ? -1 : 1), 0);
// Envio para Polo 1: artigo completo (unidades) ou componentes soltos; a etiqueta pode ser impressa sempre, com ou sem registo
function envioDialog(lojaId, uid, etiqueta, soReg){
  const l = S.lojas[lojaId], it = findItem(lojaId, uid), a = articleForItem(it);
  const tot = num(it.qtd), ja = enviado(lojaId, uid), falta = Math.max(0, tot - ja);
  const rowsCorte = a.codigos || [];
  const comps = compsOf(a).filter(c => !c.conjunto).map(c => { const r = rowsCorte.find(x => (x.uid || "") === c.uid) || {}; const pedido = c.qtd * tot, env = compEnviado(lojaId, uid, c.uid); return {...c, r, pedido, env, falta: Math.max(0, pedido - env)}; });
  let modo = falta > 0 ? "artigo" : (comps.length ? "comp" : "artigo");
  const vr = $("#viewer-root");
  putMarkup(vr, `<div class="mback" style="z-index:70" data-vback><div class="modal" role="dialog" aria-modal="true" style="max-width:640px">
    <header><h2>${etiqueta ? "Imprimir etiqueta · Polo 1" : soReg ? "Registar envio · Polo 1 (sem etiqueta)" : "Envio para Polo 1"}</h2><button class="btn ghost" data-vclose>✕</button></header>
    <div class="body">
      <div><span class="mono" style="font-weight:600;color:var(--accent)">${esc(a.ref)}</span> · ${esc(l.nome)}<br><span class="muted">${esc(a.nome||"")}</span></div>
      <div id="ev-modo" style="display:flex;gap:6px"><button class="btn sm" data-m="artigo">Artigo completo</button>${comps.length ? `<button class="btn sm" data-m="comp">Componentes</button>` : ""}</div>
      <div id="ev-art">
        <div class="muted">Pedido neste projeto: <b>${fmt(tot)}</b> · já enviados: <b>${fmt(ja)}</b> · em falta: <b>${fmt(falta)}</b></div>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px;color:var(--muted);font-weight:500;margin-top:8px">Quantidade
          <input class="in" id="ev-q" type="number" min="1" step="1" value="${falta || tot || 1}" style="font-size:22px;font-weight:700;width:140px"></label>
      </div>
      <div id="ev-comp" style="display:none">
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px"><button class="btn sm" id="ev-call">Selecionar todos</button><button class="btn sm" id="ev-cnone">Limpar</button><span class="muted" style="font-size:12px">Marque as peças prontas e as quantidades.</span></div>
        <div style="border:1px solid var(--line);border-radius:8px;max-height:300px;overflow:auto">
          <table class="envtab"><thead><tr><th></th><th>Peça</th><th>Descrição</th><th class="num">Enviadas</th><th class="num">Qtd</th></tr></thead>
          <tbody>${comps.map((c,i) => `<tr><td><input type="checkbox" data-ci="${i}"></td><td class="mono"><b>${esc(c.r.peca||c.nome)}</b></td><td>${esc(c.r.obs||"")}${c.r.obs&&c.r.placa?" · ":""}<span class="muted">${esc(c.r.placa||"")}</span></td><td class="num">${fmt(c.env)}/${fmt(c.pedido)}</td><td class="num"><input class="in" data-cq="${i}" type="number" min="1" step="1" value="${c.falta || c.qtd}" style="width:70px;text-align:right"></td></tr>`).join("")}</tbody></table>
        </div>
      </div>
      <p class="muted" style="margin:0;font-size:12px" id="ev-nota"></p>
    </div>
    <footer><button class="btn ${etiqueta ? "pri big" : ""}" id="ev-print" title="Gera só a etiqueta A5, sem registar envio">🖨 Só imprimir etiqueta</button><span style="flex:1"></span><button class="btn" data-vclose>Cancelar</button><button class="btn ${soReg ? "pri big" : ""}" id="ev-reg" title="Regista o envio sem imprimir etiqueta">✓ Só registar</button><button class="btn ${etiqueta || soReg ? "" : "pri big"}" id="ev-ok">Registar envio e imprimir</button></footer></div></div>`);
  const q = $("#ev-q", vr);
  const setModo = md => { modo = md;
    $$("#ev-modo [data-m]", vr).forEach(b => b.classList.toggle("pri", b.dataset.m === md));
    $("#ev-art", vr).style.display = md === "artigo" ? "" : "none"; $("#ev-comp", vr).style.display = md === "comp" ? "" : "none";
    putMarkup($("#ev-nota", vr), md === "artigo"
      ? `Ao completar a quantidade do projeto, o artigo fica concluído em todos os setores.${falta ? "" : " <b>Já foi tudo enviado</b> — pode reimprimir a etiqueta."} Etiqueta A5 para a <b>${IMPRESSORA}</b>.`
      : `Envio parcial: fica registado por peça (não conta como artigo enviado). A etiqueta A5 leva a lista das peças e, se for só uma, o desenho dela.`);
    if (md === "artigo") later(() => { q.focus(); q.select(); }, 30);
  };
  $("#ev-modo", vr).onclick = e => { const b = e.target.closest("[data-m]"); if (b) setModo(b.dataset.m); };
  if ($("#ev-call", vr)){ $("#ev-call", vr).onclick = () => $$("[data-ci]", vr).forEach(x => x.checked = true); $("#ev-cnone", vr).onclick = () => $$("[data-ci]", vr).forEach(x => x.checked = false); }
  $$("[data-cq]", vr).forEach(x => x.addEventListener("input", () => { const cb = $(`[data-ci="${x.dataset.cq}"]`, vr); if (cb) cb.checked = num(x.value) > 0; }));
  setModo(modo);
  const escolhidos = () => $$("[data-ci]", vr).filter(x => x.checked).map(x => { const c = comps[+x.dataset.ci]; return {uid: c.uid, peca: c.r.peca || c.nome, obs: c.r.obs || "", placa: c.r.placa || "", qtd: Math.round(num($(`[data-cq="${x.dataset.ci}"]`, vr).value))}; }).filter(x => x.qtd > 0);
  const busy = on => { $("#ev-ok", vr).disabled = on; $("#ev-reg", vr).disabled = on; $("#ev-print", vr).disabled = on; };
  $("#ev-print", vr).onclick = async () => {
    let doc, n;
    if (modo === "artigo"){ n = Math.round(num(q.value)); if (n <= 0) return toast("Indique uma quantidade."); }
    else { const sel = escolhidos(); if (!sel.length) return toast("Marque pelo menos um componente."); n = sel.reduce((s,x) => s + x.qtd, 0); busy(true); try{ doc = await folhaEnvioPdf(a, l, it, n, ja, tot, null, sel); await imprimirEtiqueta(doc, a, l, n); }catch(e){ toast("A etiqueta falhou: " + (e.message || e)); } busy(false); return; }
    busy(true);
    try{ doc = await folhaEnvioPdf(a, l, it, n, ja, tot, null); await imprimirEtiqueta(doc, a, l, n); }catch(e){ toast("A etiqueta falhou: " + (e.message || e)); }
    busy(false);
  };
  const registar = async imprimir => {
    const bt = imprimir ? $("#ev-ok", vr) : $("#ev-reg", vr);
    const now = new Date().toISOString();
    if (modo === "comp"){
      const sel = escolhidos(); if (!sel.length) return toast("Marque pelo menos um componente.");
      busy(true); bt.textContent = imprimir ? "A gerar…" : "A registar…";
      const n = sel.reduce((s,x) => s + x.qtd, 0);
      const ev = {lojaId, itemUid: uid, artigoId: a.id, ref: a.ref, loja: l.nome, qtd: 0, tipo: "componentes", comps: sel.map(x => ({uid: x.uid, peca: x.peca, obs: x.obs, placa: x.placa, qtd: x.qtd})), destino: "Polo 1", em: now, por: myId};
      const ref = db.collection("envios").doc();
      try{ await ref.set(ev); }catch(e){
        busy(false); bt.textContent = imprimir ? "Registar envio e imprimir" : "✓ Só registar";
        return toast("Não foi possível registar o envio: " + (e.message || e.code));
      }
      if (imprimir){ try{ await imprimirEtiqueta(await folhaEnvioPdf(a, l, it, n, ja, tot, now, sel), a, l, n); }catch(e){ toast("Envio registado, mas a etiqueta falhou: " + (e.message || e)); } }
      else toast(`Envio registado (sem etiqueta): ${n} peça(s) de ${a.ref}.`);
      closeModal(); render(true); enviosDialog(lojaId, uid, ref.id); return;
    }
    const qtd = Math.round(num(q.value)); if (qtd <= 0) return toast("Indique uma quantidade.");
    if (qtd > falta) return toast(falta ? `Só faltam enviar ${falta}. Para reimprimir use "Só imprimir etiqueta".` : `Já foi tudo enviado. Use "Só imprimir etiqueta" ou envie componentes.`);
    busy(true); bt.textContent = imprimir ? "A gerar…" : "A registar…";
    const ev = {lojaId, itemUid: uid, artigoId: a.id, ref: a.ref, loja: l.nome, qtd, destino: "Polo 1", em: now, por: myId};
    const marcas = [];
    if (!usesOperationMarks(lojaId, uid) && ja + qtd >= tot){   // completo: conclui todos os setores do artigo neste projeto
      for (const x of SETORES){
        const cs = compsOf(a).filter(c => c.processo.includes(x.k)); if (!cs.length) continue;
        const cur = clean((S.picks[pickId(lojaId, uid, x.k)]||{}).comps || {});
        let mud = false; cs.forEach(c => { if (!cur[c.uid]){ cur[c.uid] = {em: now, por: myId, envio: true}; marcas.push([x.k, c.uid]); mud = true; } });
        if (mud) savePick(lojaId, it, x.k, cur);
      }
    }
    ev.marcas = marcas.map(([k,c]) => k + "|" + c);
    const ref = db.collection("envios").doc();
    try{ await ref.set(ev); }catch(e){
      busy(false); bt.textContent = imprimir ? "Registar envio e imprimir" : "✓ Só registar";
      return toast("Não foi possível registar o envio: " + (e.message || e.code));
    }
    if (imprimir){ try{ await imprimirEtiqueta(await folhaEnvioPdf(a, l, it, qtd, ja + qtd, tot, now), a, l, qtd); }catch(e){ toast("Envio registado, mas a etiqueta falhou: " + (e.message || e)); } }
    else toast(`Envio registado (sem etiqueta): ${qtd} × ${a.ref}.`);
    closeModal(); render(true); enviosDialog(lojaId, uid, ref.id);
  };
  $("#ev-ok", vr).onclick = () => registar(true);
  $("#ev-reg", vr).onclick = () => registar(false);
}
function anularDialog(lojaId, uid){
  const l = S.lojas[lojaId], it = findItem(lojaId, uid), a = articleForItem(it);
  const tot = num(it.qtd), ja = enviado(lojaId, uid);
  const hist = Object.values(S.envios).filter(e => e.lojaId === lojaId && e.itemUid === uid).sort((x,y) => String(x.em).localeCompare(String(y.em)));
  const fd = ts => { const d = new Date(ts); return isNaN(d) ? "" : d.toLocaleString("pt-PT",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}); };
  const vr = $("#viewer-root");
  putMarkup(vr, `<div class="mback" style="z-index:70" data-vback><div class="modal" role="dialog" aria-modal="true" style="max-width:460px">
    <header><h2>Anular envio</h2><button class="btn ghost" data-vclose>✕</button></header>
    <div class="body">
      <div><span class="mono" style="font-weight:600;color:var(--accent)">${esc(a.ref)}</span> · ${esc(l.nome)}</div>
      <div class="muted">Pedido: <b>${fmt(tot)}</b> · enviados: <b>${fmt(ja)}</b></div>
      <div style="font-size:12.5px;border:1px solid var(--line);border-radius:8px;max-height:150px;overflow:auto">${hist.map(e => `<div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid var(--line)"><span>${fd(e.em)}</span><b style="color:${num(e.qtd) < 0 || e.tipo === "anulacao" ? "var(--bad)" : "inherit"}">${e.comps ? (e.tipo === "anulacao" ? "anuladas peças: " : "peças: ") + e.comps.map(x => esc(x.peca) + " ×" + fmt(x.qtd)).join(", ") : num(e.qtd) < 0 ? "anulados " + fmt(-num(e.qtd)) : "enviados " + fmt(num(e.qtd))}</b></div>`).join("")}</div>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px;color:var(--muted);font-weight:500">Quantidade a anular
        <input class="in" id="an-q" type="number" min="1" max="${ja}" step="1" value="${ja}" style="font-size:22px;font-weight:700;width:140px"></label>
      <p class="muted" style="margin:0;font-size:12px">Fica registada a anulação no histórico. Se os enviados ficarem abaixo do pedido, os setores marcados automaticamente pelo envio voltam a ficar por fazer.</p>
    </div>
    <footer><button class="btn" data-vclose>Cancelar</button><button class="btn pri big" id="an-ok" style="background:var(--bad);border-color:var(--bad)">Anular</button></footer></div></div>`);
  const q = $("#an-q", vr); later(() => { q.focus(); q.select(); }, 30);
  $("#an-ok", vr).onclick = async () => {
    const n = Math.round(num(q.value));
    if (n <= 0 || n > ja) return toast(`Indique uma quantidade entre 1 e ${fmt(ja)}.`);
    $("#an-ok", vr).disabled = true;
    const ev = {lojaId, itemUid: uid, artigoId: a.id, ref: a.ref, loja: l.nome, qtd: -n, destino: "Polo 1", tipo: "anulacao", em: new Date().toISOString(), por: myId};
    const ref = db.collection("envios").doc();
    try{ await ref.set(ev); }catch(e){
      $("#an-ok", vr).disabled = false;
      return toast("Não foi possível anular: " + (e.message || e.code));
    }
    if (!usesOperationMarks(lojaId, uid) && ja - n < tot){   // deixou de estar todo enviado: retira as marcas que o envio tinha feito
      const marcas = new Set(hist.flatMap(e => e.marcas || []));
      for (const x of SETORES){
        const id = pickId(lojaId, uid, x.k); const cur = clean((S.picks[id]||{}).comps || {}); let mud = false;
        for (const c of Object.keys(cur)) if (marcas.has(x.k + "|" + c) && cur[c].envio){ delete cur[c]; mud = true; }
        if (mud) savePick(lojaId, it, x.k, cur);
      }
    }
    putMarkup(vr, ""); closeModal(); render(true); toast(`Anulados ${n} × ${a.ref} (${l.nome}).`);
  };
}
async function imagemDeAsset(d){
  const b = await (await fetch(blobUrl(d.id))).blob();
  const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
  const dim = await new Promise(r => { const im = new Image(); im.onload = () => r({w: im.naturalWidth, h: im.naturalHeight}); im.onerror = () => r({w:4,h:3}); im.src = url; });
  return {url, ...dim};
}
async function imagemDoArtigo(a, compDw){
  // desenho para a folha: desenho do componente (envio de 1 peça); senão PDF "10." do desenho geral; senão a primeira imagem (folder)
  const ds = compDw ? [compDw] : (a.desenhosGerais || []);
  const pdf = ds.find(d => d.tipo === "pdf" && /^10\./.test(d.nome || "")) || ds.find(d => d.tipo === "pdf");
  const img = ds.find(d => d.tipo !== "pdf");
  if (pdf){ try{ const doc = await openPdf(pdf.id); const c = await renderPdfPage(doc, 1, 1600); return {url: c.toDataURL("image/jpeg", .9), w: c.width, h: c.height}; }catch(e){} }
  if (img){
    const b = await (await fetch(blobUrl(img.id))).blob();
    const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
    const dim = await new Promise(r => { const im = new Image(); im.onload = () => r({w: im.naturalWidth, h: im.naturalHeight}); im.onerror = () => r({w:4,h:3}); im.src = url; });
    return {url, ...dim};
  }
  return null;
}
async function folhaEnvioPdf(a, l, it, qtd, acumulado, tot, em, comps){
  await loadScript(JSPDF);
  const {jsPDF} = window.jspdf;
  const doc = new jsPDF({orientation:"portrait", unit:"mm", format:"a5"});   // 148 × 210
  const W = 148, M = 8;
  const dt = fmtDT(em || new Date().toISOString());
  doc.setFillColor(14,43,34); doc.rect(0, 0, W, 16, "F");
  doc.setTextColor(255); doc.setFont("helvetica","bold"); doc.setFontSize(14); doc.text("ENVIO PARA POLO 1", M, 10.5);
  doc.setFont("helvetica","normal"); doc.setFontSize(8); doc.text(dt, W - M, 10.5, {align:"right"});
  doc.setTextColor(0);
  // loja
  doc.setFontSize(8); doc.setTextColor(110); doc.text("LOJA", M, 24);
  doc.setTextColor(0); doc.setFont("helvetica","bold"); doc.setFontSize(20); doc.text(String(l.nome||""), M, 32);
  if (l.codigo){ doc.setFont("helvetica","normal"); doc.setFontSize(9); doc.text("Encomenda " + l.codigo, W - M, 32, {align:"right"}); }
  doc.setDrawColor(200); doc.line(M, 36, W - M, 36);
  // código + quantidade
  doc.setFontSize(8); doc.setTextColor(110); doc.setFont("helvetica","normal"); doc.text("CÓDIGO", M, 43); doc.text("QUANTIDADE", W - M, 43, {align:"right"});
  doc.setTextColor(0); doc.setFont("courier","bold"); doc.setFontSize(24); doc.text(String(a.ref||""), M, 53);
  doc.setFont("helvetica","bold"); doc.setFontSize(32); doc.text(String(qtd), W - M, 54, {align:"right"});
  doc.setFont("helvetica","normal"); doc.setFontSize(8.5); doc.setTextColor(90);
  doc.text(comps ? (qtd === 1 ? "peça" : "peças") + " (componentes)" : `${acumulado} de ${tot} enviados`, W - M, 59, {align:"right"});
  const nome = doc.splitTextToSize(String(a.nome||""), W - 2*M - 40); doc.text(nome, M, 59);
  doc.setTextColor(0); doc.line(M, 64, W - M, 64);
  // desenho
  let by = 68;
  if (comps){
    doc.setFont("helvetica","bold"); doc.setFontSize(9); doc.text("COMPONENTES", M, 70);
    const lin = comps.slice(0, 14); let y = 75;
    doc.setFontSize(8); doc.setTextColor(110); doc.setFont("helvetica","normal"); doc.text("Peça", M, y); doc.text("Descrição", M + 42, y); doc.text("Qtd", W - M, y, {align:"right"}); y += 1.5; doc.setDrawColor(200); doc.line(M, y, W - M, y); y += 4;
    doc.setTextColor(0);
    lin.forEach(x => { doc.setFont("courier","bold"); doc.setFontSize(9); doc.text(String(x.peca||"").slice(0, 22), M, y); doc.setFont("helvetica","normal"); doc.setFontSize(8.5); doc.text(doc.splitTextToSize([x.obs, x.placa].filter(Boolean).join(" · "), W - 2*M - 58)[0] || "", M + 42, y); doc.setFont("helvetica","bold"); doc.setFontSize(10); doc.text(String(x.qtd), W - M, y, {align:"right"}); y += 5.2; });
    if (comps.length > lin.length){ doc.setFont("helvetica","italic"); doc.setFontSize(8); doc.text(`+ ${comps.length - lin.length} componentes (ver registo na app)`, M, y); y += 5; }
    doc.setFont("helvetica","normal"); by = y + 2;
  }
  let compDw = null;
  if (comps && comps.length === 1){ const di = compDoDesenho(a, comps[0].peca); if (di >= 0) compDw = a.componentes[di]; }
  const bx = M, bw = W - 2*M, bh = 210 - by - 14;
  const im = bh >= 20 ? await imagemDoArtigo(a, compDw) : null;
  if (bh >= 20){ doc.setDrawColor(220); doc.rect(bx, by, bw, bh); }
  if (bh < 20){}
  else if (im){
    const r = Math.min((bw - 6) / im.w, (bh - 6) / im.h), w = im.w * r, h = im.h * r;
    doc.addImage(im.url, /png/.test(im.url.slice(0,30)) ? "PNG" : "JPEG", bx + (bw - w)/2, by + (bh - h)/2, w, h);
  } else { doc.setFontSize(10); doc.setTextColor(150); doc.text("Sem desenho na biblioteca", W/2, by + bh/2, {align:"center"}); doc.setTextColor(0); }
  doc.setFontSize(7.5); doc.setTextColor(120); doc.text("Média 6 · Lacoste — imprimir em " + IMPRESSORA + " (A5)", M, 205); doc.text(`${a.ref} · ${l.nome}`, W - M, 205, {align:"right"});
  return doc;
}
async function guardarFolha(doc, a, l, qtd){
  if (!downloads) throw new Error("descarga indisponível nesta vista");
  try{ await downloads.save({filename: `Etiqueta_${safeName(l.nome)}_${safeName(a.ref)}_${qtd}un.pdf`, data: doc.output("arraybuffer")}); toast(`Etiqueta guardada: ${qtd} × ${a.ref}.`); }
  catch(e){ if (e && e.code === "declined") toast("Etiqueta não descarregada."); else throw new Error(e.code || e.message, { cause: e }); }
}
// A página não pode imprimir diretamente (sandbox): grava "Polo1_*.pdf" nas Transferências e o
// programa "Impressão Polo 1" (no PC) imprime-o logo na HP Logistica em A5 e arquiva-o.
async function imprimirEtiqueta(doc, a, l, qtd){
  if (!downloads) throw new Error("descarga indisponível nesta vista");
  const hm = new Date().toTimeString().slice(0,8).replace(/:/g,"");
  try{ await downloads.save({filename: `Polo1_${safeName(l.nome)}_${safeName(a.ref)}_${qtd}un_${hm}.pdf`, data: doc.output("arraybuffer")}); toast("Etiqueta enviada para a " + IMPRESSORA + " (A5)."); }
  catch(e){ if (e && e.code === "declined") toast("Etiqueta não enviada (descarga recusada)."); else throw new Error(e.code || e.message, { cause: e }); }
}
// Histórico de envios de um artigo numa loja: data, quantidade, imprimir etiqueta, anular
function enviosDialog(lojaId, uid, novoId){
  const vr = $("#viewer-root");
  const l = S.lojas[lojaId], it = findItem(lojaId, uid); if (!l || !it) return;
  const a = articleForItem(it) || {}; const tot = num(it.qtd); const list = envList(lojaId, uid);
  let acc = 0;
  const anulados = new Set(list.filter(e => e.anulaId).map(e => e.anulaId));
  const rows = list.map(e => { const q = num(e.qtd); acc += q; const anul = q < 0 || e.tipo === "anulacao";
    if (e.comps){ const n = e.comps.reduce((s,x) => s + num(x.qtd), 0); return `<tr class="${anul ? "anul" : ""}">
    <td>${fmtDT(e.em)}${e.id === novoId ? ' <span class="pill p-pronta">novo</span>' : ""}</td><td>${anul ? "Anulação peças" : "Componentes"}<div class="muted" style="font-size:11.5px">${e.comps.map(x => esc(x.peca) + " ×" + fmt(x.qtd)).join(", ")}</div></td><td class="num"><b>${anul ? "−" : ""}${fmt(n)}</b> pç</td><td class="num muted">—</td>
    <td style="text-align:right;white-space:nowrap">${anul ? "" : `<button class="btn sm pri" data-ev-print="${esc(e.id)}">🖨 Imprimir etiqueta</button>
      <button class="btn sm" data-ev-pdf="${esc(e.id)}" title="Descarregar a etiqueta em PDF">PDF</button>${anulados.has(e.id) ? "" : ` <button class="btn sm danger" data-ev-anul="${esc(e.id)}" title="Anular este envio de componentes">Anular</button>`}`}</td></tr>`; }
    return `<tr class="${anul ? "anul" : ""}">
    <td>${fmtDT(e.em)}${e.id === novoId ? ' <span class="pill p-pronta">novo</span>' : ""}</td><td>${anul ? "Anulação" : "Envio"}</td><td class="num"><b>${fmt(q)}</b></td><td class="num muted">${fmt(acc)} / ${fmt(tot)}</td>
    <td style="text-align:right;white-space:nowrap">${anul ? "" : `<button class="btn sm pri" data-ev-print="${esc(e.id)}" data-acc="${acc}">🖨 Imprimir etiqueta</button>
      <button class="btn sm" data-ev-pdf="${esc(e.id)}" data-acc="${acc}" title="Descarregar a etiqueta em PDF">PDF</button>`}</td></tr>`; }).join("");
  putMarkup(vr, `<div class="mback" style="z-index:70" data-vback><div class="modal" role="dialog" aria-modal="true" style="max-width:680px">
    <header><h2>Envios para Polo 1</h2><button class="btn ghost" data-vclose>✕</button></header>
    <div class="body">
      <div><span class="mono" style="font-weight:600;color:var(--accent)">${esc(a.ref||"")}</span> · ${esc(l.nome)}<br><span class="muted">${esc(a.nome||"")} · pedido ${fmt(tot)} · enviados <b>${fmt(acc)}</b></span></div>
      ${list.length ? `<table class="envtab"><thead><tr><th>Data</th><th>Tipo</th><th class="num">Qtd</th><th class="num">Acumulado</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
        : `<div class="empty">Sem envios registados.</div>`}
      <p class="muted" style="margin:0;font-size:12px">"Imprimir etiqueta" envia logo para a <b>${IMPRESSORA}</b> (A5) através do programa Impressão Polo 1 do PC. "PDF" só guarda o ficheiro.</p>
    </div>
    <footer><button class="btn pri" id="evs-novo">Novo envio / etiqueta</button>${acc > 0 ? `<button class="btn danger" id="evs-anular">Anular envio</button>` : ""}<span style="flex:1"></span><button class="btn" data-vclose>Fechar</button></footer></div></div>`);
  const m = $(".modal", vr);
  $("#evs-novo", m).onclick = () => envioDialog(lojaId, uid);
  if ($("#evs-anular", m)) $("#evs-anular", m).onclick = () => anularDialog(lojaId, uid);
  m.onclick = async ev => {
    const ba = ev.target.closest("[data-ev-anul]");
    if (ba){ const e0 = S.envios[ba.dataset.evAnul]; if (!e0) return; ba.disabled = true;
      const an = {lojaId, itemUid: uid, artigoId: a.id, ref: a.ref, loja: l.nome, qtd: 0, tipo: "anulacao", anulaId: e0.id, comps: e0.comps, destino: "Polo 1", em: new Date().toISOString(), por: myId};
      const ref = db.collection("envios").doc();
      try{ await ref.set(an); toast("Envio de componentes anulado."); }catch(err){
        ba.disabled = false;
        return toast("Não foi possível anular: " + (err.message || err.code));
      }
      render(true); enviosDialog(lojaId, uid); return; }
    const bp = ev.target.closest("[data-ev-print],[data-ev-pdf]"); if (!bp) return;
    const e = S.envios[bp.dataset.evPrint || bp.dataset.evPdf]; if (!e) return;
    const txt = bp.textContent; bp.disabled = true; bp.textContent = "A preparar…";
    try{
      const n = e.comps ? e.comps.reduce((s,x) => s + num(x.qtd), 0) : num(e.qtd);
      const doc = await folhaEnvioPdf(a, l, it, n, +bp.dataset.acc || 0, tot, e.em, e.comps || null);
      if (bp.dataset.evPrint) await imprimirEtiqueta(doc, a, l, n); else await guardarFolha(doc, a, l, n);
    }catch(err){ toast("Não foi possível gerar a etiqueta: " + (err.message || err)); }
    bp.disabled = false; bp.textContent = txt;
  };
}
function savePick(lojaId, it, setor, comps){
  const id = pickId(lojaId, it.uid, setor);
  const d = {lojaId, itemUid: it.uid, artigoId: it.artigoId, setor, comps, atualizadoEm: new Date().toISOString()};
  S.picks[id] = {...d, id}; saveDoc("picagens/" + id, d);
  if (setor === "corte" && Object.keys(comps || {}).length) marcarEmProducao(S.lojas[lojaId]);
}
// a partir da primeira peça cortada, a loja passa a "Em produção" (só se ainda estava em orçamento/preparação)
const ESTADOS_ANTES = ["", "Orçamento", "Em preparação"];
const lojaCortada = l => (l.itens||[]).some(it => { const p = S.picks[pickId(l.id, it.uid, "corte")]; return p && Object.keys(p.comps || {}).length > 0; });
function marcarEmProducao(l){
  if (!l || !ESTADOS_ANTES.includes(l.estado || "")) return;
  const c = clean(l); c.id = l.id; c.estado = "Em produção"; saveLoja(c);
}
function findItem(lojaId, uid){ const l = S.lojas[lojaId]; return l && (l.itens||[]).find(i => i.uid === uid); }
function pickModal(lojaId, uid, setor, gesture = "open"){
  const shop = S.lojas[lojaId], item = findItem(lojaId, uid);
  if (!shop || !item) return;
  closeModal();
  showMarks({ project: lojaId, item: uid, sector: setor, title: articleForItem(item)?.ref || uid, shop: shop.nome }, gesture);
}
function pickClicks(lojaId, uid, setor, event){
  pickGestures.click(JSON.stringify([lojaId, uid, setor]), event,
    actions?.includes("marks.record_all") || actions?.includes("marks.correct"),
    gesture => pickModal(lojaId, uid, setor, gesture));
}
/* ---------- view: Produção ---------- */
// artigos de uma loja que ficam fora do plano de corte (chave loja~item)
const prodInc = (l, it) => !S.prodExcl.has(l.id + "~" + it.uid);
function prodArtsHtml(lojas){
  const its = lojas.flatMap(l => (l.itens||[]).map(it => ({l, it, a: articleForItem(it)})).filter(x => x.a));
  if (!its.length) return "";
  const n = its.filter(x => prodInc(x.l, x.it)).length, multi = lojas.length > 1;
  return `<div class="card pad" style="display:flex;flex-direction:column;gap:8px">
    <div class="bar"><b>Artigos no plano de corte</b><span class="muted">${n} de ${its.length} selecionados</span><span class="grow"></span><button class="btn sm ghost" data-act="pinc-all">Selecionar todos</button><button class="btn sm ghost" data-act="pinc-none">Nenhum</button></div>
    <div class="pgrid">${its.map(({l, it, a}) => { const on = prodInc(l, it), sem = !(a.codigos||[]).length; return `
      <div class="pit ${on ? "" : "off"}" data-act="pinc" data-k="${esc(l.id + "~" + it.uid)}" role="checkbox" aria-checked="${on}" tabindex="0" title="${sem ? "Sem lista de corte" : (on ? "Clique para tirar do plano" : "Clique para incluir no plano")}">
        <input type="checkbox" ${on ? "checked" : ""} tabindex="-1" style="pointer-events:none">${miniThumb(a)}
        <div style="min-width:0;flex:1"><div class="mono" style="font-weight:600;color:var(--accent)">${esc(a.ref)}</div><div class="pit-n">${esc(a.nome||"")}</div>${multi ? `<div class="muted" style="font-size:11.5px">${esc(l.nome)}</div>` : ""}${sem ? `<div style="font-size:11.5px;color:var(--bad)">sem lista de corte</div>` : ""}</div>
        <b style="font-size:15px">×${fmt(num(it.qtd))}</b>
      </div>`; }).join("")}</div>
  </div>`;
}
function prodData(){
  const lojas = sortedLojas().filter(l => S.prodSel.has(l.id));
  const linhas = [];   // per artigo detail
  const artigosList = [];
  for (const l of lojas){
    for (const it of (l.itens||[])){
      const a = articleForItem(it); if (!a || !prodInc(l, it)) continue;
      const q = num(it.qtd);
      artigosList.push({loja:l.nome, ref:a.ref, nome:a.nome, qtd:q, entrega: it.dataEntrega || l.dataEntrega, obs: it.obs||""});
      for (const c of (a.codigos||[])){
        const pu = num(c.qtd) / (num(a.qtdMoveis) || 1);
        linhas.push({loja:l.nome, ref:a.ref, artigo:a.nome, artId:a.id, revisionId:a.revisionId, revisionCode:a.revisao, artQtd:q, ...c, qUnit:pu, total:pu*q});
      }
    }
  }
  const map = new Map();
  for (const r of linhas){
    const key = [r.peca||r.programa, r.placa, r.cc, r.lc, r.ec, r.cf, r.lf, r.ef].join("|").toLowerCase();
    if (!map.has(key)) map.set(key, {...r, total:0, origens:new Map()});
    const m = map.get(key); m.total += r.total;
    const originKey = r.revisionId || r.artId;
    if (!m.origens.has(originKey)) {
      const label = (r.ref || r.artigo) + (r.revisionId ? ` · ${r.revisionCode}` : "");
      m.origens.set(originKey, {label, articleId:r.artId, revisionId:r.revisionId, quantity:0});
    }
    m.origens.get(originKey).quantity += r.total;
  }
  const cmp = (x,y) => String(x||"").localeCompare(String(y||""),"pt",{numeric:true});
  const cons = [...map.values()].sort((a,b)=> cmp(grupoOf(a),grupoOf(b)) || cmp(a.peca,b.peca));
  return {lojas, linhas, cons, artigosList};
}
// Desenho geral em PDF para imprimir: o PDF "10." tal como está; se só houver imagem, gera um PDF A4 com ela
// Pergunta o que fazer com o desenho geral: imprimir, gravar o PDF ou ambos
// Pergunta o que fazer com um desenho: imprimir, gravar o PDF ou ambos.
// d = desenho concreto (visualizador); sem d usa o desenho geral do artigo. Abre por cima do visualizador.
function desenhoEscolha(a, btn, d){
  if (!a) return;
  let cr = $("#choice-root"); if (!cr){ cr = document.createElement("div"); cr.id = "choice-root"; ($("#drawing-overlay dialog") || document.body).appendChild(cr); }
  const titulo = d ? (d.nome || d.ficheiro || "Desenho") : "Desenho geral";
  putMarkup(cr, `<div class="mback" style="z-index:85" data-cback><div class="modal" role="dialog" aria-modal="true" style="max-width:420px">
    <header><h2>${esc(titulo)} · ${esc(a.ref || "")}</h2><button class="btn ghost" data-cclose>✕</button></header>
    <div class="body"><p class="muted" style="margin:0">O que quer fazer com o desenho?</p>
      <div style="display:flex;flex-direction:column;gap:8px">
        <button class="btn pri big" data-dm="print">🖨 Imprimir na impressora</button>
        <button class="btn big" data-dm="save">💾 Gravar o PDF</button>
        <button class="btn big" data-dm="both">🖨 + 💾 Ambos</button>
      </div>
      <p class="muted" style="margin:0;font-size:12px">"Imprimir" envia para a <b>${IMPRESSORA}</b> através do programa Impressão Polo 1 do PC, como as etiquetas.</p></div></div></div>`);
  cr.onclick = e => {
    e.stopPropagation();
    if (e.target.closest("[data-cclose]") || e.target.hasAttribute("data-cback")){ putMarkup(cr, ""); return; }
    const b = e.target.closest("[data-dm]"); if (!b) return; putMarkup(cr, ""); desenhoPdf(a, btn, b.dataset.dm, d);
  };
}
const PDFLIB_SRC = vendorUrl("pdf-lib.js", "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js");
// acrescenta ao PDF uma ação que abre a janela de impressão quando o ficheiro é aberto
async function pdfComImpressao(data){
  await loadScript(PDFLIB_SRC);
  const doc = await PDFLib.PDFDocument.load(data, {ignoreEncryption: true});
  doc.addJavaScript("imprimir", "this.print({bUI: true, bSilent: false, bShrinkToFit: true});");
  return (await doc.save()).buffer;
}
async function desenhoPdf(a, btn, modo = "save", dd){
  if (!a) return; if (!downloads) return toast("Descarga indisponível nesta vista.");
  const ds = a.desenhosGerais || [];
  const pdf = dd ? (dd.tipo === "pdf" ? dd : null) : (ds.find(d => d.tipo === "pdf" && /^10\./.test(d.nome || d.ficheiro || "")) || ds.find(d => d.tipo === "pdf"));
  const txt = btn ? btn.textContent : ""; if (btn){ btn.disabled = true; btn.textContent = "A preparar…"; }
  try{
    let data, nome;
    if (pdf){ data = await (await fetch(blobUrl(pdf.id))).arrayBuffer(); nome = (pdf.ficheiro || ((pdf.nome || a.ref) + ".pdf")); }
    else {
      const im = dd ? await imagemDeAsset(dd) : await imagemDoArtigo(a); if (!im) throw new Error("sem desenho geral");
      await loadScript(JSPDF); const {jsPDF} = window.jspdf;
      const land = im.w > im.h, doc = new jsPDF({orientation: land ? "landscape" : "portrait", unit: "mm", format: "a4"});
      const W = land ? 297 : 210, H = land ? 210 : 297, M = 10;
      doc.setFont("helvetica","bold"); doc.setFontSize(14); doc.text(String(a.ref || ""), M, M + 4);
      doc.setFont("helvetica","normal"); doc.setFontSize(10); doc.text(String(a.nome || ""), M, M + 10);
      const r = Math.min((W - 2*M) / im.w, (H - 2*M - 16) / im.h), w = im.w * r, h = im.h * r;
      doc.addImage(im.url, /png/.test(im.url.slice(0,30)) ? "PNG" : "JPEG", (W - w)/2, M + 14 + (H - 2*M - 16 - h)/2, w, h);
      data = doc.output("arraybuffer"); nome = `Desenho_${safeName(a.ref)}${dd ? "_" + safeName(dd.nome || "") : ""}.pdf`;
    }
    const fn = nome.replace(/[\\/:*?"<>|]+/g, "_");
    if (modo === "save" || modo === "both") await downloads.save({filename: fn, data});
    if (modo === "print" || modo === "both"){
      // como as etiquetas: "Polo1_*.pdf" nas Transferências é impresso logo pelo programa "Impressão Polo 1" do PC
      const hm = new Date().toTimeString().slice(0,8).replace(/:/g,"");
      await downloads.save({filename: `Polo1_Desenho_${safeName(a.ref)}${dd && !/^10\./.test(dd.nome || "") ? "_" + safeName(dd.nome || "") : ""}_${hm}.pdf`, data});
    }
    toast(modo === "save" ? "Desenho gravado em PDF." : "Desenho enviado para a " + IMPRESSORA + ".");
  }catch(e){ if (!(e && e.code === "declined")) toast("Não foi possível gerar o PDF: " + (e.code || e.message)); }
  if (btn){ btn.disabled = false; btn.textContent = txt; }
}
// Antes de pesquisar: atualizar as máquinas lendo os programas CNC das pastas das referências
// (.CIX BIESSE · .PGM M600 · .MPR LASER · .PGMX UX200). Só se leem os nomes dos ficheiros.
const lsGet = k => { try{ return localStorage.getItem(k); }catch(e){ return null; } };
const lsSet = (k, v) => { try{ localStorage.setItem(k, v); }catch(e){} };
function centrosMaqInicio(){
  const ult = lsGet("lacoste.progScan");
  const exts = Object.keys(EXT_MAQ).map(e => "." + e).join(",");
  const m = openModal(`<header><h2>Pesquisar Centros de Máquina</h2><button class="btn ghost" data-close>✕</button></header>
  <div class="body">
    <p style="margin:0">Primeiro atualizo, em cada artigo, para que máquinas há programa criado, pelos ficheiros CNC de <b class="mono">Z:\\FAMO\\DESENHOS MAESTRO</b>:</p>
    <div class="chips">${Object.entries(EXT_MAQ).map(([e,mq]) => `<span class="chip on" style="cursor:default">.${e.toUpperCase()} → ${mq}</span>`).join("")}</div>
    <div class="cmi-drop" id="cmi-drop">
      <b>Arraste para aqui os programas</b> (ou a pasta)
      <span class="muted">Na pasta DESENHOS MAESTRO: escreva <span class="mono">CLC</span> na pesquisa do Explorador (assim apanha também as subpastas, como <span class="mono">HOMAG</span>), Ctrl+A e arraste. «Escolher ficheiros» só vê uma pasta de cada vez; «Escolher pasta» lê tudo, incluindo subpastas.</span>
    </div>
    <div class="bar">
      <button class="btn pri" id="cmi-files">Escolher ficheiros…</button>
      <button class="btn" id="cmi-dir">Escolher pasta…</button>
      <button class="btn ghost" id="cmi-colar">Colar lista de nomes</button>
      <input type="file" id="cmi-in-files" multiple accept="${exts}" hidden>
      <input type="file" id="cmi-in-dir" webkitdirectory directory multiple hidden>
    </div>
    <textarea class="in" id="cmi-txt" rows="5" placeholder="Cole aqui os nomes ou caminhos dos ficheiros, um por linha (ex.: Z:\\FAMO\\DESENHOS MAESTRO\\CLC001B3_01.pgm)" style="display:none;font-family:var(--font-mono);font-size:12px"></textarea>
    <div id="cmi-st" class="muted" style="font-size:12.5px">${ult ? `Última atualização: <b>${new Date(ult).toLocaleString("pt-PT")}</b>` : "Ainda não foi feita nenhuma atualização."} Só são lidos os nomes dos ficheiros — nada é carregado.</div>
  </div>
  <footer><button class="btn" id="cmi-skip">Pesquisar sem atualizar</button><span style="flex:1"></span><button class="btn pri big" id="cmi-go" style="display:none">Atualizar com a lista colada</button></footer>`);
  const st = t => { putMarkup($("#cmi-st", m), t); };
  const correr = async (lista, somar) => {
    if (!lista.length){ st(`<span style="color:var(--bad)">Não recebi ficheiros. Tente arrastar os ficheiros para a caixa acima.</span>`); return; }
    st(`A analisar <b>${lista.length}</b> ficheiros…`);
    await new Promise(r => later(r, 30));
    await scanProgramas(lista, somar); centrosMaqModal();
  };
  $("#cmi-files", m).onclick = () => $("#cmi-in-files", m).click();
  $("#cmi-dir", m).onclick = () => { st("A abrir a pasta… se for muito grande o browser pode demorar e pedir confirmação para «carregar» — só os nomes são lidos."); $("#cmi-in-dir", m).click(); };
  $("#cmi-in-files", m).onchange = e => correr([...e.target.files], true);
  $("#cmi-in-dir", m).onchange = e => correr([...e.target.files]);
  $("#cmi-colar", m).onclick = () => { const t = $("#cmi-txt", m); t.style.display = ""; $("#cmi-go", m).style.display = ""; t.focus(); };
  $("#cmi-go", m).onclick = () => correr($("#cmi-txt", m).value.split(/\r?\n/).map(x => x.trim().replace(/^"|"$/g, "")).filter(Boolean).map(x => { const parts = x.split(/[\\/]/); return {name: parts.pop(), webkitRelativePath: parts.concat("").join("/")}; }), true);
  const dz = $("#cmi-drop", m);
  dz.addEventListener("dragover", e => { e.preventDefault(); e.stopPropagation(); dz.classList.add("over"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("over"));
  dz.addEventListener("drop", async e => { e.preventDefault(); e.stopPropagation(); dz.classList.remove("over");
    const entries = [...(e.dataTransfer.items || [])].map(it => it.webkitGetAsEntry ? it.webkitGetAsEntry() : null).filter(Boolean);
    if (!entries.some(en => en.isDirectory)) return correr([...e.dataTransfer.files], true);
    st("A ler a pasta…");
    const out = []; const readDir = d => new Promise(res => { const r = d.createReader(), acc = []; const step = () => r.readEntries(b => { if (!b.length) return res(acc); acc.push(...b); step(); }, () => res(acc)); step(); });
    const walk = async (en, path) => { if (en.isFile){ out.push({name: en.name, webkitRelativePath: path + en.name}); if (out.length % 500 === 0) st(`A ler a pasta… ${out.length} ficheiros`); }
      else if (en.isDirectory) for (const c of await readDir(en)) await walk(c, path + en.name + "/"); };
    for (const en of entries) await walk(en, "");
    correr(out);
  });
  $("#cmi-skip", m).onclick = () => centrosMaqModal();
}
async function scanProgramas(files, somar){   // somar: só acrescenta máquinas (seleção parcial de ficheiros)
  if (!files.length) return;
  const progs = files.filter(f => EXT_MAQ[(f.name.split(".").pop() || "").toLowerCase()]);
  const byRef = articlesByReference();
  const refsN = Object.values(byRef).map(a => ({a, n: sepNorm(a.ref)})).filter(x => x.n).sort((x,y) => y.n.length - x.n.length);
  const baseOf = f => f.name.replace(/\.[^.]+$/, "").replace(/^0?3\.4\s*[-_.]?\s*/, "").trim();
  // a que artigo pertence o programa: pasta com o nome da referência ou, senão, o nome do ficheiro começa pela referência
  const artDe = f => {
    const segs = (f.webkitRelativePath || "").split("/").slice(0, -1).reverse();
    for (const sg of segs){ const a = byRef[refFromFolder(sg).toLowerCase()]; if (a) return a; }
    const b = sepNorm(baseOf(f));
    const hit = refsN.find(x => b === x.n || b.startsWith(x.n + "-") || (b.startsWith(x.n) && !/[0-9A-Z]/.test(b[x.n.length] || "")));
    return hit ? hit.a : null;
  };
  // índice pela coluna "Programa CNC" da lista de corte (ex.: CLC001B3-01 ↔ CLC001B3_01.pgm), em todos os artigos
  const progIdx = new Map();
  Object.values(byRef).forEach(a => (a.codigos||[]).forEach(r => { const k = sepNorm(r.programa); if (!k) return; if (!progIdx.has(k)) progIdx.set(k, new Set()); progIdx.get(k).add(String(a.ref).toLowerCase()); }));
  const porRef = new Map(); let outros = 0;
  const junta = (k, f) => { if (!porRef.has(k)) porRef.set(k, []); porRef.get(k).push(f); };
  for (const f of progs){
    const pk = progIdx.get(sepNorm(baseOf(f)));
    if (pk){ pk.forEach(k => junta(k, f)); continue; }
    const a = artDe(f); if (!a){ outros++; continue; } junta(String(a.ref).toLowerCase(), f);
  }
  // pastas de referência vistas (mesmo sem programas) também são sincronizadas
  const vistas = new Set(porRef.keys());
  files.forEach(f => (f.webkitRelativePath || "").split("/").slice(0, -1).forEach(sg => { const r = refFromFolder(sg).toLowerCase(); if (byRef[r]) vistas.add(r); }));
  let artMud = 0, linMud = 0, nprog = 0; const sem = [], foraBib = [], changes = [];
  for (const r of vistas){
    const a0 = byRef[r]; if (!a0) continue;
    const a = clean(a0); a.id = a0.id; a.codigos = a.codigos || [];
    const pecas = a.codigos.map(x => x.peca).filter(Boolean);
    const porLinha = new Map(), artMaqs = new Set(), artFich = {};
    for (const f of (porRef.get(r) || [])){
      const maq = EXT_MAQ[f.name.split(".").pop().toLowerCase()];
      const base = baseOf(f);
      nprog++;
      if (sepNorm(base) === sepNorm(a.ref)){ artMaqs.add(maq); artFich[maq] = f.name; continue; }   // programa do artigo completo
      let rows = a.codigos.filter(c => c.programa && sepNorm(c.programa) === sepNorm(base));
      if (!rows.length){ const pc = matchPeca(base, pecas); if (pc) rows = a.codigos.filter(c => c.peca === pc); }
      if (!rows.length){ sem.push(a.ref + ": " + f.name); continue; }
      for (const row of rows){ const k = row.uid || row.peca; if (!porLinha.has(k)) porLinha.set(k, {row, maqs: new Set(), fich: {}});
        porLinha.get(k).maqs.add(maq); porLinha.get(k).fich[maq] = f.name; }
    }
    let mud = false;
    for (const row of a.codigos){
      const x = porLinha.get(row.uid || row.peca);
      if (somar && !x) continue;
      if (somar && x) maqsOf(row.modulo).forEach(m => x.maqs.add(m));
      const novo = x ? MAQUINAS.filter(m => x.maqs.has(m)).join(" / ") : "";
      const velho = maqsOf(row.modulo).join(" / ");
      if (novo !== velho){
        row.modulo = novo || (maqsOf(row.modulo).length ? "" : row.modulo); linMud++; mud = true;
        if (novo) associateCnc(platform.routing(), row);
      }
      const fich = x ? (somar ? {...(row.progFicheiros||{}), ...x.fich} : x.fich) : null;
      if (JSON.stringify(fich || null) !== JSON.stringify(row.progFicheiros || null)){ if (fich) row.progFicheiros = fich; else delete row.progFicheiros; mud = true; }
    }
    if (somar) (a.progArtigo||[]).forEach(m => artMaqs.add(m));
    const am = MAQUINAS.filter(m => artMaqs.has(m));
    if (JSON.stringify(am) !== JSON.stringify(a.progArtigo || [])){ a.progArtigo = am; a.progArtigoFicheiros = artFich; mud = true; }
    a.progScanEm = new Date().toISOString();
    if (mud){ changes.push(saveArtigo(a)); artMud++; }
  }
  await Promise.all(changes);
  lsSet("lacoste.progScan", new Date().toISOString());
  closeModal(); render(true);
  toast(`Atualizado: ${nprog} programas CNC de ${vistas.size} artigos Lacoste · ${linMud} componentes alterados em ${artMud} artigos.` + (sem.length ? ` ${sem.length} sem peça.` : "") + (outros ? ` ${outros} programas de outros projetos ignorados.` : ""));
  S.progSem = sem; S.progFora = foraBib;
  // resumo do que foi lido, por tipo de ficheiro — para ver logo se faltou uma máquina
  const porExt = {}; Object.keys(EXT_MAQ).forEach(e => porExt[e] = {tot: 0, lac: 0});
  const lac = new Set([...porRef.values()].flat());
  progs.forEach(f => { const e = f.name.split(".").pop().toLowerCase(); porExt[e].tot++; if (lac.has(f)) porExt[e].lac++; });
  S.progResumo = {porExt, total: files.length, em: new Date().toISOString()};
}
// Pesquisa por centro de máquina: peças com programa CNC em BIESSE / M600 / LASER / UX200
function centrosMaqModal(){
  const st = {maq: "todas", ambito: S.prodSel.size ? "sel" : "ativas", q: ""};
  const m = openModal(`<header><h2>Pesquisar Centros de Máquina</h2><button class="btn ghost" data-close>✕</button></header>
  <div class="body">
    <div class="bar">
      <select class="in" id="cm-amb" aria-label="Âmbito">
        <option value="sel" ${S.prodSel.size ? "" : "disabled"}>Projetos selecionados na Produção (${S.prodSel.size})</option>
        <option value="ativas">Todos os projetos ativos</option>
        <option value="bib">Toda a biblioteca (sem quantidades de projeto)</option></select>
      <input class="in" id="cm-q" placeholder="Procurar referência, peça, programa, material…" style="flex:1;min-width:200px">
    </div>
    ${S.progResumo ? `<div class="notice" style="font-size:12.5px">Última leitura: <b>${fmt(S.progResumo.total)}</b> ficheiros recebidos — ${Object.entries(S.progResumo.porExt).map(([e,v]) => `<b>.${e.toUpperCase()}</b> (${EXT_MAQ[e]}): ${fmt(v.lac)} Lacoste${v.tot ? "" : ` <span style="color:var(--bad)">· nenhum ficheiro recebido</span>`}`).join(" · ")}<br><span class="muted">Se uma máquina aparece sem ficheiros, a pasta/subpasta dela (ex.: <span class="mono">DESENHOS MAESTRO\\HOMAG</span>) não entrou na seleção.</span></div>` : ""}
    ${(S.progSem||[]).length ? `<details class="notice"><summary>${S.progSem.length} programa(s) CNC sem peça correspondente na lista de corte</summary>${S.progSem.map(esc).join("<br>")}</details>` : ""}
    <div class="chips" id="cm-maqs"></div>
    <div id="cm-res"></div>
  </div>
  <footer><span class="muted" id="cm-tot" style="font-size:12.5px"></span><span style="flex:1"></span><button class="btn" data-close>Fechar</button><button class="btn pri" id="cm-xls">Exportar Excel</button></footer>`, "view");
  $("#cm-amb", m).value = st.ambito;
  const dados = () => {
    const out = [];
    const add = (l, it, a) => { const q = it ? num(it.qtd) : 0; const pk = l && it ? ((S.picks[pickId(l.id, it.uid, "maquinacao")] || {}).comps || {}) : {};
      for (const r of (a.codigos||[])){
        const maqs = maqsOf(r.modulo), cnc = /x/i.test(r.cnc||"");
        if (!maqs.length && !cnc) continue;
        const pu = num(r.qtd) / (num(a.qtdMoveis) || 1);
        out.push({loja: l ? l.nome : "", lojaId: l ? l.id : "", artId: a.id, revisionId: a.revisionId, ref: a.ref, peca: r.peca, programa: r.programa, fich: Object.values(r.progFicheiros||{}).join(", "), obs: r.obs, placa: r.placa, maqs, artQtd: q, total: l ? pu * q : num(r.qtd), feito: !!pk[r.uid], dims: [r.cc, r.lc, r.ec].filter(Boolean).join("×")});
      } };
    const addArt = (l, it, a) => { if (!(a.progArtigo||[]).length) return; const q = it ? num(it.qtd) : 0;
      out.push({loja: l ? l.nome : "", lojaId: l ? l.id : "", artId: a.id, revisionId: a.revisionId, ref: a.ref, peca: "Artigo completo", programa: "", fich: Object.values(a.progArtigoFicheiros||{}).join(", "), obs: a.nome || "", placa: "", maqs: a.progArtigo, artQtd: q, total: l ? q : 1, feito: false, dims: ""}); };
    if (st.ambito === "bib") Object.values(S.artigos).forEach(a => { addArt(null, null, a); add(null, null, a); });
    else { const ls = st.ambito === "sel" ? sortedLojas().filter(l => S.prodSel.has(l.id)) : sortedLojas().filter(l => l.estado !== "Expedida");
      ls.forEach(l => (l.itens||[]).forEach(it => { const a = articleForItem(it); if (a){ addArt(l, it, a); add(l, it, a); } })); }
    return out;
  };
  let filtrados = [];
  const draw = () => {
    const all = dados(), q = st.q.toLowerCase();
    const txt = all.filter(r => !q || [r.ref, r.peca, r.programa, r.fich, r.obs, r.placa, r.loja].some(v => String(v||"").toLowerCase().includes(q)));
    const cnt = k => k === "todas" ? txt.length : k === "sem" ? txt.filter(r => !r.maqs.length).length : txt.filter(r => r.maqs.includes(k)).length;
    putMarkup($("#cm-maqs", m), [["todas","Todas"], ...MAQUINAS.map(x => [x, x]), ["sem","CNC sem máquina"]].map(([k,t]) => `<button class="chip ${st.maq===k?"on":""}" data-cm="${k}">${t} <span class="tag">${cnt(k)}</span></button>`).join(""));
    filtrados = txt.filter(r => st.maq === "todas" ? true : st.maq === "sem" ? !r.maqs.length : r.maqs.includes(st.maq));
    const cmp = (x,y) => String(x||"").localeCompare(String(y||""),"pt",{numeric:true});
    filtrados.sort((a,b) => (!a.maqs.length) - (!b.maqs.length) || cmp(a.maqs.join(), b.maqs.join()) || cmp(a.loja, b.loja) || cmp(a.ref, b.ref) || cmp(a.peca, b.peca));
    const bib = st.ambito === "bib";
    putMarkup($("#cm-res", m), filtrados.length ? `<div class="card tw" style="max-height:60vh;overflow:auto"><table class="rt cmtab">
      <thead><tr><th>Máquina</th>${bib ? "" : "<th>Projeto</th>"}<th>Referência</th><th>Peça</th><th>Programa CNC</th><th>Observações</th><th>Tipo de placa</th><th>Corte (mm)</th><th class="num">Qtd</th>${bib ? "" : "<th>Maquinação</th>"}</tr></thead>
      <tbody>${filtrados.map(r => `<tr><td>${r.maqs.length ? r.maqs.map(x => `<span class="maq on" style="cursor:default">${x}</span>`).join(" ") : `<span style="color:var(--bad);font-size:12px;font-weight:600">sem máquina</span>`}</td>${bib ? "" : `<td>${esc(r.loja)}</td>`}<td class="mono">${artLink(r.artId, r.ref, r.revisionId)}</td><td class="mono"><b>${esc(r.peca||"—")}</b></td><td class="mono">${esc(r.programa||"")}${r.fich ? `<div class="muted" style="font-size:11px">${esc(r.fich)}</div>` : ""}</td><td>${esc(r.obs||"")}</td><td class="muted">${esc(r.placa||"")}</td><td class="mono">${esc(r.dims)}</td><td class="num"><b>${fmt(r.total)}</b></td>${bib ? "" : `<td>${r.feito ? `<span class="pill p-pronta">✓ Feito</span>` : `<span class="muted">Por fazer</span>`}</td>`}</tr>`).join("")}</tbody></table></div>`
      : `<div class="card empty"><h3>Sem peças para esta pesquisa</h3><p>As máquinas definem-se na coluna Módulo da lista de corte de cada artigo.</p></div>`);
    $("#cm-tot", m).textContent = `${filtrados.length} linhas · ${fmt(filtrados.reduce((s,r) => s + r.total, 0))} peças`;
  };
  $("#cm-amb", m).onchange = e => { st.ambito = e.target.value; draw(); };
  $("#cm-q", m).oninput = e => { st.q = e.target.value; draw(); };
  $("#cm-maqs", m).onclick = e => { const b = e.target.closest("[data-cm]"); if (b){ st.maq = b.dataset.cm; draw(); } };
  $("#cm-res", m).onclick = e => { const b = e.target.closest("[data-act=ver-geral]"); if (b){ e.stopPropagation(); verGeral(b.dataset.id, b.dataset.revision); } };
  $("#cm-xls", m).onclick = () => {
    const bib = st.ambito === "bib";
    const aoa = [["Máquina", ...(bib ? [] : ["Projeto"]), "Referência", "Peça", "Programa CNC", "Ficheiro CNC", "Observações", "Tipo de placa", "Corte (mm)", "Qtd", ...(bib ? [] : ["Maquinação"])],
      ...filtrados.map(r => [r.maqs.join(" / ") || "sem máquina", ...(bib ? [] : [r.loja]), r.ref, r.peca, r.programa, r.fich, r.obs, r.placa, r.dims, r.total, ...(bib ? [] : [r.feito ? "Feito" : "Por fazer"])])];
    saveXlsx(`Lacoste_centros_maquina_${st.maq}.xlsx`, [["Centros de máquina", aoa, [12, ...(bib ? [] : [16]), 14, 16, 16, 22, 30, 26, 14, 8, ...(bib ? [] : [11])]]]);
  };
  draw();
}
// Na Produção, a referência do artigo abre o desenho geral (de preferência o PDF "10.")
function artLink(id, label, revisionId){
  const a = revisionId ? platform.revisionArticle(revisionId) : S.artigos[id];
  if (!a) return esc(label);
  const n = (a.desenhosGerais||[]).length;
  return `<button class="linkbtn mono" data-act="ver-geral" data-id="${esc(id)}" data-revision="${esc(revisionId || "")}" title="${n ? "Ver desenho geral de " + esc(a.ref||a.nome) : "Sem desenho geral na biblioteca"}">${esc(label)}</button>`;
}
function verGeral(id, revisionId){
  const a = revisionId ? platform.revisionArticle(revisionId) : S.artigos[id]; const ds = (a && a.desenhosGerais) || [];
  if (!ds.length){ toast(`${a ? (a.ref||a.nome) : "Artigo"} não tem desenho geral na biblioteca.`); return; }
  let i = ds.findIndex(d => d.tipo === "pdf" && /^10\./.test(d.nome || d.ficheiro || ""));
  if (i < 0) i = ds.findIndex(d => d.tipo === "pdf");
  viewDrawing("desenhosGerais", Math.max(0, i), id, a);
}
function productionOperations(lojas) {
  const entries = lojas.filter(shop => shop.estado === "Em produção").flatMap(shop =>
    (shop.itens || []).flatMap(item => {
      const article = articleForItem(item);
      if (!article) return [];
      return rotaOf(article || {}).filter(sector => (!S.prodSector || S.prodSector === sector)
        && poleMatches(S.prodPole, locate(shop.id, item.uid, sector)))
        .map(sector => ({shop, item, ref: article.ref, sector}));
    }));
  return `<div class="card pad"><div class="bar prod-ops-head"><h3>Operações por polo</h3>${poleFilter("prod-pole", S.prodPole)}
    <select class="in" data-act="prod-sector" aria-label="Filtrar setor">
      <option value="">Todos os setores</option>${SETORES.map(step =>
        `<option value="${esc(step.k)}" ${S.prodSector === step.k ? "selected" : ""}>${esc(step.t)}</option>`).join("")}
    </select></div>
    ${entries.length ? `<div class="tw"><table><thead><tr><th>Projeto</th><th>Artigo</th><th>Setor</th><th>Polo</th></tr></thead>
      <tbody>${entries.map(({shop,item,ref,sector}) => `<tr><td>${esc(shop.nome)}</td><td>${esc(ref)}</td>
        <td>${esc(setorT(sector))}</td><td>${esc(operationPoleText(shop.id,item.uid,sector))}</td></tr>`).join("")}</tbody></table></div>`
      : '<p class="muted">Sem operações nos projetos selecionados para este filtro.</p>'}
  </div>`;
}
function vProducao(){
  const all = sortedLojas();
  if (!all.length) return `<div class="card empty"><h3>Ainda não há projetos</h3><p>Crie projetos e adicione artigos para gerar listas de produção.</p><a class="btn pri" href="#lojas">Ir para Projetos</a></div>`;
  for (const id of [...S.prodSel]) if (!S.lojas[id]) S.prodSel.delete(id);
  const {lojas, linhas, cons, artigosList} = prodData();
  const multi = lojas.length > 1;
  const totPecas = linhas.reduce((s,r)=>s+r.total,0);
  const semCodigos = [...new Set(lojas.flatMap(l => (l.itens||[]).filter(i => prodInc(l, i)).map(i => articleForItem(i)).filter(a => a && !(a.codigos||[]).length).map(a => a.ref||a.nome)))];
  let table;
  if (!lojas.length) table = `<div class="card empty"><h3>Escolha um ou mais projetos</h3><p>A lista de corte multiplica as peças de cada artigo pela quantidade pedida no projeto e junta as peças iguais.</p></div>`;
  else if (S.prodMode === "consolidado"){
    let prev = null;
    const body = cons.map(r => { let g = ""; if (grupoOf(r) !== prev){ prev = grupoOf(r); g = `<tr class="grp"><td colspan="${COLS.length+1}">${esc(prev || "Sem material")}</td></tr>`; }
      return g + `<tr><td class="num"><b>${fmt(r.total)}</b></td>${COLS.slice(1).map(c=>`<td class="${c.n?"num":c.c?"pc":""} ${c.mono?"mono":""} ${c.g==="cor"?"hl":""}">${esc(r[c.k])}</td>`).join("")}<td class="muted mono" style="font-size:11.5px">${[...r.origens.values()].map(origin => artLink(origin.articleId, origin.label, origin.revisionId)+": "+fmt(origin.quantity)).join(" · ")}</td></tr>`; }).join("");
    table = `<div class="card tw"><table class="corte" style="min-width:1500px">
      <thead>${colHeads(false, `<th rowspan="2" class="ch">Origem (artigo: qtd)</th>`)}</thead>
      <tbody>${body}</tbody>
      <tfoot><tr><td class="num">${fmt(totPecas)}</td><td colspan="${COLS.length}">${cons.length} peças distintas</td></tr></tfoot></table></div>`;
  }
  else table = `<div class="card tw"><table class="corte" style="min-width:1600px">
      <thead><tr>${multi?'<th rowspan="2" class="ch">Projeto</th>':""}<th rowspan="2" class="ch">Artigo</th><th rowspan="2" class="ch">Qtd art.</th>${colHeads().replace(/^<tr>|<\/tr><tr>[\s\S]*$/g,"")}<th rowspan="2" class="ch">Total</th></tr><tr>${colHeads().split("</tr><tr>")[1]}</thead>
      <tbody>${linhas.map(r=>`<tr>${multi?`<td>${esc(r.loja)}</td>`:""}<td class="mono">${artLink(r.artId, r.ref||r.artigo, r.revisionId)}</td><td class="num">${fmt(r.artQtd)}</td>${COLS.map(c=>`<td class="${c.n?"num":c.c?"pc":""} ${c.mono?"mono":""} ${c.g==="cor"?"hl":""}">${esc(r[c.k])}</td>`).join("")}<td class="num"><b>${fmt(r.total)}</b></td></tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="${COLS.length+(multi?3:2)}">${linhas.length} linhas</td><td class="num">${fmt(totPecas)}</td></tr></tfoot></table></div>`;
  return `
  <div class="bar prod-head">
    <div class="seg" role="group" aria-label="Modo"><button class="${S.prodMode==="consolidado"?"on":""}" data-act="pmode" data-m="consolidado">Lista de corte (junta)</button><button class="${S.prodMode==="artigo"?"on":""}" data-act="pmode" data-m="artigo">Por artigo</button></div>
    <span class="grow"></span>
    <button class="btn pri" data-act="criar-lista" title="Lista de corte de um projeto inteiro ou de um artigo, multiplicada pelas quantidades, para Excel">＋ Criar lista de corte</button>
    <button class="btn" data-act="centros-maq" title="Atualiza as máquinas a partir dos programas CNC das pastas e mostra as peças por máquina">🔍 Pesquisar Centros de Máquina</button><input type="file" id="in-progs" webkitdirectory directory multiple hidden data-act="progs">
    <button class="btn" data-act="copiar-prod" ${lojas.length?"":"disabled"}>Copiar</button>
    <button class="btn pri" data-act="export-prod" ${lojas.length?"":"disabled"}>Exportar Excel</button>
  </div>
  ${actions?.includes("cut.export") ? lojas.filter(l => l.estado === "Em produção" && (!S.prodSector || S.prodSector === "corte") &&
    (l.itens || []).some(i => locate(l.id, i.uid, "corte") && poleMatches(S.prodPole, locate(l.id, i.uid, "corte"))
      && compsOf(articleForItem(i) || {}).some(c => c.processo.includes("corte"))))
    .map(l => `<a class="btn" href="${esc(cutListUrl(l.id, S.prodPole))}" aria-label="Exportar lista de corte (CSV) · ${esc(l.nome)}">Exportar lista de corte (CSV) · ${esc(l.nome)}</a>`).join("") : ""}
  <div class="card pad" style="display:flex;flex-direction:column;gap:8px">
    <div class="bar prod-projects-head"><b>Projetos</b><span class="muted">${lojas.length} de ${all.length} selecionados</span><span class="grow"></span><button class="btn sm ghost" data-act="psel-all">Todos os ativos</button><button class="btn sm ghost" data-act="psel-none">Limpar</button></div>
    <div class="chips">${all.map(l=>{ const d=dueInfo(l); return `<button class="chip ${S.prodSel.has(l.id)?"on":""}" data-act="psel" data-id="${esc(l.id)}">${esc(l.nome)} <span class="due ${d.cls}">${fmtDate(l.dataEntrega)}</span></button>`; }).join("")}</div>
  </div>
  ${productionOperations(lojas)}
  ${prodArtsHtml(lojas)}
  ${lojas.length ? `<div class="tiles">
    <div class="card tile"><div class="k">Artigos</div><div class="v">${fmt(artigosList.reduce((s,a)=>s+a.qtd,0))}</div></div>
    <div class="card tile"><div class="k">Peças distintas</div><div class="v">${cons.length}</div></div>
    <div class="card tile"><div class="k">Peças no total</div><div class="v">${fmt(totPecas)}</div></div>
    <div class="card tile"><div class="k">Próxima entrega</div><div class="v" style="font-size:20px">${fmtDate(lojas.map(l=>l.dataEntrega).filter(Boolean).sort()[0])}</div></div>
  </div>` : ""}
  ${semCodigos.length ?  `<div class="notice">Artigos sem lista de corte (não entram na lista): ${semCodigos.map(esc).join(", ")}</div>` : ""}
  ${table}`;
}

/* ---------- forms ---------- */
function lojaForm(l = {}){
  const isNew = !l.id || l._novo;
  const types = platform.projectTypes().filter(type => type.active || (!isNew && l.projectTypeId === type.id));
  const customers = platform.customers().filter(row => row.active || (!isNew && l.customerId === row.id));
  const m = openModal(`<header><h2>${l._novo?"Duplicar projeto":l.id?"Editar projeto":"Novo projeto"}</h2><button class="btn ghost" data-close>✕</button></header>
  <form class="body form" id="f-loja">
    <label class="full">Nome do projeto<input class="in" id="fl-nome" name="nome" required value="${esc(l.nome||"")}" placeholder="Ex.: Lacoste Colombo"></label>
    <label><span id="fl-project-type-label">Tipo de projeto</span><select class="in" name="projectTypeId" aria-labelledby="fl-project-type-label" ${isNew ? "required" : ""}>
      <option value="">${isNew ? "Escolha o tipo" : "Sem tipo"}</option>
      ${types.map(type => `<option value="${esc(type.id)}" ${l.projectTypeId === type.id ? "selected" : ""}>${esc(type.name)}${type.active ? "" : " (arquivado)"}</option>`).join("")}
    </select></label>
    <label><span id="fl-customer-label">Cliente</span><select class="in" name="customerId" aria-labelledby="fl-customer-label">
      <option value="">Sem cliente</option>
      ${customers.map(row => `<option value="${esc(row.id)}" ${l.customerId === row.id ? "selected" : ""}>${esc(row.name)}${row.active ? "" : " (arquivado)"}</option>`).join("")}
    </select></label>
    <label>Nº encomenda<input class="in mono" id="fl-codigo" name="codigo" value="${esc(l.codigo||"")}"></label>
    <label>Data de entrega<input class="in" id="fl-data" name="dataEntrega" type="date" value="${esc(l.dataEntrega||"")}"></label>
    <label>Cidade<input class="in" id="fl-cidade" name="cidade" value="${esc(l.cidade||"")}"></label>
    <label>País<input class="in" id="fl-pais" name="pais" value="${esc(l.pais||"")}"></label>
    <label class="full">Estado<select class="in" id="fl-estado" name="estado">${ESTADOS.map(e=>`<option value="${esc(e.k)}" ${(l.estado||"Em preparação")===e.k?"selected":""}>${esc(projectStateLabel(e.k))}</option>`).join("")}</select></label>
    <label class="full">Notas<textarea class="in" id="fl-notas" name="notas" rows="3">${esc(l.notas||"")}</textarea></label>
  </form>
  <footer><button class="btn" data-close>Cancelar</button><button class="btn pri" form="f-loja">Gravar</button></footer>`);
  $("#f-loja", m).onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const loja = {...l, ...f, id: l.id || newId("lojas"), itens: l.itens || []}; delete loja._novo;
    if (isNew) loja.criadoEm = new Date().toISOString();
    const submit = $("button[form='f-loja']", m);
    if (submit.disabled) return;
    submit.disabled = true;
    try { await saveLoja(loja, true, true); } catch (error) {
      toast(error.message); submit.disabled = false; return;
    }
    closeModal();
    if (isNew) location.hash = "#loja-" + loja.id; else render(true);
  };
}
function artigoForm(a = {}, dupFrom){
  const cats = [...new Set(Object.values(S.artigos).map(x=>x.categoria).filter(Boolean))].sort();
  const customers = platform.customers().filter(row => row.active || (a.id && a.customerId === row.id));
  const m = openModal(`<header><h2>${a.id?"Editar artigo":dupFrom?"Duplicar artigo":"Novo artigo"}</h2><button class="btn ghost" data-close>✕</button></header>
  <form class="body form" id="f-art">
    <label>Referência<input class="in mono" id="fa-ref" name="ref" required value="${esc(a.ref||"")}" placeholder="Ex.: LAC-MOB-001"></label>
    <label>Categoria<input class="in" id="fa-cat" name="categoria" list="dl-cat" value="${esc(a.categoria||"")}" placeholder="Ex.: Mesa, Expositor, Balcão"><datalist id="dl-cat">${cats.map(c=>`<option value="${esc(c)}">`).join("")}</datalist></label>
    <label class="full">Âmbito<select class="in" name="projectId" ${a.id ? "disabled" : ""}>
      <option value="">Global</option>
      ${sortedLojas().map(l => `<option value="${esc(l.id)}" ${a.projectId === l.id ? "selected" : ""}>Projeto ${esc(l.nome)}</option>`).join("")}
    </select></label>
    <label class="full"><span id="fa-customer-label">Cliente</span><select class="in" name="customerId" aria-labelledby="fa-customer-label">
      <option value="">Geral (todos os clientes)</option>
      ${customers.map(row => `<option value="${esc(row.id)}" ${a.customerId === row.id ? "selected" : ""}>${esc(row.name)}${row.active ? "" : " (arquivado)"}</option>`).join("")}
    </select></label>
    <label class="full">Designação<input class="in" id="fa-nome" name="nome" required value="${esc(a.nome||"")}"></label>
    <label class="full">Dimensões gerais (C × L × A mm)<input class="in mono" id="fa-dim" name="dimensoes" value="${esc(a.dimensoes||"")}" placeholder="1200 × 600 × 900"></label>
    <label class="full">Descrição / notas<textarea class="in" id="fa-desc" name="descricao" rows="3">${esc(a.descricao||"")}</textarea></label>
  </form>
  <footer><button class="btn" data-close>Cancelar</button><button class="btn pri" form="f-art">Gravar</button></footer>`);
  $("#f-art", m).onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const base = dupFrom ? {codigos: clean(dupFrom.codigos||[]), desenhosGerais: clean(dupFrom.desenhosGerais||[]), componentes: clean(dupFrom.componentes||[])} : {};
    const art = {desenhosGerais:[], componentes:[], codigos:[], ...a, ...base, ...f, id: a.id || newId("artigos")};
    if (!a.id) art.criadoEm = new Date().toISOString();
    const submit = $("button[form='f-art']", m);
    if (submit.disabled) return;
    submit.disabled = true;
    try { await saveArtigo(art, true); } catch (error) {
      toast(error.message); submit.disabled = false; return;
    }
    closeModal();
    if (!a.id) location.hash = "#artigo-" + art.id; else render(true);
  };
}
function zonasModal(lojaId){
  const source = S.lojas[lojaId]; if (!source) return;
  let draft = clean(source.zonas || []);
  let busy = false;
  const m = openModal(`<header><h2>Zonas · ${esc(source.nome)}</h2><button class="btn ghost" data-close>✕</button></header>
  <div class="body">
    <p class="muted" style="margin:0;font-size:12.5px">Separe o projeto por pisos, áreas ou divisões (ex.: Piso 1, Receção, Quarto 101). Pode associar uma zona pai para criar subzonas.</p>
    <div id="zn-list"></div>
    <form class="bar" id="zn-add">
      <input class="in" id="zn-name" maxlength="80" placeholder="Nome da nova zona (ex.: Piso 1)" style="flex:1;min-width:180px">
      <select class="in" id="zn-parent" aria-label="Zona pai"></select>
      <button type="submit" class="btn">+ Adicionar zona</button>
    </form>
  </div>
  <footer><span class="muted" id="zn-err" style="color:var(--bad);font-size:12.5px"></span><span style="flex:1"></span><button class="btn" data-close>Cancelar</button><button class="btn pri" id="zn-save">Guardar zonas</button></footer>`, "wide");
  const draw = () => {
    const ordered = orderedZones(draft);
    const items = source.itens || [];
    putMarkup($("#zn-list", m), ordered.length ? `<div class="card tw"><table class="rt">
      <thead><tr><th>Zona</th><th>Zona pai</th><th class="num" style="width:90px">Artigos</th><th style="width:90px"></th></tr></thead>
      <tbody>${ordered.map(z => {
        const forbidden = zoneDescendants(draft, z.id);
        const parents = ordered.filter(cand => !forbidden.has(cand.id));
        const count = items.filter(it => it.zonaId === z.id).length;
        return `<tr>
          <td><input class="in" data-zn-name="${esc(z.id)}" maxlength="80" value="${esc(z.nome)}" aria-label="Nome da zona" style="width:100%"></td>
          <td><select class="in" data-zn-parent="${esc(z.id)}" aria-label="Zona pai de ${esc(z.nome)}"><option value="">Raiz do projeto</option>${parents.map(p => `<option value="${esc(p.id)}" ${z.parentId === p.id ? "selected" : ""}>${esc(p.pathLabel)}</option>`).join("")}</select></td>
          <td class="num muted">${count}</td>
          <td><button type="button" class="btn sm danger" data-zn-rm="${esc(z.id)}">Apagar</button></td>
        </tr>`;
      }).join("")}</tbody></table></div>`
      : `<div class="card empty"><h3>Sem zonas definidas</h3><p>Adicione a primeira zona abaixo para organizar os artigos deste projeto.</p></div>`);
    putMarkup($("#zn-parent", m), `<option value="">Raiz do projeto</option>${ordered.map(z => `<option value="${esc(z.id)}">${esc(z.pathLabel)}</option>`).join("")}`);
  };
  draw();
  $("#zn-list", m).addEventListener("input", e => {
    const input = e.target.closest("[data-zn-name]");
    if (!input) return;
    const row = draft.find(z => z.id === input.dataset.znName);
    if (row) row.nome = input.value;
  });
  $("#zn-list", m).addEventListener("change", e => {
    const sel = e.target.closest("[data-zn-parent]");
    if (!sel) return;
    const row = draft.find(z => z.id === sel.dataset.znParent);
    if (row) { row.parentId = sel.value; draw(); }
  });
  $("#zn-list", m).addEventListener("click", e => {
    const rm = e.target.closest("[data-zn-rm]");
    if (!rm) return;
    const id = rm.dataset.znRm;
    const target = draft.find(z => z.id === id);
    const parent = target?.parentId || "";
    draft = draft.filter(z => z.id !== id).map(z => z.parentId === id ? { ...z, parentId: parent } : z);
    draw();
  });
  $("#zn-add", m).onsubmit = e => {
    e.preventDefault();
    const input = $("#zn-name", m);
    const nome = input.value.trim();
    if (!nome) return;
    draft.push({ id: "z-" + rid(), nome, parentId: $("#zn-parent", m).value || "" });
    input.value = "";
    $("#zn-err", m).textContent = "";
    draw();
    input.focus();
  };
  $("#zn-save", m).onclick = async () => {
    if (busy) return;
    const cleaned = draft.map(z => ({ id: z.id, nome: String(z.nome || "").trim(), parentId: z.parentId || "" }));
    if (cleaned.some(z => !z.nome)) {
      $("#zn-err", m).textContent = "Indique o nome de todas as zonas.";
      return;
    }
    busy = true;
    $("#zn-save", m).disabled = true;
    $("#zn-err", m).textContent = "";
    const validIds = new Set(cleaned.map(z => z.id));
    const loja = clean(S.lojas[lojaId]);
    loja.id = lojaId;
    loja.zonas = cleaned;
    loja.itens = (loja.itens || []).map(it => it.zonaId && !validIds.has(it.zonaId) ? { ...it, zonaId: "" } : it);
    try {
      await saveLoja(loja, true);
      closeModal();
      render(true);
      toast("Zonas guardadas.");
    } catch (err) {
      $("#zn-err", m).textContent = err instanceof Error ? err.message : "Não foi possível guardar as zonas.";
      busy = false;
      $("#zn-save", m).disabled = false;
    }
  };
}
function pickerModal(l){
  const sel = {}; let q = "";
  const hasCustomers = platform.customers().length > 0;
  let customerMode = hasCustomers && l.customerId ? "__proj" : "";
  const zonas = orderedZones(l.zonas);
  const m = openModal(`<header><h2>Adicionar artigos a ${esc(l.nome)}</h2><button class="btn ghost" data-close>✕</button></header>
  <div class="body">
    <div class="bar">
      <input class="in" id="pk-q" placeholder="Procurar referência ou nome…" style="flex:1;min-width:180px">
      ${hasCustomers ? `<select class="in" id="pk-cust" aria-label="Filtrar por cliente">
        ${l.customerId ? `<option value="__proj" selected>${esc(customerName(l))} + Gerais</option>` : ""}
        <option value="">Todos os clientes</option>
        <option value="!sem-cliente">Geral (sem cliente)</option>
        ${platform.customers().map(row => `<option value="${esc(row.id)}">${esc(row.name)}${row.active ? "" : " (arquivado)"}</option>`).join("")}
      </select>` : ""}
      ${zonas.length ? `<select class="in" id="pk-zona" aria-label="Zona de destino"><option value="">Sem zona</option>${zonas.map(z => `<option value="${esc(z.id)}" ${S.fLojaZona===z.id?"selected":""}>Zona: ${esc(z.pathLabel)}</option>`).join("")}</select>` : ""}
    </div>
    <div class="pick" id="pk-list"></div>
    <span class="muted" id="pk-info"></span>
  </div>
  <footer><button class="btn" data-close>Cancelar</button><button class="btn pri" id="pk-ok">Adicionar</button></footer>`, "wide");
  const inStore = new Set((l.itens||[]).map(i=>i.artigoId));
  const matchesPickerCustomer = a => {
    if (!customerMode) return true;
    if (customerMode === "__proj") return !a.customerId || a.customerId === l.customerId;
    return matchesCustomer(a, customerMode);
  };
  const draw = () => {
    const list = sortedArtigos().filter(a => (!a.projectId || a.projectId === l.id) && matchesPickerCustomer(a) && (!q || [a.ref,a.nome,a.categoria,customerName(a,"")].join(" ").toLowerCase().includes(q)));
    putMarkup($("#pk-list", m), list.length ? `<table class="rt"><thead><tr><th style="width:36px"></th><th style="width:64px"></th><th>Referência</th><th>Artigo</th>${hasCustomers ? "<th>Cliente</th>" : ""}<th>Categoria</th><th style="width:100px">Qtd</th></tr></thead><tbody>${list.map(a=>`
      <tr><td><input type="checkbox" id="pk-c-${esc(a.id)}" data-id="${esc(a.id)}" ${sel[a.id]?"checked":""} aria-label="Selecionar ${esc(a.ref)}"></td><td>${miniThumb(a)}</td>
      <td class="mono">${esc(a.ref)}<br><span class="muted">${esc(articleScope(a))}</span></td><td>${esc(a.nome)} ${inStore.has(a.id)?'<span class="tag">já no projeto</span>':""}</td>${hasCustomers ? `<td class="muted">${esc(customerName(a, "Geral"))}</td>` : ""}<td class="muted">${esc(a.categoria||"")}</td>
      <td><input class="in n" style="width:80px" type="number" min="1" id="pk-n-${esc(a.id)}" data-qid="${esc(a.id)}" value="${sel[a.id]||1}" aria-label="Quantidade"></td></tr>`).join("")}</tbody></table>`
      : `<div class="empty">${Object.keys(S.artigos).length?"Nenhum artigo encontrado.":"A biblioteca está vazia. Crie artigos primeiro."}</div>`);
    $("#pk-info", m).textContent = Object.keys(sel).length + " selecionados";
    hydrateThumbs();
  };
  draw();
  $("#pk-q", m).oninput = e => { q = e.target.value.toLowerCase(); draw(); };
  if ($("#pk-cust", m)) $("#pk-cust", m).onchange = e => { customerMode = e.target.value; draw(); };
  $("#pk-list", m).addEventListener("change", e => {
    const t = e.target;
    if (t.dataset.id){ if (t.checked) sel[t.dataset.id] = num($("#pk-n-"+CSS.escape(t.dataset.id), m).value)||1; else delete sel[t.dataset.id]; }
    if (t.dataset.qid){ const c = $("#pk-c-"+CSS.escape(t.dataset.qid), m); c.checked = true; sel[t.dataset.qid] = num(t.value)||1; }
    $("#pk-info", m).textContent = Object.keys(sel).length + " selecionados";
  });
  $("#pk-ok", m).onclick = () => {
    const ids = Object.keys(sel); if (!ids.length) return toast("Selecione pelo menos um artigo.");
    const targetZone = $("#pk-zona", m)?.value || "";
    const loja = clean(S.lojas[l.id]); loja.itens = loja.itens || [];
    for (const id of ids){
      const ex = loja.itens.find(i => i.artigoId === id && (i.revisionId || null) === (S.artigos[id]?.approvedRevisionId || null) && !i.dataEntrega && (i.zonaId || "") === targetZone);
      if (ex) ex.qtd = num(ex.qtd) + sel[id]; else loja.itens.push({uid:rid(), artigoId:id, qtd:sel[id], dataEntrega:"", obs:"", zonaId: targetZone});
    }
    loja.id = l.id; saveLoja(loja); closeModal(); render(true); toast(ids.length + " artigo(s) adicionados.");
  };
}

/* ---------- lista de corte: importação ---------- */
// Lê linhas na ordem da folha CORTE. Ignora cabeçalhos; uma linha só com texto (ex.: "MDF 19 mm + folha de freixo nas 2 faces") passa a tipo de placa das linhas seguintes que não o tenham.
function rowsToCodes(rows){
  const out = []; let grupo = "", corte = false; const meta = {};
  for (const raw of rows){
    if (!raw) continue;
    const r = raw.map(c => String(c ?? "").trim());
    const filled = r.filter(Boolean);
    if (!filled.length) continue;
    const joined = r.join(" ").toLowerCase();
    const qi = r.findIndex(c => /qtd\.?\s*m[oó]veis/i.test(c));
    if (qi >= 0){ const v = r.slice(qi+1).find(c => /^\d+([.,]\d+)?$/.test(c)); if (v) meta.qtdMoveis = v; continue; }
    const di = r.findIndex(c => /^data$/i.test(c)), ri = r.findIndex(c => /^revis/i.test(c));
    if (di >= 0 || ri >= 0){
      if (di >= 0){ const v = r.slice(di+1).find(Boolean); if (v && !/^revis/i.test(v)) meta.dataLista = v; }
      if (ri >= 0){ const m = r[ri].match(/revis[aã]o\s*(.+)$/i); meta.revisao = m ? m[1].trim() : (r.slice(ri+1).find(Boolean) || ""); }
      continue;
    }
    if (/biblioteca/i.test(joined)) continue;
    if (filled.length === 1 && /^corte$/i.test(filled[0])){ corte = true; continue; }
    if (filled.length >= 3 && /pe[cç]a|programa|dimens|tipo de placa|orlas|veio/.test(joined) && !/^\d/.test(filled[0])){   // cabeçalhos
      const o = r.find(c => /^orlas/i.test(c)); if (o) meta.orlaLabel = o; corte = true; continue;
    }
    if (filled.length === 1 && !/^\d+([.,]\d+)?$/.test(filled[0])){
      if (corte) grupo = filled[0];
      else if (!meta.ref && /^[A-Z]{2,4}\d/.test(filled[0])) meta.ref = filled[0];
      else if (!meta.nome) meta.nome = filled[0];
      continue;
    }
    let off = 0; while (off < r.length && r[off] === "" ) off++;
    if (!/^\d+([.,]\d+)?$/.test(r[off] || "")) continue;
    const o = {processo: []};
    COLS.forEach((c, i) => o[c.k] = r[off + i] ?? "");
    o.grupo = grupo;
    if (!o.placa && grupo) o.placa = grupo;
    if (r.length > off + COLS.length) o.processo = parseProc(r.slice(off + COLS.length).join(" "));
    if (o.peca || o.cc || o.cf) out.push(o);
  }
  out.meta = meta;
  return out;
}
function applyCodes(a, novas, mode){
  const art = clean(a); art.id = a.id;
  const meta = novas.meta || {};
  art.codigos = mode === "substituir" ? mergeCutRows(art.codigos || [], novas, normPeca, copyProgrammes)
    : [...(art.codigos||[]), ...novas];
  for (const k of ["qtdMoveis","dataLista","revisao","orlaLabel"]) if (meta[k]) art[k] = meta[k];
  if (meta.nome && !art.nome) art.nome = meta.nome;
  saveArtigo(art); render(true); toast(novas.length + " linhas " + (mode==="substituir"?"carregadas":"acrescentadas") + ".");
}
function pasteModal(a){
  const m = openModal(`<header><h2>Colar lista de corte</h2><button class="btn ghost" data-close>✕</button></header>
  <div class="body">
    <p class="muted" style="margin:0">Selecione no Excel a folha inteira (cabeçalho com referência, Qtd móveis, descrição, data e revisão, e a tabela de corte) e cole aqui. A referência, Qtd móveis, data, revisão e descrição também são lidas. As colunas são lidas pela ordem: Q · C L E finais · C L E corte · Peça · Programa CNC · Módulo · Observações · Tipo de placa · CNC · C1 C2 L1 L2 · Veio. Um título como “MDF 19 mm + folha de freixo nas 2 faces” é usado como tipo de placa das linhas abaixo dele, quando esta coluna estiver vazia.</p>
    <textarea class="in mono" id="pc-txt" rows="12" placeholder="1&#9;842&#9;259&#9;19&#9;857&#9;274&#9;19&#9;CLC120B2D-01&#9;CLC120B2D-01&#9;-&#9;Aplicar madeira…&#9;MDF 19 mm + freixo nas 2 faces&#9;X&#9;&#9;&#9;&#9;&#9;C"></textarea>
    <div class="bar"><label><input type="radio" name="pc-m" id="pc-m1" value="acrescentar" checked> Acrescentar às linhas atuais</label><label><input type="radio" name="pc-m" id="pc-m2" value="substituir"> Substituir a lista</label></div>
    <span class="muted" id="pc-info"></span>
  </div>
  <footer><button class="btn" data-close>Cancelar</button><button class="btn pri" id="pc-ok">Carregar</button></footer>`, "wide");
  const parse = () => rowsToCodes($("#pc-txt", m).value.replace(/\r/g,"").split("\n").map(l => l.split("\t")));
  $("#pc-txt", m).oninput = () => { $("#pc-info", m).textContent = parse().length + " linhas reconhecidas"; };
  $("#pc-ok", m).onclick = () => { const n = parse(); if (!n.length) return toast("Não encontrei linhas de corte (a coluna Q tem de ter a quantidade)."); const mode = $('input[name="pc-m"]:checked', m).value; closeModal(); applyCodes(S.artigos[a.id], n, mode); };
}
function pickFile(accept){
  return new Promise(res => { const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.onchange = () => res(i.files[0] || null); i.click(); });
}
// Lê o PDF "<código> - LISTA DE CORTE_Famo.pdf" (exportado do Excel) e devolve linhas como numa folha de cálculo,
// para passar pelo mesmo rowsToCodes do Excel. Cada valor vai para a coluna cujo título está mais perto (células centradas).
async function pdfListaRows(file){
  const lib = await needPdf();
  const pdf = await lib.getDocument({...PDF_OPTIONS, data: new Uint8Array(await file.arrayBuffer())}).promise;
  const out = []; let centers = null;
  const norm = s => String(s||"").replace(/\s+/g, " ").trim();
  for (let pn = 1; pn <= pdf.numPages; pn++){
    const page = await pdf.getPage(pn);
    const tc = await page.getTextContent();
    const items = tc.items.filter(it => norm(it.str)).map(it => ({s: norm(it.str), x0: it.transform[4], x1: it.transform[4] + it.width, y: it.transform[5]}));
    // linhas (mesma altura ± 3 pt), de cima para baixo
    items.sort((a, b) => b.y - a.y || a.x0 - b.x0);
    const lines = [];
    for (const it of items){ const L = lines.find(l => Math.abs(l.y - it.y) <= 3); if (L) L.items.push(it); else lines.push({y: it.y, items: [it]}); }
    lines.forEach(L => { L.items.sort((a, b) => a.x0 - b.x0);
      const ph = []; for (const it of L.items){ const last = ph[ph.length-1]; if (last && it.x0 - last.x1 < 5){ last.s += (it.x0 - last.x1 > 0.8 ? " " : "") + it.s; last.x1 = it.x1; } else ph.push({...it}); }
      L.ph = ph.map(p => ({...p, c: (p.x0 + p.x1) / 2})); });
    lines.sort((a, b) => b.y - a.y);
    const isHead = L => L.ph.some(p => /^pe[cç]a$/i.test(p.s)) && L.ph.some(p => /^q$/i.test(p.s));
    const isSub = L => L.ph.filter(p => /^(c|l|e|c1|c2|l1|l2)$/i.test(p.s)).length >= 6;
    // posições das colunas (título "Q … Veio" + linha "C L E C L E … C1 C2 L1 L2")
    const used = new Set(), anchors = [];
    for (let i = 0; i < lines.length; i++){
      const L = lines[i];
      if (isHead(L)){
        const sub = lines.slice(i+1, i+3).find(isSub);
        const f = re => (L.ph.find(p => re.test(p.s)) || {}).c;
        const s = sub ? sub.ph.filter(p => /^(c|l|e)$/i.test(p.s)).map(p => p.c) : [];
        const o = sub ? ["c1","c2","l1","l2"].map(k => (sub.ph.find(p => p.s.toLowerCase() === k) || {}).c) : [];
        const cnc = L.ph.filter(p => /^cnc$/i.test(p.s)).pop();
        const c = [f(/^q$/i), ...s.slice(0,6), f(/^pe[cç]a$/i), f(/programa/i), f(/m[oó]dulo/i), f(/observa/i), f(/tipo de placa|placa/i), cnc && cnc.c, ...o, f(/^veio$/i)];
        if (c.length === COLS.length && c.every(v => typeof v === "number")) centers = c;
        continue;
      }
      if (!centers) continue;
      const first = L.ph[0];
      if (first && /^\d+([.,]\d+)?$/.test(first.s) && Math.abs(first.c - centers[0]) < 14 && L.ph.length >= 4) anchors.push(i);
    }
    // texto partido em 2 linhas na mesma célula: junta à linha de dados mais próxima (até 9 pt)
    const rowsAt = {};
    anchors.forEach(ai => { rowsAt[ai] = COLS.map(() => []); used.add(ai); });
    lines.forEach((L, i) => {
      if (!centers) return;
      let tgt = rowsAt[i] ? i : null;
      if (tgt === null && !isHead(L) && !isSub(L)){ let best = null; anchors.forEach(ai => { const d = Math.abs(lines[ai].y - L.y); if (d <= 9 && (!best || d < best.d)) best = {ai, d}; }); if (best) tgt = best.ai; }
      if (tgt === null) return;
      used.add(i);
      L.ph.forEach(p => { let k = 0, bd = 1e9; centers.forEach((c, j) => { const d = Math.abs(c - p.c); if (d < bd){ bd = d; k = j; } }); rowsAt[tgt][k].push(p.s); });
    });
    lines.forEach((L, i) => {
      if (rowsAt[i]) out.push(rowsAt[i].map(v => v.join(" ").replace(/^-$/, "-")));
      else if (!used.has(i)) out.push(L.ph.map(p => p.s));
    });
  }
  return out;
}
const isListaPdf = name => /lista\s*de\s*corte_?famo\.pdf$/i.test(name) || (/lista\s*de\s*corte/i.test(name) && /\.pdf$/i.test(name));
async function readWorkbook(X, file, options = {}) {
  const bytes = await file.arrayBuffer();
  if (/\.csv$/i.test(file.name)) {
    let source;
    try { source = new TextDecoder("utf-8", {fatal:true}).decode(bytes); } catch { /* use the original reader */ }
    if (source !== undefined) return X.read(source, {type:"string", ...options});
  }
  return X.read(bytes, {type:"array", ...options});
}
async function importCodesXlsx(a){
  const f = await pickFile(".pdf,.xlsx,.xls,.csv"); if (!f) return;
  try{
    let n;
    if (/\.pdf$/i.test(f.name)) n = rowsToCodes(await pdfListaRows(f));
    else { const X = await needXLSX(); const wb = await readWorkbook(X, f, {cellDates:true}); n = rowsToCodes(sheetRows(X, wb)); }
    if (!n.length) return toast("O ficheiro não tem linhas reconhecíveis.");
    const go = (a.codigos||[]).length ? await confirmBox(`Encontrei ${n.length} linhas em “${esc(f.name)}”. Substituir a lista atual (${a.codigos.length} linhas)?`, "Substituir") : true;
    applyCodes(S.artigos[a.id], n, go ? "substituir" : "acrescentar");
  }catch(e){ toast("Não consegui ler o ficheiro: " + e.message); }
}
async function importArtigos(){
  const f = await pickFile(".xlsx,.xls,.csv"); if (!f) return;
  try{
    const X = await needXLSX();
    const wb = await readWorkbook(X, f);
    const rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header:1, raw:false, defval:""}).filter(r => r.some(c => String(c).trim()));
    const h = (rows[0]||[]).map(c => String(c).trim());
    const iRef = h.findIndex(x => /ref|c[oó]d/i.test(x)), iNome = h.findIndex(x => /desig|nome|desc|artigo/i.test(x)), iCat = h.findIndex(x => /cat|fam|tipo/i.test(x)), iDim = h.findIndex(x => /dim|medida/i.test(x));
    const hasHead = iRef >= 0 || iNome >= 0;
    const data = hasHead ? rows.slice(1) : rows;
    const existing = new Set(Object.values(articlesByReference()).map(a => String(a.ref||"").toLowerCase()));
    const preview = [];
    let skip = 0;
    for (const r of data){
      const ref = String(r[hasHead ? iRef : 0] ?? "").trim(); const nome = String(r[hasHead ? iNome : 1] ?? "").trim();
      if (!ref && !nome) continue;
      if (ref && existing.has(ref.toLowerCase())){ skip++; continue; }
      existing.add(ref.toLowerCase());
      const id = newId("artigos"), now = new Date().toISOString();
      const d = {ref, nome, categoria: iCat>=0 ? String(r[iCat]||"").trim() : "", dimensoes: iDim>=0 ? String(r[iDim]||"").trim() : "", descricao:"", desenhosGerais:[], componentes:[], codigos:[], criadoEm:now, atualizadoEm:now};
      preview.push({collection:"artigos", id, data:d});
    }
    if (!preview.length) {
      toast(`0 artigos importados${skip ? `, ${skip} já existiam` : ""}.`);
      return;
    }
    const list = preview.slice(0, 8).map(({data}) =>
      `<li><b>${esc(data.ref)}</b> ${esc(data.nome)}</li>`).join("");
    if (!await confirmBox(`Importar ${preview.length} artigos${skip ? ` (${skip} já existiam)` : ""}?<ul>${list}</ul>`, "Importar")) return;
    const result = await platform.api("/import/docs", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({records:preview, replace:false}),
    });
    await platform.poll(true);
    render(true);
    toast(`${result.written} artigos importados${skip ? `, ${skip} já existiam` : ""}.`);
  }catch(e){ toast("Não consegui ler o ficheiro: " + e.message); }
}

function copyProgrammes(old, next) {
  if (!maqsOf(next.modulo).length && maqsOf(old.modulo).length) {
    next.modulo = old.modulo;
    if (!/x/i.test(next.cnc || "")) next.cnc = "X";
  }
  if (old.progFicheiros) next.progFicheiros = old.progFicheiros;
}
const normPeca = v => String(v||"").toUpperCase().replace(/^0?3\.4\s*[-_.]?\s*/, "").replace(/\.[A-Z0-9]{2,4}$/, "").replace(/[^A-Z0-9]/g, "");
// liga um ficheiro "03.4<código>" à peça da lista de corte: igual, ou começa pelo código e continua com separador/letra (nunca com outro dígito)
const sepNorm = v => String(v||"").normalize("NFD").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "");
function matchPeca(base, pecas){
  const b = sepNorm(base); let best = "";
  for (const p of pecas){
    const q = sepNorm(p); if (!q) continue;
    if (b === q) return p;
    if (b.startsWith(q) && !/[0-9]/.test(b[q.length]) && q.length > sepNorm(best).length) best = p;
  }
  if (best) return best;
  const rev = pecas.filter(p => sepNorm(p).startsWith(b + "-"));
  return rev.length === 1 ? rev[0] : "";
}
const compDoDesenho = (a, peca) => { const n = normPeca(peca); return n ? (a.componentes||[]).findIndex(d => normPeca(d.peca) === n || normPeca(d.nome) === n) : -1; };
// lê uma folha: datas em dd/mm/aaaa, resto como texto
function sheetRows(X, wb){
  const sh = wb.SheetNames.find(n => /corte/i.test(n)) || wb.SheetNames[0];
  return X.utils.sheet_to_json(wb.Sheets[sh], {header:1, raw:true, defval:""}).map(r => r.map(c => c instanceof Date ? c.toLocaleDateString("pt-PT",{day:"2-digit",month:"2-digit",year:"numeric"}) : (typeof c === "number" ? String(Math.round(c*1000)/1000) : String(c ?? ""))));
}
/* ---------- importar pasta de referências ---------- */
// Pasta escolhida > uma subpasta por referência ("CLC460B6 - 153UN"); a quantidade no nome é ignorada.
// O ficheiro "folder.jpg" de cada subpasta passa a ser o desenho geral (miniatura) do artigo.
const refFromFolder = n => n.replace(/\s*-\s*\d+\s*UN\s*$/i, "").trim();
const idFromRef = r => r.replace(/[^A-Za-z0-9_.-]+/g, "_").slice(0, 120);
// Arrastar pastas "REFERÊNCIA - 2UN" (ou atalhos .lnk) para a loja: quantidade do nome, resto da biblioteca
const qtdFromNome = n => { const m = String(n).match(/(\d+(?:[.,]\d+)?)\s*UN\b/i); return m ? Math.round(num(m[1].replace(",", "."))) || 1 : 1; };
const nomeLimpo = n => String(n).replace(/\.(lnk|url)$/i, "").replace(/\s*-\s*(atalho|shortcut)$/i, "").trim();
async function lojaDrop(lojaId, dt){
  const l = S.lojas[lojaId]; if (!l) return;
  const byRef = articlesByReference(lojaId);
  const findArt = nome => { const n = nomeLimpo(nome); const r = refFromFolder(n).toLowerCase(); return byRef[r] || byRef[n.toLowerCase()] || byRef[(n.split(/\s+-\s+|\s+/)[0]||"").toLowerCase()]; };
  const parece = nome => /\d+\s*UN\b/i.test(nome) || !!findArt(nome);
  // nomes de topo; se for uma pasta "mãe" (ex.: 036_0028 - LACOSTE - FUNCHAL), lê as subpastas
  const entries = [...(dt.items || [])].map(it => it.webkitGetAsEntry ? it.webkitGetAsEntry() : null).filter(Boolean);
  const readDir = d => new Promise(res => { const r = d.createReader(), out = []; const step = () => r.readEntries(b => { if (!b.length) return res(out); out.push(...b); step(); }, () => res(out)); step(); });
  let nomes = [];
  if (entries.length){
    for (const en of entries){
      if (parece(en.name)) nomes.push(en.name);
      else if (en.isDirectory) (await readDir(en)).forEach(c => { if (parece(c.name)) nomes.push(c.name); });
    }
  } else nomes = [...(dt.files || [])].map(f => f.name).filter(parece);
  if (!nomes.length) return toast("Não reconheci referências nas pastas largadas (formato esperado: REFERÊNCIA - 2UN).");
  // junta repetidos
  const linhas = new Map();
  for (const n of nomes){
    const a = findArt(n), ref = a ? a.ref : refFromFolder(nomeLimpo(n)), k = ref.toLowerCase(), q = qtdFromNome(nomeLimpo(n));
    if (linhas.has(k)) linhas.get(k).qtd += q; else linhas.set(k, {ref, a, qtd: q, nome: nomeLimpo(n)});
  }
  const lst = [...linhas.values()].sort((x,y) => x.ref.localeCompare(y.ref));
  const ok = lst.filter(x => x.a), falta = lst.filter(x => !x.a);
  const atual = id => (l.itens||[]).filter(i => i.artigoId === id).reduce((s,i) => s + num(i.qtd), 0);
  const jaTem = ok.filter(x => atual(x.a.id) > 0).length;
  const m = openModal(`<header><h2>Adicionar ao projeto ${esc(l.nome)}</h2><button class="btn ghost" data-close>✕</button></header>
  <div class="body">
    <p style="margin:0"><b>${ok.length}</b> referências encontradas na biblioteca · <b>${fmt(ok.reduce((s,x) => s + x.qtd, 0))}</b> unidades${falta.length ? ` · <span style="color:var(--bad)"><b>${falta.length}</b> não estão na biblioteca</span>` : ""}</p>
    ${jaTem ? `<div style="display:flex;gap:14px;font-size:13px"><label><input type="radio" name="dq" value="sub" checked> Substituir as quantidades que já estão no projeto</label><label><input type="radio" name="dq" value="soma"> Somar</label></div>` : ""}
    <div class="card tw" style="max-height:52vh;overflow:auto"><table class="rt">
      <thead><tr><th style="width:56px"></th><th>Referência</th><th>Artigo</th><th class="num">No projeto</th><th class="num" style="width:90px">Qtd</th><th></th></tr></thead>
      <tbody>${lst.map((x,i) => x.a ? `<tr><td>${miniThumb(x.a)}</td><td class="mono">${esc(x.a.ref)}</td><td>${esc(x.a.nome||"")}${(x.a.codigos||[]).length ? "" : ` <span class="muted" style="font-size:11.5px">(sem lista de corte)</span>`}</td><td class="num muted">${atual(x.a.id) ? fmt(atual(x.a.id)) : "—"}</td><td class="cell"><input class="n" type="number" min="0" step="1" value="${x.qtd}" data-dq="${i}"></td><td><input type="checkbox" checked data-dc="${i}" title="Incluir"></td></tr>`
        : `<tr><td></td><td class="mono" style="color:var(--bad)">${esc(x.ref)}</td><td style="color:var(--bad);font-size:12.5px">Não está na biblioteca — fica na lista "fora da biblioteca" deste projeto</td><td class="num muted">—</td><td class="cell"><input class="n" type="number" min="0" step="1" value="${x.qtd}" data-dq="${i}"></td><td><input type="checkbox" checked data-dc="${i}" title="Guardar na lista"></td></tr>`).join("")}</tbody></table></div>
  </div>
  <footer><span class="muted" style="font-size:12.5px">Desenhos, lista de corte, componentes e gama operatória vêm da biblioteca.</span><span style="flex:1"></span><button class="btn" data-close>Cancelar</button><button class="btn pri big" id="ld-ok">${ok.length ? `Adicionar ${ok.length} referências` : ""}${ok.length && falta.length ? " + " : ""}${falta.length ? `guardar ${falta.length} em falta` : ""}</button></footer>`, "wide");
  $("#ld-ok", m).onclick = () => {
    const modo = ($('input[name="dq"]:checked', m) || {}).value || "sub";
    const loja = clean(S.lojas[lojaId]); loja.itens = loja.itens || [];
    let n = 0, nf = 0; const now = new Date().toISOString();
    loja.emFalta = loja.emFalta || [];
    lst.forEach((x,i) => {
      if (!x.a){ const cb = $(`[data-dc="${i}"]`, m); if (cb && !cb.checked) return; const q = Math.round(num($(`[data-dq="${i}"]`, m).value)); if (q <= 0) return;
        const ex = loja.emFalta.find(f => String(f.ref).toLowerCase() === x.ref.toLowerCase());
        if (ex){ ex.qtd = modo === "soma" ? num(ex.qtd) + q : q; ex.pasta = x.nome; ex.em = now; } else loja.emFalta.push({ref: x.ref, qtd: q, pasta: x.nome, em: now});
        nf++; return; }
      const cb = $(`[data-dc="${i}"]`, m); if (cb && !cb.checked) return;
      const q = Math.round(num($(`[data-dq="${i}"]`, m).value)); if (q <= 0) return;
      const ex = loja.itens.find(it => it.artigoId === x.a.id && (it.revisionId || null) === (x.a.approvedRevisionId || null) && !it.dataEntrega);
      if (ex) ex.qtd = modo === "soma" ? num(ex.qtd) + q : q; else loja.itens.push({uid: rid(), artigoId: x.a.id, qtd: q, dataEntrega: "", obs: ""});
      n++;
    });
    if (!n && !nf) return toast("Nada para adicionar.");
    loja.id = lojaId; saveLoja(loja); closeModal(); render(true);
    toast(`${n} referência(s) adicionadas a ${l.nome}.` + (nf ? ` ${nf} guardada(s) na lista fora da biblioteca (fim da página).` : ""));
  };
}
function confirmFolderCutLists(summary, choices){
  const modified = new Intl.DateTimeFormat("pt-PT", {
    day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit",
  });
  return new Promise(resolve => {
    let selected = null;
    const m = openModal(`<header><h2 id="folder-cut-title">Escolher listas de corte</h2></header>
      <form class="folder-cut-list-form">
        <div class="body">
          <p>Escolha o ficheiro a usar em cada referência com várias listas de corte.</p>
          ${choices.map(({ref, files, type}) => `<label class="clf">${esc(ref)} · ${type}
            <select class="in" data-cut-list-choice required>
              <option value="">Escolher ficheiro…</option>
              ${files.map((file, i) => `<option value="${i}">${esc(file.name)} · ${modified.format(file.lastModified)}</option>`).join("")}
            </select>
          </label>`).join("")}
          <p>${summary}</p>
        </div>
        <footer><button type="button" class="btn" data-close>Cancelar</button><button type="submit" class="btn pri">Importar</button></footer>
      </form>`, "wide", () => resolve(selected));
    m.setAttribute("aria-labelledby", "folder-cut-title");
    const form = $("form", m);
    form.onsubmit = event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const controls = $$("[data-cut-list-choice]", form);
      selected = new Map(choices.map(({ref, files}, i) => [ref, files[Number(controls[i].value)]]));
      closeModal();
    };
  });
}
async function importPasta(files){
  if (!files.length) return;
  const refs = new Map();   // ref -> {pasta, img}
  // se escolher a pasta de uma só referência (ex.: CLC122B3C), trata-a como uma subpasta
  const root = (files[0].webkitRelativePath || "").split("/")[0];
  const single = /^[A-Z]{2,4}\d/i.test(refFromFolder(root)) && files.every(f => (f.webkitRelativePath || "").split("/")[0] === root);
  for (const f of files){
    const parts = ((single ? "_/" : "") + (f.webkitRelativePath || f.name)).split("/");
    if (parts.length < 3) continue;
    const pasta = parts[1], ref = refFromFolder(pasta);
    if (!ref) continue;
    if (!refs.has(ref)) refs.set(ref, {pasta, img: null, xls: [], pdf: [], comps: [], gerais: [], progs: []});
    // lista de corte em PDF "<código> - LISTA DE CORTE_Famo.pdf": tem prioridade sobre o Excel
    if (parts.length === 3 && isListaPdf(parts[2])){ refs.get(ref).pdf.push(f); continue; }
    // programas CNC: a extensão diz a máquina (PGMX UX200 · MPR LASER · PGM M600 · CIX BIESSE)
    { const ext = (parts[parts.length-1].match(/\.([a-z0-9]+)$/i) || [])[1]; if (ext && EXT_MAQ[ext.toLowerCase()]) refs.get(ref).progs.push(f); }
    // desenho geral: PDF cujo nome começa por "10." (ex.: 10.CLC122B3C.pdf)
    if (parts.length >= 3 && /^10\./.test(parts[parts.length-1]) && /\.pdf$/i.test(parts[parts.length-1])) refs.get(ref).gerais.push(f);
    // desenhos de componentes: ficheiros "03.4 <código componente>" (ou dentro de uma pasta "03.4 …")
    if (parts.length >= 3 && /\.(pdf|png|jpe?g)$/i.test(parts[parts.length-1]) && parts.slice(2).some(seg => /^0?3\.4/.test(seg))) refs.get(ref).comps.push(f);
    if (parts.length === 3 && /^folder\.(jpe?g|png)$/i.test(parts[2])) refs.get(ref).img = f;
    if (parts.length === 3 && /lista\s*de\s*corte/i.test(parts[2]) && /\.xls[xm]?$/i.test(parts[2]) && !/^~\$/.test(parts[2])){
      refs.get(ref).xls.push(f);
    }
  }
  if (!refs.size) return toast("Não encontrei subpastas de referência dentro da pasta escolhida.");
  const byRef = articlesByReference();
  const comImg = [...refs.values()].filter(x => x.img).length;
  const comPdf = [...refs.values()].filter(x => x.pdf.length > 0).length;
  const comXls = [...refs.values()].filter(x => !x.pdf.length && x.xls.length > 0).length;
  const nComps = [...refs.values()].reduce((s,x) => s + x.comps.length, 0);
  const nGerais = [...refs.values()].reduce((s,x) => s + x.gerais.length, 0);
  const nProgs = [...refs.values()].reduce((s,x) => s + x.progs.length, 0);
  const novos = [...refs.keys()].filter(r => !byRef[r.toLowerCase()]).length;
  const summary = `Encontrei <b>${refs.size}</b> referências (${novos} novas, ${refs.size - novos} já na biblioteca) e <b>${comImg}</b> imagens “folder” <b>${comPdf}</b> listas de corte em PDF${comXls ? ` (+ <b>${comXls}</b> só em Excel)` : ""} e <b>${nComps}</b> desenhos de componentes (03.4) e <b>${nGerais}</b> desenhos gerais (10.) e <b>${nProgs}</b> programas CNC (.cix .pgm .mpr .pgmx).<br><br>Criar as referências em falta, associar as imagens, carregar as listas de corte e os desenhos de componentes? As listas de corte já existentes na app são substituídas pelas do PDF (ou do Excel, se não houver PDF). Os desenhos e imagens que estejam mais recentes na pasta substituem os da app.`;
  const choices = [];
  for (const [ref, {pdf, xls}] of refs){
    const files = pdf.length ? pdf : xls;
    if (files.length > 1) choices.push({
      ref, type: pdf.length ? "PDF" : "Excel",
      files: files.sort((a, b) => b.lastModified - a.lastModified || a.name.localeCompare(b.name, "pt")),
    });
  }
  let selected = new Map();
  if (choices.length){
    selected = await confirmFolderCutLists(summary, choices);
    if (!selected) return;
  } else if (!await confirmBox(summary, "Importar")) return;
  const X = comXls ? await needXLSX().catch(() => null) : null;
  let available;
  try { available = await assets.available(); }
  catch(e){ return toast("Não foi possível verificar os ficheiros existentes. " + e.message); }
  const m = openModal(`<header><h2>A importar referências</h2></header><div class="body"><div class="progw"><span class="prog" style="flex:1"><i id="ip-bar" style="width:0%"></i></span><span id="ip-n">0/${refs.size}</span></div><div class="muted" id="ip-txt"></div></div>`);
  let i = 0, criados = 0, imgs = 0, listas = 0, dcomp = 0, dger = 0, nprog = 0, atual = 0, recuperados = 0;
  const erros = [], progSem = [];
  for (const [ref, x] of refs){
    i++; $("#ip-txt", m).textContent = ref; $("#ip-n", m).textContent = `${i}/${refs.size}`; $("#ip-bar", m).style.width = (i/refs.size*100) + "%";
    try{
      let a = byRef[ref.toLowerCase()];
      const now = new Date().toISOString();
      if (!a){ a = {id: idFromRef(ref), ref, nome:"", categoria: ref.slice(0,3), desenhosGerais:[], componentes:[], codigos:[], criadoEm: now}; criados++; }
      a = clean(a); a.id = a.id || idFromRef(ref);
      if (!a.pastaCAD) a.pastaCAD = "\\\\172.16.1.244\\www_cad\\FAMO\\DESENHOS SOLIDWORKS\\Projetos Externo\\Media6\\036_0000 - LACOSTE - Desenhos\\" + x.pasta;
      a.desenhosGerais = a.desenhosGerais || [];
      const velhos = [];   // ficheiros substituídos por versões mais recentes (apagados no fim)
      // decide se o ficheiro da pasta é mais recente do que o que está na app
      const emFalta = d => d && !available.has(d.id);
      const maisRecente = (d, f) => emFalta(d) || (d.modificado ? f.lastModified > d.modificado : (d.tamanho != null && f.size !== d.tamanho));
      const enviar = async (f, type, existing) => {
        const recuperar = emFalta(existing) && existing.id;
        const r = await assets.upload(f, recuperar ? {type, id: existing.id} : {type});
        available.add(r.id);
        if (recuperar) recuperados++;
        return r;
      };
      const fol = a.desenhosGerais.find(d => /^folder$/i.test(d.nome));
      if (x.img && (!fol || maisRecente(fol, x.img))){
        const type = /png$/i.test(x.img.name) ? "image/png" : "image/jpeg";
        const r = await enviar(x.img, type, fol);
        if (fol){ if (fol.id !== r.id) velhos.push(fol.id); Object.assign(fol, {id: r.id, tamanho: r.sizeBytes, modificado: x.img.lastModified}); atual++; }
        else { a.desenhosGerais.unshift({id: r.id, nome: "folder", tipo: "img", tamanho: r.sizeBytes, modificado: x.img.lastModified}); imgs++; }
      } else if (x.img && fol && !fol.modificado) fol.modificado = x.img.lastModified;
      const isPdf = x.pdf.length > 0;
      const lf = selected.get(ref) ?? x.pdf[0] ?? x.xls[0];
      if (lf && (isPdf || X)){
        try{
          let novas;
          if (isPdf) novas = rowsToCodes(await pdfListaRows(lf));
          else { const wb = await readWorkbook(X, lf, {cellDates:true}); novas = rowsToCodes(sheetRows(X, wb)); }
          if (novas.length){
            const meta = novas.meta || {};
            const config = platform.routing();
            if (!config) throw new Error("Definições de gamas indisponíveis.");
            a.codigos = mergeCutRows(a.codigos || [], novas, normPeca, copyProgrammes);
            a = applyRouting(config, a, true).article;
            for (const k of ["qtdMoveis","dataLista","revisao","orlaLabel"]) if (meta[k]) a[k] = meta[k];
            if (meta.nome && !a.nome) a.nome = meta.nome;
            a.listaCorteFicheiro = lf.name;
            listas++;
          } else erros.push(ref + ": lista de corte sem linhas reconhecidas");
        }catch(e){ erros.push(ref + ": não consegui ler " + lf.name + " (" + e.message + ")"); }
      }
      if (lf && !isPdf && !X) erros.push(ref + ": biblioteca Excel indisponível; lista não alterada");
      if (x.progs.length && (a.codigos||[]).length){
        const pecas = a.codigos.map(r => r.peca).filter(Boolean);
        for (const f of x.progs){
          const ext = f.name.split(".").pop().toLowerCase(), maq = EXT_MAQ[ext], base = f.name.replace(/\.[^.]+$/, "").trim();
          let r = null; const pc = matchPeca(base, pecas);
          if (pc) r = a.codigos.find(c => c.peca === pc);
          if (!r) r = a.codigos.find(c => c.programa && sepNorm(c.programa) === sepNorm(base));
          if (!r){ progSem.push(ref + ": " + f.name); continue; }
          const ms = new Set([...maqsOf(r.modulo), maq]); r.modulo = MAQUINAS.filter(m => ms.has(m)).join(" / ");
          associateCnc(platform.routing(), r);
          r.progFicheiros = {...(r.progFicheiros||{}), [maq]: f.name};
          nprog++;
        }
      } else if (x.progs.length) x.progs.forEach(f => progSem.push(ref + ": " + f.name + " (artigo sem lista de corte)"));
      for (const f of x.gerais){
        const nome = f.name.replace(/\.pdf$/i, "");
        const ex = a.desenhosGerais.find(d => d.ficheiro === f.name || d.nome === nome);
        if (ex && !maisRecente(ex, f)){ if (!ex.modificado) ex.modificado = f.lastModified; continue; }
        try{
          const r = await enviar(f, "application/pdf", ex);
          if (ex){ if (ex.id !== r.id) velhos.push(ex.id); Object.assign(ex, {id: r.id, ficheiro: f.name, tamanho: r.sizeBytes, modificado: f.lastModified}); atual++; }
          else { a.desenhosGerais.push({id: r.id, nome, ficheiro: f.name, tipo: "pdf", tamanho: r.sizeBytes, modificado: f.lastModified}); dger++; }
        }catch(e){ erros.push(ref + ": " + f.name + " (" + (e.code === "too_large" ? "acima de 20 MB" : (e.code || e.message)) + ")"); }
      }
      if (x.comps.length){
        a.componentes = a.componentes || [];
        const pecas = (a.codigos||[]).map(r => r.peca).filter(Boolean);
        for (const f of x.comps){
          const base = f.name.replace(/\.[^.]+$/, "").replace(/^0?3\.4\s*[-_.]?\s*/, "").trim();
          const peca = matchPeca(base, pecas);
          const nome = peca || base;
          const ex = a.componentes.find(d => d.ficheiro === f.name) || a.componentes.find(d => normPeca(d.peca || d.nome) === normPeca(nome));
          if (ex){ ex.peca = peca; ex.nome = nome;   // corrige sempre a ligação à peça
            if (!maisRecente(ex, f)){ if (!ex.modificado) ex.modificado = f.lastModified; continue; } }
          try{
            const isPdf = /\.pdf$/i.test(f.name);
            const r = await enviar(f, isPdf ? "application/pdf" : (/png$/i.test(f.name) ? "image/png" : "image/jpeg"), ex);
            if (ex){ if (ex.id !== r.id) velhos.push(ex.id); Object.assign(ex, {id: r.id, ficheiro: f.name, tipo: isPdf ? "pdf" : "img", tamanho: r.sizeBytes, modificado: f.lastModified}); atual++; }
            else { a.componentes.push({id: r.id, nome, peca, ficheiro: f.name, tipo: isPdf ? "pdf" : "img", tamanho: r.sizeBytes, modificado: f.lastModified}); dcomp++; }
          }catch(e){ erros.push(ref + ": " + f.name + " (" + (e.code === "too_large" ? "acima de 20 MB" : (e.code || e.message)) + ")"); }
        }
      }
      a.atualizadoEm = now;
      (a.codigos||[]).forEach(r => { if (!r.uid) r.uid = rid(); if (!r.processo) r.processo = []; });
      const {id, ...d} = a;
      await db.doc("artigos/" + id).set(clean(d)); S.artigos[id] = a;
      if (assets) for (const v of velhos) if (!assetInUse(v)) assets.delete(v).catch(() => {});
    }catch(e){ erros.push(ref + ": " + (e.code || e.message)); }
  }
  closeModal(); render(true);
  const m2 = openModal(`<header><h2>Importação concluída</h2><button class="btn ghost" data-close>✕</button></header>
    <div class="body"><p style="margin:0"><b>${refs.size}</b> referências lidas · <b>${criados}</b> novas · <b>${imgs}</b> imagens associadas · <b>${listas}</b> listas de corte carregadas · <b>${dcomp}</b> desenhos de componentes · <b>${dger}</b> desenhos gerais (10.) · <b>${atual - recuperados}</b> ficheiros substituídos por versão mais recente · <b>${recuperados}</b> ficheiros em falta recuperados · <b>${nprog}</b> programas CNC associados às peças (máquina na coluna Módulo).</p>
    ${progSem.length ? `<details class="notice"><summary>${progSem.length} programa(s) CNC sem peça correspondente na lista de corte</summary>${progSem.map(esc).join("<br>")}</details>` : ""}
    ${erros.length ? `<div class="notice">${erros.length} referência(s) com problemas:<br>${erros.map(esc).join("<br>")}</div>` : ""}</div>
    <footer><button class="btn pri" data-close>Fechar</button></footer>`);
}

/* ---------- exports ---------- */
async function saveXlsx(filename, sheets){
  const X = await needXLSX();
  const wb = X.utils.book_new();
  for (const [name, aoa, widths] of sheets){
    const ws = X.utils.aoa_to_sheet(aoa);
    if (widths) ws["!cols"] = widths.map(w => ({wch:w}));
    if (aoa.merges) ws["!merges"] = aoa.merges;
    X.utils.book_append_sheet(wb, ws, name.slice(0,31));
  }
  const buf = X.write(wb, {type:"array", bookType:"xlsx"});
  if (!downloads){ toast("Descarga indisponível nesta vista — use Copiar."); return; }
  try{ await downloads.save({filename, data: new Blob([buf])}); }
  catch(e){ if (e && e.code !== "declined") toast("Não foi possível descarregar (" + (e.code||e.message) + ")."); }
}
const safeName = s => String(s||"").replace(/[^\w\-. ]+/g,"").trim().replace(/\s+/g,"_").slice(0,60);
// Folha no formato CORTE: 2 linhas de cabeçalho, linhas agrupadas por material/grupo; devolve aoa com .merges
function corteAoa(rows, cab = [], extraHead = [], extraCols = () => [], orl = "Orlas"){
  const W = COLS.length + extraHead.length, out = [...cab], merges = [];
  const groups = [];
  rows.forEach(r => { const g = grupoOf(r); if (!groups.length || groups[groups.length-1].g !== g) groups.push({g, items:[]}); groups[groups.length-1].items.push(r); });
  groups.forEach(({g, items}, gi) => {
    if (gi) out.push([]);
    merges.push({s:{r:out.length,c:0},e:{r:out.length,c:W-1}}); out.push([g || "Sem material"]);
    const hr = out.length, h1 = [], h2 = [];
    COLS.forEach((c,i) => {
      if (!c.g){ h1.push(c.t); h2.push(""); merges.push({s:{r:hr,c:i},e:{r:hr+1,c:i}}); return; }
      const first = i === 0 || COLS[i-1].g !== c.g;
      h1.push(first ? (c.g === "orl" ? orl : GRUPOS[c.g]) : ""); h2.push(c.t);
      if (first){ const n = COLS.filter(x => x.g === c.g).length; merges.push({s:{r:hr,c:i},e:{r:hr,c:i+n-1}}); }
    });
    extraHead.forEach((t,j) => merges.push({s:{r:hr,c:COLS.length+j},e:{r:hr+1,c:COLS.length+j}}));
    out.push([...h1, ...extraHead], [...h2, ...extraHead.map(()=>"")]);
    items.forEach(r => out.push([...COLS.map(c => c.n ? (num(r[c.k])||r[c.k]) : r[c.k]), ...extraCols(r)]));
  });
  out.merges = merges;
  return out;
}
// ---- Criar lista de corte: loja inteira ou um artigo, com as quantidades multiplicadas ----
function criarListaModal(){
  const lojas = sortedLojas(), arts = Object.values(S.artigos).filter(a => (a.codigos||[]).length).sort((x,y) => String(x.ref).localeCompare(String(y.ref), "pt", {numeric:true}));
  const counts = new Map();
  arts.forEach(a => counts.set(String(a.ref).toLowerCase(), (counts.get(String(a.ref).toLowerCase()) || 0) + 1));
  const choice = a => counts.get(String(a.ref).toLowerCase()) > 1 ? `${a.ref} · ${articleScope(a)}` : String(a.ref);
  const st = {tipo: "loja", loja: (lojas.find(l => S.prodSel.has(l.id)) || lojas[0] || {}).id || "", art: "", qtd: 1, lojaArt: "", porArtigo: false};
  const m = openModal(`<header><h2>Criar lista de corte</h2><button class="btn ghost" data-close>✕</button></header>
  <div class="body">
    <div class="seg" role="group" id="cl-tipo"><button data-t="loja">Por projeto</button><button data-t="artigo">Por artigo</button></div>
    <div id="cl-loja">
      <label class="clf">Projeto<select class="in" id="cl-l">${lojas.map(l => `<option value="${esc(l.id)}">${esc(l.nome)}${l.codigo ? " · " + esc(l.codigo) : ""} — ${fmtDate(l.dataEntrega)}</option>`).join("")}</select></label>
    </div>
    <div id="cl-arts" style="display:none"></div>
    <div id="cl-art" style="display:none">
      <label class="clf">Artigo<input class="in" id="cl-a" list="cl-al" placeholder="Escreva a referência…" autocomplete="off"><datalist id="cl-al">${arts.map(a => `<option value="${esc(choice(a))}">${esc(a.nome||"")}</option>`).join("")}</datalist></label>
      <div class="bar" style="margin-top:8px">
        <label class="clf" style="flex:1">Quantidade do projeto (opcional)<select class="in" id="cl-la"><option value="">— indicar à mão —</option></select></label>
        <label class="clf">Quantidade de móveis<input class="in" id="cl-q" type="number" min="1" step="1" value="1" style="width:120px"></label>
      </div>
    </div>
    <div id="cl-prev" class="card pad" style="font-size:13px"></div>
  </div>
  <footer><span class="muted" id="cl-st" style="font-size:12.5px"></span><span style="flex:1"></span><button class="btn" data-close>Cancelar</button><button class="btn" id="cl-xls">Exportar Excel</button><button class="btn pri big" id="cl-pdf" title="Por artigo: lista de corte com as quantidades + desenho 10.">PDF lista + desenhos</button></footer>`);
  if (st.loja) $("#cl-l", m).value = st.loja;
  const artDe = () => arts.find(a => choice(a).toLowerCase() === $("#cl-a", m).value.trim().toLowerCase());
  const dados = () => {
    if (st.tipo === "loja"){
      const l = S.lojas[$("#cl-l", m).value]; if (!l) return null;
      const itens = (l.itens||[]).map(it => ({it, a: articleForItem(it)})).filter(x => x.a && num(x.it.qtd) > 0 && prodInc(l, x.it));
      return {titulo: l.nome, sub: [l.codigo ? "Encomenda " + l.codigo : "", l.cidade || ""].filter(Boolean).join(" · "), itens: itens.map(x => ({a: x.a, q: num(x.it.qtd)})), loja: l};
    }
    const a = artDe(); if (!a) return null;
    return {titulo: a.ref, sub: a.nome || "", itens: [{a, q: Math.max(1, Math.round(num($("#cl-q", m).value)) || 1)}]};
  };
  const linhasDe = d => d.itens.flatMap(({a, q}) => (a.codigos||[]).map(r => { const pu = num(r.qtd) / (num(a.qtdMoveis) || 1); return {...r, qtd: Math.round(pu * q * 1000) / 1000, _art: a.ref, _artQ: q, _pu: pu}; }));
  const draw = () => {
    $$("#cl-tipo button", m).forEach(b => b.classList.toggle("on", b.dataset.t === st.tipo));
    $("#cl-loja", m).style.display = st.tipo === "loja" ? "" : "none"; $("#cl-art", m).style.display = st.tipo === "artigo" ? "" : "none";
    const ca = $("#cl-arts", m); ca.style.display = st.tipo === "loja" ? "" : "none";
    if (st.tipo === "loja"){ const lj = S.lojas[$("#cl-l", m).value]; putMarkup(ca, lj ? prodArtsHtml([lj]) : ""); hydrateThumbs(); }
    if (st.tipo === "artigo"){
      const a = artDe(), sel = $("#cl-la", m), cur = sel.value;
      const us = a ? lojas.filter(l => (l.itens||[]).some(i => i.artigoId === a.id)) : [];
      putMarkup(sel, `<option value="">— indicar à mão —</option>` + us.map(l => { const q = (l.itens||[]).filter(i => i.artigoId === a.id).reduce((s,i) => s + num(i.qtd), 0); return `<option value="${esc(l.id)}" data-q="${q}">${esc(l.nome)} — ${fmt(q)} un.</option>`; }).join(""));
      if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    }
    const d = dados();
    if (!d){ putMarkup($("#cl-prev", m), `<span class="muted">${st.tipo === "loja" ? "Escolha um projeto." : "Escolha um artigo da biblioteca (com lista de corte)."}</span>`); $("#cl-xls", m).disabled = true; return; }
    const ls = linhasDe(d), semLista = st.tipo === "loja" ? (d.loja.itens||[]).map(i => articleForItem(i)).filter(a => a && !(a.codigos||[]).length) : [];
    const mats = new Set(ls.map(grupoOf));
    putMarkup($("#cl-prev", m), `<b>${esc(d.titulo)}</b>${d.sub ? ` · <span class="muted">${esc(d.sub)}</span>` : ""}<br>
      ${fmt(d.itens.length)} artigo(s) · ${fmt(d.itens.reduce((s,x) => s + x.q, 0))} móveis · <b>${fmt(ls.length)}</b> linhas · <b>${fmt(ls.reduce((s,r) => s + num(r.qtd), 0))}</b> peças · ${mats.size} materiais
      ${semLista.length ? `<div style="color:var(--bad);margin-top:6px">Sem lista de corte (ficam de fora): ${semLista.map(a => esc(a.ref)).join(", ")}</div>` : ""}`);
    $("#cl-xls", m).disabled = !ls.length; $("#cl-pdf", m).disabled = !ls.length;
  };
  $("#cl-arts", m).addEventListener("click", e => {
    e.stopPropagation();
    const b = e.target.closest("[data-act]"); if (!b) return; const lj = S.lojas[$("#cl-l", m).value]; if (!lj) return;
    if (b.dataset.act === "pinc"){ const k = b.dataset.k; if (S.prodExcl.has(k)) S.prodExcl.delete(k); else S.prodExcl.add(k); }
    else if (b.dataset.act === "pinc-all") (lj.itens||[]).forEach(it => S.prodExcl.delete(lj.id + "~" + it.uid));
    else if (b.dataset.act === "pinc-none") (lj.itens||[]).forEach(it => S.prodExcl.add(lj.id + "~" + it.uid));
    pendingRender = true; draw();
  });
  $("#cl-tipo", m).onclick = e => { const b = e.target.closest("[data-t]"); if (b){ st.tipo = b.dataset.t; draw(); } };
  ["#cl-l", "#cl-a", "#cl-q"].forEach(id => $(id, m).addEventListener("input", draw));
  $("#cl-la", m).onchange = e => { const o = e.target.selectedOptions[0]; if (o && o.dataset.q) $("#cl-q", m).value = o.dataset.q; draw(); };
  $("#cl-xls", m).onclick = async () => {
    if (!await authorizeCutExport()) return;
    const d = dados(); if (!d) return;
    const hoje = new Date().toLocaleDateString("pt-PT");
    let lojaNome = d.loja ? (d.loja.nome || "") : "";
    if (!d.loja){ const la = S.lojas[$("#cl-la", m).value]; lojaNome = la ? (la.nome || "") : ""; }
    const aoa = corteItensAoa(d.itens.map(x => ({a: x.a, q: x.q, loja: lojaNome})));
    if (aoa.length < 2) return toast("Sem peças para exportar.");
    saveCorteXlsx(`Lista_corte_${safeName(d.titulo)}_${hoje.replace(/\//g, "-")}.xlsx`, aoa, [18,14,12,6,8,8,24,16,40,16,11,14]);
    closeModal(); toast("Lista de corte exportada para Excel.");
  };
  $("#cl-pdf", m).onclick = async () => {
    if (!await authorizeCutExport()) return;
    const d = dados(); if (!d) return; if (!downloads) return toast("Descarga indisponível nesta vista.");
    d.itens = d.itens.filter(x => (x.a.codigos||[]).length).sort((x,y) => String(x.a.ref).localeCompare(String(y.a.ref), "pt", {numeric:true}));
    const b = $("#cl-pdf", m); b.disabled = true; $("#cl-xls", m).disabled = true; b.textContent = "A gerar…";
    try{
      const {bytes, semDesenho} = await listaCortePdf(d, linhasDe, (i, n, ref) => { $("#cl-st", m).textContent = `${i}/${n} · ${ref}`; });
      await downloads.save({filename: `Lista_corte_${safeName(d.titulo)}_${new Date().toLocaleDateString("pt-PT").replace(/\//g, "-")}.pdf`, data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)});
      closeModal();
      if (semDesenho.length) openModal(`<header><h2>PDF gerado</h2><button class="btn ghost" data-close>✕</button></header><div class="body"><p style="margin:0">A lista de corte de todos os artigos está no PDF, mas estes ficaram <b>sem desenho</b>:</p><div class="notice">${semDesenho.map(esc).join("<br>")}</div><p class="muted" style="margin:0;font-size:12.5px">Confirme na Biblioteca se o artigo tem o PDF "10." no separador Desenho geral.</p></div><footer><button class="btn pri" data-close>Fechar</button></footer>`);
      else toast("PDF gerado: lista de corte + desenho de cada artigo.");
    }catch(e){ if (!(e && e.code === "declined")) toast("Não foi possível gerar o PDF: " + (e.code || e.message)); b.disabled = false; $("#cl-xls", m).disabled = false; b.textContent = "PDF lista + desenhos"; $("#cl-st", m).textContent = ""; }
  };
  draw();
}
function corteCab(a){
  const n = COLS.length, row = (pairs) => { const r = Array(n).fill(""); pairs.forEach(([i,v]) => r[i] = v); return r; };
  const cab = [row([[0,a.ref||""],[n-3,"Qtd móveis"],[n-2,num(a.qtdMoveis)||1],[n-1,"FAMO"]]), row([[0,"BIBLIOTECA LACOSTE - LISTA DE CORTE FAMO"]]), row([[0,a.nome||""]]), row([[n-4,"Data"],[n-3,a.dataLista||""],[n-1,"Revisão " + (a.revisao||"")]]), [], row([[Math.floor(n/2),"CORTE"]])];
  const merges = [{s:{r:0,c:0},e:{r:0,c:n-4}},{s:{r:1,c:0},e:{r:1,c:n-2}},{s:{r:2,c:0},e:{r:2,c:n-2}},{s:{r:3,c:n-3},e:{r:3,c:n-2}}];
  return {cab, merges};
}
function artigoXlsx(a){
  const {cab, merges} = corteCab(a);
  const aoa = corteAoa(a.codigos||[], cab, [], () => [], a.orlaLabel || "Orlas");
  aoa.merges = [...merges, ...aoa.merges];
  saveXlsx(`${safeName(a.ref)}_lista_corte.xlsx`, [["CORTE", aoa, [5,7,7,5,7,7,5,16,16,8,34,30,5,5,5,5,5,8]]]);
}
const JSPDF = vendorUrl("jspdf.js", "https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js");
const AUTOTABLE = vendorUrl("jspdf-autotable.js", "https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.9/dist/jspdf.plugin.autotable.min.js");
const cutListLogoWidth = 34;
const cutListLogoHeight = cutListLogoWidth * 104 / 410;

async function loadPdfTable(){
  await loadScript(JSPDF);
  await loadScript(AUTOTABLE);
  const {jsPDF} = window.jspdf;
  if (!jsPDF.API.autoTable) window.jspdfAutoTable.applyPlugin(jsPDF);
}
async function artigoPdf(a){
  if (!downloads) return toast("Descarga indisponível nesta vista.");
  toast("A preparar o PDF…");
  try{ await loadPdfTable(); }catch(e){ return toast("Não consegui carregar o gerador de PDF."); }
  const doc = corteDocPdf(a);
  try{ await downloads.save({filename: `${safeName(a.ref)}_lista_corte.pdf`, data: doc.output("arraybuffer")}); }
  catch(e){ if (e && e.code !== "declined") toast("Não foi possível descarregar (" + (e.code||e.message) + ")."); }
}
// folha CORTE em PDF (A4 deitado); o = {rows, qtdMoveis, titulo, data} para listas multiplicadas por loja
function corteDocPdf(a, o = {}){
  const {jsPDF} = window.jspdf;
  const doc = new jsPDF({orientation:"landscape", unit:"mm", format:"a4"});
  const L = 8, R = 289, W = R - L;
  // cabeçalho da folha
  doc.setDrawColor(0); doc.setLineWidth(0.3);
  const xQ = R - 78, xLogo = R - 45, y0 = 8, qw = 21;
  doc.rect(L, y0, W, 36);
  doc.line(L, y0+11, xLogo, y0+11); doc.line(L, y0+20, xLogo, y0+20); doc.line(L, y0+28, R, y0+28);
  doc.line(xQ, y0, xQ, y0+11); doc.line(xLogo, y0, xLogo, y0+28); doc.line(xQ, y0+28, xQ, y0+36); doc.line(xLogo, y0+28, xLogo, y0+36);
  doc.setFillColor(253, 240, 210); doc.rect(xQ+qw, y0, xLogo-xQ-qw, 11, "F"); doc.line(xQ+qw, y0, xQ+qw, y0+11);
  doc.setFont("helvetica","bold"); doc.setFontSize(16); doc.text(String(a.ref||""), L+2, y0+8);
  doc.setFontSize(8); doc.text("Qtd móveis", xQ+2, y0+6.8);
  doc.setFontSize(14); doc.text(String(o.qtdMoveis != null ? o.qtdMoveis : (num(a.qtdMoveis)||1)), (xQ+qw+xLogo)/2, y0+8, {align:"center"});
  doc.addImage(cutListLogo, "PNG", (xLogo + R - cutListLogoWidth) / 2,
    y0 + (28 - cutListLogoHeight) / 2, cutListLogoWidth, cutListLogoHeight);
  doc.setFontSize(8.5); doc.text(o.titulo || "BIBLIOTECA LACOSTE - LISTA DE CORTE FAMO", L+2, y0+16.8);
  doc.text(String(a.nome||""), L+2, y0+25.5);
  doc.setFont("helvetica","normal"); doc.text("Data", xQ-2, y0+33.5, {align:"right"});
  doc.text(String(o.data || a.dataLista || ""), (xQ+xLogo)/2, y0+33.5, {align:"center"});
  doc.text("Revisão " + (a.revisao||""), (xLogo+R)/2, y0+33.5, {align:"center"});
  doc.setTextColor(212,0,0); doc.setFont("helvetica","bold"); doc.setFontSize(15); doc.text("CORTE", 148.5, y0+46, {align:"center"});
  doc.setTextColor(0);
  // tabela
  const Y = [255,255,0];
  const head1 = [], head2 = [];
  COLS.forEach((c,i) => {
    if (!c.g){ head1.push({content:c.t, rowSpan:2}); return; }
    if (i === 0 || COLS[i-1].g !== c.g) head1.push({content: c.g === "orl" ? (a.orlaLabel||"Orlas") : GRUPOS[c.g], colSpan: COLS.filter(x => x.g === c.g).length, styles: c.g === "cor" ? {fillColor:Y} : {}});
    head2.push({content:c.t, styles: c.g === "cor" ? {fillColor:Y} : {}});
  });
  const groups = [];
  (o.rows || a.codigos || []).forEach(r => { const g = grupoOf(r); if (!groups.length || groups[groups.length-1].g !== g) groups.push({g, items:[]}); groups[groups.length-1].items.push(r); });
  const widths = [8, 11,11,11, 11,11,11, 26,26,13,50,40,9, 8,8,8,8, 11];
  let y = y0 + 52;
  const footer = () => { doc.setFontSize(7); doc.setFont("helvetica","normal"); doc.setTextColor(0); doc.text(`${a.ref||""} · página ${doc.internal.getNumberOfPages()}`, R, 205, {align:"right"}); };
  for (const {g, items} of groups){
    if (y > 180){ doc.addPage(); y = 14; }
    doc.setTextColor(212,0,0); doc.setFont("helvetica","bold"); doc.setFontSize(11); doc.text(g || "Sem material", L, y); doc.setTextColor(0);
    doc.autoTable({
      head:[head1, head2], body: items.map(r => COLS.map(c => ({content: String(r[c.k] ?? ""), styles: c.g === "cor" ? {fillColor:Y} : {}}))),
      startY: y + 2, margin:{left:L, right:L}, theme:"grid",
      styles:{font:"helvetica", fontSize:7.5, halign:"center", valign:"middle", textColor:0, lineColor:0, lineWidth:0.2, cellPadding:1.2},
      headStyles:{fillColor:[255,255,255], textColor:0, fontStyle:"bold", lineWidth:0.2, lineColor:0},
      columnStyles: Object.fromEntries(widths.map((w,i) => [i, {cellWidth:w}])),
      didDrawPage: footer,
    });
    y = doc.lastAutoTable.finalY + 9;
  }
  return doc;
}
// PDF único: por cada artigo, a lista de corte com as quantidades multiplicadas seguida do desenho "10.<ref>"
async function listaCortePdf(d, linhasDe, onProg){
  await loadPdfTable(); await loadScript(PDFLIB_SRC);
  const {PDFDocument} = window.PDFLib;
  const out = await PDFDocument.create();
  const hoje = new Date().toLocaleDateString("pt-PT");
  const semDesenho = [];
  // capa com o resumo
  { const {jsPDF} = window.jspdf; const c = new jsPDF({orientation:"landscape", unit:"mm", format:"a4"});
    c.addImage(cutListLogo, "PNG", 297 - 14 - cutListLogoWidth, 14, cutListLogoWidth, cutListLogoHeight);
    c.setFont("helvetica","bold"); c.setFontSize(20); c.text("LISTA DE CORTE FAMO", 14, 20);
    c.setFontSize(14); c.text(d.titulo + (d.sub ? "  ·  " + d.sub : ""), 14, 30);
    c.setFont("helvetica","normal"); c.setFontSize(10); c.text(`Média 6 · Lacoste — ${hoje}`, 14, 37);
    c.autoTable({startY: 44, head: [["#", "Referência", "Artigo", "Qtd móveis", "Linhas", "Peças", "Desenho"]],
      body: d.itens.map(({a, q}, i) => { const r = linhasDe({itens:[{a, q}]}); const ds = (a.desenhosGerais||[]).some(x => x.tipo === "pdf"); return [i+1, a.ref, a.nome || "", q, r.length, r.reduce((s,x) => s + num(x.qtd), 0), ds ? "sim" : "—"]; }),
      theme: "grid", styles: {fontSize: 9, textColor: 0, lineColor: 0, lineWidth: 0.2}, headStyles: {fillColor: [14,43,34], textColor: 255}, margin: {left: 14, right: 14}});
    const cp = await out.copyPages(await PDFDocument.load(c.output("arraybuffer")), [0]); cp.forEach(pg => out.addPage(pg)); }
  let i = 0;
  for (const {a, q} of d.itens){
    i++; if (onProg) onProg(i, d.itens.length, a.ref);
    const rows = linhasDe({itens:[{a, q}]});
    const doc = corteDocPdf(a, {rows, qtdMoveis: q, titulo: "LISTA DE CORTE FAMO — " + d.titulo, data: hoje});
    const src = await PDFDocument.load(doc.output("arraybuffer"));
    (await out.copyPages(src, src.getPageIndices())).forEach(pg => out.addPage(pg));
    const ds = a.desenhosGerais || [];
    const dw = ds.find(x => x.tipo === "pdf" && /^10\./.test(x.nome || x.ficheiro || "")) || ds.find(x => x.tipo === "pdf");
    if (!dw){ semDesenho.push(a.ref); continue; }
    // desenho: as páginas do PDF tal como estão; se o PDF não se deixar copiar, entra como imagem (pdf.js)
    let ok = false;
    try{
      const bytes = await (await fetch(blobUrl(dw.id))).arrayBuffer();
      const dsrc = await PDFDocument.load(bytes, {ignoreEncryption: true, updateMetadata: false});
      const pgs = await out.copyPages(dsrc, dsrc.getPageIndices());
      if (pgs.length){ pgs.forEach(pg => out.addPage(pg)); ok = true; }
    }catch(e){ console.warn("pdf-lib", a.ref, e); }
    if (!ok){
      try{
        const {jsPDF} = window.jspdf; const pdf = await openPdf(dw.id); let im = null;
        for (let n = 1; n <= pdf.numPages; n++){
          const pg = await pdf.getPage(n); const v = pg.getViewport({scale: 1}); const land = v.width >= v.height;
          const c = await renderPdfPage(pdf, n, 2400);
          if (!im) im = new jsPDF({orientation: land ? "landscape" : "portrait", unit: "mm", format: "a4"}); else im.addPage("a4", land ? "landscape" : "portrait");
          const W = land ? 297 : 210, H = land ? 210 : 297, r = Math.min(W / c.width, H / c.height), w = c.width * r, h = c.height * r;
          im.addImage(c.toDataURL("image/jpeg", 0.88), "JPEG", (W - w)/2, (H - h)/2, w, h);
        }
        if (im){ const s2 = await PDFDocument.load(im.output("arraybuffer")); (await out.copyPages(s2, s2.getPageIndices())).forEach(pg => out.addPage(pg)); ok = true; }
      }catch(e){ console.warn("pdf.js", a.ref, e); }
    }
    if (!ok) semDesenho.push(a.ref + " (não consegui ler o desenho)");
  }
  return {bytes: await out.save(), semDesenho};
}
// Lista de corte por loja, no formato da folha de corte da fábrica (colunas A–L), ordenada por matéria-prima
const CORTE_CAB = ["REFERENCIA","MATERIAL","acabamento","esp","larg","comp","LOJA","OBSERVAÇÕES","DESCRIÇÃO","Prox. Operação","Quantidade","ARTIGO"];
// Código curto da matéria-prima (ex.: W980SM_19, MDF_19, BET_12, F186ST9_19), a partir do tipo de placa e da espessura de corte
const MAT_EXC = {"MDF_5":"MDF_05"};
function matCode(r){
  const pl = String(r.placa || r.grupo || ""), up = pl.toUpperCase();
  // espessura da placa base (ex.: "MDF 40 mm + freixo" → 40), senão a espessura de corte
  const e = num((pl.match(/(\d+(?:[.,]\d+)?)\s*mm/i)||[])[1]) || num((pl.match(/_(\d+)\s*$/)||[])[1]) || num(r.ec);
  const esp = e ? String(e).replace(".", ",") : "";
  let base = "";
  if (/F186/.test(up)) base = "F186ST9";
  else if (/W980|MELAMINA BRANCA|MEL_W980/.test(up)) base = "W980SM";
  else if (/CONTRAPLACADO.*B[EÉ]TULA|^BET/.test(up)) base = "BET";
  else if (/OKOUM/.test(up)) base = "OKO";
  else if (/MDF/.test(up)) base = "MDF";
  if (!base || !esp) return pl;
  const c = base + "_" + esp;
  return MAT_EXC[c] || c;
}
function corteLojaAoa(lojas){
  // ordem: loja → artigos pela ordem do projeto → peças pela ordem da lista de corte do artigo
  const itens = [];
  for (const l of lojas) for (const it of (l.itens||[])){ const a = articleForItem(it); if (a && prodInc(l, it)) itens.push({a, q: num(it.qtd), loja: l.nome || ""}); }
  return corteItensAoa(itens);
}
function corteItensAoa(itens){
  const nOrNum = v => { const n = num(v); return String(v ?? "").trim() !== "" && isFinite(n) && n !== 0 ? n : (v ?? ""); };
  const rows = [];
  for (const {a, q, loja} of itens){
    for (const r of (a.codigos||[])){
      if (/^ferragem$/i.test(String(r.grupo||r.placa||"").trim())) continue;   // ferragens não entram na lista de corte
      const total = num(r.qtd) / (num(a.qtdMoveis) || 1) * q;
      // Prox. Operação: quando a dimensão de corte difere da final, leva as medidas finais (comp x larg x esp)
      const dif = ["c","l","e"].some(k => { const c = String(r[k+"c"] ?? "").trim(), f = String(r[k+"f"] ?? "").trim(); return f !== "" && c !== f && num(c) !== num(f); });
      const prox = dif ? [r.cf, r.lf, r.ef].map(v => String(v ?? "").trim() || "-").join(" x ") : "";
      // Peças estreitas em melamina orlada (largura < 100 mm): corta-se 2 peças numa tira (2 × largura + 26 mm) e desfia-se depois
      let larg = nOrNum(r.lc), qtdC = Math.round(total * 100) / 100, obsC = "";
      const mel = /melamina|W980|MEL_/i.test(String(r.placa || "") + " " + String(r.grupo || ""));
      const orlado = ["c1","c2","l1","l2"].some(k => /x/i.test(r[k] || ""));
      const w = num(r.lf) || num(r.lc);   // largura final (é a medida a que se desfia)
      if (mel && orlado && w > 0 && w < 100){
        larg = w * 2 + 26; obsC = "desfiar a " + fmt(w); qtdC = Math.ceil(total / 2);
      }
      const row = [r.peca || "", matCode(r), "", nOrNum(r.ec), larg, nOrNum(r.cc), loja || "", obsC, r.placa || "", prox, qtdC, a.ref || ""];
      if (mel && dif) row.amarelo = true;   // melamina com corte ≠ final: assinalar para verificar a medida
      rows.push(row);
    }
  }
  const aoa = [CORTE_CAB, ...rows];
  aoa.amarelo = rows.map((r, i) => r.amarelo ? i + 1 : -1).filter(i => i > 0);
  return aoa;
}
// Excel da lista de corte com as linhas a verificar a amarelo.
const CORTE_XLSX_SRC = vendorUrl("write-excel-file.js", "https://cdn.jsdelivr.net/npm/write-excel-file@4.1.12/bundle/write-excel-file.min.js");
async function saveCorteXlsx(filename, aoa, widths){
  if (!downloads){ toast("Descarga indisponível nesta vista."); return; }
  try{ await loadScript(CORTE_XLSX_SRC); }catch(e){ toast("Não consegui carregar o gerador de Excel com cores; vai sem destaque."); return saveXlsx(filename, [["Lista de corte", aoa, widths]]); }
  const highlighted = new Set(aoa.amarelo);
  const rows = aoa.map((row, i) => Array.from({length: Math.max(aoa[0].length, row.length)}, (_, c) => {
    const cell = {value: row[c] ?? ""};
    if (i === 0) cell.fontWeight = "bold";
    if (highlighted.has(i)) cell.backgroundColor = "#FFFF00";
    return cell;
  }));
  try{
    const data = await writeXlsxFile(rows, {sheet: "Lista de corte", columns: widths.map(width => ({width}))}).toBlob();
    await downloads.save({filename, data});
  }
  catch(e){ if (e && e.code !== "declined") toast("Não foi possível descarregar (" + (e.code||e.message) + ")."); }
}
function prodSheets(){
  const {lojas, linhas, cons, artigosList} = prodData();
  const hoje = new Date().toLocaleDateString("pt-PT");
  const cab = [["FAMO — Lista de produção"],["Projetos", lojas.map(l=>l.nome).join(", ")],["Entrega", lojas.map(l=>fmtDate(l.dataEntrega)).join(", ")],["Gerado em", hoje],[]];
  const s1 = corteAoa(cons.map(r => ({...r, qtd: r.total})), cab, ["Origem"], r => [[...r.origens.values()].map(origin => origin.label+": "+origin.quantity).join("; ")]);
  const s2 = [...cab, ["Projeto","Referência","Artigo","Qtd art.", ...COLS.map(c => (c.g ? {fin:"Final ",cor:"Corte ",orl:"Orla "}[c.g] : "") + c.t), "Total"], ...linhas.map(r=>[r.loja,r.ref,r.artigo,r.artQtd, ...COLS.map(c => c.n ? (num(r[c.k])||r[c.k]) : r[c.k]), r.total])];
  const s3 = [...cab, ["Projeto","Referência","Artigo","Qtd","Entrega","Obs."], ...artigosList.map(a=>[a.loja,a.ref,a.nome,a.qtd,fmtDate(a.entrega),a.obs])];
  const s4 = [...cab, ["Projeto","Referência","Artigo","Qtd","Fase atual","Avanço %", ...SETORES.map(x=>x.t)]];
  for (const l of lojas) for (const it of (l.itens||[])){ const a = articleForItem(it); const st = itemStatus(l.id, it); if (!a || !st) continue;
    s4.push([l.nome, a.ref, a.nome, num(it.qtd), st.fase==="sem"?"Sem gama operatória":st.fase==="concluido"?"Concluído":setorT(st.fase), Math.round(st.pct*100), ...SETORES.map(x=>{ const c = st.per[x.k]; return c.st==="na" ? "" : c.st==="done" ? "OK" : `${c.done}/${c.need}`; })]); }
  return {lojas, sheets:[["Estado de fabrico", s4, [22,14,30,6,16,9,...SETORES.map(()=>10)]],["Lista de corte", s1, [5,7,7,5,7,7,5,16,16,8,34,30,5,5,5,5,5,6,40]],["Corte por artigo", s2, [20,14,20,8,5,7,7,5,7,7,5,16,16,8,34,30,5,5,5,5,5,6,8]],["Artigos", s3, [22,14,34,6,12,24]]]};
}
async function copyText(t){
  try{ await navigator.clipboard.writeText(t); toast("Copiado."); }
  catch(e){
    const m = openModal(`<header><h2>Copiar</h2><button class="btn ghost" data-close>✕</button></header><div class="body"><p class="muted" style="margin:0">Selecione tudo (Ctrl+A) e copie (Ctrl+C).</p><textarea class="in mono" id="cp-txt" rows="14"></textarea></div>`, "wide");
    const ta = $("#cp-txt", m); ta.value = t; ta.select();
  }
}

/* ---------- drawings ---------- */
const assetInUse = id => Object.values(S.artigos).some(x => [...(x.desenhosGerais||[]), ...(x.componentes||[])].some(d => d.id === id));
async function uploadDrawings(field, files){
  const a = S.artigos[S.id]; if (!a || !assets || S.ro) return;
  const ok = [...files].filter(f => /^image\//.test(f.type) || f.type === "application/pdf" || /\.pdf$/i.test(f.name));
  if (!ok.length) return toast("Só imagens (PNG, JPG…) ou PDF.");
  toast(`A carregar ${ok.length} ficheiro(s)…`);
  const add = [];
  for (const f of ok){
    const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    let type = isPdf ? "application/pdf" : f.type;
    if (/^image\/(jpg)$/.test(type)) type = "image/jpeg";
    try{
      const r = await assets.upload(f, {type});
      add.push({id:r.id, nome:f.name.replace(/\.[^.]+$/,""), tipo: isPdf ? "pdf" : "img", tamanho:r.sizeBytes});
    }catch(e){
      toast(`${f.name}: ` + ({too_large:"ficheiro acima de 20 MB", unsupported_type:"formato não suportado", quota_or_state:"armazenamento cheio"}[e.code] || e.message || e.code));
    }
  }
  if (!add.length) return;
  const art = clean(S.artigos[a.id]); art.id = a.id; art[field] = [...(art[field]||[]), ...add];
  saveArtigo(art); render(true); toast(`${add.length} desenho(s) carregados.`);
}
function viewDrawing(field, i, artId, selectedArticle) {
  const article = selectedArticle || S.artigos[artId || S.id];
  const list = article?.[field] || [];
  if (!list[i]) return;
  showViewer({
    reference: article.ref || "",
    selection: {
      index: i,
      documents: list.map(drawing => ({
        id: drawing.id, name: drawing.nome, kind: field === "componentes" ? "component" : "general",
        media_type: drawing.tipo === "pdf" ? "application/pdf" : "image/png", component_id: null,
      })),
    },
    print: (index, button) => desenhoEscolha(article, button, list[index]),
  });
}

/* ---------- events ---------- */
listen(document, "click", async e => {
  if (!e.target.closest(".bib-tools")) document.querySelectorAll(".bib-tools[open]").forEach(el => { el.open = false; });
  if (e.target.closest("[data-vclose]") || e.target.hasAttribute("data-vback")){ putMarkup($("#viewer-root"), ""); return; }
  if (e.target.closest("#viewer-root")) return;
  const t = e.target.closest("[data-act],[data-go],[data-close],[data-close-back]");
  if (!t) return;
  if (t.hasAttribute("data-close-back")){ if (e.target === t) closeModal(); return; }
  if (t.hasAttribute("data-close")){ e.preventDefault(); closeModal(); return; }
  if (t.dataset.go && !e.target.closest("button,a,input,select")){ location.hash = t.dataset.go; return; }
  const act = t.dataset.act; if (!act) return;
  if (roBloq(act)) return roAviso();
  if (actions && CUT_ACTIONS.has(act) && !await authorizeCutExport()) return;
  const l = S.lojas[S.id], a = S.artigos[S.id], i = +t.dataset.i;
  switch(act){
    case "nova-loja": lojaForm(); break;
    case "editar-loja": lojaForm(clean({...l, id:l.id})); break;
    case "duplicar-loja": { const c = clean(l); c.id = newId("lojas"); c.nome = l.nome + " (cópia)"; c.estado = "Em preparação"; c.criadoEm = new Date().toISOString(); c._novo = true; lojaForm(c); break; }
    case "apagar-loja": if (await confirmBox(`Apagar o projeto <b>${esc(l.nome)}</b> e a sua lista de artigos? Os artigos da biblioteca ficam intactos.`)){ delete S.lojas[l.id]; await removeDoc("lojas/"+l.id); location.hash = "#lojas"; } break;
    case "add-artigos": pickerModal(l); break;
    case "gerir-zonas": zonasModal(l.id); break;
    case "falta-add": faltaParaLoja(l, [i]); break;
    case "falta-addall": faltaParaLoja(l, (l.emFalta||[]).map((_,k) => k)); break;
    case "falta-rm": { const c = clean(l); c.id = l.id; c.emFalta = (c.emFalta||[]).filter((_,k) => k !== i); saveLoja(c); render(true); break; }
    case "falta-copy": { const txt = (l.emFalta||[]).map(f => `${f.ref}\t${num(f.qtd)}`).join("\n"); try{ await navigator.clipboard.writeText(txt); toast("Lista copiada."); }catch(e){ toast("Não foi possível copiar."); } break; }
    case "rm-item": { const c = clean(l); c.id = l.id; c.itens.splice(i,1); saveLoja(c); render(true); break; }
    case "fab-loja": S.fabLoja = t.dataset.id; S.fabMode = "loja"; location.hash = "#fabrico"; break;
    case "fmode": S.fabMode = t.dataset.m; render(true); break;
    case "fsetor": S.fabSetor = t.dataset.s; render(true); break;
    case "item-fab": itemFabModal(t.dataset.l, t.dataset.u); break;
    case "envios": enviosDialog(t.dataset.l, t.dataset.u); break;
    case "pick": pickClicks(t.dataset.l, t.dataset.u, t.dataset.s, e); break;
    case "pick-all": pickModal(t.dataset.l, t.dataset.u, t.dataset.s, "record_all"); break;
    case "proc-col": { const c = clean(a); c.id = a.id; const k = t.dataset.s; const rows = c.codigos||[]; const on = !(rows.length && rows.every(r => (r.processo||[]).includes(k)));
      rows.forEach(r => { const p = new Set(r.processo||[]); if (on) p.add(k); else p.delete(k); manualSteps(r, "processo", sortSet([...p])); }); saveArtigo(c); render(true); break; }
    case "prod-loja": S.prodSel = new Set([t.dataset.id]); location.hash = "#producao"; break;
    case "novo-artigo": artigoForm(); break;
    case "editar-artigo": artigoForm(clean({...a, id:a.id})); break;
    case "duplicar-artigo": { const {id, criadoEm, ...rest} = clean(a); artigoForm({...rest, ref:(a.ref||"")+"-B", nome:a.nome}, a); break; }
    case "apagar-artigo": {
      const n = Object.values(S.lojas).filter(x => (x.itens||[]).some(it => it.artigoId === a.id)).length;
      if (await confirmBox(`Apagar o artigo <b>${esc(a.ref)} · ${esc(a.nome)}</b>, os seus desenhos e a lista de corte?${n?`<br><br><b style="color:var(--bad)">Está em ${n} projeto(s)</b>; nesses projetos aparecerá como removido.`:""}`)){
        const ids = [...(a.desenhosGerais||[]), ...(a.componentes||[])].map(d=>d.id);
        delete S.artigos[a.id]; await removeDoc("artigos/"+a.id);
        if (assets) for (const id of ids) if (!assetInUse(id)) assets.delete(id).catch(()=>{});
        location.hash = "#biblioteca";
      } break;
    }
    case "import-artigos": document.querySelectorAll(".bib-tools[open]").forEach(el => { el.open = false; }); importArtigos(); break;
    case "regras": document.querySelectorAll(".bib-tools[open]").forEach(el => { el.open = false; }); regrasModal(); break;
    case "placas": document.querySelectorAll(".bib-tools[open]").forEach(el => { el.open = false; }); placasModal(); break;
    case "regras-art": regrasModal(a); break;
    case "art-view": S.artView = t.dataset.m === "list" ? "list" : "grid"; render(true); break;
    case "art-sel-clear": S.artSel.clear(); render(true); break;
    case "art-bulk-customer": {
      const targetCustomer = $("#bulk-art-customer")?.value || "";
      const ids = [...S.artSel].filter(id => S.artigos[id]);
      if (!ids.length) break;
      t.disabled = true;
      let ok = 0, failed = 0;
      for (const id of ids) {
        const art = clean(S.artigos[id]);
        art.id = id;
        art.customerId = targetCustomer;
        try { await saveArtigo(art, true); S.artSel.delete(id); ok++; }
        catch { failed++; }
      }
      render(true);
      const label = targetCustomer ? customerName({ customerId: targetCustomer }, "Geral") : "Geral";
      toast(failed
        ? `Atribuído a ${ok} artigo(s); ${failed} falha(s).`
        : `${ok} ${ok === 1 ? "artigo associado" : "artigos associados"} a ${label}.`);
      break;
    }
    case "import-pasta": {
      document.querySelectorAll(".bib-tools[open]").forEach(el => { el.open = false; });
      let input = $("#in-pasta");
      if (!input){ input = document.createElement("input"); input.type = "file"; input.id = "in-pasta"; input.hidden = true; input.multiple = true; input.setAttribute("webkitdirectory", ""); input.setAttribute("directory", ""); input.dataset.act = "pasta"; document.body.appendChild(input); }
      input.click(); break;
    }
    case "copiar-cad": copyText(a.pastaCAD).then(()=>{}); break;
    case "arttab": S.artTab = t.dataset.t; render(true); break;
    case "lojatab": S.lojaTab = t.dataset.t; render(true); break;
    case "lojastab": S.lojasTab = t.dataset.t; render(true); break;
    case "fabtab": S.fabTab = t.dataset.t; render(true); break;
    case "fhist": S.fabHist = t.dataset.h === "1"; S.fabLoja = null; render(true); break;
    case "upload": $("#file-"+t.dataset.f).click(); break;
    case "ver": viewDrawing(t.dataset.f, i); break;
    case "ver-geral": verGeral(t.dataset.id, t.dataset.revision); break;
    case "dup": { const c = clean(a); c.id = a.id; const L = c[t.dataset.f]; [L[i-1], L[i]] = [L[i], L[i-1]]; saveArtigo(c); render(true); break; }
    case "rm-desenho": {
      const d = a[t.dataset.f][i];
      if (await confirmBox(`Apagar o desenho <b>${esc(d.nome)}</b>?`)){
        const c = clean(S.artigos[a.id]); c.id = a.id; c[t.dataset.f].splice(i,1); saveArtigo(c); render(true);
        if (assets && !assetInUse(d.id)) assets.delete(d.id).catch(()=>{});
      } break;
    }
    case "maq": { const c = clean(S.artigos[S.id]); c.id = S.id; const r = c.codigos[+t.dataset.i]; if (!r) break;
      const cur = maqsOf(r.modulo), m = t.dataset.m, nv = cur.includes(m) ? cur.filter(x => x !== m) : [...cur, m];
      r.modulo = MAQUINAS.filter(x => nv.includes(x)).join(" / ");
      if (nv.length && !/x/i.test(r.cnc||"")) associateCnc(platform.routing(), r);
      saveArtigo(c); render(true); break; }
    case "add-codigo": { const c = clean(a); c.id = a.id; c.codigos = c.codigos||[]; const r = {}; COLS.forEach(k=>r[k.k]=""); r.qtd = "1"; const last = (c.codigos||[]).slice(-1)[0]; if (last){ r.placa = last.placa||""; r.grupo = last.grupo||""; } c.codigos.push(r); saveArtigo(c); render(true); const el = document.getElementById(`c-${c.codigos.length-1}-peca`); if (el) el.focus(); break; }
    case "rm-codigo": { const c = clean(a); c.id = a.id; c.codigos.forEach((row, index) => { if (!row.uid) row.uid = `r${index}`; }); c.codigos.splice(i,1); saveArtigo(c); render(true); break; }
    case "colar-codigos": pasteModal(a); break;
    case "import-codigos": importCodesXlsx(a); break;
    case "export-codigos": artigoXlsx(a); break;
    case "pdf-codigos": artigoPdf(a); break;
    case "pmode": S.prodMode = t.dataset.m; render(true); break;
    case "pinc": { const k = t.dataset.k; if (S.prodExcl.has(k)) S.prodExcl.delete(k); else S.prodExcl.add(k); render(true); break; }
    case "pinc-all": prodData().lojas.forEach(l => (l.itens||[]).forEach(it => S.prodExcl.delete(l.id + "~" + it.uid))); render(true); break;
    case "pinc-none": sortedLojas().filter(l => S.prodSel.has(l.id)).forEach(l => (l.itens||[]).forEach(it => S.prodExcl.add(l.id + "~" + it.uid))); render(true); break;
    case "psel": if (S.prodSel.has(t.dataset.id)) S.prodSel.delete(t.dataset.id); else S.prodSel.add(t.dataset.id); render(true); break;
    case "psel-all": S.prodSel = new Set(Object.values(S.lojas).filter(x=>x.estado!=="Expedida").map(x=>x.id)); render(true); break;
    case "psel-none": S.prodSel.clear(); render(true); break;
    case "desenho-pdf": desenhoEscolha(S.artigos[S.id], t); break;
    case "centros-maq": centrosMaqInicio(); break;
    case "criar-lista": criarListaModal(); break;
    case "export-prod": { const {lojas} = prodData(); if (!lojas.length) break; const nm = lojas.length === 1 ? safeName(lojas[0].nome) : `${lojas.length}_projetos`;
      const aoa = corteLojaAoa(lojas); if (aoa.length < 2){ toast("Os artigos destes projetos não têm lista de corte."); break; }
      saveCorteXlsx(`Lista_de_corte_${nm}.xlsx`, aoa, [18,14,12,6,8,8,24,16,40,16,11,14]); break; }
    case "copiar-prod": { const {sheets} = prodSheets(); const s = S.prodMode === "consolidado" ? sheets[1][1] : sheets[2][1]; /* lista de corte / por artigo */ copyText(s.map(r=>r.join("\t")).join("\n")); break; }
  }
});
listen(document, "keydown", e => {
  if (e.key === "Escape" && $("#viewer-root").children.length){ putMarkup($("#viewer-root"), ""); return; }
  if (e.key === "Escape" && $("#modal-root").children.length) closeModal();
  if (e.key === "Enter" && e.target.dataset && e.target.dataset.go) location.hash = e.target.dataset.go;
});
listen(document, "input", e => {
  const t = e.target, act = t.dataset && t.dataset.act;
  if (roBloq(act)) return;
  if (act === "qloja"){ S.qLoja = t.value; render(true); }
  else if (act === "qart"){ S.q = t.value; render(true); }
  else if (act === "cod" || act === "item" || act === "dnome" || act === "meta" || act === "grupo") dirty.add((act==="item"?"lojas/":"artigos/") + S.id);
});
listen(document, "change", e => {
  const t = e.target, act = t.dataset && t.dataset.act; if (!act) return;
  if (roBloq(act)){ roAviso(); render(true); return; }
  const i = +t.dataset.i, f = t.dataset.f;
  if (act === "f-project-type"){ S.fProjectType = t.value; render(true); }
  else if (act === "f-customer"){ S.fCustomer = t.value; render(true); }
  else if (act === "f-art-customer"){ S.fArtCustomer = t.value; render(true); }
  else if (act === "f-art-zone"){ S.fArtZone = t.value; render(true); }
  else if (act === "f-art-scope"){ S.fArtScope = t.value; render(true); }
  else if (act === "art-sel"){ if (t.checked) S.artSel.add(t.dataset.id); else S.artSel.delete(t.dataset.id); render(true); }
  else if (act === "art-sel-all"){
    const q = S.q.toLowerCase();
    const visible = sortedArtigos().filter(a => (!S.fCat || a.categoria === S.fCat) && matchesCustomer(a, S.fArtCustomer) && matchesArtZone(a) && (!q || [a.ref,a.nome,a.categoria,a.descricao,customerName(a,"")].join(" ").toLowerCase().includes(q) || (a.codigos||[]).some(c => [c.peca,c.programa].join(" ").toLowerCase().includes(q))));
    visible.forEach(a => { if (t.checked) S.artSel.add(a.id); else S.artSel.delete(a.id); });
    render(true);
  }
  else if (act === "f-loja-zona"){ S.fLojaZona = t.value; render(true); }
  else if (act === "floja"){ S.fabLoja = t.value; render(true); }
  else if (act === "fab-pole"){ S.fabPole = t.value; render(true); }
  else if (act === "prod-pole"){ S.prodPole = t.value; render(true); }
  else if (act === "prod-sector"){ S.prodSector = t.value; render(true); }
  else if (act === "fdone"){ S.fabDone = t.checked; render(true); }
  else if (act === "proc" || act === "gama-template"){ const c = clean(S.artigos[S.id]); c.id = S.id;
    const target = i < 0 ? c : c.codigos[i], key = i < 0 ? "processoArtigo" : "processo";
    const template = act === "gama-template" && platform.routing()?.templates.find(row => row.active && row.id === t.value);
    if (template) {
      target[key] = sortSet(template.steps);
      target.gamaId = template.id;
      delete target.gamaManual;
    } else {
      const current = new Set(target[key] || []);
      if (act === "proc") { if (t.checked) current.add(t.dataset.s); else current.delete(t.dataset.s); }
      manualSteps(target, key, sortSet([...current]));
    }
    saveArtigo(c); render(true);
  }
  else if (act === "festado"){ S.fEstado = t.value; render(true); }
  else if (act === "fcat"){ S.fCat = t.value; render(true); }
  else if (act === "estado-loja"){ const c = clean(S.lojas[S.id]); c.id = S.id; c.estado = t.value; saveLoja(c); render(true); }
  else if (act === "item"){ const c = clean(S.lojas[S.id]); c.id = S.id; c.itens[i][f] = f === "qtd" ? num(t.value) : t.value; saveLoja(c); if (f === "zonaId") render(true); }
  else if (act === "meta"){ const c = clean(S.artigos[S.id]); c.id = S.id; c[f] = t.value.trim(); saveArtigo(c); }
  else if (act === "grupo"){ const c = clean(S.artigos[S.id]); c.id = S.id; const from = t.dataset.from, to = t.value.trim(); (c.codigos||[]).forEach(r => { if (grupoOf(r) === from) r.grupo = to; }); saveArtigo(c); render(true); }
  else if (act === "cod"){ const c = clean(S.artigos[S.id]); c.id = S.id; c.codigos[i][f] = t.value.trim(); saveArtigo(c); }
  else if (act === "dnome"){ const c = clean(S.artigos[S.id]); c.id = S.id; c[f][i].nome = t.value.trim(); saveArtigo(c); }
  else if (act === "pasta"){ const fs = [...t.files]; t.value = ""; importPasta(fs).catch(e => { closeModal(); toast("Importação interrompida: " + e.message); }); }
  else if (act === "progs"){ const fs = [...t.files]; t.value = ""; scanProgramas(fs).then(() => centrosMaqModal()); }
  else if (act === "file"){ uploadDrawings(f, t.files); t.value = ""; }
});
listen(document, "dragover", e => { const z = e.target.closest && e.target.closest("[data-lojadrop]"); if (z){ e.preventDefault(); e.dataTransfer.dropEffect = "copy"; z.classList.add("over"); } });
listen(document, "dragleave", e => { const z = e.target.closest && e.target.closest("[data-lojadrop]"); if (z && !z.contains(e.relatedTarget)) z.classList.remove("over"); });
listen(document, "drop", e => { const z = e.target.closest && e.target.closest("[data-lojadrop]"); if (z){ e.preventDefault(); z.classList.remove("over"); if (S.ro) return roAviso(); lojaDrop(z.dataset.lojadrop, e.dataTransfer); } });
listen(document, "dragover", e => { const d = e.target.closest && e.target.closest("[data-drop]"); if (d){ e.preventDefault(); d.classList.add("over"); } });
listen(document, "dragleave", e => { const d = e.target.closest && e.target.closest("[data-drop]"); if (d) d.classList.remove("over"); });
listen(document, "drop", e => { const d = e.target.closest && e.target.closest("[data-drop]"); if (d){ e.preventDefault(); d.classList.remove("over"); uploadDrawings(d.dataset.drop, e.dataTransfer.files); } });
listen(window, "hashchange", () => { closeModal(); route(); window.scrollTo(0,0); });

/* ---------- boot ---------- */
function setSync(cls, txt){ const s = $("#sync"); s.className = "sync " + cls; $("span", s).textContent = txt; }
function subscribe(col, key, store){
  return db.collection(col).onSnapshot(snap => {
    const routing = platform.routing();
    if (routing) SETORES = routing.operations.map(step => ({k:step.id, t:step.name, a:step.short, active:step.active}));
    const next = {};
    for (const d of snap.docs){
      const path = col + "/" + d.id;
      next[d.id] = (dirty.has(path) || busy[path] || queue[path]) && store[d.id] ? store[d.id] : {...clean(d.data()), id:d.id};
    }
    for (const k of Object.keys(store)) delete store[k];
    Object.assign(store, next);
    S.loaded[key] = true;
    S.received[key] = true;
    if (Object.values(S.received).every(Boolean)) S.loadError = false;
    if (!snap.metadata.fromCache){ clearTimeout(loadT); setSync("ok", "Sincronizado"); }
    render();
  }, err => { clearTimeout(loadT); S.loaded[key] = true; S.loadError = true; setSync("bad", err.code === "revoked" ? "Sem acesso" : "Ligação perdida"); render(); });
}
let loadT;
later(() => {
  route();
  loadT = later(() => setSync("bad", "Sem resposta do servidor"), 10000);
  subscribe("artigos", "a", S.artigos);
  subscribe("lojas", "l", S.lojas);
  subscribe("picagens", "p", S.picks);
  subscribe("envios", "e", S.envios);
}, 0);
return {
  inspect: { S, db, assets, busy, queue, saveArtigo, saveLoja, scanProgramas, importPasta, needXLSX, num, route, render,
    cols: COLS, setores: SETORES, refFromFolder, normPeca, applyCodes, rowsToCodes, pdfListaRows,
    prodData, corteAoa, corteItensAoa, matCode, compsOf, pickId, savePick, findItem, lojaDrop, compDoDesenho,
    closeModal, MOBILE, viewDrawing, uploadDrawings, centrosMaqModal, pickModal, itemStatus,
    envioDialog, enviado, compEnviado, anularDialog, enviosDialog, needPdf, criarListaModal, pickClicks,
    vFabrico, vProducao, setorT, corteLojaAoa, corteDocPdf, loadPdfTable, rotaOf, prodSheets,
    COLS, SETORES, lsGet, lsSet, matchPeca, processoAuto, aplicarRegras, sheetRows, colHeads, newId },
  close() {
    scope.abort();
    pickGestures.clear();
    for (const timer of timers) clearTimeout(timer);
    $("#choice-root")?.remove();
    $(".toast")?.remove();
    dismissModal();
    putMarkup($("#modal-root"), "");
    putMarkup($("#viewer-root"), "");
  },
};

}

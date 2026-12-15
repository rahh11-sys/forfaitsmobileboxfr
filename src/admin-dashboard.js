const STATUSES = new Set(["new", "to_process", "contacted", "waiting", "processed", "do_not_solicit", "archived"]);
const STATUS_LABELS = {
  new: "Nouvelle", to_process: "À traiter", contacted: "Contactée", waiting: "En attente",
  processed: "Traitée", do_not_solicit: "Ne pas solliciter", archived: "Archivée",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, private" },
  });
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function permissionView(row) {
  return {
    email_reply: Boolean(row.email_reply), phone_call: Boolean(row.phone_call),
    other_contact: Boolean(row.other_contact), marketing_opt_in: Boolean(row.marketing_opt_in),
    partner_transfer: Boolean(row.partner_transfer),
  };
}
function summary(record, workflow, outbox) {
  const data = record.data || {};
  const contact = data.contact_request || data;
  return {
    id: record.id, created_at: record.created_at,
    name: [contact.first_name, contact.last_name].filter(Boolean).join(" ") || data.name || "Demande sans nom",
    email: contact.email || data.email || "",
    phone: contact.phone || data.phone || "",
    city: data.city || data.commune_name || data.region_code || "",
    request_type: data.form_type === "mvno_guide" ? "Guide MVNO" : (data.request_type || "Demande générale"),
    status: workflow?.status || "new",
    permissions: permissionView(record),
    notification: outbox?.status || "—",
  };
}
async function getRequest(db, id, decryptRecord, env) {
  const row = await db.prepare("SELECT * FROM submissions WHERE id = ?").bind(id).first();
  if (!row) return null;
  const workflow = await db.prepare("SELECT status, updated_at, updated_by FROM submission_workflow WHERE submission_id = ?").bind(id).first();
  const notification = await db.prepare("SELECT status, attempts, sent_at, last_error_code FROM admin_notification_outbox WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1").bind(id).first();
  const history = await db.prepare("SELECT action, from_status, to_status, actor, created_at FROM admin_action_events WHERE submission_id = ? ORDER BY created_at DESC LIMIT 20").bind(id).all();
  const data = await decryptRecord({ ciphertext: row.encrypted_data, iv: row.iv, key_version: row.key_version }, env);
  return { ...summary({ ...row, data }, workflow, notification), data, workflow, notification, history: history.results || [] };
}

export async function handleAdminApi(request, env, deps) {
  // Defense in depth: the private API remains unavailable unless explicitly enabled.
  if (env.ADMIN_API_ENABLED !== "true") return json({ error: "not_found" }, 404);
  if (!await deps.adminAuthorized(request, env)) return json({ error: "unauthorized" }, 401);
  if (!env.DB) return json({ error: "database_unavailable" }, 503);
  const url = new URL(request.url);
  // Mutations must originate from this exact Worker origin (browser CSRF protection).
  if (request.method === "PATCH" && request.headers.get("Origin") !== url.origin) {
    return json({ error: "origin_not_allowed" }, 403);
  }
  const parts = url.pathname.split("/").filter(Boolean);
  try {
    if (parts.length === 3 && parts[2] === "requests" && request.method === "GET") {
      const status = url.searchParams.get("status") || "";
      if (status && !STATUSES.has(status)) return json({ error: "invalid_status" }, 400);
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 100);
      const offset = Math.min(Math.max(Number(url.searchParams.get("offset")) || 0, 0), 100000);
      const rows = await env.DB.prepare(`
        SELECT s.*, w.status AS workflow_status,
          (SELECT o.status FROM admin_notification_outbox o WHERE o.submission_id = s.id ORDER BY o.created_at DESC LIMIT 1) AS notification_status
        FROM submissions s LEFT JOIN submission_workflow w ON w.submission_id = s.id
        ${status ? "WHERE w.status = ?" : ""}
        ORDER BY s.created_at DESC LIMIT ? OFFSET ?
      `).bind(...(status ? [status, limit, offset] : [limit, offset])).all();
      const items = [];
      for (const row of rows.results || []) {
        const data = await deps.decryptRecord({ ciphertext: row.encrypted_data, iv: row.iv, key_version: row.key_version }, env);
        items.push(summary({ ...row, data }, { status: row.workflow_status }, { status: row.notification_status }));
      }
      const countRow = await env.DB.prepare(`SELECT COUNT(*) AS total FROM submissions s LEFT JOIN submission_workflow w ON w.submission_id = s.id ${status ? "WHERE w.status = ?" : ""}`)
        .bind(...(status ? [status] : [])).first();
      return json({ items, total: Number(countRow?.total || 0), limit, offset });
    }
    if (parts.length === 4 && parts[2] === "requests" && request.method === "GET") {
      const item = await getRequest(env.DB, parts[3], deps.decryptRecord, env);
      return item ? json({ item }) : json({ error: "not_found" }, 404);
    }
    if (parts.length === 5 && parts[2] === "requests" && parts[4] === "status" && request.method === "PATCH") {
      let body;
      try {
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 4096) return json({ error: "payload_too_large" }, 413);
        body = JSON.parse(raw);
      } catch { return json({ error: "invalid_json" }, 400); }
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => key !== "status") ||
          typeof body.status !== "string" || !STATUSES.has(body.status)) return json({ error: "invalid_status" }, 400);
      const id = parts[3];
      const exists = await env.DB.prepare("SELECT id FROM submissions WHERE id = ?").bind(id).first();
      if (!exists) return json({ error: "not_found" }, 404);
      const now = Math.floor(Date.now() / 1000);
      const eventId = crypto.randomUUID();
      // Capture the previous state and append its event in the same D1 batch as the update.
      // This avoids duplicate history entries and stale "from" values during concurrent edits.
      const results = await env.DB.batch([
        env.DB.prepare(`INSERT INTO admin_action_events
          (id, submission_id, action, from_status, to_status, actor, created_at)
          SELECT ?, s.id, 'status_changed', COALESCE(w.status, 'new'), ?, 'cloudflare-access-admin', ?
          FROM submissions s LEFT JOIN submission_workflow w ON w.submission_id = s.id
          WHERE s.id = ? AND COALESCE(w.status, 'new') <> ?`)
          .bind(eventId, body.status, now, id, body.status),
        env.DB.prepare(`INSERT INTO submission_workflow (submission_id, status, updated_at, updated_by)
          VALUES (?, ?, ?, ?) ON CONFLICT(submission_id) DO UPDATE SET
          status = excluded.status, updated_at = excluded.updated_at, updated_by = excluded.updated_by
          WHERE submission_workflow.status <> excluded.status`)
          .bind(id, body.status, now, "cloudflare-access-admin"),
        env.DB.prepare(`INSERT INTO audit_events (event_type, record_count, created_at)
          SELECT ?, 1, ? WHERE EXISTS (SELECT 1 FROM admin_action_events WHERE id = ?)`)
          .bind("request_status_" + body.status, now, eventId),
      ]);
      const changed = Number(results?.[0]?.meta?.changes || 0) > 0;
      return json({ ok: true, changed, status: body.status, label: STATUS_LABELS[body.status] });
    }
    return json({ error: "not_found" }, 404);
  } catch {
    return json({ error: "admin_operation_failed" }, 503);
  }
}

export function adminDashboardPage() {
  const page = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Demandes — Forfait Mobile Box</title>
<style>
:root{color-scheme:light;--ink:#17243b;--muted:#65748b;--line:#e4eaf2;--paper:#f5f8fc;--blue:#155eef;--blue2:#eaf1ff;--green:#087443;--amber:#9a5b00;--red:#b42318}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
button,input,select{font:inherit}button,a,select{cursor:pointer}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #84adff;outline-offset:2px}
.shell{max-width:1440px;margin:auto;padding:28px clamp(16px,3vw,42px) 48px}.top{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:26px}
.brand{display:flex;align-items:center;gap:12px}.mark{width:42px;height:42px;border-radius:13px;background:var(--blue);color:#fff;display:grid;place-items:center;font-weight:800;font-size:18px}.eyebrow{font-size:12px;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);font-weight:700}.title{font-size:clamp(24px,3vw,34px);line-height:1.15;margin:2px 0;font-weight:780;letter-spacing:-.04em}
.top-actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}.btn{border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:10px;padding:10px 14px;text-decoration:none;font-weight:650;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px}.btn.primary{background:var(--blue);border-color:var(--blue);color:#fff}.btn:disabled{opacity:.55;cursor:not-allowed}
.notice{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px 16px;color:var(--muted);font-size:13px;margin-bottom:18px;display:flex;gap:10px;align-items:center}.dot{width:8px;height:8px;background:#12a76a;border-radius:50%;flex:none}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:18px}.stat{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px}.stat span{display:block;color:var(--muted);font-size:13px}.stat strong{display:block;font-size:26px;letter-spacing:-.04em;margin-top:3px}
.panel{background:#fff;border:1px solid var(--line);border-radius:16px;overflow:hidden}.toolbar{padding:16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;border-bottom:1px solid var(--line)}.search{flex:1;min-width:210px;position:relative}.search input{width:100%;border:1px solid var(--line);border-radius:10px;padding:11px 13px;background:#fbfcfe;color:var(--ink)}select{border:1px solid var(--line);border-radius:10px;padding:10px 34px 10px 12px;background:#fff;color:var(--ink);min-height:42px}
.count{margin-left:auto;color:var(--muted);font-size:13px}.layout{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(310px,.75fr);min-height:420px}.list{border-right:1px solid var(--line);min-width:0}.list-head{display:flex;justify-content:space-between;padding:13px 17px;color:var(--muted);font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;border-bottom:1px solid var(--line)}
.rows{max-height:650px;overflow:auto}.row{width:100%;border:0;border-bottom:1px solid #edf1f6;background:#fff;text-align:left;padding:15px 17px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;color:inherit}.row:hover,.row[aria-current=true]{background:#f3f7ff}.row-main{min-width:0}.row-name{font-weight:730;overflow-wrap:anywhere}.row-meta{font-size:13px;color:var(--muted);margin-top:3px;overflow-wrap:anywhere}.row-side{display:flex;align-items:flex-end;flex-direction:column;gap:7px}.badge{display:inline-flex;border-radius:99px;padding:4px 9px;font-size:11px;font-weight:750;white-space:nowrap;background:#eef2f7;color:#46566d}.badge.new{background:#eaf1ff;color:#1849a9}.badge.contacted,.badge.processed{background:#e7f7ef;color:#087443}.badge.waiting{background:#fff4df;color:#8b5200}.badge.do_not_solicit{background:#fff0ed;color:#b42318}.badge.archived{background:#eef0f4;color:#5d6878}
.detail{padding:22px;min-width:0}.empty{height:100%;min-height:360px;display:grid;place-items:center;text-align:center;color:var(--muted);padding:25px}.empty-icon{font-size:34px;margin-bottom:8px}.detail h2{font-size:21px;margin:0 0 4px;letter-spacing:-.03em;overflow-wrap:anywhere}.sub{color:var(--muted);font-size:13px;margin-bottom:20px}.section{border-top:1px solid var(--line);padding:15px 0}.section h3{font-size:12px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin:0 0 10px}.kv{display:grid;grid-template-columns:110px minmax(0,1fr);gap:8px 12px;font-size:14px}.kv dt{color:var(--muted)}.kv dd{margin:0;overflow-wrap:anywhere}.perms{display:grid;grid-template-columns:1fr 1fr;gap:8px}.perm{border:1px solid var(--line);border-radius:9px;padding:9px;font-size:12px}.yes{color:var(--green);font-weight:750}.no{color:#8793a4}.status-form{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.status-form select{flex:1;min-width:150px}.history{list-style:none;margin:0;padding:0;display:grid;gap:9px}.history li{border-left:3px solid var(--blue);padding:5px 10px;background:#f8faff;border-radius:0 8px 8px 0}.history li strong,.history li span{display:inline-block}.history li span{float:right;color:var(--muted);font-size:12px}.history li small{display:block;color:var(--muted);margin-top:2px}.pagination{padding:12px 16px;display:flex;align-items:center;justify-content:space-between;border-top:1px solid var(--line);color:var(--muted);font-size:13px}.toast{position:sticky;bottom:12px;margin:12px auto 0;padding:10px 14px;border-radius:10px;background:#17243b;color:#fff;width:max-content;max-width:100%;display:none}.toast.show{display:block}.loading{padding:32px;text-align:center;color:var(--muted)}.error{padding:22px;color:var(--red)}
@media(max-width:850px){.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.layout{grid-template-columns:1fr}.list{border-right:0}.rows{max-height:420px}.detail{border-top:1px solid var(--line)}}
@media(max-width:480px){.shell{padding:18px 12px 32px}.stats{gap:8px}.stat{padding:12px}.stat strong{font-size:22px}.toolbar{padding:12px}.count{margin-left:0;width:100%}.row{padding:13px 12px}.detail{padding:17px}.kv{grid-template-columns:92px minmax(0,1fr)}.perms{grid-template-columns:1fr}}
</style></head><body><main class="shell" id="app">
<header class="top"><div class="brand"><div class="mark">FB</div><div><div class="eyebrow">Espace administrateur sécurisé</div><h1 class="title">Gestion des demandes</h1></div></div>
<div class="top-actions"><a class="btn" href="/api/admin/submissions.csv?format=csv">Exporter les demandes</a><a class="btn" href="/api/admin/prospects.csv?format=csv">Exporter les prospects</a><button class="btn primary" id="refresh" type="button">↻ Actualiser</button></div></header>
<div class="notice"><span class="dot"></span><span>Session protégée par Cloudflare Access. Les autorisations de contact sont consultables séparément et ne sont jamais modifiées par le statut du dossier.</span></div>
<section class="stats" aria-label="Indicateurs"><div class="stat"><span>Demandes affichées</span><strong id="stat-total">—</strong></div><div class="stat"><span>Nouvelles</span><strong id="stat-new">—</strong></div><div class="stat"><span>En attente</span><strong id="stat-wait">—</strong></div><div class="stat"><span>Traitées</span><strong id="stat-done">—</strong></div></section>
<section class="panel"><div class="toolbar"><label class="search"><input id="search" type="search" placeholder="Rechercher dans les demandes chargées…" aria-label="Rechercher"></label>
<label><span class="eyebrow">Statut</span><select id="filter"><option value="">Tous les statuts</option><option value="new">Nouvelles</option><option value="to_process">À traiter</option><option value="contacted">Contactées</option><option value="waiting">En attente</option><option value="processed">Traitées</option><option value="do_not_solicit">Ne pas solliciter</option><option value="archived">Archivées</option></select></label><span class="count" id="count">Chargement…</span></div>
<div class="layout"><section class="list" aria-label="Liste des demandes"><div class="list-head"><span>Demande / contact</span><span>Statut</span></div><div class="rows" id="rows"><div class="loading">Chargement des demandes…</div></div><div class="pagination"><span id="page-label">—</span><div><button class="btn" id="prev" type="button">←</button> <button class="btn" id="next" type="button">→</button></div></div></section>
<aside class="detail" id="detail" aria-live="polite"><div class="empty"><div><div class="empty-icon">▤</div><strong>Sélectionnez une demande</strong><p>Les informations et les actions apparaîtront ici.</p></div></div></aside></div></section><div class="toast" id="toast" role="status" aria-live="polite"></div></main>
<script>
(function(){
 const $=id=>document.getElementById(id), labels={new:"Nouvelle",to_process:"À traiter",contacted:"Contactée",waiting:"En attente",processed:"Traitée",do_not_solicit:"Ne pas solliciter",archived:"Archivée"};
 const state={items:[],total:0,offset:0,limit:50,selected:null,filter:"",search:""};
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const date=v=>v?new Date(Number(v)*1000).toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short"}):"—";
 const toast=msg=>{const t=$("toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2800)};
 async function api(path,opts){const r=await fetch(path,{...opts,headers:{"content-type":"application/json",...(opts&&opts.headers||{})},cache:"no-store"});let d={};try{d=await r.json()}catch{}if(!r.ok)throw new Error(d.error||"Erreur serveur");return d}
 function filtered(){const q=state.search.toLocaleLowerCase("fr");return state.items.filter(x=>!q||[x.name,x.email,x.phone,x.city,x.request_type,x.id].join(" ").toLocaleLowerCase("fr").includes(q))}
 function renderRows(){const items=filtered();$("rows").innerHTML=items.length?items.map(x=>'<button class="row" type="button" data-id="'+esc(x.id)+'" aria-current="'+(x.id===state.selected)+'"><span class="row-main"><span class="row-name">'+esc(x.name)+'</span><span class="row-meta">'+esc(x.request_type)+' · '+esc(x.city||"Localisation non précisée")+'<br>'+esc(x.email||x.phone||"Aucun contact fourni")+'</span></span><span class="row-side"><span class="badge '+esc(x.status)+'">'+esc(labels[x.status]||x.status)+'</span><span class="row-meta">'+date(x.created_at)+'</span></span></button>').join(""):'<div class="loading">Aucune demande ne correspond à ces critères.</div>';
 $("count").textContent=state.total+" dossier(s)";$("page-label").textContent=state.total?((state.offset+1)+"–"+Math.min(state.offset+state.limit,state.total)+" sur "+state.total):"Aucun dossier";$("prev").disabled=state.offset===0;$("next").disabled=state.offset+state.limit>=state.total;
 $("stat-total").textContent=state.total;$("stat-new").textContent=state.items.filter(x=>x.status==="new").length;$("stat-wait").textContent=state.items.filter(x=>x.status==="waiting").length;$("stat-done").textContent=state.items.filter(x=>x.status==="processed").length;
 document.querySelectorAll(".row").forEach(b=>b.addEventListener("click",()=>openDetail(b.dataset.id)));
 }
 async function load(){ $("rows").innerHTML='<div class="loading">Actualisation…</div>';try{const q=new URLSearchParams({limit:state.limit,offset:state.offset});if(state.filter)q.set("status",state.filter);const d=await api("/api/admin/requests?"+q);state.items=d.items||[];state.total=d.total||0;renderRows();if(state.selected&&!state.items.some(x=>x.id===state.selected))state.selected=null;if(state.selected)await openDetail(state.selected);else $("detail").innerHTML='<div class="empty"><div><div class="empty-icon">▤</div><strong>Sélectionnez une demande</strong><p>Les informations et les actions apparaîtront ici.</p></div></div>'}catch(e){$("rows").innerHTML='<div class="error">Impossible de charger les demandes. Vérifiez votre session et réessayez.</div>';toast(e.message)}}
 function permission(label,yes){return '<div class="perm">'+esc(label)+'<br><span class="'+(yes?'yes':'no')+'">'+(yes?'✓ Autorisé':'— Non autorisé')+'</span></div>'}
 async function openDetail(id){state.selected=id;renderRows();$("detail").innerHTML='<div class="loading">Ouverture du dossier…</div>';try{const d=await api("/api/admin/requests/"+encodeURIComponent(id));const x=d.item,p=x.permissions||{},data=x.data||{},contact=data.contact_request||data,needs=data.needs||{};const pairs=[["E-mail",contact.email||data.email],["Téléphone",contact.phone||data.phone],["Ville",data.city||data.commune_name||data.region_code],["Code postal",data.postal_code],["Type",x.request_type],["Message",contact.message||data.message]];
 const fields=pairs.filter(a=>a[1]).map(a=>'<dt>'+esc(a[0])+'</dt><dd>'+esc(a[1])+'</dd>').join("");
 const needsHtml=Object.keys(needs).length?'<div class="section"><h3>Préférences / besoins</h3><dl class="kv">'+Object.entries(needs).map(([k,v])=>'<dt>'+esc(k.replaceAll("_"," "))+'</dt><dd>'+esc(Array.isArray(v)?v.join(", "):v===null?"Non précisé":v)+'</dd>').join("")+'</dl></div>':"";
 $("detail").innerHTML='<h2>'+esc(x.name)+'</h2><div class="sub">Réf. '+esc(x.id)+' · Reçue le '+date(x.created_at)+'</div><div class="section"><h3>Coordonnées et demande</h3><dl class="kv">'+(fields||'<dt>Information</dt><dd>Aucune coordonnée fournie</dd>')+'</dl></div>'+needsHtml+
 '<div class="section"><h3>Autorisations enregistrées</h3><div class="perms">'+permission("Réponse à la demande",p.email_reply)+permission("Rappel téléphonique",p.phone_call)+permission("Autre contact",p.other_contact)+permission("Marketing e-mail",p.marketing_opt_in)+permission("Transmission partenaire",p.partner_transfer)+'</div><p class="row-meta">Ces choix sont des autorisations distinctes. Leur affichage ne les modifie pas.</p></div>'+
 '<div class="section"><h3>Suivi du dossier</h3><div class="status-form"><select id="new-status" aria-label="Nouveau statut">'+Object.entries(labels).map(([k,v])=>'<option value="'+k+'" '+(x.status===k?'selected':'')+'>'+v+'</option>').join("")+'</select><button class="btn primary" id="save-status" type="button">Enregistrer</button></div><p class="row-meta">Notification : '+esc(x.notification||"—")+(x.notification?" · tentatives gérées en arrière-plan":"")+'</p></div>'+
 '<div class="section"><h3>Historique des changements</h3>'+(Array.isArray(x.history)&&x.history.length?'<ol class="history">'+x.history.map(h=>'<li><strong>'+esc(labels[h.to_status]||h.to_status)+'</strong><span>'+date(h.created_at)+'</span><small>'+esc(labels[h.from_status]||h.from_status)+' → '+esc(labels[h.to_status]||h.to_status)+'</small></li>').join("")+'</ol>':'<p class="row-meta">Aucun changement de statut enregistré.</p>')+'</div>';
 $("save-status").addEventListener("click",async()=>{const b=$("save-status");b.disabled=true;try{await api("/api/admin/requests/"+encodeURIComponent(id)+"/status",{method:"PATCH",body:JSON.stringify({status:$("new-status").value})});toast("Statut mis à jour");await load()}catch(e){toast("Modification impossible : "+e.message)}finally{b.disabled=false}});
 }catch(e){$("detail").innerHTML='<div class="error">Impossible d’ouvrir ce dossier. '+esc(e.message)+'</div>'}}
 $("refresh").addEventListener("click",load);$("filter").addEventListener("change",()=>{state.filter=$("filter").value;state.offset=0;state.selected=null;load()});$("search").addEventListener("input",()=>{state.search=$("search").value;renderRows()});$("prev").addEventListener("click",()=>{state.offset=Math.max(0,state.offset-state.limit);state.selected=null;load()});$("next").addEventListener("click",()=>{if(state.offset+state.limit<state.total){state.offset+=state.limit;state.selected=null;load()}});
 load();
})();
</script></body></html>`;
  return new Response(page, { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store, private",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  } });
}

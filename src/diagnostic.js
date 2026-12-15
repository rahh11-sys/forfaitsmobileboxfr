const page = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Testeur télécom progressif — Forfait Mobile Box</title>
<style>
:root{font-family:system-ui,sans-serif;color:#172b4d;background:#f4f8fc}*{box-sizing:border-box}body{margin:0;padding:24px}.wrap{max-width:760px;margin:3rem auto;background:white;border-radius:18px;padding:clamp(20px,5vw,42px);box-shadow:0 8px 30px #17345a18}h1{font-size:clamp(1.7rem,4vw,2.4rem)}p{line-height:1.6}.muted{color:#52657d}.progress{height:8px;background:#e5edf6;border-radius:9px;overflow:hidden}.bar{height:100%;width:20%;background:#1769aa;transition:width .2s}.step{display:none}.step.active{display:block}.choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin:18px 0}.choice{border:1px solid #cbd8e6;border-radius:12px;padding:14px;display:flex;gap:10px;align-items:center;cursor:pointer}.choice:has(input:checked){border-color:#1769aa;background:#eef6ff}label.field{display:block;margin:16px 0;font-weight:600}input[type=text],input[type=number],select{display:block;width:100%;padding:12px;border:1px solid #b8c8d9;border-radius:8px;margin-top:7px;font:inherit}.consent{display:flex;gap:10px;align-items:flex-start;padding:14px;background:#fff8e8;border:1px solid #efd69e;border-radius:9px;font-weight:400;line-height:1.5}.actions{display:flex;gap:12px;justify-content:space-between;margin-top:26px}button{border:0;border-radius:9px;padding:12px 20px;background:#1769aa;color:white;font:inherit;font-weight:700;cursor:pointer}button.secondary{background:#e8eef5;color:#17324f}button:disabled{opacity:.55;cursor:wait}.notice{padding:14px;border-left:4px solid #d18a16;background:#fff8e8;border-radius:8px}.result{padding:18px;background:#f0f6fc;border-radius:12px;margin-top:18px}.small{font-size:.9rem}.hidden{display:none!important}
</style></head><body><main class="wrap">
<p class="muted">Forfait Mobile Box · Assistant de choix</p><h1>Quel accès Internet et quel forfait vous conviennent ?</h1>
<p>Répondez étape par étape. Les réponses restent dans votre navigateur pendant le test. Aucune demande commerciale n'est créée automatiquement.</p>
<div class="progress" role="progressbar" aria-label="Progression du test" aria-valuemin="1" aria-valuemax="5" aria-valuenow="1"><div class="bar" id="bar"></div></div>
<form id="wizard" novalidate>
<section class="step active" data-step="0"><h2>1. Que souhaitez-vous comparer ?</h2><div class="choices">
<label class="choice"><input type="checkbox" name="need" value="mobile"> Forfait mobile</label><label class="choice"><input type="checkbox" name="need" value="fibre"> Box fibre</label><label class="choice"><input type="checkbox" name="need" value="4g5g"> Box 4G / 5G</label>
</div><p class="small muted">Vous pouvez choisir plusieurs réponses.</p></section>
<section class="step" data-step="1"><h2>2. Quels sont vos usages prioritaires ?</h2><div class="choices">
<label class="choice"><input type="radio" name="usage" value="basic" required> Usages essentiels</label><label class="choice"><input type="radio" name="usage" value="streaming" required> Vidéo, streaming et réseaux sociaux</label><label class="choice"><input type="radio" name="usage" value="gaming" required> Télétravail, jeux et visio</label><label class="choice"><input type="radio" name="usage" value="heavy" required> Plusieurs personnes et gros usages</label>
</div></section>
<section class="step" data-step="2"><h2>3. Quel budget mensuel visez-vous ?</h2>
<label class="field">Budget approximatif (€)<input type="number" name="budget" min="1" max="500" step="1" placeholder="Ex. 30" required></label>
<label class="field">Votre priorité<select name="priority" required><option value="">Choisir</option><option value="price">Le prix le plus bas</option><option value="quality">La qualité et la stabilité</option><option value="balance">Le meilleur équilibre</option><option value="flex">Sans engagement et flexible</option></select></label></section>
<section class="step" data-step="3"><h2>4. Où souhaitez-vous vérifier la disponibilité ?</h2>
<p class="muted">Le code postal et la commune servent à contextualiser vos résultats. L'adresse complète est facultative.</p>
<label class="field">Code postal<input type="text" name="postal_code" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" placeholder="Ex. 75001" required></label>
<label class="field">Commune<input type="text" name="city" maxlength="100" placeholder="Votre commune" required></label>
<label class="field">Adresse complète (facultative)<input type="text" name="street" maxlength="180" placeholder="Numéro et voie"></label>
<label class="consent"><input type="checkbox" name="geocode_consent" value="yes"> J'accepte que mon adresse complète soit traitée ponctuellement pour situer les données publiques disponibles autour de cette zone. Cette transmission est facultative ; sans mon accord, aucune adresse complète n'est envoyée à un service externe.</label>
<p class="small muted">La recherche d’adresse sert uniquement à situer les données disponibles. Elle ne vérifie pas à elle seule la couverture ou l’éligibilité commerciale.</p>
</section>
<section class="step" data-step="4"><h2>5. Vos premières pistes</h2><div id="result" class="result" aria-live="polite"></div>
<div class="notice"><strong>Limite importante :</strong> les données de couverture théorique et les mesures de qualité sont affichées uniquement lorsqu'elles ont été importées et sont disponibles pour votre zone. Aucun résultat de couverture ou d'éligibilité ne sera inventé. Vérifiez la disponibilité finale auprès de l'opérateur.</div>
<p class="small muted">Pour demander une comparaison humaine, remplissez ensuite séparément le formulaire de contact et choisissez vos autorisations.</p>
</section>
<p id="step-status" class="small muted" role="status" aria-live="polite"></p><div class="actions"><button type="button" class="secondary" id="back" disabled>Précédent</button><button type="button" id="next">Continuer</button><button type="button" id="reset" class="secondary hidden">Recommencer</button></div>
</form></main>
<script>
(()=>{const form=document.getElementById('wizard'),steps=[...document.querySelectorAll('.step')],bar=document.getElementById('bar'),progress=bar.parentElement,status=document.getElementById('step-status'),back=document.getElementById('back'),next=document.getElementById('next'),reset=document.getElementById('reset');let current=0,geoResult=null,networkResult=null;
function announce(message){status.textContent=message;}
function values(){return Object.fromEntries(new FormData(form).entries())}
function show(){steps.forEach((s,i)=>{s.classList.toggle('active',i===current);s.setAttribute('aria-hidden',i===current?'false':'true')});bar.style.width=((current+1)/steps.length*100)+'%';progress.setAttribute('aria-valuenow',String(current+1));back.disabled=current===0;next.classList.toggle('hidden',current===steps.length-1);reset.classList.toggle('hidden',current!==steps.length-1);announce('Étape '+(current+1)+' sur '+steps.length+'.');if(current===steps.length-1)render()}
function addLine(parent,text){const li=document.createElement('li');li.textContent=text;parent.append(li)}
function render(){const d=values(),needs=[...form.querySelectorAll('input[name="need"]:checked')].map(x=>x.value),out=document.getElementById('result');let lines=[];
if(needs.includes('mobile'))lines.push('Forfait mobile : comparez le réseau réellement disponible dans vos lieux de vie, puis l’enveloppe data adaptée à vos usages.');
if(needs.includes('fibre'))lines.push('Fibre : piste à examiner en priorité pour les usages fixes intensifs, sous réserve de confirmation de l’éligibilité commerciale.');
if(needs.includes('4g5g'))lines.push('Box 4G/5G : piste à étudier si la fibre n’est pas disponible ; vérifiez la couverture intérieure, l’enveloppe et les conditions.');
const usage={basic:'un forfait ou accès simple et économique',streaming:'une enveloppe data confortable et un débit régulier',gaming:'une connexion stable, une latence adaptée et un bon débit montant',heavy:'une capacité élevée et une connexion fixe si elle est disponible'};if(d.usage)lines.push('Selon vos usages, privilégiez '+usage[d.usage]+'.');
if(d.budget)lines.push('Budget indicatif déclaré : '+d.budget+' € par mois. Comparez le prix après promotion et les frais annexes.');
if(d.priority==='price')lines.push('Priorité prix : examinez les offres sans engagement et le coût total sur 12 à 24 mois.');
if(d.priority==='quality')lines.push('Priorité qualité : donnez davantage de poids aux mesures locales et aux garanties techniques.');
if(d.priority==='flex')lines.push('Priorité flexibilité : vérifiez les conditions de résiliation et les éventuels frais.');
out.replaceChildren();const h=document.createElement('strong');h.textContent='Suggestions personnalisées à partir de vos réponses';out.append(h);const ul=document.createElement('ul');lines.forEach(t=>addLine(ul,t));out.append(ul);
const p=document.createElement('p');p.textContent='Zone indiquée : '+d.postal_code+' '+d.city+'.';out.append(p);
if(geoResult){const g=document.createElement('section');const title=document.createElement('strong');title.textContent='Adresse reconnue';g.append(title);const list=document.createElement('ul');if(geoResult.matched){addLine(list,'Adresse prise en compte pour l’analyse de la zone.');}else addLine(list,'Adresse non reconnue. Vérifiez les informations saisies.');g.append(list);if(networkResult){const details=document.createElement('ul');if(networkResult.status==='available'){networkResult.operators.forEach(op=>addLine(details,op.operator+' · '+op.technology+(op.coverage4g?' : '+op.coverage4g:'')+(op.medianDownload!==null?' · débit médian observé '+op.medianDownload+' Mbit/s':'')+(op.medianUpload!==null?' · débit montant médian '+op.medianUpload+' Mbit/s':'')+(op.downloadSamples?' · '+op.downloadSamples+' mesures descendantes':'')+(op.uploadSamples?' · '+op.uploadSamples+' mesures montantes':'')+(op.lastCampaign?' · campagne '+op.lastCampaign:'')));if(networkResult.dataQuality){const q=networkResult.dataQuality;const freshness=q.freshness==='recent'?'mise à jour récente':q.freshness==='old'?'données anciennes à interpréter avec prudence':'date de mise à jour non communiquée';addLine(details,'Qualité des données : '+freshness+(q.ageDays!==null?' · dernière mise à jour il y a '+q.ageDays+' jour(s)':''));addLine(details,'Sources/version(s) : '+(q.sourceVersions?.join(', ')||'non renseignées')+'. Couverture théorique et mesures de qualité observées sont présentées séparément.');}}else addLine(details,networkResult.message||'Données insuffisantes pour cette zone.');g.append(details);}const note=document.createElement('p');note.className='small muted';note.textContent='Résultats indicatifs à l’échelle de la zone, non garantis à l’intérieur du logement. L’éligibilité commerciale doit être confirmée auprès du fournisseur.';g.append(note);out.append(g);}
else{const p2=document.createElement('p');p2.className='small muted';p2.textContent=form.elements.geocode_consent.checked&&d.street?'Recherche d’adresse non effectuée.':'Aucune adresse complète transmise au service externe.';out.append(p2);}
}
async function submitAddressStep(){const street=form.elements.street.value.trim(),postal=form.elements.postal_code.value.trim(),city=form.elements.city.value.trim(),consent=form.elements.geocode_consent.checked;geoResult=null;
if(!street||!consent)return true;
next.disabled=true;next.textContent='Analyse en cours…';
try{const response=await fetch('/api/diagnostic/network',{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify({street,postal_code:postal,city,consent:true})});const data=await response.json();if(!response.ok)throw new Error(data.error||'geocoder_unavailable');networkResult=data;geoResult={matched:data.addressMatched!==false};}
catch{geoResult={matched:false};networkResult={status:'insufficient_data',message:'Analyse temporairement indisponible.'};}
finally{next.disabled=false;next.textContent='Continuer';}
return true;
}
function valid(){const active=steps[current];for(const el of active.querySelectorAll('input[required],select[required]'))if(!el.checkValidity()){el.reportValidity();return false}if(current===0&&!form.querySelector('input[name="need"]:checked')){announce('Choisissez au moins un service à comparer avant de continuer.');form.querySelector('input[name="need"]').focus();return false}return true}
next.addEventListener('click',async()=>{if(!valid())return;if(current===3)await submitAddressStep();if(current<steps.length-1){current++;show()}});
back.addEventListener('click',()=>{if(current>0){current--;show()}});
reset.addEventListener('click',()=>{form.reset();geoResult=null;networkResult=null;current=0;announce('Test réinitialisé.');show()});show();
})();
</script></body></html>`;
export function diagnosticPage(){return new Response(page,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}});}

const page = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Testeur télécom progressif — Forfait Mobile Box</title>
<style>
:root{font-family:system-ui,sans-serif;color:#172b4d;background:#f4f8fc}*{box-sizing:border-box}body{margin:0;padding:24px}.wrap{max-width:760px;margin:3rem auto;background:white;border-radius:18px;padding:clamp(20px,5vw,42px);box-shadow:0 8px 30px #17345a18}h1{font-size:clamp(1.7rem,4vw,2.4rem)}p{line-height:1.6}.muted{color:#52657d}.progress{height:8px;background:#e5edf6;border-radius:9px;overflow:hidden}.bar{height:100%;width:20%;background:#1769aa;transition:width .2s}.step{display:none}.step.active{display:block}.choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin:18px 0}.choice{border:1px solid #cbd8e6;border-radius:12px;padding:14px;display:flex;gap:10px;align-items:center;cursor:pointer}.choice:has(input:checked){border-color:#1769aa;background:#eef6ff}label.field{display:block;margin:16px 0;font-weight:600}input[type=text],input[type=number],select{display:block;width:100%;padding:12px;border:1px solid #b8c8d9;border-radius:8px;margin-top:7px;font:inherit}.actions{display:flex;gap:12px;justify-content:space-between;margin-top:26px}button{border:0;border-radius:9px;padding:12px 20px;background:#1769aa;color:white;font:inherit;font-weight:700;cursor:pointer}button.secondary{background:#e8eef5;color:#17324f}.notice{padding:14px;border-left:4px solid #d18a16;background:#fff8e8;border-radius:8px}.result{padding:18px;background:#f0f6fc;border-radius:12px;margin-top:18px}.small{font-size:.9rem}.hidden{display:none!important}
</style></head>
<body><main class="wrap">
<p class="muted">Forfait Mobile Box · Assistant de choix</p><h1>Quel accès Internet et quel forfait vous conviennent ?</h1>
<p>Répondez étape par étape. Vos réponses servent à affiner les suggestions au fil du parcours. Aucune réponse ni adresse n'est envoyée ou enregistrée pendant ce diagnostic.</p>
<div class="progress" aria-label="Progression"><div class="bar" id="bar"></div></div>
<form id="wizard">
<section class="step active" data-step="0"><h2>1. Que souhaitez-vous comparer ?</h2><div class="choices">
<label class="choice"><input type="checkbox" name="need" value="mobile"> Forfait mobile</label>
<label class="choice"><input type="checkbox" name="need" value="fibre"> Box fibre</label>
<label class="choice"><input type="checkbox" name="need" value="4g5g"> Box 4G / 5G</label>
</div><p class="small muted">Vous pouvez choisir plusieurs réponses.</p></section>
<section class="step" data-step="1"><h2>2. Quels sont vos usages prioritaires ?</h2><div class="choices">
<label class="choice"><input type="radio" name="usage" value="basic" required> Usages essentiels</label>
<label class="choice"><input type="radio" name="usage" value="streaming"> Vidéo, streaming et réseaux sociaux</label>
<label class="choice"><input type="radio" name="usage" value="gaming"> Télétravail, jeux et visio</label>
<label class="choice"><input type="radio" name="usage" value="heavy"> Plusieurs personnes et gros usages</label>
</div></section>
<section class="step" data-step="2"><h2>3. Quel budget mensuel visez-vous ?</h2>
<label class="field">Budget approximatif (€)<input type="number" name="budget" min="1" max="500" step="1" placeholder="Ex. 30" required></label>
<label class="field">Votre priorité<select name="priority" required><option value="">Choisir</option><option value="price">Le prix le plus bas</option><option value="quality">La qualité et la stabilité</option><option value="balance">Le meilleur équilibre</option><option value="flex">Sans engagement et flexible</option></select></label></section>
<section class="step" data-step="3"><h2>4. Où souhaitez-vous vérifier la disponibilité ?</h2>
<p class="muted">L'adresse reste dans votre navigateur à ce stade. Elle n'est pas transmise à un service externe.</p>
<label class="field">Code postal<input type="text" name="postal_code" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" placeholder="Ex. 75001" required></label>
<label class="field">Commune<input type="text" name="city" maxlength="100" placeholder="Votre commune" required></label>
<label class="field">Adresse (facultative pour ce premier aperçu)<input type="text" name="street" maxlength="180" placeholder="Numéro et voie"></label>
</section>
<section class="step" data-step="4"><h2>5. Vos premières pistes</h2><div id="result" class="result" aria-live="polite"></div>
<div class="notice"><strong>Limite importante :</strong> le raccordement fibre à l'adresse, la couverture radio et les débits réels ne sont pas encore vérifiés par des flux de données officiels dans cette version. Aucun résultat d'éligibilité ne sera inventé. Vérifiez la disponibilité finale auprès de l'opérateur.</div>
<p class="small muted">Vos réponses et l'adresse sont effacées de la mémoire du formulaire lorsque vous quittez ou réinitialisez le test. Pour demander une comparaison, vous pourrez ensuite remplir séparément le formulaire de contact avec les consentements appropriés.</p>
</section>
<div class="actions"><button type="button" class="secondary" id="back" disabled>Précédent</button><button type="button" id="next">Continuer</button><button type="button" id="reset" class="secondary hidden">Recommencer</button></div>
</form></main>
<script>
(()=>{const form=document.getElementById('wizard'),steps=[...document.querySelectorAll('.step')],bar=document.getElementById('bar'),back=document.getElementById('back'),next=document.getElementById('next'),reset=document.getElementById('reset');let current=0;
function values(){return Object.fromEntries(new FormData(form).entries())}
function show(){steps.forEach((s,i)=>s.classList.toggle('active',i===current));bar.style.width=((current+1)/steps.length*100)+'%';back.disabled=current===0;next.classList.toggle('hidden',current===steps.length-1);reset.classList.toggle('hidden',current!==steps.length-1);if(current===steps.length-1)render()}
function render(){const d=values(),needs=[...form.querySelectorAll('input[name="need"]:checked')].map(x=>x.value),out=document.getElementById('result');let lines=[];
if(!needs.length)lines.push('Vous n’avez pas encore sélectionné de service. Recommencez pour choisir mobile, fibre ou box 4G/5G.');
if(needs.includes('mobile'))lines.push('Forfait mobile : comparez d’abord le réseau réellement disponible dans vos lieux de vie, puis l’enveloppe data adaptée à vos usages.');
if(needs.includes('fibre'))lines.push('Fibre : c’est généralement la piste à examiner en premier pour un logement raccordable et des usages fixes intensifs. L’éligibilité commerciale reste à confirmer.');
if(needs.includes('4g5g'))lines.push('Box 4G/5G : piste à étudier si la fibre n’est pas disponible ou si vous avez besoin d’une solution sans raccordement fixe. Vérifiez couverture intérieure, enveloppe et conditions.');
const usage={basic:'un forfait ou accès simple et économique',streaming:'une enveloppe data confortable et un débit régulier',gaming:'une connexion stable, une latence adaptée et un bon débit montant',heavy:'une capacité élevée et une connexion fixe si elle est disponible'};if(d.usage)lines.push('Selon vos usages, privilégiez '+usage[d.usage]+'.');
if(d.budget)lines.push('Budget indicatif déclaré : '+d.budget+' € par mois. Comparez le prix après promotion et les frais annexes.');
if(d.priority==='price')lines.push('Votre priorité prix : examinez les offres sans engagement et le coût total sur 12 à 24 mois.');
if(d.priority==='quality')lines.push('Votre priorité qualité : donnez davantage de poids aux mesures locales et aux garanties techniques.');
if(d.priority==='flex')lines.push('Votre priorité flexibilité : vérifiez les conditions de résiliation et les éventuels frais.');
out.replaceChildren();const h=document.createElement('strong');h.textContent='Suggestions personnalisées à partir de vos réponses';out.append(h);const ul=document.createElement('ul');lines.forEach(t=>{const li=document.createElement('li');li.textContent=t;ul.append(li)});out.append(ul);const p=document.createElement('p');p.textContent='Zone indiquée : '+(d.postal_code||'')+' '+(d.city||'')+'. Vérification d’adresse : non effectuée.';out.append(p);
}
function valid(){const active=steps[current];for(const el of active.querySelectorAll('input[required],select[required]'))if(!el.checkValidity()){el.reportValidity();return false}if(current===0&&!form.querySelector('input[name="need"]:checked')){alert('Choisissez au moins un service à comparer.');return false}return true}
next.addEventListener('click',()=>{if(!valid())return;if(current<steps.length-1){current++;show()}});back.addEventListener('click',()=>{if(current>0){current--;show()}});reset.addEventListener('click',()=>{form.reset();current=0;show()});show();
})();
</script></body></html>`;
export function diagnosticPage() {
  return new Response(page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; style 'unsafe-inline'; script 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
}

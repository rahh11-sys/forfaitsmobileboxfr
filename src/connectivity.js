const MAX_ADDRESS_LENGTH = 300;
function cleanAddressPart(value, max = 120) {
  return String(value ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer"
  }});
}
/**
 * One-shot address lookup. Only the address is sent to IGN after explicit consent.
 * No address/coordinates are persisted or logged by this application.
 */

export async function resolveAddressCoordinates(body) {
  if (body?.consent !== true) throw new Error("consent_required");
  const street=cleanAddressPart(body.street,180), postalCode=cleanAddressPart(body.postal_code,5), city=cleanAddressPart(body.city,100);
  if (!street || !/^\d{5}$/.test(postalCode) || !city) throw new Error("address_incomplete");
  const endpoint=new URL("https://data.geopf.fr/geocodage/search");
  endpoint.searchParams.set("q",[street,postalCode,city].join(" "));
  endpoint.searchParams.set("index","address");
  endpoint.searchParams.set("limit","1");
  const response=await fetch(endpoint.toString(),{headers:{accept:"application/json"},signal:AbortSignal.timeout(7000)});
  if(!response.ok) throw new Error("lookup_unavailable");
  const feature=(await response.json()).features?.[0];
  if(!feature) return null;
  const coordinates=feature.geometry?.coordinates||[];
  const longitude=Number(coordinates[0]), latitude=Number(coordinates[1]);
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)) return null;
  const inseeCode=cleanAddressPart(feature.properties?.citycode,5).toUpperCase();
  return {latitude,longitude,inseeCode};
}
export async function geocodeAddress(request) {
  if (request.method !== "POST") return json({error:"method_not_allowed"},405);
  const requestOrigin = new URL(request.url).origin;
  if (request.headers.get("Origin") !== requestOrigin ||
      (request.headers.get("Sec-Fetch-Site") && request.headers.get("Sec-Fetch-Site") !== "same-origin")) {
    return json({error:"origin_not_allowed"},403);
  }
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) {
    return json({error:"unsupported_content_type"},415);
  }
  let body;
  try { body = await request.json(); } catch { return json({error:"invalid_json"},400); }
  if (body?.consent !== true) return json({error:"explicit_geocoding_consent_required"},400);
  const street=cleanAddressPart(body.street,180), postalCode=cleanAddressPart(body.postal_code,5), city=cleanAddressPart(body.city,100);
  if (!street || !/^\d{5}$/.test(postalCode) || !city) return json({error:"address_incomplete"},400);
  const query=[street,postalCode,city].join(" ");
  if(query.length>MAX_ADDRESS_LENGTH)return json({error:"address_too_long"},400);
  const endpoint=new URL("https://data.geopf.fr/geocodage/search");
  endpoint.searchParams.set("q",query);endpoint.searchParams.set("index","address");endpoint.searchParams.set("limit","5");
  try {
    const response=await fetch(endpoint.toString(),{headers:{accept:"application/json"},signal:AbortSignal.timeout(7000)});
    if(!response.ok)return json({error:response.status===429?"geocoder_rate_limited":"geocoder_unavailable"},502);
    const data=await response.json();
    const matches=(data.features||[]).slice(0,5).map(feature=>{
      const props=feature.properties||{},score=Number.isFinite(Number(props.score))?Number(props.score):null;
      return {label:cleanAddressPart(props.label||props.name||"Adresse correspondante",220),score,
        scoreLabel:score===null?"non communiquée":score>=0.8?"élevée":score>=0.5?"moyenne":"faible"};
    });
    return json({matched:matches.length>0,label:matches[0]?.label||null,confidence:matches[0]?.scoreLabel||null});
  } catch { return json({error:"geocoder_unavailable"},502); }
}

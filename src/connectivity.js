const MAX_ADDRESS_LENGTH = 300;
function cleanAddressPart(value, max = 120) {
  return String(value ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);
}
const MAX_JSON_BODY_BYTES = 8_192;
export async function readJsonLimited(request) {
  const declaredLength = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) throw new Error("body_too_large");
  if (!request.body) throw new Error("empty_body");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_JSON_BODY_BYTES) {
        await reader.cancel();
        throw new Error("body_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new Error("invalid_json"); }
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
  try {
    const response=await fetch(endpoint.toString(),{headers:{accept:"application/json"},signal:AbortSignal.timeout(7000)});
    if(response.ok) {
      const feature=(await response.json()).features?.[0];
      if(feature) {
        const coordinates=feature.geometry?.coordinates||[];
        const longitude=Number(coordinates[0]), latitude=Number(coordinates[1]);
        if(Number.isFinite(latitude)&&Number.isFinite(longitude)) {
          const inseeCode=cleanAddressPart(feature.properties?.citycode,5).toUpperCase();
          if(inseeCode) return {latitude,longitude,inseeCode};
        }
      }
    }
  } catch {}

  // If IGN/BAN is momentarily unavailable, retain the fixed-eligibility test:
  // resolve the postal code and commune through the public French communes API.
  const communeEndpoint=new URL("https://geo.api.gouv.fr/communes");
  communeEndpoint.searchParams.set("codePostal",postalCode);
  communeEndpoint.searchParams.set("nom",city);
  communeEndpoint.searchParams.set("fields","code,nom,codesPostaux,centre");
  communeEndpoint.searchParams.set("format","json");
  communeEndpoint.searchParams.set("geometry","centre");
  try {
    const response=await fetch(communeEndpoint.toString(),{headers:{accept:"application/json"},signal:AbortSignal.timeout(7000)});
    if(!response.ok) throw new Error("lookup_unavailable");
    const communes=await response.json();
    const normalizedCity=city.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
    const match=(Array.isArray(communes)?communes:[]).find((commune)=>{
      const name=String(commune?.nom||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
      return name===normalizedCity || normalizedCity.includes(name) || name.includes(normalizedCity);
    }) || communes?.[0];
    const inseeCode=cleanAddressPart(match?.code,5).toUpperCase();
    if(!inseeCode || !/^[0-9A-Z]{5}$/.test(inseeCode)) throw new Error("lookup_unavailable");
    const coordinates=match?.centre?.coordinates||[];
    const longitude=Number(coordinates[0]), latitude=Number(coordinates[1]);
    return {latitude:Number.isFinite(latitude)?latitude:null,longitude:Number.isFinite(longitude)?longitude:null,inseeCode};
  } catch {
    throw new Error("lookup_unavailable");
  }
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
  try { body = await readJsonLimited(request); }
  catch (error) {
    if (error.message === "body_too_large") return json({error:"request_too_large"},413);
    return json({error:"invalid_json"},400);
  }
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

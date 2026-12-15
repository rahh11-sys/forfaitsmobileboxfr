import { resolveAddressCoordinates } from "./connectivity.js";

const OPERATOR_NAMES = { OF: "Orange", SFR0: "SFR", FREE: "Free", BOUY: "Bouygues Telecom" };
const COVERAGE_LABELS = { TBC: "Très bonne couverture théorique", BC: "Bonne couverture théorique", CL: "Couverture théorique limitée" };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store", "x-content-type-options": "nosniff"
  }});
}
function allowed(request) {
  return request.method === "POST" &&
    request.headers.get("Origin") === new URL(request.url).origin &&
    (!request.headers.get("Sec-Fetch-Site") || request.headers.get("Sec-Fetch-Site") === "same-origin") &&
    (request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json");
}
function distanceMeters(a, b) {
  const rad = Math.PI / 180, dLat = (b.latitude-a.latitude)*rad, dLon = (b.longitude-a.longitude)*rad;
  const h = Math.sin(dLat/2)**2 + Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin(dLon/2)**2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1-h));
}
// The input values are cell medians, not raw samples. A weighted median of cell
// medians is therefore used; we never label an arithmetic average as a median.
function weightedMedian(rows, field, countField) {
  const values = rows.map(row => ({ value: row[field] === null || row[field] === undefined ? null : Number(row[field]), weight: Number(row[countField]) }))
    .filter(item => item.value !== null && item.value !== undefined && Number.isFinite(item.value) && item.weight > 0)
    .sort((a,b) => a.value-b.value);
  const total = values.reduce((sum,item) => sum+item.weight, 0);
  if (!total) return null;
  let cumulative = 0;
  for (const item of values) {
    cumulative += item.weight;
    if (cumulative >= total/2) return Number(item.value.toFixed(1));
  }
  return null;
}
export async function analyzeNetwork(request, env) {
  if (!allowed(request)) return json({error:"request_not_allowed"},403);
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > 8192) return json({error:"payload_too_large"},413);
  let body;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 8192) return json({error:"payload_too_large"},413);
    body = JSON.parse(raw);
  } catch { return json({error:"invalid_request"},400); }
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some(key => !["street","postal_code","city","consent"].includes(key)) ||
      body.consent !== true ||
      typeof body.street !== "string" || body.street.trim().length < 2 || body.street.length > 180 ||
      typeof body.postal_code !== "string" || !/^\d{5}$/.test(body.postal_code) ||
      typeof body.city !== "string" || body.city.trim().length < 2 || body.city.length > 100) {
    return json({error:"invalid_address_or_consent"},400);
  }
  let point;
  try { point = await resolveAddressCoordinates(body); }
  catch { return json({status:"insufficient_data",message:"La recherche de zone est temporairement indisponible.",operators:[]},502); }
  if (!point) return json({status:"insufficient_data",addressMatched:false,message:"Adresse non reconnue avec suffisamment de précision.",operators:[]});
  if (!env.DB) return json({status:"insufficient_data",addressMatched:true,message:"Les données de comparaison ne sont pas encore disponibles.",operators:[]});
  try {
    const rows = await env.DB.prepare(
      "SELECT operator_code, technology, coverage_level, latitude, longitude, qos_observations, median_download, median_upload, qos_campaign_year, qos_download_observations, qos_upload_observations, source_version, granularity, method, updated_at FROM network_grid WHERE latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ? LIMIT 1500"
    ).bind(point.latitude-0.02,point.latitude+0.02,point.longitude-0.03,point.longitude+0.03).all();
    const nearby = (rows.results || []).filter(row => distanceMeters(point,row) <= 1000);
    if (!nearby.length) return json({status:"insufficient_data",addressMatched:true,message:"Les données disponibles ne permettent pas encore une comparaison fiable dans cette zone.",operators:[]});
    const groups = new Map();
    for (const row of nearby) {
      const technology = String(row.technology || "").toUpperCase();
      if (!["2G","3G","4G","5G"].includes(technology)) continue;
      const key = row.operator_code + "|" + technology;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const rank = {TBC:3,BC:2,CL:1};
    const operators = [...groups.entries()].map(([key,items]) => {
      const [code, technology] = key.split("|");
      const coverageRows = technology === "4G" ? items : [];
      const level = coverageRows.map(x=>x.coverage_level).filter(x=>rank[x]).sort((a,b)=>rank[b]-rank[a])[0];
      const qos = items.filter(x=>Number(x.qos_observations)>0);
      const downloadCount = qos.reduce((n,x)=>n+Number(x.qos_download_observations||0),0);
      const uploadCount = qos.reduce((n,x)=>n+Number(x.qos_upload_observations||0),0);
      const count = Math.max(downloadCount, uploadCount);
      return {
        operator: OPERATOR_NAMES[code] || "Autre opérateur",
        technology,
        coverage4g: technology === "4G" ? (level ? COVERAGE_LABELS[level] : "Donnée non disponible") : null,
        qosSamples: count,
        downloadSamples: downloadCount,
        uploadSamples: uploadCount,
        medianDownload: weightedMedian(qos,"median_download","qos_download_observations"),
        medianUpload: weightedMedian(qos,"median_upload","qos_upload_observations"),
        lastCampaign: qos.length ? Math.max(...qos.map(x=>Number(x.qos_campaign_year||0))) || null : null,
        sourceVersions: [...new Set(items.map(x=>x.source_version).filter(Boolean))].sort(),
        granularities: [...new Set(items.map(x=>x.granularity).filter(Boolean))].sort(),
        methods: [...new Set(items.map(x=>x.method).filter(Boolean))].sort(),
        dataUpdatedAt: items.reduce((latest,x)=>Math.max(latest,Number(x.updated_at)||0),0) || null
      };
    }).filter(item => item.qosSamples || item.coverage4g).sort((a,b)=>b.qosSamples-a.qosSamples);
    if (!operators.length) return json({status:"insufficient_data",addressMatched:true,message:"Les données disponibles ne permettent pas encore une comparaison fiable dans cette zone.",operators:[]});
    const sourceVersions = [...new Set(nearby.map(x=>x.source_version).filter(Boolean))].sort();
    const updatedAtValues = nearby.map(x=>Number(x.updated_at)).filter(x=>Number.isFinite(x) && x>0);
    const latestUpdatedAt = updatedAtValues.length ? Math.max(...updatedAtValues) : null;
    const ageDays = latestUpdatedAt === null ? null : Math.max(0,Math.floor((Date.now()/1000-latestUpdatedAt)/86400));
    const freshness = ageDays === null ? "unknown" : ageDays > 400 ? "old" : "recent";
    return json({
      status:"available",
      message:"Comparaison indicative des données disponibles autour de la zone recherchée.",
      radiusMeters:1000,
      dataQuality:{freshness,ageDays,latestUpdatedAt,sourceVersions,coverage:"theoretical",qos:"observed_measurements"},
      operators
    });
  } catch {
    return json({status:"insufficient_data",message:"La comparaison est temporairement indisponible.",operators:[]});
  }
}

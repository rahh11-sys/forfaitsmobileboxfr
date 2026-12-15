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
    const queryLimitReached = (rows.results || []).length >= 1500;
    const nearby = (rows.results || []).filter(row => distanceMeters(point,row) <= 1000);
    if (!nearby.length) return json({status:"insufficient_data",addressMatched:true,message:"Les données disponibles ne permettent pas encore une comparaison fiable dans cette zone.",operators:[]});
    const validTech = new Set(["2G","3G","4G","5G"]);
    const recognized = nearby.filter(row => validTech.has(String(row.technology || "").toUpperCase()));
    const coverageRows = recognized.filter(row =>
      String(row.source_version || "").startsWith("ARCEP-COVERAGE-") &&
      String(row.technology || "").toUpperCase() === "4G" &&
      ["TBC","BC","CL"].includes(row.coverage_level)
    );
    const qosRows = recognized.filter(row =>
      String(row.source_version || "").startsWith("ARCEP-QoS-") &&
      Number(row.qos_observations) > 0
    );
    const ageFor = rows => {
      const stamps = rows.map(row => Number(row.updated_at)).filter(value => Number.isFinite(value) && value > 0);
      if (!stamps.length) return { latestUpdatedAt: null, ageDays: null, freshness: "unknown" };
      const latestUpdatedAt = Math.max(...stamps);
      const ageDays = Math.max(0, Math.floor((Date.now()/1000-latestUpdatedAt)/86400));
      return { latestUpdatedAt, ageDays, freshness: ageDays > 400 ? "old" : "recent" };
    };
    const datasetQuality = (rows, prefix) => {
      const versions = [...new Set(rows.map(row => row.source_version).filter(Boolean))].sort();
      const freshness = ageFor(rows);
      const granularities = [...new Set(rows.map(row => row.granularity).filter(Boolean))].sort();
      const methods = [...new Set(rows.map(row => row.method).filter(Boolean))].sort();
      return {
        status: !rows.length ? "missing" : versions.some(version => !version.startsWith(prefix)) ? "incompatible" :
          versions.length > 1 ? "mixed_versions" : freshness.freshness === "old" ? "old" : "available",
        datasetType: prefix === "ARCEP-COVERAGE-" ? "theoretical" : "observed_measurements",
        cells: rows.length,
        sourceVersions: versions,
        granularities,
        methods,
        ...freshness
      };
    };
    const rank = {TBC:3,BC:2,CL:1};
    const operatorCodes = [...new Set(recognized.map(row => row.operator_code))];
    const operators = operatorCodes.map(code => {
      const operatorCoverage = coverageRows.filter(row => row.operator_code === code);
      const operatorQos = qosRows.filter(row => row.operator_code === code);
      const coverageVersions = [...new Set(operatorCoverage.map(row => row.source_version))].sort();
      const qosVersions = [...new Set(operatorQos.map(row => row.source_version))].sort();
      const coverageQuality = datasetQuality(operatorCoverage, "ARCEP-COVERAGE-");
      const qosQuality = datasetQuality(operatorQos, "ARCEP-QoS-");
      const coverageReliable = coverageQuality.status === "available";
      const qosReliable = qosQuality.status === "available";
      const level = coverageReliable
        ? operatorCoverage.map(row => row.coverage_level).sort((a,b)=>rank[b]-rank[a])[0]
        : null;
      const qosByTech = [...new Set(operatorQos.map(row => String(row.technology).toUpperCase()))].sort();
      const qos = qosByTech.map(technology => {
        const items = operatorQos.filter(row => String(row.technology).toUpperCase() === technology);
        const versions = [...new Set(items.map(row => row.source_version))].sort();
        const mixed = versions.length !== 1;
        const downloadCount = items.reduce((n,row)=>n+Number(row.qos_download_observations||0),0);
        const uploadCount = items.reduce((n,row)=>n+Number(row.qos_upload_observations||0),0);
        return {
          technology,
          status: mixed ? "mixed_versions" : ageFor(items).freshness === "old" ? "old" : "available",
          samples: Math.max(downloadCount,uploadCount),
          downloadSamples: downloadCount,
          uploadSamples: uploadCount,
          medianDownload: !mixed ? weightedMedian(items,"median_download","qos_download_observations") : null,
          medianUpload: !mixed ? weightedMedian(items,"median_upload","qos_upload_observations") : null,
          campaignYears: [...new Set(items.map(row => Number(row.qos_campaign_year)).filter(year => year > 0))].sort(),
          sourceVersions: versions,
          granularities: [...new Set(items.map(row => row.granularity).filter(Boolean))].sort(),
          methods: [...new Set(items.map(row => row.method).filter(Boolean))].sort(),
          ...ageFor(items)
        };
      });
      if (!operatorCoverage.length && !operatorQos.length) return null;
      return {
        operator: OPERATOR_NAMES[code] || "Autre opérateur",
        coverage4g: {
          status: coverageQuality.status,
          level: level ? COVERAGE_LABELS[level] : null,
          sourceVersions: coverageVersions,
          granularities: [...new Set(operatorCoverage.map(row => row.granularity).filter(Boolean))].sort(),
          methods: [...new Set(operatorCoverage.map(row => row.method).filter(Boolean))].sort(),
          ...ageFor(operatorCoverage)
        },
        qosStatus: qosQuality.status,
        qos
      };
    }).filter(Boolean);
    if (!operators.length) return json({status:"insufficient_data",addressMatched:true,message:"Les données disponibles ne permettent pas encore une comparaison fiable dans cette zone.",operators:[]});
    const coverageQuality = datasetQuality(coverageRows, "ARCEP-COVERAGE-");
    const qosQuality = datasetQuality(qosRows, "ARCEP-QoS-");
    const hasAnyUsableDataset = !queryLimitReached && (coverageQuality.status === "available" || qosQuality.status === "available");
    return json({
      status: hasAnyUsableDataset ? "available" : "partial",
      message: hasAnyUsableDataset
        ? "Données disponibles présentées séparément : la couverture théorique ne valide pas les mesures de qualité et inversement."
        : "Données partielles, anciennes ou issues de versions incompatibles : aucune comparaison fiable ne peut être établie.",
      radiusMeters:1000,
      dataQuality:{
        coverage: coverageQuality,
        qos: qosQuality,
        comparison:queryLimitReached ? "incomplete_query_no_reliable_comparison" : "separate_datasets_no_combined_score",
        queryLimitReached,
        warning:queryLimitReached
          ? "Le plafond de lignes interrogées a été atteint : les données affichées peuvent être incomplètes et ne permettent pas une comparaison fiable."
          : "La couverture théorique 4G et les mesures QoS observées sont deux jeux de données distincts."
      },
      operators
    });
  } catch {
    return json({status:"insufficient_data",message:"La comparaison est temporairement indisponible.",operators:[]});
  }
}

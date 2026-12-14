const MAX_ADDRESS_LENGTH = 300;

function cleanAddressPart(value, max = 120) {
  return String(value ?? "").trim().replace(/[\\u0000-\\u001f\\u007f]/g, "").slice(0, max);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer"
    }
  });
}

/**
 * One-shot geocoding. The address is only held in memory for this request.
 * No address or coordinates are written to D1, KV, logs or analytics.
 * Caller must have obtained explicit informed consent before calling.
 */
export async function geocodeAddress(request) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body;
  try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
  if (body?.consent !== true) return json({ error: "explicit_geocoding_consent_required" }, 400);

  const street = cleanAddressPart(body.street, 180);
  const postalCode = cleanAddressPart(body.postal_code, 5);
  const city = cleanAddressPart(body.city, 100);
  if (!street || !/^\\d{5}$/.test(postalCode) || !city) {
    return json({ error: "address_incomplete" }, 400);
  }
  const query = [street, postalCode, city].join(" ");
  if (query.length > MAX_ADDRESS_LENGTH) return json({ error: "address_too_long" }, 400);

  const endpoint = new URL("https://data.geopf.fr/geocodage/search");
  endpoint.searchParams.set("q", query);
  endpoint.searchParams.set("index", "address");
  endpoint.searchParams.set("limit", "5");

  try {
    const response = await fetch(endpoint.toString(), {
      headers: { "accept": "application/json" },
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) return json({ error: response.status === 429 ? "geocoder_rate_limited" : "geocoder_unavailable" }, 502);
    const data = await response.json();
    const matches = (data.features || []).slice(0, 5).map((feature) => {
      const props = feature.properties || {};
      return {
        label: cleanAddressPart(props.label || props.name || "Adresse correspondante", 220),
        score: Number.isFinite(Number(props.score)) ? Number(props.score) : null,
        scoreLabel: Number.isFinite(Number(props.score))
          ? (Number(props.score) >= 0.8 ? "élevée" : Number(props.score) >= 0.5 ? "moyenne" : "faible")
          : "non communiquée",
        coordinatesAvailable: Array.isArray(feature.geometry?.coordinates)
      };
    });
    return json({
      provider: "IGN Géoplateforme / Base Adresse Nationale",
      sourceUrl: "https://data.geopf.fr/geocodage/search",
      matches
    });
  } catch {
    return json({ error: "geocoder_unavailable" }, 502);
  }
}

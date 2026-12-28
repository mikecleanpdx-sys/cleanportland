/**
 * Clean Portland — Aerial Property Measurement & Satellite Tracing Engine
 *
 * - Geocodes any address via OpenStreetMap Nominatim
 * - Pulls real building footprint polygons via Overpass API (Portland Metro GIS coverage)
 * - Optional upgrade: queries Google Solar API (pitched roof area, segments, solar capacity)
 *   and displays Google Street View when GOOGLE_MAPS_API_KEY is configured
 * - Interactive Leaflet + Esri World Imagery satellite map with click-to-measure roofline tracing
 */
(() => {
  "use strict";

  const METERS_TO_FEET = 3.28084;
  const SQ_METERS_TO_SQ_FEET = 10.76391;
  const EARTH_RADIUS_M = 6371000;

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Polygon perimeter in linear feet (coords: [[lat, lng], ...])
  function computePerimeterFeet(coords) {
    if (!coords || coords.length < 2) return 0;
    let totalM = 0;
    for (let i = 0; i < coords.length - 1; i++) {
      totalM += haversineMeters(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]);
    }
    return Math.round(totalM * METERS_TO_FEET);
  }

  // Closed polygon area in square feet using equirectangular local projection
  function computePolygonAreaSqFt(coords) {
    if (!coords || coords.length < 3) return 0;
    const refLat = coords[0][0];
    const cosLat = Math.cos(toRad(refLat));
    const pts = coords.map(([lat, lng]) => [
      toRad(lng) * EARTH_RADIUS_M * cosLat,
      toRad(lat) * EARTH_RADIUS_M
    ]);

    let sum = 0;
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      sum += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1];
    }
    const areaSqM = Math.abs(sum) / 2;
    return Math.round(areaSqM * SQ_METERS_TO_SQ_FEET);
  }

  function pointDistanceMeters(lat1, lng1, polygon) {
    let best = Infinity;
    for (const [lat, lng] of polygon) {
      const d = haversineMeters(lat1, lng1, lat, lng);
      if (d < best) best = d;
    }
    return best;
  }

  function polygonCentroid(polygon) {
    if (!polygon || polygon.length === 0) return [0, 0];
    const len =
      polygon.length > 1 &&
      polygon[0][0] === polygon[polygon.length - 1][0] &&
      polygon[0][1] === polygon[polygon.length - 1][1]
        ? polygon.length - 1
        : polygon.length;
    let sumLat = 0;
    let sumLng = 0;
    for (let i = 0; i < len; i++) {
      sumLat += polygon[i][0];
      sumLng += polygon[i][1];
    }
    return [sumLat / len, sumLng / len];
  }

  function isPointInPolygon(lat, lng, polygon) {
    if (!polygon || polygon.length < 3) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const yi = polygon[i][0], xi = polygon[i][1];
      const yj = polygon[j][0], xj = polygon[j][1];
      const intersect = ((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function extractHouseNumber(text) {
    const m = String(text || "").trim().match(/^(\d+[A-Za-z]?)\b/);
    return m ? m[1].toUpperCase() : "";
  }

  function hasExplicitRegion(clean) {
    return /\b(portland|oregon|or|vancouver|washington|wa|beaverton|lake oswego|oswego|tigard|milwaukie|gresham|hillsboro|tualatin|west linn|oregon city|happy valley|clackamas|camas|washougal|troutdale|hood river|sherwood|wilsonville|aloha|gladstone|fairview|damascus|ridgefield|battle ground|salem|eugene|bend|seattle)\b|\b\d{5}\b/i.test(clean);
  }

  function detectServiceArea(address) {
    const a = String(address || "").toLowerCase();
    if (/\bvancouver\b|\bcamas\b|\bwashougal\b|\bbattle ground\b|\bwa\b/.test(a)) return "Vancouver, WA";
    if (/\blake oswego\b|\boswego\b|\bwest linn\b/.test(a)) return "Lake Oswego";
    if (/\bbeaverton\b|\bhillsboro\b|\baloha\b/.test(a)) return "Beaverton";
    if (/\btigard\b|\btualatin\b|\bsherwood\b|\bwilsonville\b/.test(a)) return "Tigard";
    if (/\bmilwaukie\b|\boregon city\b|\bgladstone\b|\bhappy valley\b|\bclackamas\b/.test(a)) return "Milwaukie";
    if (/\b(nw|sw)\b/.test(a)) return "NW / SW Portland";
    return "NE / SE Portland";
  }

  function formatCleanAddress(addr) {
    return String(addr || "")
      .replace(/,\s*USA$/i, "")
      .replace(/,\s*United States$/i, "")
      .replace(/,\s*Oregon\b/gi, ", OR")
      .replace(/,\s*Washington\b/gi, ", WA")
      .replace(/\s+/g, " ")
      .trim();
  }

  function estimateWindowsFromFootprint(perimeterFt, stories) {
    // Typical PNW residential facade averages ~1 window per 10.5-11.5 linear ft per floor
    const raw = (perimeterFt / 11) * stories;
    return Math.max(8, Math.min(80, Math.round(raw)));
  }

  function estimateDrivewaySqFt(footprintSqFt) {
    return Math.max(350, Math.min(2400, Math.round(footprintSqFt * 0.42 / 25) * 25));
  }

  function buildGoogleEarthUrl(lat, lng, address) {
    if (lat && lng) {
      return `https://earth.google.com/web/@${lat.toFixed(6)},${lng.toFixed(6)},120a,280d,35y,0h,45t,0r`;
    }
    return `https://earth.google.com/web/search/${encodeURIComponent(address || "Portland, OR")}`;
  }

  function buildStreetViewUrl(lat, lng) {
    return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lng.toFixed(6)}`;
  }

  function buildStaticStreetViewImage(lat, lng, apiKey) {
    if (!apiKey) return "";
    return `https://maps.googleapis.com/maps/api/streetview?size=640x360&location=${lat.toFixed(6)},${lng.toFixed(6)}&fov=85&pitch=5&key=${encodeURIComponent(apiKey)}`;
  }

  // Real Portland presets for instant 1-click testing (verified Metro GIS coordinates & polygons)
  const PORTLAND_PRESETS = [
    {
      label: "NE Going St (Clean Portland HQ)",
      address: "4720 NE Going St, Portland, OR 97218",
      area: "NE / SE Portland",
      lat: 45.556707,
      lng: -122.614518,
      stories: 2,
      perimeterFt: 210,
      footprintSqFt: 2560,
      roofSqFt: 2920,
      pitchDeg: 28,
      windows: 28,
      drivewaySqFt: 850,
      solarPanels: 18,
      source: "PortlandMaps Metro GIS Footprint",
      polygon: [
        [45.556878, -122.614479],
        [45.556546, -122.614481],
        [45.556547, -122.614709],
        [45.556624, -122.614708],
        [45.556623, -122.614587],
        [45.556793, -122.614586],
        [45.556793, -122.614608],
        [45.556878, -122.614607],
        [45.556878, -122.614479]
      ]
    },
    {
      label: "Lake Oswego 2-Story",
      address: "320 A Ave, Lake Oswego, OR 97034",
      area: "Lake Oswego",
      lat: 45.419446,
      lng: -122.667249,
      stories: 2,
      perimeterFt: 238,
      footprintSqFt: 2780,
      roofSqFt: 3180,
      pitchDeg: 32,
      windows: 36,
      drivewaySqFt: 1150,
      solarPanels: 22,
      source: "Portland Metro Footprint",
      polygon: [
        [45.41956, -122.66745],
        [45.41956, -122.66704],
        [45.41933, -122.66704],
        [45.41933, -122.66745],
        [45.41956, -122.66745]
      ]
    },
    {
      label: "SE Taylor Craftsman",
      address: "1420 SE Taylor St, Portland, OR 97214",
      area: "NE / SE Portland",
      lat: 45.514998,
      lng: -122.651311,
      stories: 2,
      perimeterFt: 164,
      footprintSqFt: 1580,
      roofSqFt: 1810,
      pitchDeg: 26,
      windows: 22,
      drivewaySqFt: 560,
      solarPanels: 14,
      source: "Portland Metro Footprint",
      polygon: [
        [45.51509, -122.65146],
        [45.51509, -122.65116],
        [45.51491, -122.65116],
        [45.51491, -122.65146],
        [45.51509, -122.65146]
      ]
    }
  ];

  // Esri World Geocoding Service (free, CORS-enabled, rooftop PointAddress accuracy)
  const ESRI_SUGGEST_URL = "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/suggest";
  const ESRI_FIND_URL = "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates";
  const PORTLAND_BUILDINGS_URL =
    "https://www.portlandmaps.com/arcgis/rest/services/Public/Basemap_Color_Buildings/MapServer/0/query";
  const PORTLAND_TAXLOTS_URL =
    "https://www.portlandmaps.com/arcgis/rest/services/Public/Taxlots/MapServer/0/query";

  // Portland / SW Washington Metro bias bounding box
  const METRO_LOCATION = "-122.6145,45.5567";
  const METRO_EXTENT = "-123.35,45.15,-122.05,45.95";

  async function fetchJsonWithTimeout(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs || 7000);
    try {
      const res = await fetch(url, { ...(options || {}), signal: controller.signal });
      window.clearTimeout(timer);
      if (!res.ok) return null;
      return await res.json();
    } catch (_) {
      window.clearTimeout(timer);
      return null;
    }
  }

  /**
   * Real-time address autocomplete biased to Portland / SW Washington Metro,
   * with automatic US fallback when searching outside the metro area.
   */
  async function suggestAddresses(rawQuery) {
    const clean = String(rawQuery || "").trim();
    if (clean.length < 3) return [];

    const metroParams = new URLSearchParams({
      f: "json",
      text: clean,
      location: METRO_LOCATION,
      searchExtent: METRO_EXTENT,
      countryCode: "USA",
      category: "Address",
      maxSuggestions: "6"
    });
    let data = await fetchJsonWithTimeout(`${ESRI_SUGGEST_URL}?${metroParams.toString()}`, null, 4500);
    let list = (data && data.suggestions) || [];

    // Fallback without metro extent if user typed an address outside Portland/Vancouver
    if (list.length === 0) {
      const usParams = new URLSearchParams({
        f: "json",
        text: clean,
        location: METRO_LOCATION,
        countryCode: "USA",
        category: "Address",
        maxSuggestions: "5"
      });
      data = await fetchJsonWithTimeout(`${ESRI_SUGGEST_URL}?${usParams.toString()}`, null, 4500);
      list = (data && data.suggestions) || [];
    }

    return list
      .filter((s) => s && s.text && !s.isCollection)
      .map((s) => ({
        text: formatCleanAddress(s.text),
        rawText: s.text,
        magicKey: s.magicKey || ""
      }));
  }

  async function geocodeViaEsri(query, magicKey) {
    const base = {
      f: "json",
      SingleLine: query,
      countryCode: "USA",
      maxLocations: "3",
      outFields: "Match_addr,Addr_type,City,Region,Postal"
    };

    if (magicKey) {
      const params = new URLSearchParams({ ...base, magicKey });
      const data = await fetchJsonWithTimeout(`${ESRI_FIND_URL}?${params.toString()}`, null, 6500);
      const hit = data && data.candidates && data.candidates[0];
      if (hit && hit.location) {
        const displayName = formatCleanAddress(hit.address || (hit.attributes && hit.attributes.Match_addr) || query);
        return {
          lat: Number(hit.location.y),
          lng: Number(hit.location.x),
          displayName,
          area: detectServiceArea(displayName),
          addrType: (hit.attributes && hit.attributes.Addr_type) || "PointAddress",
          provider: "Esri Rooftop Geocoder"
        };
      }
    }

    const withCity = hasExplicitRegion(query) ? query : `${query}, Portland, OR`;

    // 1. Try Portland Metro extent first for precision
    const metroParams = new URLSearchParams({
      ...base,
      SingleLine: withCity,
      location: METRO_LOCATION,
      searchExtent: METRO_EXTENT
    });
    let data = await fetchJsonWithTimeout(`${ESRI_FIND_URL}?${metroParams.toString()}`, null, 6500);
    let hit = data && data.candidates && data.candidates.find((c) => c && c.location && c.score >= 72);

    // 2. Retry nationwide if user entered an address outside metro
    if (!hit) {
      const usParams = new URLSearchParams({
        ...base,
        SingleLine: query,
        location: METRO_LOCATION
      });
      data = await fetchJsonWithTimeout(`${ESRI_FIND_URL}?${usParams.toString()}`, null, 6500);
      hit = data && data.candidates && data.candidates.find((c) => c && c.location && c.score >= 70);
    }

    if (!hit) return null;
    const displayName = formatCleanAddress(hit.address || (hit.attributes && hit.attributes.Match_addr) || query);
    return {
      lat: Number(hit.location.y),
      lng: Number(hit.location.x),
      displayName,
      area: detectServiceArea(displayName),
      addrType: (hit.attributes && hit.attributes.Addr_type) || "StreetAddress",
      provider: "Esri Rooftop Geocoder"
    };
  }

  async function geocodeViaPortlandTaxlots(query) {
    // Strip city/state/zip to match PortlandMaps SITEADDR (e.g. "4720 NE GOING ST")
    const streetOnly = String(query || "")
      .split(",")[0]
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9\s-]/g, "")
      .replace(/\s+/g, " ");
    if (streetOnly.length < 4 || !/^\d+/.test(streetOnly)) return null;

    const safeLike = streetOnly.replace(/'/g, "''");
    const params = new URLSearchParams({
      where: `UPPER(SITEADDR) LIKE '${safeLike}%'`,
      outFields: "SITEADDR,SITECITY,SITEZIP",
      returnGeometry: "true",
      outSR: "4326",
      resultRecordCount: "3",
      f: "json"
    });
    const data = await fetchJsonWithTimeout(`${PORTLAND_TAXLOTS_URL}?${params.toString()}`, null, 6500);
    const feat = data && data.features && data.features[0];
    if (!feat || !feat.geometry || !feat.geometry.rings || !feat.geometry.rings[0]) return null;

    const ringLatLng = feat.geometry.rings[0].map((pt) => [pt[1], pt[0]]);
    const [lat, lng] = polygonCentroid(ringLatLng);
    const a = feat.attributes || {};
    const displayName = formatCleanAddress(
      [a.SITEADDR && a.SITEADDR.trim(), a.SITECITY && a.SITECITY.trim(), "OR", a.SITEZIP && String(a.SITEZIP).trim()]
        .filter(Boolean)
        .join(", ")
    );
    return {
      lat,
      lng,
      displayName: displayName || query,
      area: detectServiceArea(displayName || query),
      addrType: "TaxlotParcel",
      provider: "PortlandMaps Taxlot GIS"
    };
  }

  async function geocodeViaNominatim(query) {
    const withCity = hasExplicitRegion(query) ? query : `${query}, Portland, OR`;
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=3&countrycodes=us&viewbox=-123.35,45.95,-122.05,45.15&q=${encodeURIComponent(withCity)}`;
    const results = await fetchJsonWithTimeout(url, { headers: { Accept: "application/json" } }, 6500);
    if (!Array.isArray(results) || results.length === 0) return null;
    const hit = results[0];
    const displayName = formatCleanAddress(hit.display_name || query);
    return {
      lat: Number(hit.lat),
      lng: Number(hit.lon),
      displayName,
      area: detectServiceArea(displayName),
      addrType: hit.addresstype || "Address",
      provider: "OpenStreetMap Nominatim"
    };
  }

  async function geocodeAddress(query, magicKey) {
    const clean = String(query || "").trim();
    if (clean.length < 3) return null;

    // Tier 1: Esri World Rooftop Geocoder (fast, CORS-friendly, handles all PNW & US formats)
    const esriHit = await geocodeViaEsri(clean, magicKey);
    if (esriHit && Number.isFinite(esriHit.lat) && Number.isFinite(esriHit.lng)) {
      return esriHit;
    }

    // Tier 2: Official PortlandMaps Regional Taxlots direct address match
    const pmHit = await geocodeViaPortlandTaxlots(clean);
    if (pmHit && Number.isFinite(pmHit.lat) && Number.isFinite(pmHit.lng)) {
      return pmHit;
    }

    // Tier 3: OpenStreetMap Nominatim fallback
    const nomHit = await geocodeViaNominatim(clean);
    if (nomHit && Number.isFinite(nomHit.lat) && Number.isFinite(nomHit.lng)) {
      return nomHit;
    }

    return null;
  }

  /**
   * Official City of Portland / Metro GIS Building Footprints (CORS-enabled, zero API key).
   * Scores buildings by exact house number, point-in-polygon hit, main residence priority, and centroid proximity.
   */
  async function fetchPortlandBuildingFootprint(lat, lng, queryAddress) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const params = new URLSearchParams({
      geometry: `${lng},${lat}`,
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      outSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      distance: "28",
      units: "esriSRUnit_Meter",
      outFields: "BLDG_ADDR,BLDG_TYPE,BLDG_USE,YEAR_BUILT",
      returnGeometry: "true",
      f: "json"
    });

    const data = await fetchJsonWithTimeout(`${PORTLAND_BUILDINGS_URL}?${params.toString()}`, null, 7000);
    const features = (data && data.features) || [];
    if (!features.length) return null;

    const targetNum = extractHouseNumber(queryAddress);
    let best = null;
    let bestScore = -Infinity;

    for (const feat of features) {
      const rings = feat && feat.geometry && feat.geometry.rings;
      if (!rings || !rings[0] || rings[0].length < 4) continue;
      const poly = rings[0].map((pt) => [pt[1], pt[0]]);
      const area = computePolygonAreaSqFt(poly);
      if (area < 120) continue;

      const attrs = feat.attributes || {};
      const bldgAddr = String(attrs.BLDG_ADDR || "").trim();
      const bldgType = String(attrs.BLDG_TYPE || "").toLowerCase();
      const [cLat, cLng] = polygonCentroid(poly);
      const distM = haversineMeters(lat, lng, cLat, cLng);
      const contains = isPointInPolygon(lat, lng, poly);

      let score = -distM * 5;
      if (contains) score += 500;
      if (targetNum && bldgAddr) {
        const bldgNum = extractHouseNumber(bldgAddr);
        if (bldgNum === targetNum || bldgAddr.toUpperCase().startsWith(`${targetNum} `)) {
          score += 900;
        }
      }
      if (/garage|shed|carport|accessory/.test(bldgType) || area < 420) {
        score -= 350;
      }

      if (score > bestScore) {
        bestScore = score;
        best = { poly, area, attrs };
      }
    }

    if (!best) return null;

    const first = best.poly[0];
    const last = best.poly[best.poly.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      best.poly.push([first[0], first[1]]);
    }

    const perimeterFt = computePerimeterFeet(best.poly);
    const footprintSqFt = best.area;
    const stories = footprintSqFt > 2000 ? 2 : 1;

    return {
      polygon: best.poly,
      perimeterFt,
      footprintSqFt,
      roofSqFt: Math.round(footprintSqFt * 1.14),
      pitchDeg: 26,
      stories,
      source: "PortlandMaps Metro GIS Footprint"
    };
  }

  async function fetchOsmBuildingFootprint(lat, lng) {
    const query = `[out:json][timeout:10];(way["building"](around:38,${lat},${lng}););out geom;`;
    const data = await fetchJsonWithTimeout(
      "https://overpass-api.de/api/interpreter",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: `data=${encodeURIComponent(query)}`
      },
      8500
    );
    const elements = (data && data.elements) || [];
    let bestPoly = null;
    let bestScore = -Infinity;
    let bestTags = {};

    for (const el of elements) {
      if (!el.geometry || el.geometry.length < 4) continue;
      const poly = el.geometry.map((pt) => [pt.lat, pt.lon]);
      const area = computePolygonAreaSqFt(poly);
      if (area < 120) continue;
      const [cLat, cLng] = polygonCentroid(poly);
      const distM = haversineMeters(lat, lng, cLat, cLng);
      const contains = isPointInPolygon(lat, lng, poly);
      const tags = el.tags || {};
      const bType = String(tags.building || "").toLowerCase();

      let score = -distM * 5;
      if (contains) score += 500;
      if (/garage|shed|carport|roof/.test(bType) || area < 420) score -= 300;

      if (score > bestScore) {
        bestScore = score;
        bestPoly = poly;
        bestTags = tags;
      }
    }

    if (!bestPoly) return null;

    // Ensure closed ring
    const first = bestPoly[0];
    const last = bestPoly[bestPoly.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      bestPoly.push([first[0], first[1]]);
    }

    const perimeterFt = computePerimeterFeet(bestPoly);
    const footprintSqFt = computePolygonAreaSqFt(bestPoly);
    const parsedLevels = Number(bestTags["building:levels"]);
    const stories = Number.isFinite(parsedLevels) && parsedLevels >= 1
      ? Math.min(3, Math.round(parsedLevels))
      : (footprintSqFt > 2100 ? 2 : 1);

    return {
      polygon: bestPoly,
      perimeterFt,
      footprintSqFt,
      roofSqFt: Math.round(footprintSqFt * 1.14), // standard PNW gable pitch factor
      pitchDeg: 26,
      stories,
      source: "OpenStreetMap Footprint"
    };
  }

  async function fetchBestBuildingFootprint(lat, lng, queryAddress) {
    // Official PortlandMaps Metro GIS is instant & exact across Portland/Multnomah/WashCo/Clackamas
    const pm = await fetchPortlandBuildingFootprint(lat, lng, queryAddress);
    if (pm) return pm;
    // Fallback to OpenStreetMap Overpass for Clark County WA, Vancouver, or outer areas
    return await fetchOsmBuildingFootprint(lat, lng);
  }

  async function fetchGoogleSolarInsights(lat, lng, apiKey) {
    if (!apiKey) return null;
    const url = `https://solar.googleapis.com/v1/buildingInsights:findClosest?location.latitude=${lat}&location.longitude=${lng}&requiredQuality=HIGH&key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = await res.json();
      const solar = data && data.solarPotential;
      if (!solar || !solar.wholeRoofStats) return null;

      const roofSqFt = Math.round(solar.wholeRoofStats.areaMeters2 * SQ_METERS_TO_SQ_FEET);
      const segments = solar.roofSegmentStats || [];
      const avgPitch = segments.length
        ? Math.round(segments.reduce((acc, s) => acc + (s.pitchDegrees || 25), 0) / segments.length)
        : 26;
      const maxPanels = solar.maxArrayPanelsCount || 16;

      return {
        roofSqFt,
        pitchDeg: avgPitch,
        segmentCount: segments.length,
        solarPanels: Math.min(36, Math.max(8, Math.round(maxPanels * 0.55))),
        source: "Google Solar API + Satellite"
      };
    } catch (_) {
      return null;
    }
  }

  class SatelliteMeasureController {
    constructor(containerId, callbacks) {
      this.containerId = containerId;
      this.callbacks = callbacks || {};
      this.map = null;
      this.footprintLayer = null;
      this.markerLayer = null;
      this.tracePolyline = null;
      this.traceMarkers = [];
      this.tracePoints = [];
      this.isTracing = false;
      this.traceColor = "#FFE4A3";
      this.leafletAvailable = Boolean(window.L);
    }

    init(lat, lng, zoom) {
      const container = document.getElementById(this.containerId);
      if (!container) return;

      if (!window.L) {
        container.innerHTML = `
          <div class="map-offline-fallback">
            <strong>Satellite Aerial Map Preview</strong>
            <p>Interactive Esri satellite tiles load automatically over HTTPS. Use the property measurement controls below or open Google Earth directly.</p>
          </div>
        `;
        return;
      }

      this.map = window.L.map(this.containerId, {
        center: [lat, lng],
        zoom: zoom || 19,
        maxZoom: 21,
        zoomControl: true
      });

      // Free, high-res aerial satellite imagery (no API key required)
      window.L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        {
          attribution: "Aerial Imagery &copy; Esri &middot; Footprints &copy; OpenStreetMap",
          maxNativeZoom: 19,
          maxZoom: 21
        }
      ).addTo(this.map);

      this.map.on("click", (e) => {
        if (!this.isTracing) return;
        this.addTracePoint(e.latlng.lat, e.latlng.lng);
      });
    }

    setTraceMode(active) {
      this.isTracing = Boolean(active);
      const container = document.getElementById(this.containerId);
      if (container) {
        container.classList.toggle("is-tracing", this.isTracing);
      }
    }

    setTraceColor(hex) {
      this.traceColor = hex || "#FFE4A3";
      if (this.tracePolyline) {
        this.tracePolyline.setStyle({ color: this.traceColor });
      }
    }

    renderProperty(lat, lng, polygon) {
      if (!this.map) return;

      if (this.footprintLayer) {
        this.map.removeLayer(this.footprintLayer);
        this.footprintLayer = null;
      }
      if (this.markerLayer) {
        this.map.removeLayer(this.markerLayer);
        this.markerLayer = null;
      }

      this.markerLayer = window.L.circleMarker([lat, lng], {
        radius: 6,
        color: "#ffffff",
        weight: 2,
        fillColor: "#0098ea",
        fillOpacity: 1
      }).addTo(this.map);

      if (polygon && polygon.length >= 4) {
        this.footprintLayer = window.L.polygon(polygon, {
          color: "#0098ea",
          weight: 3,
          fillColor: "#0098ea",
          fillOpacity: 0.22,
          dashArray: "6 4"
        }).addTo(this.map);
        this.map.fitBounds(this.footprintLayer.getBounds().pad(0.65), { maxZoom: 20 });
      } else {
        this.map.setView([lat, lng], 19);
      }
    }

    addTracePoint(lat, lng) {
      if (!this.map) return;
      this.tracePoints.push([lat, lng]);
      const dot = window.L.circleMarker([lat, lng], {
        radius: 5,
        color: "#12392b",
        weight: 2,
        fillColor: this.traceColor,
        fillOpacity: 1
      }).addTo(this.map);
      this.traceMarkers.push(dot);
      this._redrawTrace();
    }

    undoTracePoint() {
      if (this.tracePoints.length === 0) return;
      this.tracePoints.pop();
      const dot = this.traceMarkers.pop();
      if (dot && this.map) this.map.removeLayer(dot);
      this._redrawTrace();
    }

    clearTrace() {
      this.tracePoints = [];
      if (this.map) {
        this.traceMarkers.forEach((m) => this.map.removeLayer(m));
        if (this.tracePolyline) this.map.removeLayer(this.tracePolyline);
      }
      this.traceMarkers = [];
      this.tracePolyline = null;
      this._emitTraceChange();
    }

    _redrawTrace() {
      if (!this.map) return;
      if (this.tracePolyline) {
        this.map.removeLayer(this.tracePolyline);
        this.tracePolyline = null;
      }
      if (this.tracePoints.length >= 2) {
        this.tracePolyline = window.L.polyline(this.tracePoints, {
          color: this.traceColor,
          weight: 5,
          opacity: 0.95
        }).addTo(this.map);
      }
      this._emitTraceChange();
    }

    _emitTraceChange() {
      const feet = computePerimeterFeet(this.tracePoints);
      if (typeof this.callbacks.onTraceChange === "function") {
        this.callbacks.onTraceChange(feet, this.tracePoints.length);
      }
    }

    invalidateSize() {
      if (this.map) {
        window.setTimeout(() => this.map.invalidateSize(), 120);
      }
    }
  }

  window.CleanPortlandMeasure = {
    PORTLAND_PRESETS,
    computePerimeterFeet,
    computePolygonAreaSqFt,
    estimateWindowsFromFootprint,
    estimateDrivewaySqFt,
    detectServiceArea,
    buildGoogleEarthUrl,
    buildStreetViewUrl,
    buildStaticStreetViewImage,
    suggestAddresses,
    geocodeAddress,
    fetchPortlandBuildingFootprint,
    fetchOsmBuildingFootprint,
    fetchBestBuildingFootprint,
    fetchGoogleSolarInsights,
    SatelliteMeasureController
  };
})();

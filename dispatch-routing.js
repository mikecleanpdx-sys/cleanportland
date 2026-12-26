/**
 * Clean Portland — Real-Time Traffic, Drive Time & Dispatch Cost Engine
 *
 * Calculates exact road distance, traffic-adjusted drive time, fuel/van wear,
 * crew windshield cost, and customer travel surcharge from Clean Portland HQ
 * (4720 NE Going St, Portland, OR 97218) to every scanned property.
 *
 * - Uses free OSRM live road routing out of the box (no API key required)
 *   paired with Portland metro time-of-day/corridor traffic & rain multipliers.
 * - Optional upgrade: when GOOGLE_MAPS_API_KEY is configured, queries Google
 *   Routes API (TRAFFIC_AWARE) for live sensor traffic ETA.
 */
(() => {
  "use strict";

  const METERS_TO_MILES = 0.000621371;
  const EARTH_RADIUS_M = 6371000;

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function haversineMiles(lat1, lng1, lat2, lng2) {
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    const meters = 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return meters * METERS_TO_MILES;
  }

  function getWindowTrafficProfile(timeWindowId, rainProb) {
    const wetBump = (Number(rainProb) || 0) >= 60 ? 0.12 : 0;
    switch (timeWindowId) {
      case "morning":
        return {
          factor: 1.26 + wetBump,
          level: wetBump ? "Heavy (AM Rush + Rain)" : "Moderate-Heavy (AM Rush)",
          tone: "moderate"
        };
      case "afternoon":
        return {
          factor: 1.34 + wetBump,
          level: wetBump ? "Heavy (PM Bridge Rush + Rain)" : "Heavy (PM Commute)",
          tone: "heavy"
        };
      case "midday":
      default:
        return {
          factor: 1.07 + wetBump,
          level: wetBump ? "Moderate (Midday Rain)" : "Light (Midday Clear)",
          tone: wetBump ? "moderate" : "light"
        };
    }
  }

  function buildGoogleMapsTrafficUrl(originAddress, destAddress, destLat, destLng) {
    const dest = destAddress || (destLat && destLng ? `${destLat},${destLng}` : "Portland, OR");
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(originAddress)}&destination=${encodeURIComponent(dest)}&travelmode=driving`;
  }

  async function fetchOsrmRoute(hqLat, hqLng, destLat, destLng) {
    const url = `https://router.project-osrm.org/route/v1/driving/${hqLng.toFixed(5)},${hqLat.toFixed(5)};${destLng.toFixed(5)},${destLat.toFixed(5)}?overview=false`;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      window.clearTimeout(timer);
      if (!res.ok) return null;
      const data = await res.json();
      const route = data && data.routes && data.routes[0];
      if (!route) return null;
      return {
        oneWayMiles: Number((route.distance * METERS_TO_MILES).toFixed(1)),
        baseMinutes: Math.max(2, Math.round(route.duration / 60)),
        source: "OSRM Road Route + PDX Traffic Model"
      };
    } catch (_) {
      window.clearTimeout(timer);
      return null;
    }
  }

  async function fetchGoogleRoutesTraffic(hqLat, hqLng, destLat, destLng, apiKey) {
    if (!apiKey) return null;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": "routes.duration,routes.staticDuration,routes.distanceMeters,routes.travelAdvisory.tollInfo"
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: hqLat, longitude: hqLng } } },
          destination: { location: { latLng: { latitude: destLat, longitude: destLng } } },
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_AWARE",
          extraComputations: ["TOLLS"]
        }),
        signal: controller.signal
      });
      window.clearTimeout(timer);
      if (!res.ok) return null;
      const data = await res.json();
      const route = data && data.routes && data.routes[0];
      if (!route || !route.distanceMeters) return null;
      const parseSec = (s) => Number(String(s || "0").replace("s", "")) || 0;
      const liveMins = Math.max(2, Math.round(parseSec(route.duration) / 60));
      const baseMins = Math.max(2, Math.round(parseSec(route.staticDuration) / 60)) || liveMins;

      let liveTollOneWayUsd = null;
      const tollPrices = route.travelAdvisory && route.travelAdvisory.tollInfo && route.travelAdvisory.tollInfo.estimatedPrice;
      if (Array.isArray(tollPrices) && tollPrices.length > 0) {
        const p = tollPrices[0];
        liveTollOneWayUsd = Number(((Number(p.units) || 0) + (Number(p.nanos) || 0) / 1e9).toFixed(2));
      }

      return {
        oneWayMiles: Number((route.distanceMeters * METERS_TO_MILES).toFixed(1)),
        baseMinutes: baseMins,
        liveTrafficMinutes: liveMins,
        liveTollOneWayUsd,
        source: "Google Routes Live Traffic & Tolls API"
      };
    } catch (_) {
      window.clearTimeout(timer);
      return null;
    }
  }

  function buildFallbackRoute(hqLat, hqLng, destLat, destLng) {
    const airMiles = haversineMiles(hqLat, hqLng, destLat, destLng);
    // Same-block HQ preset check
    if (airMiles < 0.15) {
      return { oneWayMiles: 0.4, baseMinutes: 2, source: "Portland Metro Road Estimate" };
    }
    const roadMiles = Number((airMiles * 1.28).toFixed(1));
    const baseMinutes = Math.max(4, Math.round((roadMiles / 24) * 60));
    return { oneWayMiles: roadMiles, baseMinutes, source: "Portland Metro Road Estimate" };
  }

  function estimateRegionalTolls(rawRoute, dispatchCfg, destLat, destLng, destAddress) {
    const tollCfg = (dispatchCfg && dispatchCfg.TOLLS) || {};
    if (rawRoute && typeof rawRoute.liveTollOneWayUsd === "number") {
      const roundTrip = Number((rawRoute.liveTollOneWayUsd * 2).toFixed(2));
      return {
        oneWayUsd: rawRoute.liveTollOneWayUsd,
        roundTripUsd: roundTrip,
        corridorName: roundTrip > 0 ? "Live Google Routes Toll" : "No Tolls on Route",
        hasToll: roundTrip > 0
      };
    }

    const addr = String(destAddress || "").toLowerCase();
    let oneWay = Number(tollCfg.CUSTOM_CONGESTION_TOLL_ONE_WAY_USD) || 0;
    let corridorName = "No Tolls on Route";

    // Detect Hood River / White Salmon / Bingen bridge crossing
    if (/white salmon|bingen|lyle/.test(addr) || (Number.isFinite(destLat) && Number.isFinite(destLng) && destLat > 45.71 && destLng > -121.60)) {
      oneWay += Number(tollCfg.HOOD_RIVER_BRIDGE_ONE_WAY_USD) || 3.50;
      corridorName = "Hood River–White Salmon Bridge";
    } else if (/stevenson|carson|north bonneville|skamania/.test(addr) || (Number.isFinite(destLat) && Number.isFinite(destLng) && destLat > 45.65 && destLng > -122.05 && destLng <= -121.60)) {
      // Bridge of the Gods (Cascade Locks <-> Stevenson, WA)
      oneWay += Number(tollCfg.BRIDGE_OF_THE_GODS_ONE_WAY_USD) || 3.00;
      corridorName = "Bridge of the Gods (Cascade Locks)";
    } else if (/vancouver|camas|washougal|battle ground|ridgefield|wa\b/.test(addr) || (Number.isFinite(destLat) && destLat > 45.615)) {
      const ibToll = Number(tollCfg.INTERSTATE_BRIDGE_ONE_WAY_USD) || 0;
      oneWay += ibToll;
      corridorName = ibToll > 0 ? "I-5 / I-205 Columbia River Crossing" : "I-5 / I-205 Crossing (No Toll Active)";
    }

    const roundTripUsd = Number((oneWay * 2).toFixed(2));
    return {
      oneWayUsd: Number(oneWay.toFixed(2)),
      roundTripUsd,
      corridorName,
      hasToll: roundTripUsd > 0
    };
  }

  function findCheapestFuelStation(dispatchCfg, destLat, destLng) {
    const stations = (dispatchCfg && dispatchCfg.PORTLAND_FUEL_STATIONS) || [];
    if (!stations.length) return null;
    const hqLat = dispatchCfg.HQ_LAT;
    const hqLng = dispatchCfg.HQ_LNG;

    // Score stations by lowest pump price first, preferring stations close to HQ or the job site
    const scored = stations.map((st) => {
      const distFromHq = Number(haversineMiles(hqLat, hqLng, st.lat, st.lng).toFixed(1));
      const distFromJob = Number.isFinite(destLat) && Number.isFinite(destLng)
        ? Number(haversineMiles(destLat, destLng, st.lat, st.lng).toFixed(1))
        : distFromHq;
      const closestStopMiles = Math.min(distFromHq, distFromJob);
      // Small detour penalty ($0.025/mi beyond 3mi) so crew doesn't drive 20mi out of the way for 2 cents
      const effectiveScore = st.pricePerGal + Math.max(0, closestStopMiles - 3) * 0.025;
      return { ...st, distFromHq, distFromJob, closestStopMiles, effectiveScore };
    });

    scored.sort((a, b) => a.effectiveScore - b.effectiveScore);
    const best = scored[0];
    return {
      ...best,
      mapsUrl: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(dispatchCfg.HQ_ADDRESS)}&destination=${encodeURIComponent(best.address)}&travelmode=driving`
    };
  }

  function buildLiveGasPricesUrl(destLat, destLng) {
    if (Number.isFinite(destLat) && Number.isFinite(destLng)) {
      return `https://www.google.com/maps/search/gas+stations/@${destLat.toFixed(5)},${destLng.toFixed(5)},13z`;
    }
    return "https://www.google.com/maps/search/cheapest+gas+stations+Portland+OR";
  }

  /**
   * Computes complete drive-time, live traffic delay, CONSERVATIVE fuel cost
   * (always calculated using the highest Portland pump price), cheapest fill-up
   * station along the crew's corridor, round-trip tolls, crew windshield labor,
   * and customer travel fee.
   */
  function computeDispatchEconomics(rawRoute, dispatchCfg, timeWindowId, crewSize, rainProb, destLat, destLng, destAddress) {
    const oneWayMiles = rawRoute.oneWayMiles;
    const roundTripMiles = Number((oneWayMiles * 2).toFixed(1));
    const profile = getWindowTrafficProfile(timeWindowId, rainProb);

    const oneWayTrafficMins = rawRoute.liveTrafficMinutes
      ? rawRoute.liveTrafficMinutes
      : Math.max(rawRoute.baseMinutes, Math.round(rawRoute.baseMinutes * profile.factor));
    const trafficDelayOneWayMins = Math.max(0, oneWayTrafficMins - rawRoute.baseMinutes);
    const roundTripTrafficMins = oneWayTrafficMins * 2;

    const freeRadius = dispatchCfg.FREE_LOCAL_RADIUS_MILES;
    const extraOneWayMiles = Math.max(0, oneWayMiles - freeRadius);
    const mileageTravelFeeUsd = extraOneWayMiles > 0
      ? Math.round(extraOneWayMiles * 2 * dispatchCfg.CUSTOMER_PER_EXTRA_MILE_USD)
      : 0;

    // Round-trip tolls (detected from Google Routes TOLLS or Columbia Gorge / OR-WA bridges)
    const tollInfo = estimateRegionalTolls(rawRoute, dispatchCfg, destLat, destLng, destAddress);
    const roundTripTollUsd = tollInfo.roundTripUsd;
    const customerTravelFeeUsd = Math.round(mileageTravelFeeUsd + roundTripTollUsd);

    // Conservative fuel costing: ALWAYS use highest Portland pump price for cost math
    const vanMpg = dispatchCfg.VAN_MPG || 13.5;
    const maintPerMile = dispatchCfg.VAN_MAINT_PER_MILE_USD || 0.34;
    const highestFuelPrice = dispatchCfg.HIGHEST_FUEL_PRICE_USD || 4.79;
    const gallonsNeeded = Number((roundTripMiles / vanMpg).toFixed(2));
    const budgetedFuelCostUsd = Number((gallonsNeeded * highestFuelPrice).toFixed(2));
    const vanMaintenanceUsd = Number((roundTripMiles * maintPerMile).toFixed(2));
    const fleetFuelWearUsd = Number((budgetedFuelCostUsd + vanMaintenanceUsd).toFixed(2));

    // Cheapest station recommendation for crew fill-up + real fuel margin saved
    const cheapestFuel = findCheapestFuelStation(dispatchCfg, destLat, destLng);
    const cheapestFuelCostUsd = cheapestFuel
      ? Number((gallonsNeeded * cheapestFuel.pricePerGal).toFixed(2))
      : budgetedFuelCostUsd;
    const fuelMarginSavedUsd = Number(Math.max(0, budgetedFuelCostUsd - cheapestFuelCostUsd).toFixed(2));

    const crewTransitHours = roundTripTrafficMins / 60;
    const crewTransitCostUsd = Number((crewTransitHours * crewSize * dispatchCfg.CREW_DRIVE_HOURLY_USD).toFixed(2));
    const internalDispatchCostUsd = Math.round(fleetFuelWearUsd + crewTransitCostUsd + roundTripTollUsd);

    return {
      oneWayMiles,
      roundTripMiles,
      baseMinutes: rawRoute.baseMinutes,
      oneWayTrafficMins,
      trafficDelayOneWayMins,
      roundTripTrafficMins,
      trafficLevel: rawRoute.liveTrafficMinutes
        ? (trafficDelayOneWayMins >= 8 ? "Heavy (Live Traffic)" : trafficDelayOneWayMins >= 3 ? "Moderate (Live Traffic)" : "Clear (Live Traffic)")
        : profile.level,
      trafficTone: rawRoute.liveTrafficMinutes
        ? (trafficDelayOneWayMins >= 8 ? "heavy" : trafficDelayOneWayMins >= 3 ? "moderate" : "light")
        : profile.tone,
      source: rawRoute.source,
      withinFreeZone: extraOneWayMiles === 0 && !tollInfo.hasToll,
      mileageTravelFeeUsd,
      tollInfo,
      roundTripTollUsd,
      customerTravelFeeUsd,
      vanMpg,
      gallonsNeeded,
      highestFuelPrice,
      budgetedFuelCostUsd,
      vanMaintenanceUsd,
      fleetFuelWearUsd,
      cheapestFuel,
      cheapestFuelCostUsd,
      fuelMarginSavedUsd,
      liveGasSearchUrl: buildLiveGasPricesUrl(destLat, destLng),
      crewTransitCostUsd,
      internalDispatchCostUsd
    };
  }

  async function calculateRoute(hqLat, hqLng, destLat, destLng, apiKey) {
    if (!Number.isFinite(destLat) || !Number.isFinite(destLng)) {
      return buildFallbackRoute(hqLat, hqLng, hqLat, hqLng);
    }
    const googleRes = await fetchGoogleRoutesTraffic(hqLat, hqLng, destLat, destLng, apiKey);
    if (googleRes) return googleRes;

    const osrmRes = await fetchOsrmRoute(hqLat, hqLng, destLat, destLng);
    if (osrmRes) return osrmRes;

    return buildFallbackRoute(hqLat, hqLng, destLat, destLng);
  }

  window.CleanPortlandDispatch = {
    buildFallbackRoute,
    calculateRoute,
    computeDispatchEconomics,
    findCheapestFuelStation,
    buildGoogleMapsTrafficUrl,
    buildLiveGasPricesUrl
  };
})();

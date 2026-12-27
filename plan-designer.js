/**
 * Clean Portland — Photo Design Studio, Detailed Bill of Materials (BOM),
 * and Weather & Life-Circumstances Project Timeline Engine
 */
(() => {
  "use strict";

  const PIN_TYPES = [
    { id: "holiday_lights", label: "Holiday Lights Run", color: "#EAB308", short: "Lights" },
    { id: "gutter_issue", label: "Gutter / Downspout Note", color: "#0098EA", short: "Gutter" },
    { id: "moss_roof", label: "Roof Moss / Soft Wash", color: "#16A34A", short: "Roof" },
    { id: "window_group", label: "Window Cluster", color: "#0EA5E9", short: "Windows" },
    { id: "pressure_area", label: "Concrete / Patio Wash", color: "#64748B", short: "Wash" },
    { id: "tree_wrap", label: "Tree / Shrub Wrap", color: "#D97706", short: "Tree" },
    { id: "custom_note", label: "Custom Design Note", color: "#12392B", short: "Note" }
  ];

  const LIFE_CIRCUMSTANCES = [
    {
      id: "wfh_quiet",
      label: "Work-from-home / Quiet mornings",
      detail: "Shifts blowers & pressure washers after 12 PM or into quiet phases",
      extraLeadDays: 0,
      extraHours: 0.5
    },
    {
      id: "pets_kids",
      label: "Pets or kids in yard",
      detail: "Adds latched-gate verification & pet-safe fresh-water rinse protocol",
      extraLeadDays: 0,
      extraHours: 0.25
    },
    {
      id: "hoa_notice",
      label: "HOA / Neighbor access notice",
      detail: "Adds 3 business days lead time for approval or driveway coordination",
      extraLeadDays: 3,
      extraHours: 0
    },
    {
      id: "phased_visits",
      label: "Split into phased visits",
      detail: "Breaks multi-service packages into calm 2-day phases to fit life & budget",
      extraLeadDays: 1,
      extraHours: 0
    },
    {
      id: "firm_deadline",
      label: "Firm event / holiday / listing deadline",
      detail: "Prioritizes earliest clear weather slot with contingency backup day",
      extraLeadDays: 0,
      extraHours: 0
    }
  ];

  // Live 7-day weather forecast from Open-Meteo (free, no API key required)
  async function fetchPortlandWeather(lat, lng) {
    const safeLat = Number.isFinite(lat) ? lat : 45.5558;
    const safeLng = Number.isFinite(lng) ? lng : -122.6143;
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${safeLat.toFixed(4)}&longitude=${safeLng.toFixed(4)}` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max` +
      `&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FLos_Angeles&forecast_days=7`;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      window.clearTimeout(timer);
      if (!res.ok) throw new Error("Weather fetch failed");
      const data = await res.json();
      const d = data && data.daily;
      if (!d || !Array.isArray(d.time)) throw new Error("Invalid weather payload");

      return {
        live: true,
        days: d.time.map((dateStr, idx) => {
          const rainProb = Math.round(d.precipitation_probability_max[idx] || 0);
          const windMph = Math.round(d.wind_speed_10m_max[idx] || 0);
          const highF = Math.round(d.temperature_2m_max[idx] || 50);
          const lowF = Math.round(d.temperature_2m_min[idx] || 38);
          return classifyWeatherDay(dateStr, rainProb, windMph, highF, lowF);
        })
      };
    } catch (_) {
      window.clearTimeout(timer);
      return buildFallbackWeather();
    }
  }

  function classifyWeatherDay(dateStr, rainProb, windMph, highF, lowF) {
    let status = "ideal";
    let badge = "Ideal Dry Window";
    let note = "Great for roof moss curing, windows & holiday lights";

    if (windMph >= 25 || lowF <= 31) {
      status = "hold";
      badge = windMph >= 25 ? "High Wind Hold" : "Freeze / Ice Hold";
      note = "Ladder & roof work deferred for crew safety";
    } else if (rainProb >= 65) {
      status = "rain";
      badge = "PNW Rain";
      note = "Gutters & pressure wash OK; defer moss treatment & glass";
    } else if (rainProb >= 35) {
      status = "light_rain";
      badge = "Partly Wet";
      note = "Most services OK; light drizzle buffer applied";
    }

    const dt = new Date(`${dateStr}T12:00:00`);
    const dayLabel = dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    return { dateStr, dayLabel, rainProb, windMph, highF, lowF, status, badge, note };
  }

  function buildFallbackWeather() {
    const pattern = [
      { rain: 20, wind: 8, hi: 52, lo: 39 },
      { rain: 70, wind: 14, hi: 49, lo: 40 },
      { rain: 45, wind: 11, hi: 51, lo: 38 },
      { rain: 15, wind: 7, hi: 54, lo: 39 },
      { rain: 10, wind: 6, hi: 56, lo: 41 },
      { rain: 55, wind: 13, hi: 50, lo: 40 },
      { rain: 25, wind: 9, hi: 53, lo: 39 }
    ];
    const days = pattern.map((p, idx) => {
      const dt = new Date();
      dt.setDate(dt.getDate() + idx);
      const iso = dt.toISOString().split("T")[0];
      return classifyWeatherDay(iso, p.rain, p.wind, p.hi, p.lo);
    });
    return { live: false, days };
  }

  /**
   * Generates a transparent, line-by-line Bill of Materials & Labor breakdown
   * matching the measured property dimensions and custom package selections.
   */
  function buildDetailedBOM(quote, property, holiday, holidayCalc, pinCount, dispatch) {
    const materials = [];
    const labor = [];
    let totalCrewHours = 0;

    for (const item of quote.items) {
      switch (item.id) {
        case "gutter_cleaning": {
          const bags = Math.max(2, Math.ceil(property.perimeterFt / 55));
          const matCost = Math.round(item.priceUsd * 0.14);
          const labCost = item.priceUsd - matCost;
          const hrs = Number((1.2 + property.perimeterFt / 135 * (property.stories > 1 ? 1.2 : 1)).toFixed(1));
          totalCrewHours += hrs;
          materials.push({
            category: "Gutter Cleaning",
            item: `Heavy-duty yard debris bags (${bags}x), downspout flush seals & runoff haul-away`,
            qty: `${property.perimeterFt} linear ft`,
            costUsd: matCost
          });
          labor.push({
            category: "Gutter Cleaning",
            item: `2-tech crew hand-scoop, valley clearing & full downspout flow test (${property.stories}-story)`,
            hours: hrs,
            costUsd: labCost
          });
          break;
        }
        case "roof_moss": {
          const gallons = Math.max(2, Math.ceil(property.roofSqFt / 650));
          const matCost = Math.round(item.priceUsd * 0.24);
          const labCost = item.priceUsd - matCost;
          const hrs = Number((1.8 + property.roofSqFt / 900 * (property.stories > 1 ? 1.15 : 1)).toFixed(1));
          totalCrewHours += hrs;
          materials.push({
            category: "Roof Moss Removal",
            item: `PNW roof-safe biodegradable soft-wash & preventative zinc treatment (${gallons} gal concentrate)`,
            qty: `${property.roofSqFt.toLocaleString()} sq ft`,
            costUsd: matCost
          });
          labor.push({
            category: "Roof Moss Removal",
            item: `Harnessed roof-safe gentle brush/wash, plant pre-rinse & ground cleanup`,
            hours: hrs,
            costUsd: labCost
          });
          break;
        }
        case "window_cleaning": {
          const matCost = Math.round(item.priceUsd * 0.12);
          const labCost = item.priceUsd - matCost;
          const hrs = Number((0.9 + property.windows * 0.08).toFixed(1));
          totalCrewHours += hrs;
          materials.push({
            category: "Window Cleaning",
            item: `Deionized pure-water resin filtration, streak-free surfactant & lint-free detailing cloths`,
            qty: `${property.windows} windows`,
            costUsd: matCost
          });
          labor.push({
            category: "Window Cleaning",
            item: `Interior & exterior glass wash, screen brushing & sill wipe-down`,
            hours: hrs,
            costUsd: labCost
          });
          break;
        }
        case "pressure_washing": {
          const degreaserGal = Math.max(1, Math.ceil(property.drivewaySqFt / 500));
          const matCost = Math.round(item.priceUsd * 0.16);
          const labCost = item.priceUsd - matCost;
          const hrs = Number((1.0 + property.drivewaySqFt / 480).toFixed(1));
          totalCrewHours += hrs;
          materials.push({
            category: "Pressure Washing",
            item: `Eco-safe concrete moss/algae pre-treatment (${degreaserGal} gal) & surface-cleaner fuel`,
            qty: `${property.drivewaySqFt.toLocaleString()} sq ft`,
            costUsd: matCost
          });
          labor.push({
            category: "Pressure Washing",
            item: `Rotary surface cleaning, edge detailing & post-wash rinse`,
            hours: hrs,
            costUsd: labCost
          });
          break;
        }
        case "holiday_lighting": {
          const bulbs = holidayCalc.feet; // 12" commercial C9 socket spacing
          const clips = Math.ceil(holidayCalc.feet * 1.15);
          const miniStrands = holiday.trees * 6;
          const bushNets = (holiday.bushes || 0);
          const matCost = Math.round(item.priceUsd * 0.44);
          const labCost = item.priceUsd - matCost;
          const hrs = Number((1.5 + holidayCalc.feet / 65 + holiday.trees * 0.65 + bushNets * 0.3 + (holiday.ridgeFt + holiday.walkwayFt) / 90).toFixed(1));
          totalCrewHours += hrs;
          materials.push({
            category: "Holiday Lights",
            item: `Custom-cut SPT-1 wire (${holidayCalc.feet} ft), ${bulbs} commercial ${holidayCalc.style.label} LED bulbs, ${clips} all-in-one gutter/shingle clips, photocell timer & weatherproof jumpers`,
            qty: `${holidayCalc.feet} ft roofline`,
            costUsd: Math.round(matCost * 0.72)
          });
          if (holiday.trees > 0 || bushNets > 0 || holiday.ridgeFt > 0 || holiday.walkwayFt > 0 || holiday.includeStorage) {
            const extras = [];
            if (holiday.trees > 0) extras.push(`${miniStrands} commercial 5mm LED tree strands (${holiday.trees} tree${holiday.trees > 1 ? "s" : ""})`);
            if (bushNets > 0) extras.push(`${bushNets} commercial LED net/shrub wrap${bushNets > 1 ? "s" : ""} (bushes/hedges)`);
            if (holiday.ridgeFt > 0) extras.push(`${holiday.ridgeFt} ft ridge/peak clips & bulbs`);
            if (holiday.walkwayFt > 0) extras.push(`${Math.ceil(holiday.walkwayFt / 2)} C9 walkway stakes`);
            if (holiday.includeStorage) extras.push("labeled climate-controlled storage tote");
            materials.push({
              category: "Holiday Extras",
              item: extras.join(" + "),
              qty: "Custom display",
              costUsd: matCost - Math.round(matCost * 0.72)
            });
          } else {
            materials[materials.length - 1].costUsd = matCost;
          }
          labor.push({
            category: "Holiday Lights",
            item: `Custom on-site wire cutting, full installation, in-season bulb warranty & January takedown`,
            hours: hrs,
            costUsd: labCost
          });
          break;
        }
        case "solar_wash": {
          const matCost = Math.round(item.priceUsd * 0.15);
          const labCost = item.priceUsd - matCost;
          const hrs = Number((0.7 + property.solarPanels * 0.05).toFixed(1));
          totalCrewHours += hrs;
          materials.push({
            category: "Solar Panel Wash",
            item: `Deionized mineral-free water rinse & soft-bristle solar wash solution`,
            qty: `${property.solarPanels} panels`,
            costUsd: matCost
          });
          labor.push({
            category: "Solar Panel Wash",
            item: `Gentle panel scrub, pollen/fir needle removal & visual array check`,
            hours: hrs,
            costUsd: labCost
          });
          break;
        }
        case "remodel_painting": {
          const matCost = Math.round(item.priceUsd * 0.28);
          const labCost = item.priceUsd - matCost;
          const hrs = Number(Math.max(4.0, item.priceUsd / 135).toFixed(1));
          totalCrewHours += hrs;
          materials.push({
            category: "Remodeling & Painting",
            item: `Primer, architectural paint/finishes, masking film, caulk & jobsite protection`,
            qty: item.metricNote || "Custom scope",
            costUsd: matCost
          });
          labor.push({
            category: "Remodeling & Painting",
            item: `Licensed General Contracting (CCB# 214731) surface prep, painting & remodel scope`,
            hours: hrs,
            costUsd: labCost
          });
          break;
        }
        case "excavation_sewer": {
          const matCost = Math.round(item.priceUsd * 0.22);
          const labCost = item.priceUsd - matCost;
          const hrs = 3.0;
          totalCrewHours += hrs;
          materials.push({
            category: "Excavation & Sewer",
            item: `Camera scope locate markings, coupling/drainage fittings & site restoration allowance`,
            qty: "Site assessment",
            costUsd: matCost
          });
          labor.push({
            category: "Excavation & Sewer",
            item: `Sewer camera inspection, utility locate review & excavation/repair plan (CCB# 214731)`,
            hours: hrs,
            costUsd: labCost
          });
          break;
        }
      }
    }

    const matMult =
      (window.CLEAN_PORTLAND_CONFIG &&
        window.CLEAN_PORTLAND_CONFIG.MARGINS &&
        window.CLEAN_PORTLAND_CONFIG.MARGINS.MATERIALS_BUFFER_MULTIPLIER) ||
      1.5;

    // Apply +50% materials safety buffer (1.5x) across every job material line
    materials.forEach((m) => {
      m.baseCostUsd = m.costUsd;
      m.costUsd = Math.round(m.costUsd * matMult);
      m.qty = `${m.qty} (+50% buffer)`;
    });

    if (pinCount > 0) {
      labor.push({
        category: "Collaborative Design",
        item: `Pre-visit design review of your ${pinCount} photo callout pin${pinCount > 1 ? "s" : ""} (Included)`,
        hours: 0.3,
        costUsd: 0
      });
    }

    if (dispatch) {
      const cheapNote = dispatch.cheapestFuel
        ? ` · Fill up at ${dispatch.cheapestFuel.name} (~$${dispatch.cheapestFuel.pricePerGal.toFixed(2)}/gal, saves $${dispatch.fuelMarginSavedUsd.toFixed(2)}/trip)`
        : "";
      const tollNote = dispatch.roundTripTollUsd > 0
        ? ` + $${dispatch.roundTripTollUsd.toFixed(2)} tolls (${dispatch.tollInfo.corridorName})`
        : ` · $0 tolls (${(dispatch.tollInfo && dispatch.tollInfo.corridorName) || "No Tolls"})`;
      labor.push({
        category: "Dispatch, Traffic, Fuel & Tolls",
        item: `Round-trip crew transit (${dispatch.roundTripMiles} mi · ${dispatch.roundTripTrafficMins} min w/ ${dispatch.trafficLevel}) · Costed at max Portland fuel $${dispatch.highestFuelPrice.toFixed(2)}/gal ($${dispatch.budgetedFuelCostUsd.toFixed(2)} fuel + $${dispatch.vanMaintenanceUsd.toFixed(2)} wear + $${dispatch.crewTransitCostUsd.toFixed(0)} transit labor${tollNote})${cheapNote}`,
        hours: Number((dispatch.roundTripTrafficMins / 60).toFixed(1)),
        costUsd: dispatch.customerTravelFeeUsd
      });
    }

    const totalMaterialUsd = materials.reduce((s, m) => s + m.costUsd, 0);
    const totalLaborUsd = labor.reduce((s, l) => s + l.costUsd, 0);

    return {
      materials,
      labor,
      totalMaterialUsd,
      totalLaborUsd,
      totalCrewHours: Number(totalCrewHours.toFixed(1)),
      crewSize: totalCrewHours >= 4.5 || property.stories >= 2 ? 2 : 1
    };
  }

  /**
   * Builds a realistic phase-by-phase timeline factoring in:
   * - Total estimated crew hours & crew size
   * - Live Portland 7-day weather forecast (rain/wind/freeze holds)
   * - Real-time traffic & round-trip drive time from Clean Portland HQ
   * - Customer's selected life circumstances & target deadline
   */
  function buildProjectTimeline(bom, quote, weather, selectedLifeIds, targetDeadline, hasPhotos, dispatch) {
    const activeLife = LIFE_CIRCUMSTANCES.filter((c) => selectedLifeIds.has(c.id));
    const needsDryRoof = quote.items.some((i) => i.id === "roof_moss" || i.id === "window_cleaning" || i.id === "holiday_lighting");
    const splitPhases = selectedLifeIds.has("phased_visits") || bom.totalCrewHours > 5.5;
    const isFirmDeadline = selectedLifeIds.has("firm_deadline");
    const extraLeadDays = activeLife.reduce((sum, c) => sum + c.extraLeadDays, 0);
    const extraHours = activeLife.reduce((sum, c) => sum + c.extraHours, 0);
    const adjustedHours = Number((bom.totalCrewHours + extraHours).toFixed(1));
    const driveMinsOneWay = dispatch ? dispatch.oneWayTrafficMins : 0;
    const driveNote = dispatch
      ? ` Crew drive time: ~${dispatch.oneWayTrafficMins} min each way (${dispatch.oneWayMiles} mi from HQ, ${dispatch.trafficLevel}).`
      : "";

    const days = (weather && weather.days) || [];
    const holdDays = days.filter((d) => d.status === "hold").length;
    const wetDays = days.filter((d) => d.status === "rain").length;
    const idealDays = days.filter((d) => d.status === "ideal" || d.status === "light_rain");

    // Pick earliest weather-safe start day after lead time
    let recommendedDay = null;
    if (days.length > 0) {
      const minStartIdx = Math.min(days.length - 1, Math.max(1, extraLeadDays));
      recommendedDay = days[minStartIdx] || days[0] || null;
      for (let i = minStartIdx; i < days.length; i++) {
        const d = days[i];
        if (!d) continue;
        if (d.status === "hold") continue;
        if (needsDryRoof && d.status === "rain") continue;
        recommendedDay = d;
        break;
      }
    }

    const weatherBufferDays = holdDays > 0 ? 2 : (needsDryRoof && wetDays >= 2 ? 1 : 0);
    const onSiteDays = splitPhases ? 2 : 1;
    const totalCalendarSpanDays = Math.max(onSiteDays, 1 + extraLeadDays + onSiteDays + weatherBufferDays);

    const phases = [
      {
        step: "Phase 1 · Design & Materials Prep",
        duration: extraLeadDays > 0 ? `${extraLeadDays} business days lead` : "Same / Next Day",
        detail:
          (hasPhotos
            ? "Clean Portland reviews your uploaded property photos & design pins with you, confirms exact counts, and pre-cuts custom holiday wiring / loads supplies."
            : "We verify your satellite footprint measurements, prepare eco-safe wash solutions, and pre-assemble custom holiday light strands if selected.") +
          (selectedLifeIds.has("hoa_notice") ? " Includes HOA / neighbor notice buffer." : "")
      },
      {
        step: splitPhases ? "Phase 2 · Core Exterior Prep (Day 1)" : "Phase 2 · On-Site Execution",
        duration: `${splitPhases ? (adjustedHours * 0.55).toFixed(1) : adjustedHours} hrs · ${bom.crewSize}-Tech Crew${driveMinsOneWay ? ` + ${driveMinsOneWay}m drive` : ""}`,
        detail:
          `Target window: ${recommendedDay ? `${recommendedDay.dayLabel} (${recommendedDay.badge})` : "Next clear weather slot"}.` +
          driveNote + " " +
          (selectedLifeIds.has("wfh_quiet") ? "Quiet-morning schedule honored (power tools after 12 PM). " : "") +
          (selectedLifeIds.has("pets_kids") ? "Gate-check & pet-safe rinse protocol active." : "Full ground haul-away & downspout check included.")
      }
    ];

    if (splitPhases) {
      phases.push({
        step: "Phase 3 · Detail Wash / Holiday Display (Day 2)",
        duration: `${(adjustedHours * 0.45).toFixed(1)} hrs · Dry Window`,
        detail: "Completes roof moss curing, spotless window detailing, or custom holiday light installation & twilight test."
      });
    }

    phases.push({
      step: quote.items.some((i) => i.id === "holiday_lighting")
        ? `Phase ${phases.length + 1} · Walkthrough & January Takedown`
        : `Phase ${phases.length + 1} · Final Walkthrough & Care Follow-Up`,
      duration: quote.items.some((i) => i.id === "holiday_lighting") ? "Included in January" : "15 min sign-off",
      detail: quote.items.some((i) => i.id === "holiday_lighting")
        ? "Before/after photos, twilight lighting check, loyalty points credited, and scheduled post-holiday takedown & labeled storage."
        : "Before/after photo verification, Tonkeeper loyalty points credited, and seasonal maintenance reminder."
    });

    let deadlineNote = "";
    if (isFirmDeadline && targetDeadline) {
      deadlineNote = `Priority deadline set for ${targetDeadline} — Clean Portland reserves a primary slot plus a dry-weather backup day before your date.`;
    } else if (weatherBufferDays > 0) {
      deadlineNote = `Portland forecast shows ${wetDays + holdDays} wet/windy day(s) this week — added +${weatherBufferDays} day weather buffer so treatments cure properly.`;
    } else {
      deadlineNote = `${idealDays.length} favorable work day(s) in the 7-day Portland forecast — smooth scheduling ahead.`;
    }

    return {
      adjustedHours,
      crewSize: bom.crewSize,
      onSiteDays,
      weatherBufferDays,
      totalCalendarSpanDays,
      recommendedDay,
      deadlineNote,
      phases
    };
  }

  window.CleanPortlandPlanner = {
    PIN_TYPES,
    LIFE_CIRCUMSTANCES,
    buildFallbackWeather,
    fetchPortlandWeather,
    buildDetailedBOM,
    buildProjectTimeline
  };
})();

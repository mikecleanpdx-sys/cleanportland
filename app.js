(() => {
  "use strict";

  const CFG = window.CLEAN_PORTLAND_CONFIG;
  const PM = window.CleanPortlandMeasure;
  const REC = window.CleanPortlandRecords;
  const RULER = window.CleanPortlandStreetRuler;
  const VIS = window.CleanPortlandVisualizer;
  const DISP = window.CleanPortlandDispatch;
  const PLAN = window.CleanPortlandPlanner;
  const INV = window.CleanPortlandInventory;
  const STORAGE_KEYS = {
    BOOKINGS: "cp_bookings_v1",
    LOYALTY: "cp_loyalty_v1",
    MERCHANT_WALLET: "cp_merchant_wallet_override_v1",
    GOOGLE_KEY: "cp_google_maps_key_v1"
  };

  const defaultPreset = PM.PORTLAND_PRESETS[0];

  const state = {
    activeTab: "book",
    // Property measurements (updated automatically from satellite footprint or edited manually)
    property: {
      address: defaultPreset.address,
      lat: defaultPreset.lat,
      lng: defaultPreset.lng,
      stories: defaultPreset.stories,
      perimeterFt: defaultPreset.perimeterFt,
      footprintSqFt: defaultPreset.footprintSqFt,
      roofSqFt: defaultPreset.roofSqFt,
      windows: defaultPreset.windows,
      drivewaySqFt: defaultPreset.drivewaySqFt,
      solarPanels: defaultPreset.solarPanels,
      remodelSqFt: Math.max(400, Math.round(defaultPreset.footprintSqFt * 0.45)),
      sewerScope: "inspect", // inspect | spot | full
      source: defaultPreset.source,
      polygon: defaultPreset.polygon,
      tracedFt: 0,
      isTracing: false
    },
    // Custom package selections
    selectedServices: new Set(["gutter_cleaning", "holiday_lighting"]),
    seasonalPlan: false,
    // Holiday Light Display Designer state
    holiday: {
      zoneId: "front",
      styleId: "warm_white_c9",
      trees: 1,
      bushes: 0,
      ridgeFt: 0,
      walkwayFt: 0,
      includeStorage: true
    },
    // Photo Design Studio, Street View Ruler & Weather / Life Timeline state
    photos: [
      {
        id: "sample_front",
        label: "Sample Front Facade",
        dataUrl: "assets/hero-portland.jpg",
        pins: [
          { id: "p1", xPct: 48, yPct: 34, typeId: "holiday_lights", note: "Warm White C9s along main gable & porch fascia" },
          { id: "p2", xPct: 35, yPct: 50, typeId: "gutter_issue", note: "Check front corner downspout flow" }
        ],
        calibration: null, // { p1, p2, refFeet, pxPerFoot }
        measurements: []   // [{ id, toolId, p1, p2, feet, estimate }]
      }
    ],
    activePhotoId: "sample_front",
    activePinTypeId: "holiday_lights",
    canvasMode: "pins", // pins | ruler
    rulerToolId: "calibrate",
    calPresetId: "fence_6",
    calCustomFt: 8,
    pendingPoint: null,
    svHeading: 0,
    lifeCircumstances: new Set(),
    targetDeadline: "",
    weather: PLAN && typeof PLAN.buildFallbackWeather === "function" ? PLAN.buildFallbackWeather() : null,
    routeRaw: null,

    timeWindowId: "morning",
    paymentMethod: "ton_deposit", // ton_deposit | ton_full | onsite
    appliedRewardId: null,
    tonUsdRate: CFG.TON.FALLBACK_TON_USD,
    connectedWallet: null,
    tonConnectUI: null,
    mapController: null,
    latestReceipt: null
  };

  // ---------- Utilities ----------
  const $ = (id) => document.getElementById(id);

  function formatUsd(amount) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0
    }).format(Math.round(amount));
  }

  function usdToTon(usd) {
    const rate = state.tonUsdRate > 0 ? state.tonUsdRate : CFG.TON.FALLBACK_TON_USD;
    return usd / rate;
  }

  function formatTon(ton) {
    if (!Number.isFinite(ton) || ton <= 0) return "0.00 TON";
    return `${ton.toFixed(2)} TON`;
  }

  function tonToNanotons(ton) {
    return String(Math.max(1, Math.round(ton * 1e9)));
  }

  function shortAddress(addr) {
    if (!addr) return "";
    if (addr.length <= 14) return addr;
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  }

  function isValidTonAddress(addr) {
    if (!addr || typeof addr !== "string") return false;
    const trimmed = addr.trim();
    const friendlyRe = /^(UQ|EQ|kQ|0Q)[A-Za-z0-9_-]{46}$/;
    const rawRe = /^-?[0-9]+:[a-fA-F0-9]{64}$/;
    return friendlyRe.test(trimmed) || rawRe.test(trimmed);
  }

  function getMerchantWallet() {
    const override = (localStorage.getItem(STORAGE_KEYS.MERCHANT_WALLET) || "").trim();
    if (isValidTonAddress(override)) return override;
    const configured = (CFG.TON.MERCHANT_WALLET || "").trim();
    if (isValidTonAddress(configured)) return configured;
    return "";
  }

  function getGoogleMapsKey() {
    const localKey = (localStorage.getItem(STORAGE_KEYS.GOOGLE_KEY) || "").trim();
    return localKey || (CFG.PROPERTY_DATA.GOOGLE_MAPS_API_KEY || "").trim();
  }

  function showToast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("is-visible");
    window.clearTimeout(showToast._timer);
    showToast._timer = window.setTimeout(() => {
      el.classList.remove("is-visible");
    }, 3000);
  }

  function triggerHaptic(type = "light") {
    try {
      const tg = window.Telegram && window.Telegram.WebApp;
      if (tg && tg.HapticFeedback) {
        if (type === "success") tg.HapticFeedback.notificationOccurred("success");
        else if (type === "error") tg.HapticFeedback.notificationOccurred("error");
        else tg.HapticFeedback.impactOccurred("light");
      }
    } catch (_) {
      // Ignore outside Telegram
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ---------- Storage ----------
  function loadBookings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.BOOKINGS);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function saveBooking(booking) {
    const list = loadBookings();
    list.unshift(booking);
    localStorage.setItem(STORAGE_KEYS.BOOKINGS, JSON.stringify(list));
  }

  function getLoyaltyKey() {
    return state.connectedWallet ? state.connectedWallet.address : "guest_browser";
  }

  function loadLoyaltyMap() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LOYALTY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function getLoyaltyPoints() {
    const map = loadLoyaltyMap();
    const walletPts = map[getLoyaltyKey()] || 0;
    const guestPts = getLoyaltyKey() !== "guest_browser" ? (map.guest_browser || 0) : 0;
    return walletPts + guestPts;
  }

  function adjustLoyaltyPoints(delta) {
    const map = loadLoyaltyMap();
    const key = getLoyaltyKey();
    const next = Math.max(0, getLoyaltyPoints() + delta);
    map[key] = next;
    if (key !== "guest_browser" && map.guest_browser) map.guest_browser = 0;
    localStorage.setItem(STORAGE_KEYS.LOYALTY, JSON.stringify(map));
  }

  // ---------- Dynamic Measurement-Driven Pricing ----------
  function getStoryTier() {
    return CFG.STORY_TIERS.find((t) => t.stories === state.property.stories) || CFG.STORY_TIERS[1];
  }

  function getHolidayFeet() {
    const zone = CFG.HOLIDAY_ZONES.find((z) => z.id === state.holiday.zoneId) || CFG.HOLIDAY_ZONES[0];
    if (zone.id === "custom_trace" && state.property.tracedFt > 0) {
      return state.property.tracedFt;
    }
    return Math.max(30, Math.round(state.property.perimeterFt * zone.factor));
  }

  function computeHolidayPrice() {
    const R = CFG.PRICING_RATES;
    const tier = getStoryTier();
    const feet = getHolidayFeet();
    const style = CFG.HOLIDAY_STYLES.find((s) => s.id === state.holiday.styleId) || CFG.HOLIDAY_STYLES[0];
    const perFt = R.holidayLightPerLinearFt + style.addPerFt;
    const baseRoofline = Math.max(R.holidayLightMinUsd, Math.round(feet * perFt * tier.multiplier));
    const treeCost = state.holiday.trees * R.holidayTreeWrapEach;
    const bushCost = (state.holiday.bushes || 0) * (R.holidayBushWrapEach || 48);
    const ridgeCost = Math.round(state.holiday.ridgeFt * R.holidayRidgePerLinearFt);
    const walkwayCost = Math.round(state.holiday.walkwayFt * R.holidayWalkwayPerLinearFt);
    const storageCost = state.holiday.includeStorage ? R.holidayStorageFee : 0;

    return {
      feet,
      style,
      totalUsd: baseRoofline + treeCost + bushCost + ridgeCost + walkwayCost + storageCost,
      summary: `${feet} ft ${style.label}${state.holiday.trees ? ` + ${state.holiday.trees} tree${state.holiday.trees > 1 ? "s" : ""}` : ""}${state.holiday.bushes ? ` + ${state.holiday.bushes} bush${state.holiday.bushes > 1 ? "es" : ""}` : ""}${state.holiday.ridgeFt ? ` + ${state.holiday.ridgeFt} ft ridges` : ""}`
    };
  }

  function computeServicePrice(svcId) {
    const R = CFG.PRICING_RATES;
    const p = state.property;
    const tier = getStoryTier();

    switch (svcId) {
      case "gutter_cleaning": {
        const priceUsd = Math.max(R.gutterMinUsd, Math.round(p.perimeterFt * R.gutterPerLinearFt * tier.multiplier));
        return { priceUsd, metricNote: `${p.perimeterFt} linear ft` };
      }
      case "roof_moss": {
        const priceUsd = Math.max(R.roofMossMinUsd, Math.round(p.roofSqFt * R.roofMossPerSqFt * tier.multiplier));
        return { priceUsd, metricNote: `${p.roofSqFt.toLocaleString()} sq ft roof` };
      }
      case "window_cleaning": {
        const priceUsd = Math.max(R.windowMinUsd, Math.round(p.windows * R.windowPerUnit * (tier.stories > 1 ? 1.08 : 1)));
        return { priceUsd, metricNote: `${p.windows} windows` };
      }
      case "pressure_washing": {
        const priceUsd = Math.max(R.pressureWashMinUsd, Math.round(p.drivewaySqFt * R.pressureWashPerSqFt));
        return { priceUsd, metricNote: `${p.drivewaySqFt.toLocaleString()} sq ft` };
      }
      case "holiday_lighting": {
        const h = computeHolidayPrice();
        return { priceUsd: h.totalUsd, metricNote: `${h.feet} ft · ${h.style.label}` };
      }
      case "solar_wash": {
        const priceUsd = Math.max(R.solarMinUsd, Math.round(p.solarPanels * R.solarPerPanel * (tier.stories > 1 ? 1.1 : 1)));
        return { priceUsd, metricNote: `${p.solarPanels} panels` };
      }
      case "remodel_painting": {
        const scopeSqFt = p.remodelSqFt || Math.max(400, Math.round(p.footprintSqFt * 0.45));
        const priceUsd = Math.max(R.remodelPaintingMinUsd || 650, Math.round(scopeSqFt * (R.remodelPaintingPerSqFt || 1.65)));
        return { priceUsd, metricNote: `${scopeSqFt.toLocaleString()} sq ft scope` };
      }
      case "excavation_sewer": {
        const tierMap = {
          inspect: { usd: R.excavationSewerBaseUsd || 495, label: "Camera Scope + Locate" },
          spot: { usd: 1450, label: "Spot Repair + Drain" },
          full: { usd: 3850, label: "Main Line Excavation Est." }
        };
        const chosen = tierMap[p.sewerScope] || tierMap.inspect;
        return { priceUsd: chosen.usd, metricNote: chosen.label };
      }
      default:
        return { priceUsd: 175, metricNote: "" };
    }
  }

  function getAppliedReward() {
    if (!state.appliedRewardId) return null;
    const reward = CFG.LOYALTY_REWARDS.find((r) => r.id === state.appliedRewardId);
    if (!reward || getLoyaltyPoints() < reward.points) return null;
    return reward;
  }

  function getDispatchEconomics() {
    if (!DISP || !CFG.DISPATCH) return null;
    const raw =
      state.routeRaw ||
      DISP.buildFallbackRoute(CFG.DISPATCH.HQ_LAT, CFG.DISPATCH.HQ_LNG, state.property.lat, state.property.lng);
    const crewSize = state.property.stories >= 2 || state.selectedServices.size >= 2 ? 2 : 1;
    const rainProb =
      state.weather && state.weather.days && state.weather.days[0]
        ? state.weather.days[0].rainProb
        : 20;
    return DISP.computeDispatchEconomics(
      raw,
      CFG.DISPATCH,
      state.timeWindowId,
      crewSize,
      rainProb,
      state.property.lat,
      state.property.lng,
      state.property.address
    );
  }

  function estimateDirectJobCogs(items, dispatch) {
    const p = state.property;
    const crewHrRate = (CFG.MARGINS && CFG.MARGINS.DIRECT_CREW_COST_PER_TECH_HR_USD) || 36;
    let directMaterialsUsd = 0;
    let directCrewHours = 0;

    for (const item of items) {
      switch (item.id) {
        case "gutter_cleaning":
          // Heavy debris bags, downspout seals & haul-away disposal (wholesale direct cost)
          directMaterialsUsd += Math.round(item.priceUsd * 0.06);
          directCrewHours += 0.75 + (p.perimeterFt / 170) * (p.stories > 1 ? 1.15 : 1);
          break;
        case "roof_moss":
          // Wholesale zinc / biodegradable soft-wash concentrate
          directMaterialsUsd += Math.round(item.priceUsd * 0.11);
          directCrewHours += 1.2 + (p.roofSqFt / 1200) * (p.stories > 1 ? 1.12 : 1);
          break;
        case "window_cleaning":
          // Deionized resin, pure-water surfactant & detailing cloths
          directMaterialsUsd += Math.round(item.priceUsd * 0.05);
          directCrewHours += 0.65 + p.windows * 0.052;
          break;
        case "pressure_washing":
          // Eco concrete pre-treatment & surface-cleaner fuel
          directMaterialsUsd += Math.round(item.priceUsd * 0.07);
          directCrewHours += 0.75 + p.drivewaySqFt / 620;
          break;
        case "holiday_lighting": {
          const h = computeHolidayPrice();
          // Amortized commercial C9 LEDs, SPT-1 bulk wire, clips, jumpers & timers (~14% wholesale seasonal cost)
          directMaterialsUsd += Math.round(item.priceUsd * 0.14);
          directCrewHours += 0.9 + h.feet / 95 + state.holiday.trees * 0.4 + (state.holiday.bushes || 0) * 0.2 + (state.holiday.ridgeFt + state.holiday.walkwayFt) / 130;
          break;
        }
        case "solar_wash":
          directMaterialsUsd += Math.round(item.priceUsd * 0.06);
          directCrewHours += 0.5 + p.solarPanels * 0.035;
          break;
        case "remodel_painting":
          directMaterialsUsd += Math.round(item.priceUsd * 0.16);
          directCrewHours += Math.max(2.6, item.priceUsd / 215);
          break;
        case "excavation_sewer":
          directMaterialsUsd += Math.round(item.priceUsd * 0.12);
          directCrewHours += 2.2;
          break;
      }
    }

    const matMult = (CFG.MARGINS && CFG.MARGINS.MATERIALS_BUFFER_MULTIPLIER) || 1.5;
    const baseDirectMaterialsUsd = directMaterialsUsd;
    const bufferedMaterialsUsd = Math.round(baseDirectMaterialsUsd * matMult);
    const extraMaterialBufferUsd = Math.max(0, bufferedMaterialsUsd - baseDirectMaterialsUsd);

    const directCrewLaborUsd = Math.round(directCrewHours * crewHrRate);
    // Dispatch COGS always uses the highest Portland fuel benchmark + van wear + transit labor + round-trip tolls
    const directDispatchUsd = dispatch ? dispatch.internalDispatchCostUsd : 0;
    const totalDirectCogsUsd = Math.max(1, bufferedMaterialsUsd + directCrewLaborUsd + directDispatchUsd);

    return {
      baseDirectMaterialsUsd,
      directMaterialsUsd: bufferedMaterialsUsd,
      extraMaterialBufferUsd,
      materialsMultiplier: matMult,
      directCrewLaborUsd,
      directDispatchUsd,
      directCrewHours: Number(directCrewHours.toFixed(1)),
      totalDirectCogsUsd
    };
  }

  function computeQuote() {
    const tier = getStoryTier();
    const items = CFG.SERVICES.filter((svc) => state.selectedServices.has(svc.id)).map((svc) => {
      const calc = computeServicePrice(svc.id);
      return { ...svc, priceUsd: calc.priceUsd, metricNote: calc.metricNote };
    });

    const dispatch = getDispatchEconomics();
    const cogs = estimateDirectJobCogs(items, dispatch);

    const baseServicesSubtotalUsd = items.reduce((sum, item) => sum + item.priceUsd, 0);
    // Include +50% extra materials buffer cleanly in every job quote
    const materialBufferFeeUsd = cogs.extraMaterialBufferUsd;
    const subtotalUsd = baseServicesSubtotalUsd + materialBufferFeeUsd;

    // Multi-service bundle tier
    const bundleTier = CFG.BUNDLE_TIERS.find((b) => items.length >= b.minServices) || null;
    const bundleDiscountUsd = bundleTier ? Math.round(subtotalUsd * (bundleTier.discountPercent / 100)) : 0;
    const afterBundleUsd = Math.max(0, subtotalUsd - bundleDiscountUsd);

    const seasonalDiscountUsd = state.seasonalPlan ? Math.round(afterBundleUsd * 0.10) : 0;
    const afterSeasonalUsd = Math.max(0, afterBundleUsd - seasonalDiscountUsd);

    const travelFeeUsd = dispatch ? dispatch.customerTravelFeeUsd : 0;
    const beforeTonUsd = afterSeasonalUsd + travelFeeUsd;

    const isTonPay = state.paymentMethod === "ton_deposit" || state.paymentMethod === "ton_full";
    const tonDiscountUsd = isTonPay
      ? Math.round(beforeTonUsd * (CFG.TON.TON_DISCOUNT_PERCENT / 100))
      : 0;

    const reward = getAppliedReward();
    const loyaltyDiscountUsd = reward
      ? Math.min(reward.discountUsd, Math.max(0, beforeTonUsd - tonDiscountUsd))
      : 0;

    const rawFinalTotalUsd = Math.max(0, beforeTonUsd - tonDiscountUsd - loyaltyDiscountUsd);

    // Enforce >50% Gross Margin Floor (52% target) using direct COGS (incl. 1.5x materials, max fuel & tolls)
    const minMarginPct = (CFG.MARGINS && CFG.MARGINS.MIN_GROSS_MARGIN_PCT) || 52;
    const enforceFloor = !CFG.MARGINS || CFG.MARGINS.ENFORCE_FLOOR_AUTOMATICALLY !== false;
    const minProtectedPriceUsd = Math.ceil(cogs.totalDirectCogsUsd / (1 - minMarginPct / 100));

    let finalTotalUsd = rawFinalTotalUsd;
    let marginFloorAdjustmentUsd = 0;
    if (enforceFloor && finalTotalUsd < minProtectedPriceUsd) {
      marginFloorAdjustmentUsd = minProtectedPriceUsd - finalTotalUsd;
      finalTotalUsd = minProtectedPriceUsd;
    }

    const grossProfitUsd = Math.max(0, finalTotalUsd - cogs.totalDirectCogsUsd);
    const grossMarginPct = finalTotalUsd > 0 ? Number(((grossProfitUsd / finalTotalUsd) * 100).toFixed(1)) : 0;
    const depositUsd = Math.round(finalTotalUsd * (CFG.TON.DEPOSIT_PERCENT / 100));

    let dueNowUsd = 0;
    if (state.paymentMethod === "ton_deposit") dueNowUsd = depositUsd;
    else if (state.paymentMethod === "ton_full") dueNowUsd = finalTotalUsd;

    // Preview TON amounts respect the same >50% margin floor
    const tonPreviewDiscount = Math.round(beforeTonUsd * (CFG.TON.TON_DISCOUNT_PERCENT / 100));
    const tonPreviewLoyalty = reward
      ? Math.min(reward.discountUsd, Math.max(0, beforeTonUsd - tonPreviewDiscount))
      : 0;
    const rawTonPreviewUsd = Math.max(0, beforeTonUsd - tonPreviewDiscount - tonPreviewLoyalty);
    const tonPreviewTotalUsd = enforceFloor ? Math.max(rawTonPreviewUsd, minProtectedPriceUsd) : rawTonPreviewUsd;
    const tonPreviewDepositUsd = Math.round(tonPreviewTotalUsd * (CFG.TON.DEPOSIT_PERCENT / 100));

    const totalTon = usdToTon(finalTotalUsd);
    const depositTon = usdToTon(depositUsd);
    const dueNowTon = usdToTon(dueNowUsd);
    const previewFullTon = usdToTon(tonPreviewTotalUsd);
    const previewDepositTon = usdToTon(tonPreviewDepositUsd);

    const multiplier = isTonPay ? CFG.TON.TON_LOYALTY_MULTIPLIER : 1;
    const pointsEarned = Math.round(finalTotalUsd * CFG.TON.BASE_POINTS_PER_USD * multiplier);

    return {
      tier,
      items,
      baseServicesSubtotalUsd,
      materialBufferFeeUsd,
      subtotalUsd,
      bundleTier,
      bundleDiscountUsd,
      seasonalDiscountUsd,
      travelFeeUsd,
      dispatch,
      tonDiscountUsd,
      loyaltyDiscountUsd,
      reward,
      marginFloorAdjustmentUsd,
      minProtectedPriceUsd,
      cogs,
      grossProfitUsd,
      grossMarginPct,
      finalTotalUsd,
      depositUsd,
      dueNowUsd,
      totalTon,
      depositTon,
      dueNowTon,
      previewFullTon,
      previewDepositTon,
      isTonPay,
      pointsEarned
    };
  }

  // ---------- Property Scan & Satellite Map ----------
  function applyPropertyData(data, statusMessage) {
    state.property = {
      ...state.property,
      ...data,
      tracedFt: 0
    };

    $("input-scan-address").value = state.property.address;
    $("input-address").value = state.property.address;
    if (data.area) {
      const areaSelect = $("input-area");
      if ([...areaSelect.options].some((o) => o.value === data.area)) {
        areaSelect.value = data.area;
      }
    }

    if (state.mapController) {
      state.mapController.clearTrace();
      state.mapController.renderProperty(state.property.lat, state.property.lng, state.property.polygon);
    }

    $("scan-status-text").textContent = statusMessage || `Measured ${state.property.address}`;
    $("scan-source-badge").textContent = state.property.source;
    $("link-google-earth").href = PM.buildGoogleEarthUrl(state.property.lat, state.property.lng, state.property.address);
    $("link-street-view").href = PM.buildStreetViewUrl(state.property.lat, state.property.lng);

    const gKey = getGoogleMapsKey();
    const svBox = $("streetview-preview");
    if (gKey) {
      $("streetview-img").src = PM.buildStaticStreetViewImage(state.property.lat, state.property.lng, gKey);
      svBox.hidden = false;
    } else {
      svBox.hidden = true;
    }

    renderPropertyMetrics();
    renderStoryTiers();
    renderServices();
    renderHolidayDesigner();
    renderCheckout();
    renderFullPlan();
    loadWeatherForProperty(state.property.lat, state.property.lng);
    loadDispatchRouteForProperty(state.property);
    ingestPropertyRecords(state.property);
  }

  function hideAddressSuggestions() {
    const box = $("address-suggestions");
    const inp = $("input-scan-address");
    if (box) {
      box.hidden = true;
      box.innerHTML = "";
    }
    if (inp) inp.setAttribute("aria-expanded", "false");
  }

  async function scanEnteredAddress(rawQuery, magicKey) {
    const query = String(rawQuery || "").trim();
    hideAddressSuggestions();
    if (query.length < 3) {
      showToast("Enter a street address to scan.");
      return;
    }

    const btn = $("btn-scan-address");
    btn.disabled = true;
    btn.textContent = "Scanning...";
    $("scan-status-text").textContent = `Locating rooftop & fetching Metro GIS footprint for "${query}"...`;

    try {
      const geo = await PM.geocodeAddress(query, magicKey);
      if (!geo) {
        $("scan-status-text").textContent = `Could not pinpoint "${query}" — pick a suggestion from the dropdown or add City & ZIP.`;
        showToast("Address not found — try typing the street number & name.");
        return;
      }

      const resolvedAddr = geo.displayName || query;
      const gKey = getGoogleMapsKey();
      const [footprint, googleSolar] = await Promise.all([
        typeof PM.fetchBestBuildingFootprint === "function"
          ? PM.fetchBestBuildingFootprint(geo.lat, geo.lng, resolvedAddr)
          : PM.fetchOsmBuildingFootprint(geo.lat, geo.lng),
        PM.fetchGoogleSolarInsights(geo.lat, geo.lng, gKey)
      ]);

      const stories = (footprint && footprint.stories) || state.property.stories || 2;
      const perimeterFt = (footprint && footprint.perimeterFt) || 180;
      const footprintSqFt = (footprint && footprint.footprintSqFt) || 1850;
      const roofSqFt = (googleSolar && googleSolar.roofSqFt) || (footprint && footprint.roofSqFt) || Math.round(footprintSqFt * 1.14);
      const solarPanels = (googleSolar && googleSolar.solarPanels) || Math.max(10, Math.round(roofSqFt / 130));
      const windows = PM.estimateWindowsFromFootprint(perimeterFt, stories);
      const drivewaySqFt = PM.estimateDrivewaySqFt(footprintSqFt);
      const remodelSqFt = Math.max(400, Math.round(footprintSqFt * 0.45));
      const area = geo.area || (typeof PM.detectServiceArea === "function" ? PM.detectServiceArea(resolvedAddr) : undefined);

      let sourceLabel = "Satellite Estimate (Click map to trace)";
      if (googleSolar && footprint) sourceLabel = "Google Solar + Metro GIS Footprint";
      else if (googleSolar) sourceLabel = "Google Solar API";
      else if (footprint) sourceLabel = footprint.source || "Metro GIS Footprint";

      applyPropertyData(
        {
          address: resolvedAddr,
          area,
          lat: geo.lat,
          lng: geo.lng,
          stories,
          perimeterFt,
          footprintSqFt,
          roofSqFt,
          windows,
          drivewaySqFt,
          solarPanels,
          remodelSqFt,
          polygon: footprint ? footprint.polygon : null,
          source: sourceLabel
        },
        footprint || googleSolar
          ? `Measured ${resolvedAddr}: ${perimeterFt} ft roofline · ${roofSqFt.toLocaleString()} sq ft roof · ~${windows} windows`
          : `Located ${resolvedAddr} (${geo.provider || "Rooftop Pin"}). Adjust metrics or trace roofline on the map.`
      );
      showToast("Property scanned & quote updated!");
      triggerHaptic("success");
    } catch (_) {
      $("scan-status-text").textContent = `Live map lookup unavailable in this network — using editable specs for "${query}".`;
      state.property.address = query;
      $("input-address").value = query;
      $("link-google-earth").href = PM.buildGoogleEarthUrl(null, null, query);
      showToast("Address saved — refine measurements below.");
    } finally {
      btn.disabled = false;
      btn.textContent = "Scan Property";
    }
  }

  // ---------- Live TON Price ----------
  async function fetchLiveTonPrice() {
    const pillEl = $("live-ton-rate");
    pillEl.textContent = `$${state.tonUsdRate.toFixed(2)} (Est.)`;
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      const res = await fetch(
        "https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=usd",
        { signal: controller.signal }
      );
      window.clearTimeout(timeout);
      if (!res.ok) throw new Error("Price fetch failed");
      const data = await res.json();
      const price = data && data["the-open-network"] && Number(data["the-open-network"].usd);
      if (Number.isFinite(price) && price > 0) {
        state.tonUsdRate = price;
        pillEl.textContent = `$${price.toFixed(2)} (Live)`;
        renderServices();
        renderCheckout();
        return;
      }
    } catch (_) {
      // Fallback
    }
    state.tonUsdRate = CFG.TON.FALLBACK_TON_USD;
    pillEl.textContent = `$${state.tonUsdRate.toFixed(2)} (Est.)`;
    renderServices();
    renderCheckout();
  }

  // ---------- Telegram & TON Connect ----------
  function initTelegram() {
    const tg = window.Telegram && window.Telegram.WebApp;
    if (tg && tg.initData) {
      tg.ready();
      tg.expand();
      const user = tg.initDataUnsafe && tg.initDataUnsafe.user;
      if (user) {
        const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
        if (fullName && !$("input-name").value) $("input-name").value = fullName;
      }
      $("diag-env").textContent = `Telegram Mini App (${tg.platform || "mobile"})`;
    } else {
      $("diag-env").textContent = "Standard Web Browser";
    }
  }

  function updateWalletUI(wallet) {
    if (wallet && wallet.account && wallet.account.address) {
      const raw = wallet.account.address;
      let displayAddr = raw;
      try {
        if (window.TON_CONNECT_UI && typeof window.TON_CONNECT_UI.toUserFriendlyAddress === "function") {
          displayAddr = window.TON_CONNECT_UI.toUserFriendlyAddress(raw);
        }
      } catch (_) {
        displayAddr = raw;
      }
      state.connectedWallet = {
        address: displayAddr,
        rawAddress: raw,
        appName: (wallet.device && wallet.device.appName) || "Tonkeeper"
      };
      $("wallet-connected-bar").hidden = false;
      $("connected-wallet-short").textContent = shortAddress(displayAddr);
    } else {
      state.connectedWallet = null;
      $("wallet-connected-bar").hidden = true;
      $("connected-wallet-short").textContent = "";
    }
    renderCheckout();
    renderRewardsAndBookings();
    renderSetupStatus();
  }

  function initTonConnect() {
    $("diag-manifest").textContent = CFG.TON.MANIFEST_URL;
    if (!window.TON_CONNECT_UI || !window.TON_CONNECT_UI.TonConnectUI) {
      $("diag-sdk").textContent = "Offline / CDN blocked";
      $("ton-connect-btn").innerHTML = `<button id="btn-fallback-ton" class="btn-fallback-connect" type="button">Connect Tonkeeper</button>`;
      $("btn-fallback-ton").addEventListener("click", () => {
        showToast("TON Connect loads automatically when hosted over HTTPS.");
      });
      return;
    }

    try {
      const tcUI = new window.TON_CONNECT_UI.TonConnectUI({
        manifestUrl: CFG.TON.MANIFEST_URL,
        buttonRootId: "ton-connect-btn",
        uiPreferences: { theme: "LIGHT", borderRadius: "m" }
      });
      state.tonConnectUI = tcUI;
      $("diag-sdk").textContent = "TON Connect UI v2 Ready";
      tcUI.onStatusChange((wallet) => updateWalletUI(wallet));
      if (tcUI.wallet) updateWalletUI(tcUI.wallet);
    } catch (err) {
      $("diag-sdk").textContent = "Init Error";
      console.error("TON Connect error:", err);
    }
  }

  function initSatelliteMap() {
    state.mapController = new PM.SatelliteMeasureController("satellite-map", {
      onTraceChange: (feet, pointCount) => {
        state.property.tracedFt = feet;
        $("trace-readout").textContent = `Traced: ${feet} ft`;
        if (feet > 0 && pointCount >= 2) {
          state.selectedServices.add("holiday_lighting");
          state.holiday.zoneId = "custom_trace";
          renderServices();
          renderHolidayDesigner();
          renderCheckout();
        }
      }
    });

    state.mapController.init(state.property.lat, state.property.lng, CFG.PROPERTY_DATA.DEFAULT_ZOOM);
    $("diag-map").textContent = state.mapController.leafletAvailable ? "Esri Satellite + Leaflet Ready" : "Offline Fallback";
    applyPropertyData(defaultPreset, `Loaded ${defaultPreset.address} — real roofline footprint ready.`);
  }

  // ---------- Rendering ----------
  function renderPresetChips() {
    $("preset-chips").innerHTML = PM.PORTLAND_PRESETS.map(
      (p, idx) => `<button class="preset-chip" type="button" data-preset-idx="${idx}">${escapeHtml(p.label)}</button>`
    ).join("");

    $("preset-chips").querySelectorAll("[data-preset-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = PM.PORTLAND_PRESETS[Number(btn.dataset.presetIdx)];
        applyPropertyData(preset, `Loaded ${preset.address}: ${preset.perimeterFt} ft roofline · ${preset.roofSqFt.toLocaleString()} sq ft roof · ${preset.windows} windows`);
        triggerHaptic("light");
      });
    });
  }

  function renderPropertyMetrics() {
    const p = state.property;
    $("val-perimeter").textContent = `${p.perimeterFt} ft`;
    $("val-roof-sqft").textContent = `${p.roofSqFt.toLocaleString()} sq ft`;
    $("val-windows").textContent = `${p.windows} windows`;
    $("val-driveway").textContent = `${p.drivewaySqFt.toLocaleString()} sq ft`;
    $("summary-specs-line").textContent = `${p.perimeterFt} ft roofline · ${p.roofSqFt.toLocaleString()} sq ft roof · ${p.windows} windows`;
  }

  function renderStoryTiers() {
    $("story-tier-list").innerHTML = CFG.STORY_TIERS.map((tier) => {
      const on = tier.stories === state.property.stories;
      return `
        <button
          id="story-${tier.id}"
          class="size-btn ${on ? "is-selected" : ""}"
          type="button"
          role="radio"
          aria-checked="${on}"
          data-stories="${tier.stories}"
        >
          <span class="size-label">${escapeHtml(tier.label)}</span>
          <span class="size-detail">${tier.stories === 1 ? "Standard ladder access" : tier.stories === 2 ? "2-story harness & ladder" : "High-reach / commercial"}</span>
        </button>
      `;
    }).join("");

    $("story-tier-list").querySelectorAll("[data-stories]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const stories = Number(btn.dataset.stories);
        state.property.stories = stories;
        state.property.windows = PM.estimateWindowsFromFootprint(state.property.perimeterFt, stories);
        triggerHaptic("light");
        renderPropertyMetrics();
        renderStoryTiers();
        renderServices();
        renderHolidayDesigner();
        renderCheckout();
      });
    });
  }

  function getServiceInlineUnitConfig(svcId) {
    const p = state.property;
    switch (svcId) {
      case "gutter_cleaning":
        return { kind: "stepper", propKey: "perimeterFt", delta: 10, min: 60, max: 900, label: "Roofline", display: `${p.perimeterFt} linear ft` };
      case "roof_moss":
        return { kind: "stepper", propKey: "roofSqFt", delta: 100, min: 600, max: 12000, label: "Roof Area", display: `${p.roofSqFt.toLocaleString()} sq ft` };
      case "window_cleaning":
        return { kind: "stepper", propKey: "windows", delta: 2, min: 4, max: 120, label: "Windows", display: `${p.windows} panes` };
      case "pressure_washing":
        return { kind: "stepper", propKey: "drivewaySqFt", delta: 50, min: 150, max: 8000, label: "Concrete", display: `${p.drivewaySqFt.toLocaleString()} sq ft` };
      case "solar_wash":
        return { kind: "stepper", propKey: "solarPanels", delta: 2, min: 4, max: 80, label: "Solar Array", display: `${p.solarPanels} panels` };
      case "remodel_painting":
        return { kind: "stepper", propKey: "remodelSqFt", delta: 100, min: 300, max: 6000, label: "Project Area", display: `${(p.remodelSqFt || 870).toLocaleString()} sq ft` };
      case "holiday_lighting": {
        const h = computeHolidayPrice();
        return { kind: "holiday_jump", label: "Display", display: `${h.feet} ft · ${state.holiday.trees}t / ${state.holiday.bushes || 0}b` };
      }
      case "excavation_sewer":
        return { kind: "sewer_tier", label: "Scope", display: p.sewerScope || "inspect" };
      default:
        return null;
    }
  }

  function getServiceMerchTag(svcId) {
    const tags = {
      gutter_cleaning: { text: "Most Popular", isTon: false },
      holiday_lighting: { text: "Seasonal Favorite", isTon: true },
      roof_moss: { text: "PNW Essential", isTon: false },
      window_cleaning: { text: "Pure-Water Shine", isTon: true },
      pressure_washing: { text: "Instant Curb Appeal", isTon: false },
      solar_wash: { text: "Peak Output", isTon: true },
      remodel_painting: { text: "CCB# 214731", isTon: false },
      excavation_sewer: { text: "Licensed Utility", isTon: false }
    };
    return tags[svcId] || { text: "Custom Unit", isTon: false };
  }

  function renderServices() {
    const count = state.selectedServices.size;
    const bundle = CFG.BUNDLE_TIERS.find((b) => count >= b.minServices);
    if (bundle) {
      $("bundle-bar-text").innerHTML = `<strong>${escapeHtml(bundle.label)}</strong> unlocked for your custom property package!`;
      $("bundle-bar-pill").textContent = `${count} Services · -${bundle.discountPercent}%`;
    } else {
      $("bundle-bar-text").textContent = "Add 1 more service to unlock 8% Bundle Savings (up to 15% for 4+ services).";
      $("bundle-bar-pill").textContent = `${count} Service`;
    }

    // Animated e-commerce savings progress bar
    const pct = Math.min(100, Math.round((Math.min(4, count) / 4) * 100));
    if ($("bundle-progress-fill")) $("bundle-progress-fill").style.width = `${pct}%`;
    document.querySelectorAll("#bundle-milestones [data-tier]").forEach((el) => {
      el.classList.toggle("is-hit", count >= Number(el.dataset.tier));
    });

    $("service-list").innerHTML = CFG.SERVICES.map((svc) => {
      const selected = state.selectedServices.has(svc.id);
      const calc = computeServicePrice(svc.id);
      const priceTon = usdToTon(calc.priceUsd);
      const tag = getServiceMerchTag(svc.id);
      const unitCfg = getServiceInlineUnitConfig(svc.id);

      let unitControlHtml = "";
      if (unitCfg && unitCfg.kind === "stepper") {
        unitControlHtml = `
          <div class="product-unit-editor">
            <div>
              <div class="product-unit-label">${escapeHtml(unitCfg.label)} (Your Property)</div>
              <div class="product-unit-val">${escapeHtml(unitCfg.display)}</div>
            </div>
            <div class="stepper-controls">
              <button class="step-btn" type="button" data-card-unit="${unitCfg.propKey}" data-card-delta="${-unitCfg.delta}" data-card-min="${unitCfg.min}" data-card-max="${unitCfg.max}" aria-label="Decrease ${escapeHtml(unitCfg.label)}">&minus;</button>
              <button class="step-btn" type="button" data-card-unit="${unitCfg.propKey}" data-card-delta="${unitCfg.delta}" data-card-min="${unitCfg.min}" data-card-max="${unitCfg.max}" aria-label="Increase ${escapeHtml(unitCfg.label)}">+</button>
            </div>
          </div>
        `;
      } else if (unitCfg && unitCfg.kind === "holiday_jump") {
        unitControlHtml = `
          <div class="product-unit-editor">
            <div>
              <div class="product-unit-label">${escapeHtml(unitCfg.label)} Config</div>
              <div class="product-unit-val">${escapeHtml(unitCfg.display)}</div>
            </div>
            <button class="tool-btn" type="button" data-jump-holiday="true">Customize &darr;</button>
          </div>
        `;
      } else if (unitCfg && unitCfg.kind === "sewer_tier") {
        unitControlHtml = `
          <div class="product-unit-editor">
            <span class="product-unit-label">Scope</span>
            <select class="field-select" data-sewer-select="true" style="width: auto; padding: 4px 8px; font-size: 0.76rem;">
              <option value="inspect" ${unitCfg.display === "inspect" ? "selected" : ""}>Camera Scope ($595)</option>
              <option value="spot" ${unitCfg.display === "spot" ? "selected" : ""}>Spot Repair ($1,450)</option>
              <option value="full" ${unitCfg.display === "full" ? "selected" : ""}>Main Line Est. ($3,850)</option>
            </select>
          </div>
        `;
      }

      return `
        <article id="svc-${svc.id}" class="product-card ${selected ? "is-selected" : ""}">
          <div>
            <div class="product-eyebrow-row">
              <span class="product-tag ${tag.isTon ? "is-ton" : ""}">${escapeHtml(tag.text)}</span>
              <button
                class="product-add-btn"
                type="button"
                data-service-id="${svc.id}"
                aria-pressed="${selected}"
              >${selected ? "In Package &#10003;" : "+ Add"}</button>
            </div>
            <div class="service-name" style="margin-bottom: 5px;">${escapeHtml(svc.name)}</div>
            <p class="service-desc" style="margin-bottom: 6px;">${escapeHtml(svc.description)}</p>
            ${unitControlHtml}
          </div>
          <div class="service-footer">
            <div>
              <span class="service-price">${formatUsd(calc.priceUsd)}</span>
              <span class="service-price-ton">&middot; ${formatTon(priceTon)}</span>
            </div>
            <span class="service-cadence">${escapeHtml(svc.cadence)}</span>
          </div>
        </article>
      `;
    }).join("");

    // Add / Remove from package
    $("service-list").querySelectorAll("[data-service-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.serviceId;
        if (state.selectedServices.has(id)) {
          if (state.selectedServices.size === 1) {
            showToast("Keep at least one service in your package.");
            return;
          }
          state.selectedServices.delete(id);
        } else {
          state.selectedServices.add(id);
        }
        triggerHaptic("light");
        renderServices();
        renderHolidayDesigner();
        renderCheckout();
      });
    });

    // Inline custom property unit steppers
    $("service-list").querySelectorAll("[data-card-unit]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const key = btn.dataset.cardUnit;
        const delta = Number(btn.dataset.cardDelta);
        const min = Number(btn.dataset.cardMin);
        const max = Number(btn.dataset.cardMax);
        state.property[key] = Math.min(max, Math.max(min, (state.property[key] || min) + delta));
        triggerHaptic("light");
        renderPropertyMetrics();
        renderServices();
        renderHolidayDesigner();
        renderCheckout();
      });
    });

    $("service-list").querySelectorAll("[data-jump-holiday]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedServices.add("holiday_lighting");
        renderServices();
        renderHolidayDesigner();
        renderCheckout();
        $("holiday-designer").scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });

    $("service-list").querySelectorAll("[data-sewer-select]").forEach((sel) => {
      sel.addEventListener("change", () => {
        state.property.sewerScope = sel.value;
        state.selectedServices.add("excavation_sewer");
        renderServices();
        renderCheckout();
      });
    });
  }

  function renderHolidayDesigner() {
    const panel = $("holiday-designer");
    const active = state.selectedServices.has("holiday_lighting");
    panel.hidden = !active;
    if (!active) return;

    const h = computeHolidayPrice();
    $("holiday-live-price").textContent = `${formatUsd(h.totalUsd)} · ${h.feet} linear ft`;

    $("holiday-zone-list").innerHTML = CFG.HOLIDAY_ZONES.map((z) => {
      const on = z.id === state.holiday.zoneId;
      const ft = z.id === "custom_trace"
        ? (state.property.tracedFt > 0 ? `${state.property.tracedFt} ft` : "Trace map")
        : `${Math.max(30, Math.round(state.property.perimeterFt * z.factor))} ft`;
      return `
        <button class="zone-btn ${on ? "is-selected" : ""}" type="button" data-hol-zone="${z.id}">
          <div class="zone-title">
            <span>${escapeHtml(z.label)}</span>
            <span class="mono" style="color: var(--ink-ton);">${escapeHtml(ft)}</span>
          </div>
          <div class="zone-desc">${escapeHtml(z.desc)}</div>
        </button>
      `;
    }).join("");

    $("holiday-style-list").innerHTML = CFG.HOLIDAY_STYLES.map((s) => {
      const on = s.id === state.holiday.styleId;
      return `
        <button class="bulb-btn ${on ? "is-selected" : ""}" type="button" data-hol-style="${s.id}">
          <span class="bulb-swatch" style="background: ${s.swatch};"></span>
          <div>
            <div style="font-weight: 700; font-size: 0.84rem;">${escapeHtml(s.label)}</div>
            <div style="font-size: 0.74rem; color: var(--ink-muted);">${escapeHtml(s.desc)}</div>
          </div>
        </button>
      `;
    }).join("");

    $("val-hol-trees").textContent = String(state.holiday.trees);
    if ($("val-hol-bushes")) $("val-hol-bushes").textContent = String(state.holiday.bushes || 0);
    $("val-hol-ridges").textContent = `${state.holiday.ridgeFt} ft`;
    $("val-hol-walkway").textContent = `${state.holiday.walkwayFt} ft`;
    $("holiday-storage-toggle").checked = state.holiday.includeStorage;

    $("holiday-zone-list").querySelectorAll("[data-hol-zone]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const zoneId = btn.dataset.holZone;
        if (zoneId === "custom_trace" && state.property.tracedFt === 0) {
          showToast("Click 'Trace Roofline / Lights' on the satellite map above to draw your exact run!");
          $("satellite-map").scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
        state.holiday.zoneId = zoneId;
        renderServices();
        renderHolidayDesigner();
        renderCheckout();
      });
    });

    $("holiday-style-list").querySelectorAll("[data-hol-style]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.holiday.styleId = btn.dataset.holStyle;
        const chosen = CFG.HOLIDAY_STYLES.find((s) => s.id === state.holiday.styleId);
        if (chosen && state.mapController) {
          state.mapController.setTraceColor(chosen.swatch);
        }
        renderServices();
        renderHolidayDesigner();
        renderCheckout();
      });
    });
  }

  function renderTimeWindows() {
    $("time-window-list").innerHTML = CFG.TIME_WINDOWS.map((win) => {
      const selected = win.id === state.timeWindowId;
      return `
        <button
          id="window-${win.id}"
          class="window-btn ${selected ? "is-selected" : ""}"
          type="button"
          role="radio"
          aria-checked="${selected}"
          data-window-id="${win.id}"
        >
          <span class="window-label">${escapeHtml(win.label)}</span>
          <span class="window-range">${escapeHtml(win.range)}</span>
        </button>
      `;
    }).join("");

    $("time-window-list").querySelectorAll("[data-window-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.timeWindowId = btn.dataset.windowId;
        triggerHaptic("light");
        renderTimeWindows();
        renderDispatchBar();
        renderCheckout();
      });
    });
  }

  function renderAreasAndDefaultDate() {
    $("input-area").innerHTML = CFG.BUSINESS.serviceAreas
      .map((area) => `<option value="${escapeHtml(area)}">${escapeHtml(area)}</option>`)
      .join("");

    const dateInput = $("input-date");
    const nextDate = new Date();
    nextDate.setDate(nextDate.getDate() + 2);
    if (nextDate.getDay() === 0) nextDate.setDate(nextDate.getDate() + 1);
    dateInput.min = new Date().toISOString().split("T")[0];
    dateInput.value = nextDate.toISOString().split("T")[0];
  }

  function renderCheckout() {
    const q = computeQuote();
    const merchantWallet = getMerchantWallet();

    const rows = q.items.map(
      (item) => `
        <div class="summary-row">
          <span>${escapeHtml(item.shortName)} <span style="color: var(--ink-muted); font-size: 0.78rem;">(${escapeHtml(item.metricNote)})</span></span>
          <strong>${formatUsd(item.priceUsd)}</strong>
        </div>
      `
    );

    if (q.materialBufferFeeUsd > 0) {
      rows.push(`
        <div class="summary-row">
          <span>Extra Materials Reserve (+50% on-site supply buffer)</span>
          <strong>+${formatUsd(q.materialBufferFeeUsd)}</strong>
        </div>
      `);
    }

    if (q.bundleDiscountUsd > 0 && q.bundleTier) {
      rows.push(`
        <div class="summary-row is-discount">
          <span>${escapeHtml(q.bundleTier.label)}</span>
          <span>-${formatUsd(q.bundleDiscountUsd)}</span>
        </div>
      `);
    }

    if (q.seasonalDiscountUsd > 0) {
      rows.push(`
        <div class="summary-row is-discount">
          <span>Spring &amp; Fall Care Plan (10% off)</span>
          <span>-${formatUsd(q.seasonalDiscountUsd)}</span>
        </div>
      `);
    }

    if (q.travelFeeUsd > 0 && q.dispatch) {
      const tollTag = q.dispatch.roundTripTollUsd > 0 ? ` incl. $${q.dispatch.roundTripTollUsd.toFixed(0)} tolls` : "";
      rows.push(`
        <div class="summary-row">
          <span>Dispatch &amp; Tolls (${q.dispatch.oneWayMiles} mi · ${q.dispatch.oneWayTrafficMins} min${tollTag})</span>
          <strong>+${formatUsd(q.travelFeeUsd)}</strong>
        </div>
      `);
    } else if (q.dispatch) {
      rows.push(`
        <div class="summary-row is-discount">
          <span>Local Dispatch &amp; Tolls (${q.dispatch.oneWayMiles} mi · ${q.dispatch.oneWayTrafficMins} min · $0 tolls)</span>
          <span>Included ($0)</span>
        </div>
      `);
    }

    if (q.tonDiscountUsd > 0) {
      rows.push(`
        <div class="summary-row is-ton">
          <span>Tonkeeper Savings (${CFG.TON.TON_DISCOUNT_PERCENT}% off)</span>
          <span>-${formatUsd(q.tonDiscountUsd)}</span>
        </div>
      `);
    }

    if (q.loyaltyDiscountUsd > 0 && q.reward) {
      rows.push(`
        <div class="summary-row is-discount">
          <span>${escapeHtml(q.reward.label)}</span>
          <span>-${formatUsd(q.loyaltyDiscountUsd)}</span>
        </div>
      `);
    }

    if (q.marginFloorAdjustmentUsd > 0) {
      rows.push(`
        <div class="summary-row" style="font-size: 0.78rem; color: var(--ink-muted);">
          <span>Maximum combined savings cap applied</span>
          <span>+${formatUsd(q.marginFloorAdjustmentUsd)}</span>
        </div>
      `);
    }

    $("summary-items").innerHTML = rows.join("");

    if (state.paymentMethod === "ton_deposit") {
      $("summary-due-label").textContent = `25% Deposit Now (Total ${formatUsd(q.finalTotalUsd)})`;
      $("summary-total-usd").textContent = formatUsd(q.depositUsd);
      $("summary-total-ton").textContent = formatTon(q.depositTon);
    } else if (state.paymentMethod === "ton_full") {
      $("summary-due-label").textContent = "Full Package in TON";
      $("summary-total-usd").textContent = formatUsd(q.finalTotalUsd);
      $("summary-total-ton").textContent = formatTon(q.totalTon);
    } else {
      $("summary-due-label").textContent = "Package Total (Pay On-Site)";
      $("summary-total-usd").textContent = formatUsd(q.finalTotalUsd);
      $("summary-total-ton").textContent = "$0 due today";
    }

    $("summary-points-earned").textContent = `+${q.pointsEarned} Loyalty Pts${q.isTonPay ? " (2x TON)" : ""}`;
    $("pay-amt-deposit").textContent = formatTon(q.previewDepositTon);
    $("pay-amt-full").textContent = formatTon(q.previewFullTon);
    $("pay-amt-onsite").textContent = "$0 due now";

    document.querySelectorAll(".pay-option").forEach((btn) => {
      btn.classList.toggle("is-selected", btn.dataset.pay === state.paymentMethod);
    });

    $("merchant-setup-notice").hidden = !(q.isTonPay && !merchantWallet);

    const cta = $("btn-checkout");
    if (q.isTonPay) {
      cta.classList.add("is-ton");
      if (!state.connectedWallet) {
        cta.textContent = `Connect Tonkeeper & Pay ${formatTon(q.dueNowTon)}`;
      } else if (!merchantWallet) {
        cta.textContent = "Set CleanPortland Receiving Wallet First";
      } else {
        cta.textContent = `Pay ${formatTon(q.dueNowTon)} with Tonkeeper`;
      }
    } else {
      cta.classList.remove("is-ton");
      cta.textContent = "Confirm Custom Package Booking";
    }

    // Render live interactive architectural preview of customer's house
    if (VIS && $("visual-house-stage")) {
      $("visual-house-stage").innerHTML = VIS.renderPropertySvg(state.property, state.selectedServices, state.holiday);
      $("visual-stage-caption").textContent = `${state.property.stories}-Story · ${state.property.perimeterFt} ft roofline · ${state.property.windows} windows`;
      $("visual-stage-mode").textContent = state.selectedServices.has("holiday_lighting")
        ? `Twilight · ${(CFG.HOLIDAY_STYLES.find((s) => s.id === state.holiday.styleId) || CFG.HOLIDAY_STYLES[0]).label}`
        : "Daylight Care Preview";
    }
    if ($("bag-items-count")) {
      $("bag-items-count").textContent = `${q.items.length} item${q.items.length === 1 ? "" : "s"}`;
    }
    if ($("mobile-bag-total")) {
      $("mobile-bag-total").textContent = state.paymentMethod === "ton_deposit"
        ? `${formatUsd(q.depositUsd)} deposit`
        : formatUsd(q.finalTotalUsd);
      $("mobile-bag-sub").textContent = `${q.isTonPay ? formatTon(q.dueNowTon) : "Pay On-Site"} · ${q.items.length} item${q.items.length === 1 ? "" : "s"}`;
    }

    renderFullPlan();
    renderMarginMonitor(q);
  }

  function renderRewardsAndBookings() {
    const bookings = loadBookings();
    const countBadge = $("nav-bookings-count");
    if (bookings.length > 0) {
      countBadge.textContent = String(bookings.length);
      countBadge.hidden = false;
    } else {
      countBadge.hidden = true;
    }

    const pts = getLoyaltyPoints();
    $("loyalty-points-balance").textContent = pts.toLocaleString();

    let tier = "Raindrop Member";
    let nextTarget = 250;
    let nextLabel = `${Math.max(0, 250 - pts)} pts until your first $25 credit`;
    if (pts >= 1000) {
      tier = "Cascade VIP";
      nextTarget = 1000;
      nextLabel = "Top tier unlocked — priority storm dispatch & maximum credits!";
    } else if (pts >= 550) {
      tier = "Evergreen Member";
      nextTarget = 1000;
      nextLabel = `${1000 - pts} pts to Cascade VIP ($120 credit)`;
    } else if (pts >= 250) {
      tier = "Evergreen Member";
      nextTarget = 550;
      nextLabel = `${550 - pts} pts to $60 maintenance credit`;
    }

    $("loyalty-tier-name").textContent = tier;
    $("loyalty-next-tier").textContent = nextLabel;
    $("loyalty-progress-fill").style.width = `${Math.min(100, Math.max(6, Math.round((pts / nextTarget) * 100)))}%`;

    $("loyalty-wallet-caption").textContent = state.connectedWallet
      ? `Linked to Tonkeeper ${shortAddress(state.connectedWallet.address)} — earning 2x loyalty points on TON payments.`
      : "Connect Tonkeeper to link your wallet rewards and earn 2x points on every exterior visit.";

    $("reward-list").innerHTML = CFG.LOYALTY_REWARDS.map((r) => {
      const unlocked = pts >= r.points;
      const applied = state.appliedRewardId === r.id;
      return `
        <div class="reward-item">
          <div>
            <div class="reward-title">${escapeHtml(r.label)} &middot; <span class="mono">${r.points} pts</span></div>
            <div class="reward-detail">${escapeHtml(r.detail)}</div>
          </div>
          <button class="btn-secondary" type="button" data-reward-id="${r.id}" ${unlocked ? "" : "disabled"}>
            ${applied ? "Applied ✓" : unlocked ? "Apply" : `Need ${r.points - pts}`}
          </button>
        </div>
      `;
    }).join("");

    $("reward-list").querySelectorAll("[data-reward-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.rewardId;
        state.appliedRewardId = state.appliedRewardId === id ? null : id;
        showToast(state.appliedRewardId ? "Loyalty credit applied!" : "Loyalty credit removed.");
        renderRewardsAndBookings();
        renderCheckout();
      });
    });

    const histEl = $("booking-history-list");
    if (bookings.length === 0) {
      histEl.innerHTML = `
        <div class="empty-state">
          <p style="margin: 0 0 10px; font-weight: 700; color: var(--ink-primary);">No bookings yet</p>
          <p style="margin: 0;">Your measured property plans, holiday light setups, and Tonkeeper receipts will appear here.</p>
        </div>
      `;
      return;
    }

    histEl.innerHTML = bookings.map((b) => `
      <article class="history-card">
        <div class="history-head">
          <strong class="mono">${escapeHtml(b.id)}</strong>
          <span class="status-chip ${b.paymentMethod !== "onsite" ? "is-ton" : ""}">${escapeHtml(b.paymentStatus)}</span>
        </div>
        <div style="font-weight: 700; margin-bottom: 4px;">${escapeHtml(b.services.join(" + "))}</div>
        <div style="font-size: 0.82rem; color: var(--ink-secondary); margin-bottom: 4px;">
          ${escapeHtml(b.date)} &middot; ${escapeHtml(b.timeWindow)} &middot; ${escapeHtml(b.address)}
        </div>
        ${b.specs ? `<div class="mono" style="font-size: 0.74rem; color: var(--ink-muted); margin-bottom: 8px;">${escapeHtml(b.specs)}</div>` : ""}
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.84rem;">
          <span><strong>${formatUsd(b.totalUsd)}</strong>${b.paidTon > 0 ? ` &middot; <span class="mono">${formatTon(b.paidTon)} paid</span>` : ""}</span>
          <span style="color: var(--ink-success); font-weight: 700;">+${b.pointsEarned} pts</span>
        </div>
      </article>
    `).join("");
  }

  function renderSetupStatus() {
    const activeWallet = getMerchantWallet();
    const input = $("input-merchant-wallet");
    if (activeWallet && !input.value) input.value = activeWallet;

    const statusEl = $("merchant-wallet-status");
    const copyBlock = $("config-copy-block");
    if (activeWallet) {
      statusEl.innerHTML = `Active CleanPortland receiving address: <strong class="mono">${escapeHtml(shortAddress(activeWallet))}</strong> — Live Tonkeeper payments enabled.`;
      copyBlock.hidden = false;
      $("config-snippet").textContent = `MERCHANT_WALLET: "${activeWallet}",`;
    } else {
      statusEl.textContent = "Not set yet. Paste your 48-character CleanPortland Tonkeeper address.";
      copyBlock.hidden = true;
    }

    const gKey = getGoogleMapsKey();
    $("google-key-status").textContent = gKey
      ? "Google Maps API key active — Solar pitched-roof insights & Street View thumbnails enabled on address scans."
      : "Using free Esri Satellite + OpenStreetMap Portland Metro footprints (no API key needed).";
  }

  // ---------- Checkout Execution ----------
  function showCheckoutError(msg) {
    const el = $("checkout-error");
    el.hidden = !msg;
    el.textContent = msg || "";
  }

  function validateForm() {
    if (!$("input-date").value.trim()) return "Please choose your preferred service date.";
    if ($("input-address").value.trim().length < 5) return "Please enter your Portland street address.";
    if ($("input-name").value.trim().length < 2) return "Please enter your name.";
    if ($("input-phone").value.trim().length < 5) return "Please enter a phone number or email for arrival confirmation.";
    return "";
  }

  function generateBookingId() {
    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    return `CP-${ymd}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }

  function openReceiptModal(booking) {
    state.latestReceipt = booking;
    $("receipt-status-eyebrow").textContent =
      booking.paymentMethod === "onsite" ? "Custom Package Saved" : "Tonkeeper Payment Sent";

    const rows = [
      ["Booking Reference", `<span class="mono"><strong>${escapeHtml(booking.id)}</strong></span>`],
      ["Custom Package", escapeHtml(booking.services.join(", "))],
      ["Measured Specs", `<span class="mono" style="font-size: 0.78rem;">${escapeHtml(booking.specs)}</span>`],
      ["Schedule", `${escapeHtml(booking.date)} (${escapeHtml(booking.timeWindow)})`],
      ["Location", `${escapeHtml(booking.address)} (${escapeHtml(booking.area)})`],
      ["Customer", `${escapeHtml(booking.name)} &middot; ${escapeHtml(booking.contact)}`],
      ["Package Total", `<strong>${formatUsd(booking.totalUsd)}</strong>`],
      ["Payment Status", escapeHtml(booking.paymentStatus)],
      ["Loyalty Earned", `<strong style="color: var(--ink-success);">+${booking.pointsEarned} pts</strong>`]
    ];

    if (booking.holidayPlan) {
      rows.splice(3, 0, ["Holiday Light Plan", escapeHtml(booking.holidayPlan)]);
    }
    if (booking.paidTon > 0) {
      rows.splice(rows.length - 2, 0, ["Paid via Tonkeeper", `<span class="mono"><strong>${formatTon(booking.paidTon)}</strong></span>`]);
    }

    $("receipt-details").innerHTML = rows
      .map(([k, v]) => `<div class="receipt-row"><span>${k}</span><span style="text-align: right;">${v}</span></div>`)
      .join("");

    const summaryText =
      `Clean Portland Custom Package ${booking.id}\n` +
      `Services: ${booking.services.join(", ")}\n` +
      `Measurements: ${booking.specs}\n` +
      (booking.holidayPlan ? `Holiday Lights: ${booking.holidayPlan}\n` : "") +
      `When: ${booking.date} (${booking.timeWindow})\n` +
      `Address: ${booking.address}, ${booking.area}\n` +
      `Customer: ${booking.name} (${booking.contact})\n` +
      `Total: ${formatUsd(booking.totalUsd)} | ${booking.paymentStatus}` +
      (booking.notes ? `\nNotes: ${booking.notes}` : "");

    $("btn-receipt-sms").href = `sms:${CFG.BUSINESS.cellHref || CFG.BUSINESS.phoneHref}?&body=${encodeURIComponent(summaryText)}`;
    if ($("btn-receipt-tg") && CFG.TELEGRAM && CFG.TELEGRAM.BOT_USERNAME) {
      $("btn-receipt-tg").href = `https://t.me/${CFG.TELEGRAM.BOT_USERNAME}?start=${encodeURIComponent(booking.id)}`;
    }
    $("btn-receipt-email").href = `mailto:${CFG.BUSINESS.email}?subject=${encodeURIComponent(`Clean Portland Package ${booking.id}`)}&body=${encodeURIComponent(summaryText)}`;
    $("btn-receipt-copy").dataset.summary = summaryText;

    $("receipt-modal").classList.add("is-open");
  }

  async function handleCheckout() {
    showCheckoutError("");
    const q = computeQuote();
    const merchantWallet = getMerchantWallet();

    if (q.isTonPay && !state.connectedWallet) {
      if (state.tonConnectUI) await state.tonConnectUI.openModal();
      else showCheckoutError("TON Connect loads over HTTPS. Switch to 'Book Now, Pay On-Site' to test now.");
      return;
    }

    if (q.isTonPay && !merchantWallet) {
      switchTab("ton");
      showToast("Set your CleanPortland receiving wallet first.");
      return;
    }

    const validationError = validateForm();
    if (validationError) {
      showCheckoutError(validationError);
      triggerHaptic("error");
      return;
    }

    const bookingId = generateBookingId();
    const timeWin = CFG.TIME_WINDOWS.find((w) => w.id === state.timeWindowId) || CFG.TIME_WINDOWS[0];
    let txBoc = "";

    if (q.isTonPay) {
      const btn = $("btn-checkout");
      btn.disabled = true;
      btn.textContent = "Confirm in Tonkeeper...";
      try {
        const result = await state.tonConnectUI.sendTransaction({
          validUntil: Math.floor(Date.now() / 1000) + 300,
          messages: [{ address: merchantWallet, amount: tonToNanotons(q.dueNowTon) }]
        });
        txBoc = (result && result.boc) || "signed";
      } catch (err) {
        btn.disabled = false;
        renderCheckout();
        showCheckoutError((err && err.message) || "Transaction canceled in Tonkeeper.");
        triggerHaptic("error");
        return;
      }
      btn.disabled = false;
    }

    const redeemedPts = q.reward ? q.reward.points : 0;
    adjustLoyaltyPoints(q.pointsEarned - redeemedPts);
    state.appliedRewardId = null;

    const p = state.property;
    const holidayPlan = state.selectedServices.has("holiday_lighting")
      ? computeHolidayPrice().summary + (state.holiday.includeStorage ? " + Off-Season Storage" : "")
      : "";

    const booking = {
      id: bookingId,
      createdAt: new Date().toISOString(),
      services: q.items.map((i) => i.shortName),
      specs: `${p.stories}-Story · ${p.perimeterFt} ft roofline · ${p.roofSqFt.toLocaleString()} sq ft roof · ${p.windows} windows`,
      holidayPlan,
      date: $("input-date").value,
      timeWindow: `${timeWin.label} (${timeWin.range})`,
      area: $("input-area").value,
      address: $("input-address").value.trim(),
      name: $("input-name").value.trim(),
      contact: $("input-phone").value.trim(),
      notes: $("input-notes").value.trim(),
      totalUsd: q.finalTotalUsd,
      paidTon: q.isTonPay ? q.dueNowTon : 0,
      paymentMethod: state.paymentMethod,
      paymentStatus:
        state.paymentMethod === "ton_full"
          ? "Paid in Full (TON)"
          : state.paymentMethod === "ton_deposit"
            ? "25% Deposit Paid (TON)"
            : "Scheduled · Pay On-Site",
      txBoc,
      walletAddress: state.connectedWallet ? state.connectedWallet.address : "",
      pointsEarned: q.pointsEarned
    };

    saveBooking(booking);
    if (INV) {
      INV.consumeFromBooking(state.selectedServices, state.property, state.holiday, getHolidayFeet());
      renderSupplyOps();
    }
    triggerHaptic("success");
    renderCheckout();
    renderRewardsAndBookings();
    openReceiptModal(booking);
  }

  // ---------- Photo Design Studio, BOM & Weather Timeline ----------
  function getActivePhoto() {
    return state.photos.find((p) => p.id === state.activePhotoId) || state.photos[0] || null;
  }

  function getTotalPinCount() {
    return state.photos.reduce((sum, p) => sum + (p.pins ? p.pins.length : 0), 0);
  }

  async function loadWeatherForProperty(lat, lng) {
    if (!PLAN) return;
    if (!state.weather && typeof PLAN.buildFallbackWeather === "function") {
      state.weather = PLAN.buildFallbackWeather();
    }
    if (state.weather && $("weather-source-tag")) {
      $("weather-source-tag").textContent = state.weather.live
        ? "Live 7-Day Portland Forecast"
        : "PNW Forecast (Syncing Live...)";
      renderWeatherAndTimeline();
    }
    const forecast = await PLAN.fetchPortlandWeather(lat, lng);
    state.weather = forecast;
    if ($("weather-source-tag")) {
      $("weather-source-tag").textContent = forecast.live
        ? "Live 7-Day Portland Forecast"
        : "Typical PNW Forecast (Est.)";
    }
    renderWeatherAndTimeline();
  }

  function getCalibrationFeet() {
    if (!RULER) return 6;
    if (state.calPresetId === "custom") return Math.max(1, Number(state.calCustomFt) || 8);
    const preset = RULER.CALIBRATION_PRESETS.find((p) => p.id === state.calPresetId);
    return preset ? preset.feet : 6;
  }

  function renderPhotoStudio() {
    if (!PLAN) return;
    const isRuler = state.canvasMode === "ruler";

    // Mode switch & Google Street View controls
    $("btn-mode-pins").classList.toggle("is-active", !isRuler);
    $("btn-mode-ruler").classList.toggle("is-active", isRuler);
    $("pins-controls-wrap").hidden = isRuler;
    $("ruler-controls-wrap").hidden = !isRuler;
    $("pin-notes-list").hidden = isRuler;
    $("measure-results-list").hidden = !isRuler;

    const hasGoogleKey = Boolean(getGoogleMapsKey());
    $("btn-load-live-sv").hidden = !hasGoogleKey;
    const activePhoto = getActivePhoto();
    $("sv-rotate-group").hidden = !(hasGoogleKey && activePhoto && activePhoto.isLiveStreetView);

    // Pin palette
    $("pin-palette").innerHTML = PLAN.PIN_TYPES.map((pt) => {
      const on = pt.id === state.activePinTypeId;
      return `
        <button class="pin-type-btn ${on ? "is-active" : ""}" type="button" data-pin-type="${pt.id}">
          <span class="pin-dot" style="background: ${pt.color};"></span>
          <span>${escapeHtml(pt.short)}</span>
        </button>
      `;
    }).join("");

    $("pin-palette").querySelectorAll("[data-pin-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activePinTypeId = btn.dataset.pinType;
        renderPhotoStudio();
      });
    });

    // Ruler calibration presets & tool buttons
    if (RULER) {
      const calSelect = $("select-cal-preset");
      if (!calSelect.options.length) {
        calSelect.innerHTML = RULER.CALIBRATION_PRESETS.map(
          (cp) => `<option value="${cp.id}">${escapeHtml(cp.label)}</option>`
        ).join("");
      }
      calSelect.value = state.calPresetId;
      $("input-cal-custom-ft").hidden = state.calPresetId !== "custom";

      $("ruler-tool-palette").innerHTML = RULER.MEASURE_TOOLS.map((mt) => {
        const on = mt.id === state.rulerToolId;
        return `
          <button class="pin-type-btn ${on ? "is-active" : ""}" type="button" data-ruler-tool="${mt.id}">
            <span class="pin-dot" style="background: ${mt.color};"></span>
            <span>${escapeHtml(mt.label)}</span>
          </button>
        `;
      }).join("");

      $("ruler-tool-palette").querySelectorAll("[data-ruler-tool]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.rulerToolId = btn.dataset.rulerTool;
          state.pendingPoint = null;
          renderPhotoStudio();
        });
      });
    }

    // Thumbnails
    const thumbsEl = $("photo-thumbs");
    if (state.photos.length > 0) {
      thumbsEl.hidden = false;
      thumbsEl.innerHTML = state.photos.map((ph) => {
        const active = ph.id === (activePhoto && activePhoto.id);
        const count = isRuler ? ((ph.measurements && ph.measurements.length) || 0) : ((ph.pins && ph.pins.length) || 0);
        return `
          <button class="photo-thumb-btn ${active ? "is-active" : ""}" type="button" data-photo-id="${ph.id}">
            <img src="${ph.dataUrl}" alt="${escapeHtml(ph.label)}" />
            <span class="photo-thumb-label">${escapeHtml(ph.label)} (${count})</span>
          </button>
        `;
      }).join("");
      thumbsEl.querySelectorAll("[data-photo-id]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.activePhotoId = btn.dataset.photoId;
          state.pendingPoint = null;
          renderPhotoStudio();
        });
      });
    } else {
      thumbsEl.hidden = true;
    }

    const imgEl = $("photo-canvas-img");
    const emptyEl = $("photo-empty-prompt");
    const pinsLayer = $("photo-pins-layer");
    const notesList = $("pin-notes-list");
    const svgEl = $("photo-ruler-svg");
    const measureListEl = $("measure-results-list");

    if (!activePhoto) {
      imgEl.hidden = true;
      emptyEl.hidden = false;
      pinsLayer.innerHTML = "";
      notesList.innerHTML = "";
      if (svgEl) svgEl.innerHTML = "";
      measureListEl.innerHTML = "";
      return;
    }

    if (!activePhoto.measurements) activePhoto.measurements = [];
    if (!activePhoto.pins) activePhoto.pins = [];

    emptyEl.hidden = true;
    imgEl.hidden = false;
    imgEl.src = activePhoto.dataUrl;

    // Render SVG ruler lines in Ruler mode
    if (svgEl) {
      if (!isRuler) {
        svgEl.innerHTML = "";
      } else {
        const shapes = [];
        if (activePhoto.calibration) {
          const c = activePhoto.calibration;
          shapes.push(
            `<line x1="${c.p1.xPct}" y1="${c.p1.yPct}" x2="${c.p2.xPct}" y2="${c.p2.yPct}" stroke="#0098EA" stroke-width="0.9" stroke-dasharray="1.5 1" />`,
            `<circle cx="${c.p1.xPct}" cy="${c.p1.yPct}" r="1.2" fill="#0098EA" stroke="#ffffff" stroke-width="0.4" />`,
            `<circle cx="${c.p2.xPct}" cy="${c.p2.yPct}" r="1.2" fill="#0098EA" stroke="#ffffff" stroke-width="0.4" />`
          );
        }
        activePhoto.measurements.forEach((m) => {
          const meta = (RULER && RULER.MEASURE_TOOLS.find((t) => t.id === m.toolId)) || { color: "#16A34A" };
          shapes.push(
            `<line x1="${m.p1.xPct}" y1="${m.p1.yPct}" x2="${m.p2.xPct}" y2="${m.p2.yPct}" stroke="${meta.color}" stroke-width="1.1" />`,
            `<circle cx="${m.p1.xPct}" cy="${m.p1.yPct}" r="1.3" fill="${meta.color}" stroke="#ffffff" stroke-width="0.4" />`,
            `<circle cx="${m.p2.xPct}" cy="${m.p2.yPct}" r="1.3" fill="${meta.color}" stroke="#ffffff" stroke-width="0.4" />`
          );
        });
        if (state.pendingPoint) {
          shapes.push(
            `<circle cx="${state.pendingPoint.xPct}" cy="${state.pendingPoint.yPct}" r="1.6" fill="#FFE4A3" stroke="#12392B" stroke-width="0.5" />`
          );
        }
        svgEl.innerHTML = shapes.join("");
      }
    }

    // Ruler calibration badge & measured items list
    if (isRuler) {
      $("ruler-cal-badge").textContent = activePhoto.calibration
        ? `Scale Locked (${activePhoto.calibration.refFeet} ft ref) ✓`
        : state.pendingPoint
          ? "Tap 2nd end of reference object..."
          : "Step 1: Tap 2 ends of reference object";

      const hasMeasured = activePhoto.measurements.length > 0;
      $("btn-apply-measured-to-quote").hidden = !hasMeasured;

      if (!hasMeasured) {
        measureListEl.innerHTML = `<div class="section-hint">${activePhoto.calibration ? "Scale locked! Pick Tree Height, Bush / Hedge, or Gable above and tap 2 endpoints on the photo." : "Set scale with 2 taps on a known fence (6 ft) or door (6.7 ft), then measure any tree or bush!"}</div>`;
      } else {
        measureListEl.innerHTML = activePhoto.measurements.map((m, idx) => {
          const meta = (RULER && RULER.MEASURE_TOOLS.find((t) => t.id === m.toolId)) || { label: m.toolId, color: "#16A34A" };
          return `
            <div class="measure-row">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span class="pin-dot" style="background: ${meta.color}; width: 11px; height: 11px;"></span>
                <span><strong>#${idx + 1} ${escapeHtml(meta.label.replace(/^Measure /, ""))}:</strong> <span class="mono">${m.feet.toFixed(1)} ft</span> &mdash; ${escapeHtml(m.estimate.summary)}</span>
              </div>
              <button class="tool-btn" type="button" data-del-measure="${m.id}" aria-label="Remove measurement">&times;</button>
            </div>
          `;
        }).join("");

        measureListEl.querySelectorAll("[data-del-measure]").forEach((btn) => {
          btn.addEventListener("click", () => {
            activePhoto.measurements = activePhoto.measurements.filter((x) => x.id !== btn.dataset.delMeasure);
            renderPhotoStudio();
          });
        });
      }
    }

    // Pins layer (visible in Design Pins mode)
    pinsLayer.innerHTML = isRuler
      ? ""
      : activePhoto.pins.map((pin, idx) => {
          const meta = PLAN.PIN_TYPES.find((t) => t.id === pin.typeId) || PLAN.PIN_TYPES[0];
          return `
            <button
              class="photo-pin-marker"
              type="button"
              style="left: ${pin.xPct}%; top: ${pin.yPct}%; background: ${meta.color};"
              title="${escapeHtml(meta.label)}: ${escapeHtml(pin.note)}"
              data-remove-pin="${pin.id}"
            >${idx + 1}</button>
          `;
        }).join("");

    pinsLayer.querySelectorAll("[data-remove-pin]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const pinId = btn.dataset.removePin;
        activePhoto.pins = activePhoto.pins.filter((p) => p.id !== pinId);
        renderPhotoStudio();
        renderFullPlan();
        showToast("Removed pin.");
      });
    });

    if (activePhoto.pins.length === 0) {
      notesList.innerHTML = `<div class="section-hint">Click anywhere on the photo above to place design pins for our crew.</div>`;
    } else {
      notesList.innerHTML = activePhoto.pins.map((pin, idx) => {
        const meta = PLAN.PIN_TYPES.find((t) => t.id === pin.typeId) || PLAN.PIN_TYPES[0];
        return `
          <div class="pin-note-item">
            <span class="pin-dot" style="background: ${meta.color}; width: 12px; height: 12px;"></span>
            <strong>#${idx + 1} ${escapeHtml(meta.short)}</strong>
            <input class="pin-note-input" type="text" value="${escapeHtml(pin.note)}" data-edit-pin="${pin.id}" placeholder="Describe what you'd like here..." />
            <button class="tool-btn" type="button" data-del-pin="${pin.id}" aria-label="Remove pin">&times;</button>
          </div>
        `;
      }).join("");

      notesList.querySelectorAll("[data-edit-pin]").forEach((inp) => {
        inp.addEventListener("input", () => {
          const pin = activePhoto.pins.find((p) => p.id === inp.dataset.editPin);
          if (pin) pin.note = inp.value;
        });
      });

      notesList.querySelectorAll("[data-del-pin]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activePhoto.pins = activePhoto.pins.filter((p) => p.id !== btn.dataset.delPin);
          renderPhotoStudio();
          renderFullPlan();
        });
      });
    }
  }

  function renderWeatherAndTimeline() {
    if (!PLAN) return;
    const q = computeQuote();
    const bom = PLAN.buildDetailedBOM(q, state.property, state.holiday, computeHolidayPrice(), getTotalPinCount(), q.dispatch);

    // Weather strip
    const days = (state.weather && state.weather.days) || [];
    $("weather-strip").innerHTML = days.map((d) => `
      <div class="weather-day is-${d.status}" title="${escapeHtml(d.note)}">
        <div class="weather-day-name">${escapeHtml(d.dayLabel.split(",")[0])}</div>
        <div class="weather-day-temp">${d.highF}°/${d.lowF}°</div>
        <div class="weather-day-rain">${d.rainProb}% rain</div>
        <div style="font-size: 0.66rem; color: var(--ink-muted); margin-top: 2px;">${escapeHtml(d.status === "ideal" ? "Dry" : d.status === "hold" ? "Hold" : "Wet")}</div>
      </div>
    `).join("");

    // Life circumstances chips
    $("life-grid").innerHTML = PLAN.LIFE_CIRCUMSTANCES.map((lc) => {
      const on = state.lifeCircumstances.has(lc.id);
      return `
        <button class="life-chip ${on ? "is-active" : ""}" type="button" data-life-id="${lc.id}">
          <span class="service-check" aria-hidden="true">${on ? "&#10003;" : ""}</span>
          <div>
            <div class="life-chip-title">${escapeHtml(lc.label)}</div>
            <div class="life-chip-desc">${escapeHtml(lc.detail)}</div>
          </div>
        </button>
      `;
    }).join("");

    $("life-grid").querySelectorAll("[data-life-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.lifeId;
        if (state.lifeCircumstances.has(id)) state.lifeCircumstances.delete(id);
        else state.lifeCircumstances.add(id);
        $("deadline-picker-row").hidden = !state.lifeCircumstances.has("firm_deadline");
        renderWeatherAndTimeline();
      });
    });

    const timeline = PLAN.buildProjectTimeline(
      bom,
      q,
      state.weather,
      state.lifeCircumstances,
      state.targetDeadline,
      state.photos.length > 0,
      q.dispatch
    );

    $("timeline-headline").textContent = timeline.deadlineNote;
    $("timeline-span-badge").textContent = `~${timeline.totalCalendarSpanDays} day span · ${timeline.adjustedHours} hrs on-site`;

    $("timeline-list").innerHTML = timeline.phases.map((ph) => `
      <div class="timeline-phase">
        <div class="timeline-head">
          <span class="timeline-step">${escapeHtml(ph.step)}</span>
          <span class="timeline-dur">${escapeHtml(ph.duration)}</span>
        </div>
        <p class="timeline-desc">${escapeHtml(ph.detail)}</p>
      </div>
    `).join("");
  }

  function renderFullPlan() {
    if (!PLAN) return;
    const q = computeQuote();
    const bom = PLAN.buildDetailedBOM(q, state.property, state.holiday, computeHolidayPrice(), getTotalPinCount(), q.dispatch);

    $("bom-address-tag").textContent = state.property.address;
    $("bom-mat-total").textContent = formatUsd(bom.totalMaterialUsd);
    $("bom-lab-total").textContent = formatUsd(bom.totalLaborUsd);
    $("bom-hrs-total").textContent = `${bom.totalCrewHours} hrs (${bom.crewSize} crew)`;

    $("bom-materials-body").innerHTML = bom.materials.map((m) => `
      <tr>
        <td><strong>${escapeHtml(m.category)}:</strong> ${escapeHtml(m.item)}</td>
        <td class="mono" style="font-size: 0.76rem; color: var(--ink-muted); white-space: nowrap;">${escapeHtml(m.qty)}</td>
        <td class="bom-amt">${formatUsd(m.costUsd)}</td>
      </tr>
    `).join("");

    $("bom-labor-body").innerHTML = bom.labor.map((l) => `
      <tr>
        <td><strong>${escapeHtml(l.category)}:</strong> ${escapeHtml(l.item)}</td>
        <td class="mono" style="font-size: 0.76rem; color: var(--ink-muted); white-space: nowrap;">${l.hours} hrs</td>
        <td class="bom-amt">${l.costUsd > 0 ? formatUsd(l.costUsd) : "Included"}</td>
      </tr>
    `).join("");

    const totalsRows = [
      ["Materials + Crew Subtotal", formatUsd(q.subtotalUsd)],
      ...(q.bundleDiscountUsd ? [[q.bundleTier.label, `-${formatUsd(q.bundleDiscountUsd)}`]] : []),
      ...(q.seasonalDiscountUsd ? [["Spring & Fall Care Plan (10% off)", `-${formatUsd(q.seasonalDiscountUsd)}`]] : []),
      ...(q.travelFeeUsd ? [[`Extended Metro Dispatch (${q.dispatch.oneWayMiles} mi)`, `+${formatUsd(q.travelFeeUsd)}`]] : []),
      ...(q.tonDiscountUsd ? [[`Tonkeeper Savings (${CFG.TON.TON_DISCOUNT_PERCENT}% off)`, `-${formatUsd(q.tonDiscountUsd)}`]] : []),
      ...(q.loyaltyDiscountUsd ? [[q.reward.label, `-${formatUsd(q.loyaltyDiscountUsd)}`]] : []),
      ["Final Package Total (USD)", `<strong>${formatUsd(q.finalTotalUsd)}</strong>`],
      ["Tonkeeper Equivalent (TON)", `<strong class="mono" style="color: var(--ink-ton);">${formatTon(q.totalTon)}</strong>`]
    ];

    $("bom-totals-box").innerHTML = totalsRows
      .map(([k, v]) => `<div class="receipt-row"><span>${k}</span><span>${v}</span></div>`)
      .join("");

    renderWeatherAndTimeline();
  }

  function buildPlainTextFullPlan() {
    const q = computeQuote();
    const bom = PLAN.buildDetailedBOM(q, state.property, state.holiday, computeHolidayPrice(), getTotalPinCount(), q.dispatch);
    const tl = PLAN.buildProjectTimeline(bom, q, state.weather, state.lifeCircumstances, state.targetDeadline, state.photos.length > 0, q.dispatch);
    const p = state.property;

    const lines = [
      `CLEAN PORTLAND — FULL PROPERTY PLAN & COST SHEET`,
      `Address: ${p.address}`,
      `Measurements: ${p.stories}-Story | ${p.perimeterFt} ft roofline | ${p.roofSqFt} sq ft roof | ${p.windows} windows | ${p.drivewaySqFt} sq ft concrete`,
      ...(q.dispatch ? [`Dispatch & Traffic: ${q.dispatch.oneWayMiles} mi one-way (${q.dispatch.oneWayTrafficMins} min w/ ${q.dispatch.trafficLevel}) | Round-trip ${q.dispatch.roundTripMiles} mi | Travel Fee: ${q.travelFeeUsd ? formatUsd(q.travelFeeUsd) : "$0 (Local Core Zone)"}`] : []),
      ``,
      `MATERIALS (${formatUsd(bom.totalMaterialUsd)}):`,
      ...bom.materials.map((m) => `- ${m.category}: ${m.item} (${m.qty}) — ${formatUsd(m.costUsd)}`),
      ``,
      `CREW LABOR & DISPATCH (${formatUsd(bom.totalLaborUsd)}, ${bom.totalCrewHours} hrs on-site, ${bom.crewSize}-tech crew):`,
      ...bom.labor.map((l) => `- ${l.category}: ${l.item} (${l.hours} hrs) — ${l.costUsd > 0 ? formatUsd(l.costUsd) : "Included"}`),
      ``,
      `PACKAGE TOTAL: ${formatUsd(q.finalTotalUsd)} (${formatTon(q.totalTon)} via Tonkeeper)`,
      `ESTIMATED TIMELINE: ~${tl.totalCalendarSpanDays} calendar days (${tl.adjustedHours} hrs on-site)`,
      ...tl.phases.map((ph) => `- ${ph.step} [${ph.duration}]: ${ph.detail}`)
    ];

    const pinLines = [];
    state.photos.forEach((ph) => {
      ph.pins.forEach((pin, idx) => {
        const meta = PLAN.PIN_TYPES.find((t) => t.id === pin.typeId) || PLAN.PIN_TYPES[0];
        pinLines.push(`- [${ph.label} #${idx + 1} ${meta.label}]: ${pin.note || "Marked on photo"}`);
      });
    });
    if (pinLines.length) {
      lines.push(``, `PHOTO DESIGN PINS:`, ...pinLines);
    }
    return lines.join("\n");
  }

  // ---------- Real-Time Traffic, Drive Time & Dispatch Cost ----------
  function renderDispatchBar() {
    if (!DISP || !CFG.DISPATCH) return;
    const d = getDispatchEconomics();
    if (!d) return;

    $("dispatch-eta-summary").textContent =
      `${d.oneWayMiles} mi from HQ · ${d.oneWayTrafficMins} min each way (${d.roundTripTrafficMins} min round-trip)`;

    const tollText = d.roundTripTollUsd > 0
      ? `Tolls: $${d.roundTripTollUsd.toFixed(2)} round-trip (${d.tollInfo.corridorName})`
      : `Tolls: $0 (${(d.tollInfo && d.tollInfo.corridorName) || "No Tolls"})`;

    $("dispatch-cost-detail").textContent = d.withinFreeZone
      ? `Core Portland Zone (≤ ${CFG.DISPATCH.FREE_LOCAL_RADIUS_MILES} mi): $0 customer fee · ${tollText} · Internal dispatch budget: ${formatUsd(d.internalDispatchCostUsd)}`
      : `Dispatch & Tolls: +${formatUsd(d.customerTravelFeeUsd)} (${tollText}) · Internal dispatch budget: ${formatUsd(d.internalDispatchCostUsd)}`;

    if (d.cheapestFuel) {
      $("dispatch-fuel-detail").innerHTML =
        `<strong>Fuel Guard:</strong> Costed at max Portland price <span class="mono">$${d.highestFuelPrice.toFixed(2)}/gal</span> ($${d.budgetedFuelCostUsd.toFixed(2)}) &middot; ` +
        `<strong>Cheapest Fill-Up:</strong> ${escapeHtml(d.cheapestFuel.name)} (<span class="mono">~$${d.cheapestFuel.pricePerGal.toFixed(2)}/gal</span>, saves <span class="mono">$${d.fuelMarginSavedUsd.toFixed(2)}</span>/trip)`;
      $("link-cheapest-fuel").href = d.cheapestFuel.mapsUrl;
      $("link-cheapest-fuel").textContent = `Cheapest Fuel (~$${d.cheapestFuel.pricePerGal.toFixed(2)}) ↗`;
    } else {
      $("dispatch-fuel-detail").textContent = `Fuel costed at max Portland benchmark $${d.highestFuelPrice.toFixed(2)}/gal ($${d.budgetedFuelCostUsd.toFixed(2)}).`;
      $("link-cheapest-fuel").href = d.liveGasSearchUrl;
    }

    const pill = $("dispatch-traffic-pill");
    pill.textContent = d.trafficLevel;
    pill.className = `buy-signal ${d.trafficTone === "heavy" ? "is-buy_now" : d.trafficTone === "moderate" ? "is-wait" : "is-seasonal_deal"}`;

    $("link-traffic-route").href = DISP.buildGoogleMapsTrafficUrl(
      CFG.DISPATCH.HQ_ADDRESS,
      state.property.address,
      state.property.lat,
      state.property.lng
    );
  }

  async function loadDispatchRouteForProperty(prop) {
    if (!DISP || !CFG.DISPATCH || !prop) return;
    // Instant fallback render so UI never stalls
    state.routeRaw = DISP.buildFallbackRoute(CFG.DISPATCH.HQ_LAT, CFG.DISPATCH.HQ_LNG, prop.lat, prop.lng);
    renderDispatchBar();
    renderCheckout();

    const liveRoute = await DISP.calculateRoute(
      CFG.DISPATCH.HQ_LAT,
      CFG.DISPATCH.HQ_LNG,
      prop.lat,
      prop.lng,
      getGoogleMapsKey()
    );
    if (liveRoute) {
      state.routeRaw = liveRoute;
      renderDispatchBar();
      renderCheckout();
    }
  }

  // ---------- PortlandMaps Permits, County Title/Deed & RMLS Property Dossier ----------
  async function ingestPropertyRecords(prop) {
    if (!REC || !prop) return;
    $("dossier-status-badge").textContent = "Querying PortlandMaps GIS...";

    const existing = REC.getDossierByAddress(prop.address);
    const [taxlot, permits] = await Promise.all([
      REC.fetchPortlandTaxlot(prop.lat, prop.lng),
      REC.fetchPortlandPermits(prop.lat, prop.lng)
    ]);

    const countyPortal = REC.detectCountyPortal(taxlot && taxlot.county, prop.address);
    const insights = REC.analyzeExteriorInsights(taxlot, permits);

    // If no polygon footprint was returned, refine property size from official County Assessor bldgSqFt
    if (!prop.polygon && taxlot && taxlot.bldgSqFt > 350 && state.property.address === prop.address) {
      const estStories = taxlot.bldgSqFt > 1950 ? 2 : 1;
      const footprintSqFt = Math.round(estStories > 1 ? taxlot.bldgSqFt * 0.62 : taxlot.bldgSqFt);
      const perimeterFt = Math.max(90, Math.round(Math.sqrt(footprintSqFt) * 4.25));
      const roofSqFt = Math.round(footprintSqFt * 1.14);
      const windows = PM.estimateWindowsFromFootprint(perimeterFt, estStories);
      const drivewaySqFt = PM.estimateDrivewaySqFt(footprintSqFt);
      state.property = {
        ...state.property,
        stories: estStories,
        footprintSqFt,
        perimeterFt,
        roofSqFt,
        windows,
        drivewaySqFt,
        remodelSqFt: Math.max(400, Math.round(footprintSqFt * 0.45)),
        source: "County Assessor Bldg SqFt + Satellite"
      };
      $("scan-source-badge").textContent = state.property.source;
      $("scan-status-text").textContent = `Measured ${state.property.address}: ${perimeterFt} ft roofline · ${roofSqFt.toLocaleString()} sq ft roof · ~${windows} windows`;
      renderPropertyMetrics();
      renderStoryTiers();
      renderServices();
      renderHolidayDesigner();
      renderCheckout();
    }

    const dossier = REC.upsertDossier({
      address: prop.address,
      lat: prop.lat,
      lng: prop.lng,
      measurements: {
        stories: state.property.stories,
        perimeterFt: state.property.perimeterFt,
        roofSqFt: state.property.roofSqFt,
        windows: state.property.windows,
        drivewaySqFt: state.property.drivewaySqFt
      },
      countyName: countyPortal.name,
      taxlot: taxlot || (existing && existing.taxlot) || null,
      permits: permits.length ? permits : ((existing && existing.permits) || []),
      insights
    });

    renderPropertyDossier(dossier, countyPortal, Boolean(taxlot || permits.length));
  }

  function renderPropertyDossier(dossier, countyPortal, liveHit) {
    if (!REC || !dossier) return;
    const t = dossier.taxlot;
    const permits = dossier.permits || [];
    const portal = countyPortal || REC.detectCountyPortal(t && t.county, dossier.address);

    $("dossier-status-badge").textContent = liveHit
      ? `Live PortlandMaps · ${portal.name}`
      : `Dossier Saved · ${portal.name}`;

    const facts = [
      ["County Jurisdiction", portal.name],
      ["Record Owner / Occupancy", t && t.ownerName ? `${t.ownerName} (${t.occupancy})` : "Click County Assessor link below"],
      ["Year Built & Type", t && t.yearBuilt ? `${t.yearBuilt}${t.propertyType ? ` · ${t.propertyType}` : ""}` : "Verify on PortlandMaps"],
      ["Assessor Bldg / Lot", t && (t.bldgSqFt || t.lotSqFt) ? `${t.bldgSqFt ? t.bldgSqFt.toLocaleString() + " sq ft" : "—"} / ${t.lotSqFt ? t.lotSqFt.toLocaleString() + " sq ft lot" : "—"}` : `${state.property.roofSqFt.toLocaleString()} sq ft est.`],
      ["Last Sale / Deed Date", t && t.lastSaleDate ? `${t.lastSaleDate}${t.lastSalePrice ? ` (${formatUsd(t.lastSalePrice)})` : ""}` : "Check County Recorder"],
      ["Taxlot / Market Value", t && (t.propertyId || t.totalMarketValue) ? `${t.propertyId ? "#" + t.propertyId : ""}${t.totalMarketValue ? ` · ${formatUsd(t.totalMarketValue)}` : ""}` : "Public record link below"]
    ];

    $("dossier-facts").innerHTML = facts
      .map(([k, v]) => `<div class="dossier-fact"><div class="dossier-fact-label">${escapeHtml(k)}</div><div class="dossier-fact-val">${escapeHtml(v)}</div></div>`)
      .join("");

    $("dossier-insights").innerHTML = (dossier.insights || [])
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join("");

    $("dossier-permit-count").textContent = String(permits.length);
    if (permits.length === 0) {
      $("dossier-permit-list").innerHTML = `
        <div class="permit-row" style="color: var(--ink-muted);">
          No City of Portland BDS permits returned at these coordinates (or property is outside City of Portland limits / offline preview). Open <strong>PortlandMaps</strong> or <strong>${escapeHtml(portal.name)}</strong> below to verify full historical permits.
        </div>
      `;
    } else {
      $("dossier-permit-list").innerHTML = permits.slice(0, 20).map((pm) => `
        <div class="permit-row">
          <div class="permit-top">
            <strong>${escapeHtml(pm.type)} <span class="mono" style="color: var(--ink-muted); font-weight: 500;">${escapeHtml(pm.permitNumber)}</span></strong>
            <span class="mono" style="font-size: 0.72rem; color: var(--ink-ton);">${escapeHtml(pm.issuedDate || pm.finaledDate || "On file")} &middot; ${escapeHtml(pm.status)}</span>
          </div>
          <div style="color: var(--ink-secondary);">${escapeHtml(pm.description)}${pm.valuation ? ` &middot; <strong>${formatUsd(pm.valuation)}</strong>` : ""}</div>
        </div>
      `).join("");
    }

    $("dossier-portal-links").innerHTML = `
      <a class="tool-btn" href="${REC.buildPortlandMapsUrl(dossier.address)}" target="_blank" rel="noopener noreferrer">PortlandMaps Permits &nearr;</a>
      <a class="tool-btn" href="${portal.assessorUrl}" target="_blank" rel="noopener noreferrer">${escapeHtml(portal.name.split(",")[0])} Assessor &nearr;</a>
      <a class="tool-btn" href="${portal.recorderUrl}" target="_blank" rel="noopener noreferrer">County Deeds &amp; Title &nearr;</a>
      <a class="tool-btn" href="${REC.buildPublicListingSearchUrl(dossier.address)}" target="_blank" rel="noopener noreferrer">RMLS / Listing Lookup &nearr;</a>
    `;

    $("input-rmls-notes").value = dossier.rmlsNotes || "";
    $("input-deed-notes").value = dossier.deedNotes || "";
    $("dossier-archive-count").textContent = String(REC.loadDossiers().length);
  }

  function renderMarginMonitor(q) {
    const revEl = $("ops-margin-rev");
    if (!revEl) return;
    const quote = q || computeQuote();
    const minPct = (CFG.MARGINS && CFG.MARGINS.MIN_GROSS_MARGIN_PCT) || 52;
    const bonusFuel = quote.dispatch ? quote.dispatch.fuelMarginSavedUsd : 0;

    revEl.textContent = formatUsd(quote.finalTotalUsd);
    $("ops-margin-cogs").textContent = formatUsd(quote.cogs.totalDirectCogsUsd);
    $("ops-margin-profit").textContent = formatUsd(quote.grossProfitUsd);
    $("ops-margin-pct").textContent = `${quote.grossMarginPct.toFixed(1)}%`;

    const badge = $("ops-margin-badge");
    if (quote.marginFloorAdjustmentUsd > 0) {
      badge.textContent = `${quote.grossMarginPct.toFixed(1)}% · Floor Enforced ✓`;
      badge.className = "buy-signal is-wait";
    } else {
      badge.textContent = `${quote.grossMarginPct.toFixed(1)}% · >50% Protected ✓`;
      badge.className = "buy-signal is-seasonal_deal";
    }

    $("ops-margin-note").textContent =
      `Direct COGS breakdown: Materials ${formatUsd(quote.cogs.directMaterialsUsd)} (incl. +50% / ${quote.cogs.materialsMultiplier}x safety buffer) + Field Crew ${formatUsd(quote.cogs.directCrewLaborUsd)} (${quote.cogs.directCrewHours} hrs) + Dispatch/Max-Fuel/Tolls ${formatUsd(quote.cogs.directDispatchUsd)}. ` +
      `Auto-floor locked at ≥ ${minPct}% gross margin (min protected quote ${formatUsd(quote.minProtectedPriceUsd)}).` +
      (bonusFuel > 0 ? ` Filling up at ${quote.dispatch.cheapestFuel.name} adds +$${bonusFuel.toFixed(2)} bonus margin.` : "");
  }

  // ---------- Automatic Inventory Watcher & Smart Buying Engine ----------
  function renderSupplyOps() {
    if (!INV) return;
    renderMarginMonitor();
    const items = INV.loadInventory();
    const rules = INV.loadRules();
    const pos = INV.loadPOs();
    const analyses = items.map((item) => INV.analyzeItem(item, rules));
    const triggers = analyses.filter((a) => a.shouldOrder);
    const potentialSavings = analyses.reduce((sum, a) => sum + (a.shouldOrder ? a.estSavings : 0), 0);

    // Sync guardrail controls
    $("toggle-autobuy-enabled").checked = rules.enabled;
    $("toggle-seasonal-bulk").checked = rules.preferBulkSeasonal;
    $("input-max-po-spend").value = rules.maxPoSpendUsd;
    $("select-approval-mode").value = rules.approvalMode;

    // KPIs & header alert badge
    $("ops-kpi-skus").textContent = String(items.length);
    $("ops-kpi-triggers").textContent = String(triggers.length);
    $("ops-kpi-savings").textContent = formatUsd(potentialSavings);
    $("ops-kpi-pos").textContent = String(pos.length);

    const alertBadge = $("nav-ops-alert");
    if (triggers.length > 0 && rules.enabled) {
      alertBadge.textContent = String(triggers.length);
      alertBadge.hidden = false;
    } else {
      alertBadge.hidden = true;
    }

    // SKU list
    $("inv-list").innerHTML = analyses.map((a) => {
      const it = a.item;
      const supplierHtml = [...it.suppliers]
        .sort((x, y) => x.price - y.price)
        .map((s, idx) => `
          <a class="supplier-pill ${idx === 0 ? "is-best" : ""}" href="${s.url}" target="_blank" rel="noopener noreferrer">
            <span>${escapeHtml(s.name)}</span>
            <span class="mono">$${s.price.toFixed(2)}</span>
            <span style="opacity: 0.7;">(${s.shippingDays}d)</span>
          </a>
        `)
        .join("");

      return `
        <article class="inv-card">
          <div class="inv-head">
            <div>
              <div class="inv-cat">${escapeHtml(it.category)} &middot; Target &le; <span class="mono">$${it.targetPrice.toFixed(2)}/${escapeHtml(it.unit.replace(/es$/, "").replace(/s$/, ""))}</span></div>
              <div class="inv-title">${escapeHtml(it.name)}</div>
            </div>
            <span class="buy-signal is-${a.signal}">${escapeHtml(a.signalLabel)}</span>
          </div>

          <div class="inv-metrics">
            <span>
              Available: <strong class="mono">${a.available} ${escapeHtml(it.unit)}</strong>
              ${it.reserved > 0 ? `<span style="color: var(--ink-cedar);">(${it.reserved} reserved)</span>` : ""}
              &middot; Min: <span class="mono">${it.reorderPoint}</span>
            </span>
            <div class="stepper-controls">
              <button class="step-btn" type="button" data-inv-id="${it.id}" data-inv-delta="-1" aria-label="Decrease stock">&minus;</button>
              <button class="step-btn" type="button" data-inv-id="${it.id}" data-inv-delta="1" aria-label="Increase stock">+</button>
            </div>
          </div>

          <div style="font-size: 0.8rem; color: var(--ink-secondary);">${escapeHtml(a.timingReason)}</div>

          <div class="supplier-pills">${supplierHtml}</div>
        </article>
      `;
    }).join("");

    $("inv-list").querySelectorAll("[data-inv-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.invId;
        const delta = Number(btn.dataset.invDelta);
        const list = INV.loadInventory();
        const found = list.find((i) => i.id === id);
        if (found) {
          found.onHand = Math.max(0, Number((found.onHand + delta).toFixed(1)));
          INV.saveInventory(list);
          renderSupplyOps();
        }
      });
    });

    // Purchase orders list
    const poEl = $("po-list");
    if (!pos.length) {
      poEl.innerHTML = `<div class="empty-state" style="padding: 20px;">No Purchase Orders generated yet. Click <strong>Generate Smart Purchase Order Now</strong> when buy triggers are active.</div>`;
    } else {
      poEl.innerHTML = pos.map((po, idx) => `
        <article class="po-card">
          <div class="history-head">
            <strong class="mono">${escapeHtml(po.id)}</strong>
            <span class="status-chip">${escapeHtml(po.status)}</span>
          </div>
          <div style="margin-bottom: 6px; color: var(--ink-secondary);">
            ${po.lines.map((l) => `${l.qty} ${escapeHtml(l.unit)} ${escapeHtml(l.name.split("(")[0].trim())} @ <strong>${escapeHtml(l.supplier)}</strong> ($${l.lineTotal.toFixed(2)})`).join("<br/>")}
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; padding-top: 6px; border-top: 1px solid var(--border-light);">
            <span>Total: <strong class="mono">$${po.totalUsd.toFixed(2)}</strong> &middot; Saved <strong style="color: var(--ink-success);">$${po.totalSavedUsd.toFixed(2)}</strong></span>
            <button class="tool-btn" type="button" data-po-csv="${idx}">Download CSV</button>
          </div>
        </article>
      `).join("");

      poEl.querySelectorAll("[data-po-csv]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const po = pos[Number(btn.dataset.poCsv)];
          if (!po) return;
          const csv = INV.exportPoCsv(po);
          const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = `${po.id}.csv`;
          link.click();
          URL.revokeObjectURL(url);
          showToast(`Exported ${po.id}.csv`);
        });
      });
    }
  }

  // ---------- Tab Navigation ----------
  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      const active = btn.dataset.tab === tabId;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("is-active", panel.id === `panel-${tabId}`);
    });
    if (tabId === "book" && state.mapController) {
      state.mapController.invalidateSize();
    }
    if (tabId === "plan") {
      renderPhotoStudio();
      renderFullPlan();
    }
    if (tabId === "ops") {
      renderSupplyOps();
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------- Event Wiring ----------
  function bindEvents() {
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Address scan form + real-time autocomplete dropdown
    const scanInput = $("input-scan-address");
    const suggestBox = $("address-suggestions");
    let suggestTimer = null;
    let suggestSeq = 0;
    let currentSuggestions = [];
    let activeSuggestIdx = -1;

    const cancelSuggestions = () => {
      window.clearTimeout(suggestTimer);
      suggestSeq += 1;
      currentSuggestions = [];
      activeSuggestIdx = -1;
      hideAddressSuggestions();
    };

    const renderSuggestionList = () => {
      if (!suggestBox || !scanInput) return;
      if (!currentSuggestions.length) {
        hideAddressSuggestions();
        return;
      }
      suggestBox.innerHTML = currentSuggestions.map((item, idx) => `
        <button
          class="address-suggestion-item ${idx === activeSuggestIdx ? "is-active" : ""}"
          type="button"
          role="option"
          aria-selected="${idx === activeSuggestIdx}"
          data-suggest-idx="${idx}"
        >
          <span>${escapeHtml(item.text)}</span>
          <span class="address-suggestion-pin" aria-hidden="true">&#128205;</span>
        </button>
      `).join("");
      suggestBox.hidden = false;
      scanInput.setAttribute("aria-expanded", "true");

      suggestBox.querySelectorAll("[data-suggest-idx]").forEach((btn) => {
        btn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          const picked = currentSuggestions[Number(btn.dataset.suggestIdx)];
          if (!picked) return;
          scanInput.value = picked.text;
          cancelSuggestions();
          scanEnteredAddress(picked.rawText || picked.text, picked.magicKey);
        });
      });
    };

    scanInput.addEventListener("input", () => {
      const val = scanInput.value.trim();
      window.clearTimeout(suggestTimer);
      activeSuggestIdx = -1;
      if (val.length < 3 || typeof PM.suggestAddresses !== "function") {
        cancelSuggestions();
        return;
      }
      const seq = ++suggestSeq;
      suggestTimer = window.setTimeout(async () => {
        const list = await PM.suggestAddresses(val);
        if (seq !== suggestSeq) return;
        currentSuggestions = list;
        renderSuggestionList();
      }, 220);
    });

    scanInput.addEventListener("keydown", (e) => {
      if (!currentSuggestions.length || suggestBox.hidden) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        activeSuggestIdx = (activeSuggestIdx + 1) % currentSuggestions.length;
        renderSuggestionList();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        activeSuggestIdx = (activeSuggestIdx - 1 + currentSuggestions.length) % currentSuggestions.length;
        renderSuggestionList();
      } else if (e.key === "Escape") {
        cancelSuggestions();
      } else if (e.key === "Enter" && activeSuggestIdx >= 0) {
        e.preventDefault();
        const picked = currentSuggestions[activeSuggestIdx];
        scanInput.value = picked.text;
        cancelSuggestions();
        scanEnteredAddress(picked.rawText || picked.text, picked.magicKey);
      }
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".address-autocomplete-wrap")) {
        cancelSuggestions();
      }
    });

    $("address-scan-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if (activeSuggestIdx >= 0 && currentSuggestions[activeSuggestIdx]) {
        const picked = currentSuggestions[activeSuggestIdx];
        scanInput.value = picked.text;
        cancelSuggestions();
        scanEnteredAddress(picked.rawText || picked.text, picked.magicKey);
        return;
      }
      cancelSuggestions();
      scanEnteredAddress(scanInput.value);
    });

    // Satellite trace toolbar
    $("btn-toggle-trace").addEventListener("click", () => {
      state.property.isTracing = !state.property.isTracing;
      $("btn-toggle-trace").classList.toggle("is-active", state.property.isTracing);
      $("btn-toggle-trace").textContent = state.property.isTracing ? "Tracing Active (Click Map)" : "Trace Roofline / Lights";
      if (state.mapController) state.mapController.setTraceMode(state.property.isTracing);
      if (state.property.isTracing) {
        showToast("Click points along your roofline on the satellite photo to measure linear feet.");
      }
    });

    $("btn-trace-undo").addEventListener("click", () => {
      if (state.mapController) state.mapController.undoTracePoint();
    });

    $("btn-trace-clear").addEventListener("click", () => {
      if (state.mapController) state.mapController.clearTrace();
      if (state.holiday.zoneId === "custom_trace") state.holiday.zoneId = "front";
      renderServices();
      renderHolidayDesigner();
      renderCheckout();
    });

    // Editable property metric steppers
    document.querySelectorAll("[data-metric]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.metric;
        const delta = Number(btn.dataset.delta);
        const mins = { perimeterFt: 60, roofSqFt: 600, windows: 4, drivewaySqFt: 150 };
        const maxs = { perimeterFt: 900, roofSqFt: 12000, windows: 120, drivewaySqFt: 8000 };
        state.property[key] = Math.min(maxs[key], Math.max(mins[key], state.property[key] + delta));
        triggerHaptic("light");
        renderPropertyMetrics();
        renderServices();
        renderHolidayDesigner();
        renderCheckout();
      });
    });

    // Holiday add-on steppers
    document.querySelectorAll("[data-hol]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.hol;
        const delta = Number(btn.dataset.delta);
        const maxs = { trees: 20, bushes: 30, ridgeFt: 240, walkwayFt: 240 };
        state.holiday[key] = Math.min(maxs[key] || 30, Math.max(0, (state.holiday[key] || 0) + delta));
        triggerHaptic("light");
        renderServices();
        renderHolidayDesigner();
        renderCheckout();
      });
    });

    $("holiday-storage-toggle").addEventListener("change", (e) => {
      state.holiday.includeStorage = Boolean(e.target.checked);
      renderServices();
      renderHolidayDesigner();
      renderCheckout();
    });

    $("btn-quick-holiday").addEventListener("click", () => {
      state.selectedServices.add("holiday_lighting");
      renderServices();
      renderHolidayDesigner();
      renderCheckout();
      $("holiday-designer").scrollIntoView({ behavior: "smooth", block: "center" });
    });

    $("seasonal-plan-toggle").addEventListener("change", (e) => {
      state.seasonalPlan = Boolean(e.target.checked);
      renderCheckout();
    });

    document.querySelectorAll(".pay-option").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.paymentMethod = btn.dataset.pay;
        showCheckoutError("");
        renderCheckout();
      });
    });

    $("btn-checkout").addEventListener("click", handleCheckout);
    $("btn-open-full-plan").addEventListener("click", () => switchTab("plan"));
    $("btn-plan-to-checkout").addEventListener("click", () => switchTab("book"));
    if ($("btn-mobile-bag-jump")) {
      $("btn-mobile-bag-jump").addEventListener("click", () => {
        switchTab("book");
        const aside = $("checkout-aside");
        if (aside) aside.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    $("btn-open-wallet-setup").addEventListener("click", () => switchTab("ton"));
    $("btn-new-booking-shortcut").addEventListener("click", () => switchTab("book"));
    $("btn-open-streetview-ruler").addEventListener("click", () => {
      state.canvasMode = "ruler";
      state.pendingPoint = null;
      switchTab("plan");
      showToast("Upload a Street View screenshot or yard photo, set scale with 2 taps, then measure trees & bushes!");
    });

    // Canvas mode toggle (Design Pins vs Street View & Tree/Bush Ruler)
    document.querySelectorAll("[data-canvas-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.canvasMode = btn.dataset.canvasMode;
        state.pendingPoint = null;
        renderPhotoStudio();
      });
    });

    $("select-cal-preset").addEventListener("change", (e) => {
      state.calPresetId = e.target.value;
      renderPhotoStudio();
    });

    $("input-cal-custom-ft").addEventListener("change", (e) => {
      state.calCustomFt = Math.max(1, Number(e.target.value) || 8);
    });

    // Live Google Street View loader + 45-degree heading rotation (when Google Maps key is active)
    const loadLiveStreetViewPhoto = (heading) => {
      const gKey = getGoogleMapsKey();
      if (!gKey || !RULER) return;
      state.svHeading = ((heading % 360) + 360) % 360;
      const url = RULER.buildStreetViewHeadingUrl(state.property.lat, state.property.lng, state.svHeading, gKey);
      let existing = state.photos.find((p) => p.id === "live_streetview");
      if (existing) {
        existing.dataUrl = url;
        existing.label = `Street View (${state.svHeading}°)`;
        existing.calibration = null;
        existing.measurements = [];
      } else {
        state.photos.unshift({
          id: "live_streetview",
          label: `Street View (${state.svHeading}°)`,
          dataUrl: url,
          isLiveStreetView: true,
          pins: [],
          calibration: null,
          measurements: []
        });
      }
      state.activePhotoId = "live_streetview";
      state.canvasMode = "ruler";
      state.rulerToolId = "calibrate";
      state.pendingPoint = null;
      renderPhotoStudio();
    };

    $("btn-load-live-sv").addEventListener("click", () => loadLiveStreetViewPhoto(state.svHeading));
    $("btn-sv-rot-left").addEventListener("click", () => loadLiveStreetViewPhoto(state.svHeading - 45));
    $("btn-sv-rot-right").addEventListener("click", () => loadLiveStreetViewPhoto(state.svHeading + 45));

    // Apply all measured trees, bushes & gables straight into Holiday Light Quote & BOM
    $("btn-apply-measured-to-quote").addEventListener("click", () => {
      const active = getActivePhoto();
      if (!active || !active.measurements || !active.measurements.length) return;

      let treeUnits = 0;
      let bushNets = 0;
      let ridgeFeet = 0;
      active.measurements.forEach((m) => {
        if (m.toolId === "tree") treeUnits += Math.round(m.estimate.estTreeUnits || 1);
        else if (m.toolId === "bush") bushNets += (m.estimate.nets || 1);
        else if (m.toolId === "gable") ridgeFeet += Math.round(m.feet);
      });

      state.selectedServices.add("holiday_lighting");
      if (treeUnits > 0) state.holiday.trees = Math.min(20, treeUnits);
      if (bushNets > 0) state.holiday.bushes = Math.min(30, bushNets);
      if (ridgeFeet > 0) state.holiday.ridgeFt = Math.min(240, state.holiday.ridgeFt + ridgeFeet);

      renderServices();
      renderHolidayDesigner();
      renderCheckout();
      triggerHaptic("success");
      showToast(`Applied measured items to Holiday Quote (${treeUnits} tree wrap(s), ${bushNets} bush net(s)${ridgeFeet ? `, +${ridgeFeet} ft gables` : ""})!`);
    });

    // Photo Design Studio events (dedicated rear-camera capture + multi-photo library upload)
    function handlePropertyPhotoFiles(fileList, autoSwitchToPlan = false) {
      const files = Array.from(fileList || []);
      if (!files.length) return;
      if (autoSwitchToPlan) switchTab("plan");
      files.forEach((file, i) => {
        const reader = new FileReader();
        reader.onload = () => {
          const newId = `photo_${Date.now()}_${i}`;
          state.photos.push({
            id: newId,
            label: file.name.replace(/\.[^.]+$/, "").slice(0, 22) || `Property Photo ${state.photos.length + 1}`,
            dataUrl: reader.result,
            pins: [],
            calibration: null,
            measurements: []
          });
          state.activePhotoId = newId;
          state.pendingPoint = null;
          if (state.canvasMode === "ruler") state.rulerToolId = "calibrate";
          renderPhotoStudio();
          renderFullPlan();
          showToast(state.canvasMode === "ruler" ? "Photo loaded! Tap 2 ends of a fence or door to set scale." : "Photo added! Tap anywhere on it to place design pins.");
        };
        reader.readAsDataURL(file);
      });
    }

    ["input-property-photo", "input-camera-photo", "input-quick-camera-photo"].forEach((id) => {
      const inputEl = $(id);
      if (!inputEl) return;
      inputEl.addEventListener("change", (e) => {
        handlePropertyPhotoFiles(e.target.files, id === "input-quick-camera-photo");
        e.target.value = "";
      });
    });

    $("btn-load-sample-photo").addEventListener("click", () => {
      const existing = state.photos.find((p) => p.id === "sample_front");
      if (!existing) {
        state.photos.unshift({
          id: "sample_front",
          label: "Sample Front Facade",
          dataUrl: "assets/hero-portland.jpg",
          pins: [
            { id: "p1", xPct: 48, yPct: 34, typeId: "holiday_lights", note: "Warm White C9s along main gable & porch fascia" }
          ],
          calibration: null,
          measurements: []
        });
      }
      state.activePhotoId = "sample_front";
      state.pendingPoint = null;
      renderPhotoStudio();
      renderFullPlan();
    });

    $("btn-clear-photo-pins").addEventListener("click", () => {
      const active = getActivePhoto();
      if (!active) return;
      if (state.canvasMode === "ruler") {
        active.calibration = null;
        active.measurements = [];
        state.pendingPoint = null;
        state.rulerToolId = "calibrate";
        showToast("Cleared scale & measurements on this photo.");
      } else {
        active.pins = [];
        showToast("Cleared pins on this photo.");
      }
      renderPhotoStudio();
      renderFullPlan();
    });

    $("photo-canvas-wrap").addEventListener("click", (e) => {
      const active = getActivePhoto();
      if (!active) return;
      if (e.target.closest("[data-remove-pin]")) return;
      const rect = $("photo-canvas-img").getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const xPct = Math.max(1, Math.min(99, Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(2))));
      const yPct = Math.max(1, Math.min(99, Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(2))));

      if (state.canvasMode === "ruler" && RULER) {
        if (!state.pendingPoint) {
          if (state.rulerToolId !== "calibrate" && !active.calibration) {
            state.rulerToolId = "calibrate";
            showToast("Set scale first: tap both ends of a known fence (6 ft) or door (6.7 ft).");
          }
          state.pendingPoint = { xPct, yPct };
          renderPhotoStudio();
          return;
        }

        const p1 = state.pendingPoint;
        const p2 = { xPct, yPct };
        state.pendingPoint = null;
        const distPx = RULER.pixelDistance(p1, p2, rect.width, rect.height);
        if (distPx < 6) {
          showToast("Tap two distinct points further apart.");
          renderPhotoStudio();
          return;
        }

        if (state.rulerToolId === "calibrate" || !active.calibration) {
          const refFeet = getCalibrationFeet();
          active.calibration = {
            p1,
            p2,
            refFeet,
            pxPerFoot: distPx / refFeet,
            refWidth: rect.width,
            refHeight: rect.height
          };
          state.rulerToolId = "tree";
          triggerHaptic("success");
          showToast(`Scale locked (${refFeet} ft)! Now tap bottom-to-top of any tree or across any bush.`);
          renderPhotoStudio();
          return;
        }

        // Adjust scale proportionally if image resized since calibration
        const scaleRatio = rect.width / (active.calibration.refWidth || rect.width);
        const effPxPerFt = active.calibration.pxPerFoot * scaleRatio;
        const feet = Math.max(0.5, Number((distPx / effPxPerFt).toFixed(1)));
        const estimate = RULER.estimateHolidayLightMaterials(state.rulerToolId, feet);

        active.measurements.push({
          id: `meas_${Date.now()}`,
          toolId: state.rulerToolId,
          p1,
          p2,
          feet,
          estimate
        });
        triggerHaptic("success");
        showToast(`Measured ${estimate.summary}`);
        renderPhotoStudio();
        return;
      }

      const meta = PLAN.PIN_TYPES.find((t) => t.id === state.activePinTypeId) || PLAN.PIN_TYPES[0];
      active.pins.push({
        id: `pin_${Date.now()}`,
        xPct: Math.round(xPct),
        yPct: Math.round(yPct),
        typeId: meta.id,
        note: `${meta.label} — click to customize note`
      });
      triggerHaptic("light");
      renderPhotoStudio();
      renderFullPlan();
    });

    $("input-target-deadline").addEventListener("change", (e) => {
      state.targetDeadline = e.target.value;
      renderWeatherAndTimeline();
    });

    $("btn-print-plan").addEventListener("click", () => {
      window.print();
    });

    $("btn-copy-full-plan").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(buildPlainTextFullPlan());
        showToast("Full materials, cost sheet & weather timeline copied!");
      } catch (_) {
        showToast("Unable to access clipboard.");
      }
    });

    // Owner TON wallet setup
    $("btn-save-merchant-wallet").addEventListener("click", () => {
      const val = $("input-merchant-wallet").value.trim();
      if (!isValidTonAddress(val)) {
        showToast("Please paste a valid 48-character TON address (starts with UQ or EQ).");
        return;
      }
      localStorage.setItem(STORAGE_KEYS.MERCHANT_WALLET, val);
      renderSetupStatus();
      renderCheckout();
      showToast("CleanPortland receiving wallet saved!");
    });

    $("btn-use-connected-wallet").addEventListener("click", async () => {
      if (!state.connectedWallet) {
        if (state.tonConnectUI) await state.tonConnectUI.openModal();
        else showToast("Connect Tonkeeper first.");
        return;
      }
      $("input-merchant-wallet").value = state.connectedWallet.address;
      localStorage.setItem(STORAGE_KEYS.MERCHANT_WALLET, state.connectedWallet.address);
      renderSetupStatus();
      renderCheckout();
      showToast("Connected Tonkeeper address set as receiving wallet!");
    });

    $("btn-clear-merchant-wallet").addEventListener("click", () => {
      localStorage.removeItem(STORAGE_KEYS.MERCHANT_WALLET);
      $("input-merchant-wallet").value = CFG.TON.MERCHANT_WALLET || "";
      renderSetupStatus();
      renderCheckout();
      showToast("Reset to config.js wallet.");
    });

    $("btn-copy-config-snippet").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText($("config-snippet").textContent);
        showToast("Copied line for config.js!");
      } catch (_) {
        showToast("Select and copy the snippet above.");
      }
    });

    // Optional Google Maps API key setup
    $("btn-save-google-key").addEventListener("click", () => {
      const key = $("input-google-api-key").value.trim();
      if (key.length < 15) {
        showToast("Enter a valid Google Maps API key.");
        return;
      }
      localStorage.setItem(STORAGE_KEYS.GOOGLE_KEY, key);
      renderSetupStatus();
      applyPropertyData(state.property);
      showToast("Google Solar & Street View API key saved!");
    });

    $("btn-clear-google-key").addEventListener("click", () => {
      localStorage.removeItem(STORAGE_KEYS.GOOGLE_KEY);
      $("input-google-api-key").value = "";
      renderSetupStatus();
      applyPropertyData(state.property);
      showToast("Google Maps key cleared.");
    });

    // Supply & Buy Ops events
    $("btn-scan-prices").addEventListener("click", () => {
      if (!INV) return;
      INV.runLivePriceScan();
      renderSupplyOps();
      showToast("Scanned multi-supplier quotes & refreshed buy signals!");
    });

    const saveOpsRulesFromUI = () => {
      if (!INV) return;
      const rules = INV.loadRules();
      rules.enabled = Boolean($("toggle-autobuy-enabled").checked);
      rules.preferBulkSeasonal = Boolean($("toggle-seasonal-bulk").checked);
      rules.maxPoSpendUsd = Math.max(100, Number($("input-max-po-spend").value) || 1500);
      rules.approvalMode = $("select-approval-mode").value;
      INV.saveRules(rules);
      renderSupplyOps();
    };

    $("toggle-autobuy-enabled").addEventListener("change", saveOpsRulesFromUI);
    $("toggle-seasonal-bulk").addEventListener("change", saveOpsRulesFromUI);
    $("input-max-po-spend").addEventListener("change", saveOpsRulesFromUI);
    $("select-approval-mode").addEventListener("change", saveOpsRulesFromUI);

    $("btn-generate-po").addEventListener("click", () => {
      if (!INV) return;
      const rules = INV.loadRules();
      const analyses = INV.loadInventory().map((it) => INV.analyzeItem(it, rules));
      const { po, reason } = INV.createSmartPurchaseOrder(analyses, rules);
      if (!po) {
        showToast(reason);
        return;
      }
      renderSupplyOps();
      triggerHaptic("success");
      showToast(`${po.id} generated ($${po.totalUsd.toFixed(2)}, saved $${po.totalSavedUsd.toFixed(2)})!`);
    });

    // Property Dossier save & export events
    $("btn-save-dossier-notes").addEventListener("click", () => {
      if (!REC) return;
      REC.updateDossierNotes(state.property.address, {
        rmlsNotes: $("input-rmls-notes").value.trim(),
        deedNotes: $("input-deed-notes").value.trim()
      });
      $("dossier-archive-count").textContent = String(REC.loadDossiers().length);
      showToast("Saved RMLS & County Deed notes to Property Dossier!");
    });

    $("btn-export-dossiers").addEventListener("click", () => {
      if (!REC) return;
      const all = REC.loadDossiers();
      const blob = new Blob([JSON.stringify(all, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cleanportland-property-dossiers-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Exported ${all.length} ingested property dossier(s)!`);
    });

    // Receipt modal
    $("btn-close-modal").addEventListener("click", () => $("receipt-modal").classList.remove("is-open"));
    $("receipt-modal").addEventListener("click", (e) => {
      if (e.target === $("receipt-modal")) $("receipt-modal").classList.remove("is-open");
    });
    $("btn-receipt-copy").addEventListener("click", async (e) => {
      try {
        await navigator.clipboard.writeText(e.currentTarget.dataset.summary || "");
        showToast("Full property plan & receipt copied!");
      } catch (_) {
        showToast("Unable to access clipboard.");
      }
    });
  }

  // ---------- Boot ----------
  function init() {
    initTelegram();
    renderAreasAndDefaultDate();
    renderPresetChips();
    renderTimeWindows();
    bindEvents();
    initSatelliteMap();
    renderPhotoStudio();
    renderSupplyOps();
    renderRewardsAndBookings();
    renderSetupStatus();
    initTonConnect();
    fetchLiveTonPrice();
  }

  document.addEventListener("DOMContentLoaded", init);
})();

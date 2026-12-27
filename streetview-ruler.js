/**
 * Clean Portland — Calibrated Street View, Tree, Bush & Vertical Structure Measurer
 *
 * Allows measuring exact heights and widths (trees, bushes/hedges, gables,
 * roof peaks, windows, fences) directly from:
 *  - Any uploaded Google Street View screenshot or phone photo
 *  - Embedded Google Street View Static API imagery with 360-degree heading rotation
 *
 * Uses 2-point reference-object calibration (e.g., 6 ft fence, 6.7 ft front door,
 * 7 ft garage door, 9 ft 1-story eave, or custom feet) to convert pixel distances
 * into feet, auto-estimate commercial holiday LED strands / bush wraps, and sync
 * directly into the Clean Portland Holiday & Event Lighting quote & BOM.
 */
(() => {
  "use strict";

  const CALIBRATION_PRESETS = [
    { id: "fence_6", label: "Standard Fence (6.0 ft)", feet: 6.0 },
    { id: "door_67", label: "Front Door Height (6.7 ft)", feet: 6.7 },
    { id: "garage_7", label: "Garage Door Height (7.0 ft)", feet: 7.0 },
    { id: "wall_9", label: "1-Story Eave Height (9.0 ft)", feet: 9.0 },
    { id: "car_15", label: "Parked Car Length (15.0 ft)", feet: 15.0 },
    { id: "custom", label: "Custom Reference (ft)", feet: 8.0 }
  ];

  const MEASURE_TOOLS = [
    { id: "calibrate", label: "1. Set Scale (2 Taps)", color: "#0098EA", unit: "ref" },
    { id: "tree", label: "Measure Tree Height", color: "#16A34A", unit: "ft tall" },
    { id: "bush", label: "Measure Bush / Hedge", color: "#D97706", unit: "ft wide" },
    { id: "gable", label: "Measure Gable / Ridge", color: "#EAB308", unit: "ft run" },
    { id: "fence", label: "Measure Wall / Fence", color: "#64748B", unit: "ft" }
  ];

  function pixelDistance(p1, p2, widthPx, heightPx) {
    const dx = ((p2.xPct - p1.xPct) / 100) * widthPx;
    const dy = ((p2.yPct - p1.yPct) / 100) * heightPx;
    return Math.hypot(dx, dy);
  }

  /**
   * Computes holiday LED requirements & pricing estimate from a measured tree or bush.
   */
  function estimateHolidayLightMaterials(toolId, feet) {
    const cleanFt = Math.max(1, Number(feet) || 0);
    if (toolId === "tree") {
      // Industry rule for commercial 5mm conical/branch wraps:
      // Small (<12ft): 4-6 strands; Medium (12-22ft): 8-14 strands; Tall (>22ft): 16-30+ strands
      const strands = Math.max(3, Math.round(cleanFt * 0.65));
      const sizeTier = cleanFt >= 25 ? "Tall Fir/Tree (Lift/Pole)" : cleanFt >= 14 ? "Medium Tree" : "Ornamental Tree";
      const estTreeUnits = cleanFt >= 25 ? 2.5 : cleanFt >= 16 ? 1.5 : 1;
      return {
        strands,
        sizeTier,
        estTreeUnits,
        summary: `${cleanFt.toFixed(1)} ft ${sizeTier} (~${strands} LED strands)`
      };
    }
    if (toolId === "bush") {
      // Commercial 4x6 LED net lights or tight 5mm shrub wraps (~1 net per 4.5 linear ft of hedge/bush)
      const nets = Math.max(1, Math.ceil(cleanFt / 4.5));
      return {
        nets,
        summary: `${cleanFt.toFixed(1)} ft bush/hedge (~${nets} LED net${nets > 1 ? "s" : ""})`
      };
    }
    if (toolId === "gable") {
      const bulbs = Math.max(1, Math.round(cleanFt));
      return {
        bulbs,
        summary: `${cleanFt.toFixed(1)} ft roofline/gable (~${bulbs} C9 bulbs)`
      };
    }
    return {
      summary: `${cleanFt.toFixed(1)} ft measured span`
    };
  }

  function buildStreetViewHeadingUrl(lat, lng, heading, apiKey) {
    if (!apiKey || !Number.isFinite(lat) || !Number.isFinite(lng)) return "";
    const h = ((Number(heading) || 0) % 360 + 360) % 360;
    return `https://maps.googleapis.com/maps/api/streetview?size=800x500&location=${lat.toFixed(6)},${lng.toFixed(6)}&heading=${h}&fov=85&pitch=8&key=${encodeURIComponent(apiKey)}`;
  }

  window.CleanPortlandStreetRuler = {
    CALIBRATION_PRESETS,
    MEASURE_TOOLS,
    pixelDistance,
    estimateHolidayLightMaterials,
    buildStreetViewHeadingUrl
  };
})();

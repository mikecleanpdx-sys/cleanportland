/**
 * Clean Portland — Live Interactive Architectural Property Configurator
 *
 * Dynamically adapts the visual house & yard preview to the customer's exact property:
 *  - Architecture adapts to 1-Story Bungalow, 2-Story Craftsman, or 3-Story / Commercial
 *  - Toggles live visual states for Gutters, Roof Moss Removal, Window Sparkle,
 *    Driveway Pressure Wash, Solar Panels, Remodeling/Painting, and Sewer/Drainage
 *  - Transitions smoothly to Portland Twilight when Holiday & Event Lighting is active,
 *    rendering glowing C9 bulbs in the selected bulb style (Warm White, Multi-Color,
 *    Cool Icicles, Smart RGB), lit Douglas fir trees, glowing bushes/hedges, ridge peaks,
 *    and walkway stake lights!
 */
(() => {
  "use strict";

  const MULTI_COLORS = ["#EF4444", "#22C55E", "#3B82F6", "#FACC15", "#F97316"];
  const RGB_COLORS = ["#0098EA", "#38BDF8", "#A855F7", "#F472B6", "#34D399"];

  function bulbColorAt(styleId, idx) {
    if (styleId === "classic_multi") return MULTI_COLORS[idx % MULTI_COLORS.length];
    if (styleId === "smart_rgb") return RGB_COLORS[idx % RGB_COLORS.length];
    if (styleId === "cool_icicle") return "#C8EEFF";
    return "#FFE4A3"; // warm_white_c9
  }

  function renderBulbLine(x1, y1, x2, y2, count, styleId, isIcicle) {
    const out = [];
    for (let i = 0; i <= count; i++) {
      const t = i / Math.max(1, count);
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      const c = bulbColorAt(styleId, i);
      out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.8" fill="${c}" opacity="0.28" />`);
      out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" fill="${c}" />`);
      if (isIcicle && i % 2 === 0) {
        const len = 5 + (i % 3) * 3;
        out.push(`<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y + len).toFixed(1)}" stroke="${c}" stroke-width="1.3" stroke-linecap="round" opacity="0.9" />`);
      }
    }
    return out.join("");
  }

  function renderPropertySvg(property, selectedServices, holiday) {
    const stories = property.stories || 2;
    const isHoliday = selectedServices.has("holiday_lighting");
    const hasGutter = selectedServices.has("gutter_cleaning");
    const hasMoss = selectedServices.has("roof_moss");
    const hasWindows = selectedServices.has("window_cleaning");
    const hasPressure = selectedServices.has("pressure_washing");
    const hasSolar = selectedServices.has("solar_wash");
    const hasRemodel = selectedServices.has("remodel_painting");
    const hasSewer = selectedServices.has("excavation_sewer");

    const styleId = (holiday && holiday.styleId) || "warm_white_c9";
    const isIcicle = styleId === "cool_icicle";
    const treesLit = isHoliday ? Math.min(4, Math.max(0, holiday.trees || 0)) : 0;
    const bushesLit = isHoliday ? Math.min(6, Math.max(0, holiday.bushes || 0)) : 0;
    const ridgesLit = isHoliday && (holiday.ridgeFt || 0) > 0;
    const walkwayLit = isHoliday && (holiday.walkwayFt || 0) > 0;

    // Sky gradient: crisp PNW morning vs cozy twilight when Holiday Lights are selected
    const skyTop = isHoliday ? "#0F1E36" : "#DCEEF5";
    const skyBot = isHoliday ? "#253D5B" : "#F4F8F6";
    const lawnColor = isHoliday ? "#163829" : "#5D8B68";
    const drivewayColor = hasPressure ? (isHoliday ? "#9AA8B5" : "#E6ECE9") : (isHoliday ? "#4C5863" : "#9FA9A3");
    const sidingColor = hasRemodel ? "#3D6654" : "#4E6E5D";
    const roofColor = hasMoss ? "#2B353A" : "#3E4A42";
    const winColor = isHoliday ? "#FDE68A" : (hasWindows ? "#BAE6FD" : "#7D95A1");

    // Architecture geometry by story tier
    const bodyTop = stories === 1 ? 128 : stories === 2 ? 104 : 80;
    const roofPeakY = stories === 1 ? 82 : stories === 2 ? 56 : 38;
    const eaveY = bodyTop;
    const houseX = 112;
    const houseW = 236;
    const centerX = houseX + houseW / 2;

    // Stars at twilight
    const stars = isHoliday
      ? [
          [42, 26], [88, 18], [148, 22], [295, 19], [362, 28], [418, 20], [442, 46]
        ].map(([sx, sy]) => `<circle cx="${sx}" cy="${sy}" r="1.4" fill="#FFFFFF" opacity="0.75" />`).join("")
      : `<circle cx="395" cy="36" r="18" fill="#FEF08A" opacity="0.7" />`;

    // Moss patches on roof (fade away into sparkling shingles when Roof Moss Removal is selected!)
    const mossOverlay = hasMoss
      ? `<text x="${centerX}" y="${roofPeakY + 30}" text-anchor="middle" fill="#A7F3D0" font-size="8.5" font-weight="700" font-family="Plus Jakarta Sans, sans-serif">MOSS-FREE SOFT WASH</text>`
      : `
        <ellipse cx="${centerX - 42}" cy="${eaveY - 12}" rx="22" ry="5" fill="#4D7C3F" opacity="0.65" />
        <ellipse cx="${centerX + 35}" cy="${eaveY - 16}" rx="26" ry="5.5" fill="#4D7C3F" opacity="0.6" />
        <ellipse cx="${centerX - 5}" cy="${eaveY - 26}" rx="18" ry="4" fill="#4D7C3F" opacity="0.55" />
      `;

    // Solar panels on roof slope
    const solarSvg = hasSolar
      ? `
        <g transform="translate(${centerX + 22}, ${roofPeakY + 14})">
          <rect x="0" y="0" width="44" height="22" rx="2" fill="#0C4A6E" stroke="#7DD3FC" stroke-width="1.2" />
          <line x1="15" y1="0" x2="15" y2="22" stroke="#38BDF8" stroke-width="0.7" />
          <line x1="30" y1="0" x2="30" y2="22" stroke="#38BDF8" stroke-width="0.7" />
          <line x1="0" y1="11" x2="44" y2="11" stroke="#38BDF8" stroke-width="0.7" />
        </g>
      `
      : "";

    // Dynamic windows grid scaled by stories
    const winRows = stories === 1 ? [146] : stories === 2 ? [116, 152] : [92, 122, 154];
    const winCols = [132, 174, 260, 302];
    const windowsSvg = winRows.map((wy, rIdx) =>
      winCols.map((wx, cIdx) => {
        // Leave center space on ground floor for Craftsman front door
        if (rIdx === winRows.length - 1 && (cIdx === 1 || cIdx === 2)) return "";
        return `
          <rect x="${wx}" y="${wy}" width="24" height="20" rx="2" fill="${winColor}" stroke="#FFFFFF" stroke-width="2" />
          <line x1="${wx + 12}" y1="${wy}" x2="${wx + 12}" y2="${wy + 20}" stroke="#FFFFFF" stroke-width="1.2" />
          ${hasWindows ? `<path d="M${wx + 4} ${wy + 5} L${wx + 8} ${wy + 5} M${wx + 6} ${wy + 3} L${wx + 6} ${wy + 7}" stroke="#FFFFFF" stroke-width="1.3" stroke-linecap="round" />` : ""}
        `;
      }).join("")
    ).join("");

    // Clean gutter gleam along fascia + downspout water shimmer
    const gutterSvg = hasGutter
      ? `
        <line x1="${houseX - 10}" y1="${eaveY + 1}" x2="${houseX + houseW + 10}" y2="${eaveY + 1}" stroke="#0098EA" stroke-width="3" stroke-linecap="round" />
        <line x1="${houseX - 6}" y1="${eaveY + 2}" x2="${houseX - 6}" y2="188" stroke="#38BDF8" stroke-width="2.5" stroke-dasharray="4 3" />
        <line x1="${houseX + houseW + 6}" y1="${eaveY + 2}" x2="${houseX + houseW + 6}" y2="188" stroke="#38BDF8" stroke-width="2.5" stroke-dasharray="4 3" />
      `
      : `
        <line x1="${houseX - 10}" y1="${eaveY + 1}" x2="${houseX + houseW + 10}" y2="${eaveY + 1}" stroke="#1E293B" stroke-width="3" />
      `;

    // Holiday lights along fascia, gables, ridges, trees, bushes, walkway
    let holidaySvg = "";
    if (isHoliday) {
      // Main fascia lights
      holidaySvg += renderBulbLine(houseX - 8, eaveY + 2, houseX + houseW + 8, eaveY + 2, 18, styleId, isIcicle);
      // Center gable peak lights
      holidaySvg += renderBulbLine(centerX - 54, eaveY, centerX, roofPeakY + 4, 7, styleId, false);
      holidaySvg += renderBulbLine(centerX, roofPeakY + 4, centerX + 54, eaveY, 7, styleId, false);
      // Full 360 / Front+Sides extra slope wrap
      if (holiday.zoneId === "front_sides" || holiday.zoneId === "full_360" || holiday.zoneId === "custom_trace") {
        holidaySvg += renderBulbLine(houseX - 8, eaveY, centerX, roofPeakY, 10, styleId, false);
        holidaySvg += renderBulbLine(centerX, roofPeakY, houseX + houseW + 8, eaveY, 10, styleId, false);
      }
      // Ridge peak lights
      if (ridgesLit) {
        holidaySvg += renderBulbLine(houseX + 38, roofPeakY + 4, houseX + houseW - 38, roofPeakY + 4, 12, styleId, false);
      }
      // Walkway stake lights
      if (walkwayLit) {
        holidaySvg += renderBulbLine(centerX - 18, 194, centerX - 38, 224, 5, styleId, false);
        holidaySvg += renderBulbLine(centerX + 18, 194, centerX + 38, 224, 5, styleId, false);
      }
    }

    // Douglas fir trees (left & right yard) with live lights when trees > 0
    const treePositions = [
      { x: 52, y: 186, h: 112 },
      { x: 408, y: 186, h: 120 },
      { x: 24, y: 192, h: 86 },
      { x: 438, y: 192, h: 92 }
    ];
    const treesSvg = treePositions.map((tr, idx) => {
      const lit = idx < treesLit;
      const topY = tr.y - tr.h;
      const fill = isHoliday ? "#102E22" : "#22543D";
      let lights = "";
      if (lit) {
        lights =
          renderBulbLine(tr.x - 16, tr.y - 26, tr.x + 16, tr.y - 34, 4, styleId, false) +
          renderBulbLine(tr.x - 12, tr.y - 54, tr.x + 12, tr.y - 62, 3, styleId, false) +
          renderBulbLine(tr.x - 6, tr.y - 80, tr.x + 6, tr.y - 86, 2, styleId, false);
      }
      return `
        <rect x="${tr.x - 4}" y="${tr.y - 16}" width="8" height="18" fill="#5C4033" />
        <polygon points="${tr.x},${topY} ${tr.x - 24},${tr.y - 16} ${tr.x + 24},${tr.y - 16}" fill="${fill}" />
        <polygon points="${tr.x},${topY + 18} ${tr.x - 28},${tr.y - 42} ${tr.x + 28},${tr.y - 42}" fill="${fill}" opacity="0.92" />
        ${lights}
      `;
    }).join("");

    // Front yard bushes / hedges with glowing net lights when bushes > 0
    const bushCoords = [
      [130, 188], [162, 189], [296, 189], [328, 188], [95, 192], [364, 192]
    ];
    const bushesSvg = bushCoords.map(([bx, by], idx) => {
      const lit = idx < bushesLit;
      const c = bulbColorAt(styleId, idx);
      return `
        <ellipse cx="${bx}" cy="${by}" rx="17" ry="10" fill="${isHoliday ? "#17422E" : "#356B47"}" />
        ${lit ? `
          <circle cx="${bx - 7}" cy="${by - 2}" r="2.1" fill="${c}" />
          <circle cx="${bx}" cy="${by - 4}" r="2.2" fill="${c}" />
          <circle cx="${bx + 7}" cy="${by - 1}" r="2.1" fill="${c}" />
          <circle cx="${bx - 3}" cy="${by + 2}" r="2.0" fill="${c}" />
          <circle cx="${bx + 4}" cy="${by + 3}" r="2.0" fill="${c}" />
        ` : ""}
      `;
    }).join("");

    // Underground sewer / drainage highlight line when Excavation & Sewer is active
    const sewerSvg = hasSewer
      ? `<path d="M${houseX + 32} 188 Q${houseX + 18} 208 74 218" fill="none" stroke="#38BDF8" stroke-width="2.5" stroke-dasharray="5 3" />
         <text x="80" y="220" fill="#0284C7" font-size="8" font-weight="700" font-family="JetBrains Mono, monospace">SEWER / DRAIN SCOPE</text>`
      : "";

    return `
      <svg class="visual-house-svg" viewBox="0 0 460 230" role="img" aria-label="Live visual configurator of your ${stories}-story Portland property">
        <defs>
          <linearGradient id="cpSkyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${skyTop}" />
            <stop offset="100%" stop-color="${skyBot}" />
          </linearGradient>
        </defs>
        <rect width="460" height="230" fill="url(#cpSkyGrad)" />
        ${stars}

        <!-- Distant Mount Hood silhouette -->
        <polygon points="325,176 385,112 445,176" fill="${isHoliday ? "#1D324A" : "#C5D9E0"}" opacity="0.65" />
        <polygon points="366,133 385,112 404,133 392,128 385,134 377,128" fill="#FFFFFF" opacity="${isHoliday ? "0.35" : "0.75"}" />

        <!-- Lawn & Driveway -->
        <rect x="0" y="176" width="460" height="54" fill="${lawnColor}" />
        <polygon points="${centerX - 24},188 ${centerX + 24},188 ${centerX + 52},230 ${centerX - 52},230" fill="${drivewayColor}" />
        ${hasPressure ? `<text x="${centerX}" y="216" text-anchor="middle" fill="#12392B" font-size="7.5" font-weight="700" font-family="JetBrains Mono, monospace">FRESHLY WASHED</text>` : ""}

        ${treesSvg}

        <!-- Main House Body -->
        <rect x="${houseX}" y="${bodyTop}" width="${houseW}" height="${190 - bodyTop}" rx="2" fill="${sidingColor}" stroke="#1E293B" stroke-width="1.2" />
        <!-- Architectural Roof -->
        <polygon points="${houseX - 14},${eaveY} ${centerX},${roofPeakY} ${houseX + houseW + 14},${eaveY}" fill="${roofColor}" stroke="#1E293B" stroke-width="1.5" />
        <!-- Craftsman Porch Gable -->
        <polygon points="${centerX - 54},${eaveY} ${centerX},${roofPeakY + 14} ${centerX + 54},${eaveY}" fill="${hasRemodel ? "#C27D48" : "#A86C3E"}" stroke="#1E293B" stroke-width="1.2" />

        ${mossOverlay}
        ${solarSvg}
        ${windowsSvg}

        <!-- Craftsman Front Door -->
        <rect x="${centerX - 14}" y="156" width="28" height="34" rx="2" fill="#7C4A27" stroke="#FFFFFF" stroke-width="1.8" />
        <rect x="${centerX - 8}" y="162" width="16" height="10" rx="1" fill="${winColor}" />

        ${gutterSvg}
        ${bushesSvg}
        ${holidaySvg}
        ${sewerSvg}
      </svg>
    `;
  }

  window.CleanPortlandVisualizer = {
    renderPropertySvg
  };
})();

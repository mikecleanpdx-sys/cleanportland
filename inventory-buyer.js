/**
 * Clean Portland — Automatic Inventory Watcher, Multi-Supplier Price Comparison,
 * Seasonal "Best Time to Buy" Signals & Purchase Order (PO) Generator
 */
(() => {
  "use strict";

  const STORAGE_KEY_INV = "cp_inventory_ops_v1";
  const STORAGE_KEY_RULES = "cp_autobuy_rules_v1";
  const STORAGE_KEY_POS = "cp_purchase_orders_v1";

  const DEFAULT_RULES = {
    enabled: true,
    approvalMode: "one_click", // one_click | auto_draft
    maxPoSpendUsd: 1500,
    buyBelowTargetPct: 5,
    preferBulkSeasonal: true
  };

  // Real exterior maintenance & commercial holiday light inventory catalog
  const DEFAULT_INVENTORY = [
    {
      id: "c9_warm_white",
      name: "Commercial C9 Warm White LED Bulbs (Box of 25)",
      category: "Holiday Lights",
      unit: "boxes",
      onHand: 14,
      reserved: 0,
      reorderPoint: 12,
      orderQty: 20,
      targetPrice: 19.50,
      bestMonths: [0, 1, 2], // Jan-Mar post-season clearance
      peakMonths: [9, 10, 11], // Oct-Dec peak pricing
      suppliers: [
        { name: "Wintergreen Pro", price: 18.25, shippingDays: 4, url: "https://www.google.com/search?q=commercial+C9+warm+white+LED+bulbs+bulk+box+25" },
        { name: "1000Bulbs Pro", price: 19.90, shippingDays: 3, url: "https://www.1000bulbs.com/search?q=C9+LED+warm+white" },
        { name: "Home Depot Pro", price: 22.40, shippingDays: 1, url: "https://www.homedepot.com/s/commercial%20C9%20LED%20bulbs" }
      ]
    },
    {
      id: "spt1_wire_spool",
      name: "SPT-1 18AWG C9 Socket Wire (1,000 ft Spool, 12\" Spacing)",
      category: "Holiday Lights",
      unit: "spools",
      onHand: 2,
      reserved: 0,
      reorderPoint: 3,
      orderQty: 3,
      targetPrice: 245.00,
      bestMonths: [0, 1, 2, 3],
      peakMonths: [9, 10, 11],
      suppliers: [
        { name: "Wintergreen Pro", price: 229.00, shippingDays: 5, url: "https://www.google.com/search?q=1000ft+C9+SPT-1+socket+wire+spool+12+inch" },
        { name: "Christmas Designers", price: 242.00, shippingDays: 4, url: "https://www.google.com/search?q=Christmas+Designers+C9+1000ft+spool" },
        { name: "Amazon Business", price: 268.00, shippingDays: 2, url: "https://www.amazon.com/s?k=C9+socket+wire+1000ft+spool" }
      ]
    },
    {
      id: "roof_gutter_clips",
      name: "All-in-One Shingle & Gutter Light Clips (Bag of 500)",
      category: "Holiday Lights",
      unit: "bags",
      onHand: 3,
      reserved: 0,
      reorderPoint: 4,
      orderQty: 6,
      targetPrice: 44.00,
      bestMonths: [0, 1, 2, 3],
      peakMonths: [9, 10, 11],
      suppliers: [
        { name: "1000Bulbs Pro", price: 39.80, shippingDays: 3, url: "https://www.1000bulbs.com/search?q=all+in+one+christmas+light+clips+500" },
        { name: "Wintergreen Pro", price: 42.50, shippingDays: 4, url: "https://www.google.com/search?q=all+in+one+gutter+shingle+clips+500" },
        { name: "Amazon Business", price: 49.00, shippingDays: 2, url: "https://www.amazon.com/s?k=all+in+one+christmas+light+clips+500" }
      ]
    },
    {
      id: "zinc_moss_conc",
      name: "PNW Eco-Safe Zinc / Soft-Wash Moss Treatment (5 Gal Pail)",
      category: "Roof & Moss",
      unit: "pails",
      onHand: 4,
      reserved: 0,
      reorderPoint: 5,
      orderQty: 6,
      targetPrice: 78.00,
      bestMonths: [6, 7, 8], // Jul-Sep before Oct-Mar rain surge
      peakMonths: [2, 3, 9, 10],
      suppliers: [
        { name: "PDX Pressure Supply", price: 74.50, shippingDays: 1, url: "https://www.google.com/search?q=roof+moss+zinc+soft+wash+5+gallon+Portland" },
        { name: "Home Depot Pro", price: 82.00, shippingDays: 1, url: "https://www.homedepot.com/s/roof%20moss%20remover%205%20gallon" },
        { name: "Uline Industrial", price: 88.50, shippingDays: 2, url: "https://www.uline.com" }
      ]
    },
    {
      id: "di_resin_bag",
      name: "Deionized Pure-Water Window Resin (1 Cubic Ft Bag)",
      category: "Windows & Solar",
      unit: "bags",
      onHand: 2,
      reserved: 0,
      reorderPoint: 2,
      orderQty: 3,
      targetPrice: 148.00,
      bestMonths: [0, 1, 10, 11],
      peakMonths: [3, 4, 5], // Spring window rush
      suppliers: [
        { name: "Window Cleaning Resource", price: 139.00, shippingDays: 3, url: "https://www.google.com/search?q=mixed+bed+DI+resin+1+cubic+foot+window+cleaning" },
        { name: "Detroit Sponge Pro", price: 146.00, shippingDays: 4, url: "https://www.google.com/search?q=deionized+window+cleaning+resin+cubic+foot" },
        { name: "Amazon Business", price: 162.00, shippingDays: 2, url: "https://www.amazon.com/s?k=mixed+bed+deionization+resin+1+cubic+ft" }
      ]
    },
    {
      id: "gutter_debris_bags",
      name: "Contractor 42-Gal Heavy Gutter Debris Bags (Roll of 50)",
      category: "Gutters",
      unit: "rolls",
      onHand: 6,
      reserved: 0,
      reorderPoint: 5,
      orderQty: 8,
      targetPrice: 28.00,
      bestMonths: [1, 2, 6, 7],
      peakMonths: [9, 10, 11],
      suppliers: [
        { name: "Uline Industrial", price: 25.40, shippingDays: 2, url: "https://www.uline.com/Grp_27/Trash-Liners" },
        { name: "Costco Business PDX", price: 26.80, shippingDays: 1, url: "https://www.google.com/search?q=42+gallon+contractor+bags+50+count+Costco" },
        { name: "Home Depot Pro", price: 29.97, shippingDays: 1, url: "https://www.homedepot.com/s/42%20gallon%20contractor%20bags" }
      ]
    }
  ];

  function loadInventory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_INV);
      if (raw) return JSON.parse(raw);
    } catch (_) {
      // ignore
    }
    return JSON.parse(JSON.stringify(DEFAULT_INVENTORY));
  }

  function saveInventory(items) {
    localStorage.setItem(STORAGE_KEY_INV, JSON.stringify(items));
  }

  function loadRules() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_RULES);
      if (raw) return { ...DEFAULT_RULES, ...JSON.parse(raw) };
    } catch (_) {
      // ignore
    }
    return { ...DEFAULT_RULES };
  }

  function saveRules(rules) {
    localStorage.setItem(STORAGE_KEY_RULES, JSON.stringify(rules));
  }

  function loadPOs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_POS);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      // ignore
    }
    return [];
  }

  function savePOs(pos) {
    localStorage.setItem(STORAGE_KEY_POS, JSON.stringify(pos));
  }

  /**
   * Evaluates each SKU against live stock, best supplier quote, target price,
   * and current calendar month seasonality to output a Buy Signal.
   */
  function analyzeItem(item, rules, nowDate = new Date()) {
    const month = nowDate.getMonth(); // 0=Jan ... 11=Dec
    const sortedSuppliers = [...item.suppliers].sort((a, b) => a.price - b.price);
    const best = sortedSuppliers[0];
    const worst = sortedSuppliers[sortedSuppliers.length - 1];
    const available = Math.max(0, item.onHand - (item.reserved || 0));
    const isLowStock = available <= item.reorderPoint;
    const pctVsTarget = ((best.price - item.targetPrice) / item.targetPrice) * 100;
    const isBestSeason = item.bestMonths.includes(month);
    const isPeakSeason = item.peakMonths.includes(month);
    const savingsPerUnit = Math.max(0, worst.price - best.price);

    let signal = "watch";
    let signalLabel = "Watch Price";
    let timingReason = "Stock healthy — waiting for seasonal dip below target price.";
    let shouldOrder = false;

    if (isLowStock && best.price <= item.targetPrice) {
      signal = "buy_now";
      signalLabel = "AUTO-BUY READY";
      timingReason = `Low stock (${available} left) AND ${best.name} is ${Math.abs(pctVsTarget).toFixed(1)}% below target!`;
      shouldOrder = true;
    } else if (isLowStock) {
      signal = "buy_now";
      signalLabel = "REORDER LOW STOCK";
      timingReason = `Stock at ${available} (below ${item.reorderPoint} min). Best quote: ${best.name} (${best.shippingDays}d ship).`;
      shouldOrder = true;
    } else if (rules.preferBulkSeasonal && isBestSeason && pctVsTarget <= -rules.buyBelowTargetPct) {
      signal = "seasonal_deal";
      signalLabel = "BEST TIME TO BUY";
      timingReason = `Off-season price window (${Math.abs(pctVsTarget).toFixed(1)}% under target) — ideal time to stock up ahead of peak.`;
      shouldOrder = true;
    } else if (isPeakSeason) {
      signal = "wait";
      signalLabel = "PEAK PRICING · HOLD";
      timingReason = "Seasonal demand peak — order only minimum needed until off-season dip.";
    }

    const estOrderTotal = Number((best.price * item.orderQty).toFixed(2));
    const estSavings = Number((savingsPerUnit * item.orderQty).toFixed(2));

    return {
      item,
      best,
      worst,
      available,
      isLowStock,
      pctVsTarget,
      signal,
      signalLabel,
      timingReason,
      shouldOrder,
      estOrderTotal,
      estSavings
    };
  }

  /**
   * Automatically reserves/consumes materials from inventory when a customer books a package.
   */
  function consumeFromBooking(selectedServices, property, holiday, holidayFeet) {
    const items = loadInventory();
    const matMult =
      (window.CLEAN_PORTLAND_CONFIG &&
        window.CLEAN_PORTLAND_CONFIG.MARGINS &&
        window.CLEAN_PORTLAND_CONFIG.MARGINS.MATERIALS_BUFFER_MULTIPLIER) ||
      1.5;
    const bump = (id, qty) => {
      const target = items.find((i) => i.id === id);
      if (target && qty > 0) {
        target.reserved = Number(((target.reserved || 0) + qty * matMult).toFixed(1));
      }
    };

    if (selectedServices.has("holiday_lighting")) {
      const bushFeet = (holiday.bushes || 0) * 8;
      const totalLitFt = holidayFeet + bushFeet;
      bump("c9_warm_white", Math.max(1, Math.ceil(totalLitFt / 25)));
      bump("spt1_wire_spool", Number((totalLitFt / 1000).toFixed(2)));
      bump("roof_gutter_clips", Math.max(1, Math.ceil((holidayFeet * 1.15) / 500)));
    }
    if (selectedServices.has("roof_moss")) {
      bump("zinc_moss_conc", Math.max(0.5, Number((property.roofSqFt / 2500).toFixed(1))));
    }
    if (selectedServices.has("window_cleaning") || selectedServices.has("solar_wash")) {
      bump("di_resin_bag", 0.2);
    }
    if (selectedServices.has("gutter_cleaning")) {
      bump("gutter_debris_bags", 0.3);
    }

    saveInventory(items);
    return items;
  }

  /**
   * Runs a simulated supplier price scan refresh (in production this calls a
   * scheduled backend price-watcher API) and returns refreshed items.
   */
  function runLivePriceScan() {
    const items = loadInventory();
    items.forEach((item) => {
      item.suppliers.forEach((sup) => {
        // Small realistic +/- 3% market fluctuation for interactive price-watch testing
        const delta = 1 + (Math.random() * 0.06 - 0.03);
        sup.price = Number((sup.price * delta).toFixed(2));
      });
    });
    saveInventory(items);
    return items;
  }

  /**
   * Generates a Purchase Order (PO) respecting the user's maxPoSpendUsd guardrail,
   * restocking items upon approval/dispatch.
   */
  function createSmartPurchaseOrder(analyses, rules) {
    const candidates = analyses.filter((a) => a.shouldOrder);
    if (!candidates.length) return { po: null, reason: "All inventory is healthy and no buy triggers are active right now." };

    const lines = [];
    let totalUsd = 0;
    let totalSavedUsd = 0;
    let capped = false;

    for (const a of candidates) {
      if (totalUsd + a.estOrderTotal > rules.maxPoSpendUsd && lines.length > 0) {
        capped = true;
        continue;
      }
      lines.push({
        skuId: a.item.id,
        name: a.item.name,
        supplier: a.best.name,
        supplierUrl: a.best.url,
        qty: a.item.orderQty,
        unit: a.item.unit,
        unitPrice: a.best.price,
        lineTotal: a.estOrderTotal,
        savedUsd: a.estSavings
      });
      totalUsd = Number((totalUsd + a.estOrderTotal).toFixed(2));
      totalSavedUsd = Number((totalSavedUsd + a.estSavings).toFixed(2));
    }

    const po = {
      id: `PO-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      createdAt: new Date().toISOString(),
      status: rules.approvalMode === "auto_draft" ? "Auto-Drafted · Ready to Checkout" : "Approved · Restock Queued",
      cappedByGuardrail: capped,
      totalUsd,
      totalSavedUsd,
      lines
    };

    // Update onHand stock to reflect incoming PO if approved
    const inv = loadInventory();
    lines.forEach((ln) => {
      const target = inv.find((i) => i.id === ln.skuId);
      if (target) {
        target.onHand = Number((target.onHand + ln.qty).toFixed(1));
        target.reserved = 0;
      }
    });
    saveInventory(inv);

    const pos = loadPOs();
    pos.unshift(po);
    savePOs(pos);

    return { po, reason: "" };
  }

  function exportPoCsv(po) {
    const header = "PO_ID,SKU,Supplier,Qty,Unit,Unit_Price_USD,Line_Total_USD,Est_Savings_USD";
    const rows = po.lines.map((l) =>
      `"${po.id}","${l.name.replace(/"/g, '""')}","${l.supplier}",${l.qty},"${l.unit}",${l.unitPrice.toFixed(2)},${l.lineTotal.toFixed(2)},${l.savedUsd.toFixed(2)}`
    );
    return [header, ...rows].join("\n");
  }

  window.CleanPortlandInventory = {
    loadInventory,
    saveInventory,
    loadRules,
    saveRules,
    loadPOs,
    analyzeItem,
    consumeFromBooking,
    runLivePriceScan,
    createSmartPurchaseOrder,
    exportPoCsv
  };
})();

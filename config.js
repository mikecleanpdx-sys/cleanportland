/**
 * Clean Portland — Single Configuration File
 *
 * Your CleanPortland Tonkeeper wallet is already configured below.
 * Optional: add a Google Maps Platform key (Solar + Street View APIs enabled)
 * in PROPERTY_DATA.GOOGLE_MAPS_API_KEY to enhance free OSM/satellite measurements
 * with Google Solar pitched-roof insights and embedded Street View previews.
 */
window.CLEAN_PORTLAND_CONFIG = {
  BUSINESS: {
    name: "Clean Portland",
    tagline: "Exterior Home Maintenance, Holiday & Event Lighting",
    ownerName: "Michael C. Mills",
    ownerTitle: "President / CEO",
    established: 2002,
    ccbLicense: "214731",
    city: "Portland, OR",
    address: "4720 NE Going St, Portland, OR 97218",
    phoneDisplay: "(503) 360-1454",
    phoneHref: "+15033601454",
    cellDisplay: "(971) 506-1203",
    cellHref: "+19715061203",
    email: "info@cleanportland.com",
    website: "https://www.cleanportland.com",
    rating: "4.9",
    reviewCount: 94,
    serviceAreas: [
      "NE / SE Portland",
      "NW / SW Portland",
      "Lake Oswego",
      "Beaverton",
      "Tigard",
      "Milwaukie",
      "Vancouver, WA"
    ]
  },

  PROPERTY_DATA: {
    // Optional: paste a Google Maps API key (Solar API + Street View + Routes Live Traffic enabled)
    // Leave empty to use free OpenStreetMap footprints + Esri Satellite + OSRM Road Routing
    GOOGLE_MAPS_API_KEY: "",
    // Default map center (Clean Portland HQ, 4720 NE Going St, Portland OR)
    DEFAULT_LAT: 45.556707,
    DEFAULT_LNG: -122.614518,
    DEFAULT_ZOOM: 19
  },

  DISPATCH: {
    HQ_ADDRESS: "4720 NE Going St, Portland, OR 97218",
    HQ_LAT: 45.556707,
    HQ_LNG: -122.614518,
    // Core Portland zone within 8 miles of HQ has $0 customer trip surcharge
    FREE_LOCAL_RADIUS_MILES: 8,
    // Transparent customer travel fee per round-trip mile outside core 8-mile zone
    CUSTOMER_PER_EXTRA_MILE_USD: 2.25,
    // Commercial service van MPG (loaded with ladders, tanks & washer) + non-fuel maintenance/mile
    VAN_MPG: 13.5,
    VAN_MAINT_PER_MILE_USD: 0.34,
    // Internal crew windshield rate per technician hour
    CREW_DRIVE_HOURLY_USD: 32,
    // Conservative margin protection: ALWAYS calculate job fuel cost using the highest Portland pump price
    HIGHEST_FUEL_PRICE_USD: 4.79,
    HIGHEST_FUEL_BENCHMARK: "Downtown / Airport / Pearl Premium Station Benchmark",
    // Regional toll crossings (one-way commercial 2-axle van rate; doubled automatically for round-trip)
    TOLLS: {
      // Active Columbia Gorge toll bridges
      BRIDGE_OF_THE_GODS_ONE_WAY_USD: 3.00,
      HOOD_RIVER_BRIDGE_ONE_WAY_USD: 3.50,
      // I-5 / I-205 Portland-Vancouver crossings (currently $0; update here if OR/WA bridge tolling activates)
      INTERSTATE_BRIDGE_ONE_WAY_USD: 0.00,
      // Optional flat toll reserve for outer toll/ferry corridors or future ODOT congestion pricing
      CUSTOM_CONGESTION_TOLL_ONE_WAY_USD: 0.00
    },
    // Known low-cost Portland metro fill-up stations along key crew corridors (update prices anytime)
    PORTLAND_FUEL_STATIONS: [
      {
        name: "Costco Business Center Fuel (NE 138th)",
        address: "4849 NE 138th Ave, Portland, OR 97230",
        lat: 45.5582,
        lng: -122.5214,
        pricePerGal: 3.49,
        corridor: "NE Portland / I-84 / I-205"
      },
      {
        name: "ARCO AM/PM (NE Sandy Blvd)",
        address: "5510 NE Sandy Blvd, Portland, OR 97213",
        lat: 45.5453,
        lng: -122.6061,
        pricePerGal: 3.65,
        corridor: "Near Clean Portland HQ (NE Going)"
      },
      {
        name: "Fred Meyer Fuel (SE Hawthorne / Glisan)",
        address: "6615 NE Glisan St, Portland, OR 97213",
        lat: 45.5266,
        lng: -122.5952,
        pricePerGal: 3.69,
        corridor: "Central Eastside / SE Portland"
      },
      {
        name: "Costco Fuel (Tigard / Lake Oswego)",
        address: "7850 SW Dartmouth St, Tigard, OR 97223",
        lat: 45.4368,
        lng: -122.7574,
        pricePerGal: 3.47,
        corridor: "Lake Oswego / SW Portland / Tigard"
      },
      {
        name: "Costco Fuel (Beaverton / Hillsboro)",
        address: "15901 SW Jenkins Rd, Beaverton, OR 97006",
        lat: 45.5021,
        lng: -122.8413,
        pricePerGal: 3.49,
        corridor: "Beaverton / Westside / Hwy 26"
      },
      {
        name: "Costco Fuel (Vancouver, WA)",
        address: "6720 NE 84th St, Vancouver, WA 98665",
        lat: 45.6833,
        lng: -122.6034,
        pricePerGal: 3.45,
        corridor: "Vancouver / I-205 North"
      }
    ]
  },

  MARGINS: {
    // Hard gross margin floor: set to 52% to guarantee every quote stays strictly >50%
    MIN_GROSS_MARGIN_PCT: 52,
    // Always budget & reserve +50% extra materials per job (1.5x safety buffer)
    MATERIALS_BUFFER_MULTIPLIER: 1.5,
    // Loaded direct field crew cost per technician hour (wages + payroll tax + workers comp)
    DIRECT_CREW_COST_PER_TECH_HR_USD: 36,
    // Keep internal COGS & profit private on customer checkout; show full telemetry on Supply & Buy Ops tab
    ENFORCE_FLOOR_AUTOMATICALLY: true
  },

  TON: {
    // CleanPortland Tonkeeper receiving wallet address (TON W5)
    MERCHANT_WALLET: "UQC734J5Ib-Zne3dj6den0_pSblmGcWjnYV4dePC9fUJAPf0",
    // Automatically resolves tonconnect-manifest.json from the current host
    MANIFEST_URL: new URL("tonconnect-manifest.json", window.location.href).href,
    // Discount applied when paying deposit or full balance in Toncoin via Tonkeeper
    TON_DISCOUNT_PERCENT: 5,
    // Deposit percentage for booking lock-in via Tonkeeper
    DEPOSIT_PERCENT: 25,
    // Fallback TON/USD price if live price feed is temporarily unreachable
    FALLBACK_TON_USD: 3.50,
    // Loyalty points earned per $1 USD (doubled when paying with Tonkeeper)
    BASE_POINTS_PER_USD: 1,
    TON_LOYALTY_MULTIPLIER: 2
  },

  TELEGRAM: {
    SUPPORT_USERNAME: "cleanportlanbot",
    BOT_USERNAME: "cleanportlanbot",
    BOT_URL: "https://t.me/cleanportlanbot",
    MINI_APP_URL: "https://t.me/cleanportlanbot/app"
  },

  STORY_TIERS: [
    { id: "1", stories: 1, label: "1-Story", multiplier: 1.0 },
    { id: "2", stories: 2, label: "2-Story", multiplier: 1.22 },
    { id: "3", stories: 3, label: "3-Story / Comm.", multiplier: 1.48 }
  ],

  // Dynamic unit pricing powered by exact property measurements
  PRICING_RATES: {
    gutterPerLinearFt: 1.55,
    gutterMinUsd: 185,

    roofMossPerSqFt: 0.30,
    roofMossMinUsd: 345,

    windowPerUnit: 11.5,
    windowMinUsd: 175,

    pressureWashPerSqFt: 0.44,
    pressureWashMinUsd: 210,

    solarPerPanel: 14,
    solarMinUsd: 145,

    holidayLightPerLinearFt: 6.25,
    holidayLightMinUsd: 345,
    holidayTreeWrapEach: 125,
    holidayBushWrapEach: 58,
    holidayBushPerLinearFt: 11.5,
    holidayRidgePerLinearFt: 2.75,
    holidayWalkwayPerLinearFt: 2.25,
    holidayStorageFee: 65,

    remodelPaintingPerSqFt: 2.15,
    remodelPaintingMinUsd: 795,
    excavationSewerBaseUsd: 595
  },

  // Automatic custom package bundle discounts
  BUNDLE_TIERS: [
    { minServices: 4, discountPercent: 15, label: "Whole-Property Bundle (15% off)" },
    { minServices: 3, discountPercent: 12, label: "3-Service Package Savings (12% off)" },
    { minServices: 2, discountPercent: 8, label: "2-Service Bundle Savings (8% off)" }
  ],

  HOLIDAY_ZONES: [
    { id: "front", label: "Front Roofline", factor: 0.38, desc: "Street-facing fascia & entry gables" },
    { id: "front_sides", label: "Front + Sides", factor: 0.72, desc: "Corner-lot & driveway visibility" },
    { id: "full_360", label: "Full 360° Roofline", factor: 1.0, desc: "Complete perimeter wrap" },
    { id: "custom_trace", label: "Custom Map Trace", factor: 1.0, desc: "Uses exact feet traced on satellite map" }
  ],

  HOLIDAY_STYLES: [
    { id: "warm_white_c9", label: "Warm White C9", swatch: "#FFE4A3", addPerFt: 0, desc: "Timeless architectural glow" },
    { id: "classic_multi", label: "Classic Multi-Color C9", swatch: "#E5484D", addPerFt: 0, desc: "Red, green, gold, blue & orange" },
    { id: "cool_icicle", label: "Cool White Icicles", swatch: "#C8EEFF", addPerFt: 0.65, desc: "Crisp winter cascade along eaves" },
    { id: "smart_rgb", label: "Smart RGB Color-Change", swatch: "#0098EA", addPerFt: 1.5, desc: "App-controlled year-round colors" }
  ],

  SERVICES: [
    {
      id: "gutter_cleaning",
      name: "Gutter Cleaning & Downspout Flush",
      shortName: "Gutter Cleaning",
      unitLabel: "linear ft",
      cadence: "Spring & Fall",
      description: "Hand-scoop debris, clear roof valleys, flush downspouts, and haul away."
    },
    {
      id: "roof_moss",
      name: "Roof Moss Removal & Soft Wash",
      shortName: "Roof Moss Removal",
      unitLabel: "sq ft roof",
      cadence: "Every 3 – 5 yrs",
      description: "Roof-safe low-pressure removal with preventative zinc/soft-wash treatment."
    },
    {
      id: "window_cleaning",
      name: "Interior & Exterior Window Cleaning",
      shortName: "Window Cleaning",
      unitLabel: "windows",
      cadence: "2 – 4x / year",
      description: "Purified streak-free glass wash, screen brushing, and sill detailing."
    },
    {
      id: "pressure_washing",
      name: "Driveway & Exterior Pressure Wash",
      shortName: "Pressure Washing",
      unitLabel: "sq ft concrete",
      cadence: "Annual refresh",
      description: "High-pressure surface cleaning for driveways, walkways, patios & stone."
    },
    {
      id: "holiday_lighting",
      name: "Custom Holiday Light Display",
      shortName: "Holiday Lighting",
      unitLabel: "linear ft lit",
      cadence: "Install + Takedown",
      description: "Custom-cut commercial LED roofline, tree wraps, ridge lines & scheduled removal."
    },
    {
      id: "solar_wash",
      name: "Solar Panel Gentle Wash",
      shortName: "Solar Panel Wash",
      unitLabel: "panels",
      cadence: "Every 6 – 12 mos",
      description: "Deionized soft-brush cleaning for pollen, fir needles, and peak output."
    },
    {
      id: "remodel_painting",
      name: "Remodeling, Kitchen/Bath & Painting",
      shortName: "Remodeling & Painting",
      unitLabel: "sq ft scope",
      cadence: "Commercial & Res.",
      description: "Licensed General Contracting (CCB# 214731): interior/exterior painting, kitchen & bath remodels."
    },
    {
      id: "excavation_sewer",
      name: "Excavation & Sewer Inspection / Repair",
      shortName: "Excavation & Sewer",
      unitLabel: "site assessment",
      cadence: "Licensed CCB# 214731",
      description: "Sewer line scope, drainage excavation, downspout tie-ins & underground repair."
    }
  ],

  TIME_WINDOWS: [
    { id: "morning", label: "Morning", range: "8:00 AM – 11:00 AM" },
    { id: "midday", label: "Midday", range: "11:00 AM – 2:00 PM" },
    { id: "afternoon", label: "Afternoon", range: "2:00 PM – 5:00 PM" }
  ],

  LOYALTY_REWARDS: [
    { id: "credit_25", points: 250, discountUsd: 25, label: "$25 Service Credit", detail: "Apply instantly to any custom package" },
    { id: "credit_60", points: 550, discountUsd: 60, label: "$60 Maintenance Credit", detail: "Great for Spring or Fall gutter tune-ups" },
    { id: "credit_120", points: 1000, discountUsd: 120, label: "$120 Cascade VIP Credit", detail: "Unlock priority storm-season dispatch" }
  ]
};

/**
 * Clean Portland — Single Configuration File
 *
 * QUICK LAUNCH:
 * 1. Paste your Tonkeeper receiving address into TON.MERCHANT_WALLET below
 *    (open Tonkeeper -> Receive -> Copy your UQ... or EQ... address).
 * 2. Optional: set TELEGRAM.BOT_USERNAME once your @BotFather Mini App is created.
 * 3. Commit & push to GitHub Pages (or deploy to cleanportland.com).
 */
window.CLEAN_PORTLAND_CONFIG = {
  BUSINESS: {
    name: "Clean Portland",
    tagline: "Exterior Home Maintenance & Property Care",
    city: "Portland, OR",
    address: "4720 NE Going St, Portland, OR 97218",
    phoneDisplay: "(503) 360-1454",
    phoneHref: "+15033601454",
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

  TON: {
    // CleanPortland Tonkeeper receiving wallet address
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
    // Optional: your Telegram handle or bot username (without @) for direct booking handoff
    SUPPORT_USERNAME: "",
    BOT_USERNAME: ""
  },

  PROPERTY_SIZES: [
    {
      id: "single",
      label: "1-Story Home",
      detail: "Up to 1,800 sq ft",
      multiplier: 1.0
    },
    {
      id: "two_story",
      label: "2-Story Home",
      detail: "1,800 – 3,000 sq ft",
      multiplier: 1.35
    },
    {
      id: "large_commercial",
      label: "3-Story / Commercial",
      detail: "3,000+ sq ft",
      multiplier: 1.75
    }
  ],

  SERVICES: [
    {
      id: "gutter_cleaning",
      name: "Gutter Cleaning & Downspout Flush",
      shortName: "Gutter Cleaning",
      basePrice: 175,
      duration: "1.5 – 2 hrs",
      cadence: "Recommended Spring & Fall",
      description: "Hand-scoop debris, clear roof valleys, flush all downspouts, and tidy ground haul-away."
    },
    {
      id: "roof_moss",
      name: "Roof Moss Removal & Soft Wash",
      shortName: "Roof Moss Removal",
      basePrice: 360,
      duration: "2.5 – 4 hrs",
      cadence: "Every 3 – 5 years",
      description: "Roof-safe low-pressure removal with preventative zinc/soft-wash treatment built for PNW rain."
    },
    {
      id: "pressure_washing",
      name: "Driveway & Exterior Pressure Wash",
      shortName: "Pressure Washing",
      basePrice: 220,
      duration: "2 – 3 hrs",
      cadence: "Annual refresh",
      description: "Deep surface cleaning for concrete driveways, walkways, patios, and algae-stained stonework."
    },
    {
      id: "window_cleaning",
      name: "Interior & Exterior Window Cleaning",
      shortName: "Window Cleaning",
      basePrice: 195,
      duration: "2 hrs",
      cadence: "2 – 4x per year",
      description: "Streak-free purified glass wash, screen brushing, and sill detailing across all accessible panes."
    },
    {
      id: "holiday_lighting",
      name: "Seasonal & Holiday Lighting",
      shortName: "Holiday Lighting",
      basePrice: 340,
      duration: "2 – 3 hrs",
      cadence: "Install + Takedown",
      description: "Custom-fit commercial-grade roofline and tree lighting with safe clips and scheduled removal."
    },
    {
      id: "solar_wash",
      name: "Solar Panel Gentle Wash",
      shortName: "Solar Panel Wash",
      basePrice: 145,
      duration: "1 hr",
      cadence: "Every 6 – 12 months",
      description: "Deionized soft-brush cleaning to remove pollen, fir needles, and grime for peak energy output."
    }
  ],

  TIME_WINDOWS: [
    { id: "morning", label: "Morning", range: "8:00 AM – 11:00 AM" },
    { id: "midday", label: "Midday", range: "11:00 AM – 2:00 PM" },
    { id: "afternoon", label: "Afternoon", range: "2:00 PM – 5:00 PM" }
  ],

  LOYALTY_REWARDS: [
    { id: "credit_25", points: 250, discountUsd: 25, label: "$25 Service Credit", detail: "Apply instantly to any exterior booking" },
    { id: "credit_60", points: 550, discountUsd: 60, label: "$60 Maintenance Credit", detail: "Great for Spring or Fall gutter tune-ups" },
    { id: "credit_120", points: 1000, discountUsd: 120, label: "$120 Cascade VIP Credit", detail: "Unlock priority storm-season dispatch" }
  ]
};

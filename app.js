(() => {
  "use strict";

  const CFG = window.CLEAN_PORTLAND_CONFIG;
  const STORAGE_KEYS = {
    BOOKINGS: "cp_bookings_v1",
    LOYALTY: "cp_loyalty_v1",
    MERCHANT_WALLET: "cp_merchant_wallet_override_v1"
  };

  const state = {
    activeTab: "book",
    selectedServices: new Set(["gutter_cleaning"]),
    propertySizeId: "two_story",
    seasonalPlan: false,
    timeWindowId: "morning",
    paymentMethod: "ton_deposit", // ton_deposit | ton_full | onsite
    appliedRewardId: null,
    tonUsdRate: CFG.TON.FALLBACK_TON_USD,
    tonRateSource: "estimate",
    connectedWallet: null, // { address: string, rawAddress: string, appName: string }
    tonConnectUI: null,
    isTelegram: false,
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
    // User-friendly base64url (UQ/EQ/kQ/0Q, 48 chars) or raw workchain:hex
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

  function showToast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("is-visible");
    window.clearTimeout(showToast._timer);
    showToast._timer = window.setTimeout(() => {
      el.classList.remove("is-visible");
    }, 2800);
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

  // ---------- Storage (Bookings & Loyalty) ----------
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
    const current = getLoyaltyPoints();
    const next = Math.max(0, current + delta);
    map[key] = next;
    if (key !== "guest_browser" && map.guest_browser) {
      map.guest_browser = 0;
    }
    localStorage.setItem(STORAGE_KEYS.LOYALTY, JSON.stringify(map));
  }

  // ---------- Quote Calculation ----------
  function getSelectedSize() {
    return CFG.PROPERTY_SIZES.find((s) => s.id === state.propertySizeId) || CFG.PROPERTY_SIZES[0];
  }

  function getAppliedReward() {
    if (!state.appliedRewardId) return null;
    const reward = CFG.LOYALTY_REWARDS.find((r) => r.id === state.appliedRewardId);
    if (!reward || getLoyaltyPoints() < reward.points) return null;
    return reward;
  }

  function computeQuote() {
    const size = getSelectedSize();
    const items = CFG.SERVICES.filter((svc) => state.selectedServices.has(svc.id)).map((svc) => ({
      ...svc,
      priceUsd: Math.round(svc.basePrice * size.multiplier)
    }));

    const subtotalUsd = items.reduce((sum, item) => sum + item.priceUsd, 0);
    const seasonalDiscountUsd = state.seasonalPlan ? Math.round(subtotalUsd * 0.15) : 0;
    const afterSeasonalUsd = Math.max(0, subtotalUsd - seasonalDiscountUsd);

    const isTonPay = state.paymentMethod === "ton_deposit" || state.paymentMethod === "ton_full";
    const tonDiscountUsd = isTonPay
      ? Math.round(afterSeasonalUsd * (CFG.TON.TON_DISCOUNT_PERCENT / 100))
      : 0;

    const reward = getAppliedReward();
    const loyaltyDiscountUsd = reward ? Math.min(reward.discountUsd, Math.max(0, afterSeasonalUsd - tonDiscountUsd)) : 0;

    const finalTotalUsd = Math.max(0, afterSeasonalUsd - tonDiscountUsd - loyaltyDiscountUsd);
    const depositUsd = Math.round(finalTotalUsd * (CFG.TON.DEPOSIT_PERCENT / 100));

    let dueNowUsd = 0;
    if (state.paymentMethod === "ton_deposit") dueNowUsd = depositUsd;
    else if (state.paymentMethod === "ton_full") dueNowUsd = finalTotalUsd;

    const tonDiscountForPreviewUsd = Math.round(afterSeasonalUsd * (CFG.TON.TON_DISCOUNT_PERCENT / 100));
    const tonPreviewLoyaltyUsd = reward
      ? Math.min(reward.discountUsd, Math.max(0, afterSeasonalUsd - tonDiscountForPreviewUsd))
      : 0;
    const tonPreviewTotalUsd = Math.max(0, afterSeasonalUsd - tonDiscountForPreviewUsd - tonPreviewLoyaltyUsd);
    const tonPreviewDepositUsd = Math.round(tonPreviewTotalUsd * (CFG.TON.DEPOSIT_PERCENT / 100));

    const totalTon = usdToTon(finalTotalUsd);
    const depositTon = usdToTon(depositUsd);
    const dueNowTon = usdToTon(dueNowUsd);
    const previewFullTon = usdToTon(tonPreviewTotalUsd);
    const previewDepositTon = usdToTon(tonPreviewDepositUsd);

    const multiplier = isTonPay ? CFG.TON.TON_LOYALTY_MULTIPLIER : 1;
    const pointsEarned = Math.round(finalTotalUsd * CFG.TON.BASE_POINTS_PER_USD * multiplier);

    return {
      size,
      items,
      subtotalUsd,
      seasonalDiscountUsd,
      tonDiscountUsd,
      loyaltyDiscountUsd,
      reward,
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

  // ---------- Live TON Price ----------
  async function fetchLiveTonPrice() {
    const pillEl = $("live-ton-rate");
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
        state.tonRateSource = "live";
        pillEl.textContent = `$${price.toFixed(2)} (Live)`;
        renderServices();
        renderCheckout();
        return;
      }
    } catch (_) {
      // Fall back gracefully
    }
    state.tonUsdRate = CFG.TON.FALLBACK_TON_USD;
    state.tonRateSource = "fallback";
    pillEl.textContent = `$${state.tonUsdRate.toFixed(2)} (Est.)`;
    renderServices();
    renderCheckout();
  }

  // ---------- Telegram & TON Connect Initialization ----------
  function initTelegram() {
    const tg = window.Telegram && window.Telegram.WebApp;
    if (tg && tg.initData) {
      state.isTelegram = true;
      tg.ready();
      tg.expand();
      const user = tg.initDataUnsafe && tg.initDataUnsafe.user;
      if (user) {
        const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
        if (fullName && !$("input-name").value) {
          $("input-name").value = fullName;
        }
      }
      $("diag-env").textContent = `Telegram Mini App (${tg.platform || "mobile"})`;
    } else {
      $("diag-env").textContent = "Standard Web Browser";
    }
  }

  function updateWalletUI(wallet) {
    if (wallet && wallet.account && wallet.account.address) {
      const addr = wallet.account.address;
      // Convert raw address to user-friendly if TonConnectUI helper is available
      let displayAddr = addr;
      try {
        if (window.TON_CONNECT_UI && typeof window.TON_CONNECT_UI.toUserFriendlyAddress === "function") {
          displayAddr = window.TON_CONNECT_UI.toUserFriendlyAddress(addr);
        }
      } catch (_) {
        displayAddr = addr;
      }
      state.connectedWallet = {
        address: displayAddr,
        rawAddress: addr,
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
      const slot = $("ton-connect-btn");
      slot.innerHTML = `<button id="btn-fallback-ton" class="btn-fallback-connect" type="button">Connect Tonkeeper</button>`;
      $("btn-fallback-ton").addEventListener("click", () => {
        showToast("TON Connect SDK loads automatically when online on HTTPS.");
      });
      return;
    }

    try {
      const tcUI = new window.TON_CONNECT_UI.TonConnectUI({
        manifestUrl: CFG.TON.MANIFEST_URL,
        buttonRootId: "ton-connect-btn",
        uiPreferences: {
          theme: "LIGHT",
          borderRadius: "m"
        }
      });

      state.tonConnectUI = tcUI;
      $("diag-sdk").textContent = "TON Connect UI v2 Ready";

      tcUI.onStatusChange((wallet) => {
        updateWalletUI(wallet);
      });

      if (tcUI.wallet) {
        updateWalletUI(tcUI.wallet);
      }
    } catch (err) {
      $("diag-sdk").textContent = "Init Error";
      console.error("TON Connect init error:", err);
    }
  }

  // ---------- Rendering ----------
  function renderServices() {
    const container = $("service-list");
    const size = getSelectedSize();

    container.innerHTML = CFG.SERVICES.map((svc) => {
      const selected = state.selectedServices.has(svc.id);
      const priceUsd = Math.round(svc.basePrice * size.multiplier);
      const priceTon = usdToTon(priceUsd);
      return `
        <button
          id="svc-${svc.id}"
          class="service-option ${selected ? "is-selected" : ""}"
          type="button"
          data-service-id="${svc.id}"
          aria-pressed="${selected}"
        >
          <div>
            <div class="service-top">
              <span class="service-name">${escapeHtml(svc.name)}</span>
              <span class="service-check" aria-hidden="true">${selected ? "&#10003;" : ""}</span>
            </div>
            <p class="service-desc">${escapeHtml(svc.description)}</p>
          </div>
          <div class="service-footer">
            <div>
              <span class="service-price">${formatUsd(priceUsd)}</span>
              <span class="service-price-ton">&middot; ${formatTon(priceTon)}</span>
            </div>
            <span class="service-cadence">${escapeHtml(svc.cadence)}</span>
          </div>
        </button>
      `;
    }).join("");

    container.querySelectorAll("[data-service-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.serviceId;
        if (state.selectedServices.has(id)) {
          if (state.selectedServices.size === 1) {
            showToast("Keep at least one service selected.");
            return;
          }
          state.selectedServices.delete(id);
        } else {
          state.selectedServices.add(id);
        }
        triggerHaptic("light");
        renderServices();
        renderCheckout();
      });
    });
  }

  function renderPropertySizes() {
    const container = $("property-size-list");
    container.innerHTML = CFG.PROPERTY_SIZES.map((sz) => {
      const selected = sz.id === state.propertySizeId;
      return `
        <button
          id="size-${sz.id}"
          class="size-btn ${selected ? "is-selected" : ""}"
          type="button"
          role="radio"
          aria-checked="${selected}"
          data-size-id="${sz.id}"
        >
          <span class="size-label">${escapeHtml(sz.label)}</span>
          <span class="size-detail">${escapeHtml(sz.detail)}</span>
        </button>
      `;
    }).join("");

    container.querySelectorAll("[data-size-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.propertySizeId = btn.dataset.sizeId;
        triggerHaptic("light");
        renderPropertySizes();
        renderServices();
        renderCheckout();
      });
    });
  }

  function renderTimeWindows() {
    const container = $("time-window-list");
    container.innerHTML = CFG.TIME_WINDOWS.map((win) => {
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

    container.querySelectorAll("[data-window-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.timeWindowId = btn.dataset.windowId;
        triggerHaptic("light");
        renderTimeWindows();
      });
    });
  }

  function renderAreasAndDefaultDate() {
    const select = $("input-area");
    select.innerHTML = CFG.BUSINESS.serviceAreas
      .map((area) => `<option value="${escapeHtml(area)}">${escapeHtml(area)}</option>`)
      .join("");

    const dateInput = $("input-date");
    const nextDate = new Date();
    nextDate.setDate(nextDate.getDate() + 2);
    // Avoid Sunday as default
    if (nextDate.getDay() === 0) nextDate.setDate(nextDate.getDate() + 1);
    const iso = nextDate.toISOString().split("T")[0];
    dateInput.min = new Date().toISOString().split("T")[0];
    dateInput.value = iso;
  }

  function renderCheckout() {
    const q = computeQuote();
    const merchantWallet = getMerchantWallet();

    // Line items
    const rows = q.items.map(
      (item) => `
        <div class="summary-row">
          <span>${escapeHtml(item.shortName)} (${escapeHtml(q.size.label)})</span>
          <strong>${formatUsd(item.priceUsd)}</strong>
        </div>
      `
    );

    if (q.seasonalDiscountUsd > 0) {
      rows.push(`
        <div class="summary-row is-discount">
          <span>Spring &amp; Fall Plan (15% off)</span>
          <span>-${formatUsd(q.seasonalDiscountUsd)}</span>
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

    $("summary-items").innerHTML = rows.join("");

    // Totals
    if (state.paymentMethod === "ton_deposit") {
      $("summary-due-label").textContent = `25% Deposit Now (Total ${formatUsd(q.finalTotalUsd)})`;
      $("summary-total-usd").textContent = formatUsd(q.depositUsd);
      $("summary-total-ton").textContent = formatTon(q.depositTon);
    } else if (state.paymentMethod === "ton_full") {
      $("summary-due-label").textContent = "Full Balance in TON";
      $("summary-total-usd").textContent = formatUsd(q.finalTotalUsd);
      $("summary-total-ton").textContent = formatTon(q.totalTon);
    } else {
      $("summary-due-label").textContent = "Estimated Total (Pay On-Site)";
      $("summary-total-usd").textContent = formatUsd(q.finalTotalUsd);
      $("summary-total-ton").textContent = "$0 due today";
    }

    $("summary-points-earned").textContent = `+${q.pointsEarned} Loyalty Pts${q.isTonPay ? " (2x TON)" : ""}`;

    // Payment option amounts (always show 5% TON-discounted preview on TON options)
    $("pay-amt-deposit").textContent = formatTon(q.previewDepositTon);
    $("pay-amt-full").textContent = formatTon(q.previewFullTon);
    $("pay-amt-onsite").textContent = "$0 due now";

    document.querySelectorAll(".pay-option").forEach((btn) => {
      btn.classList.toggle("is-selected", btn.dataset.pay === state.paymentMethod);
    });

    // Show notice if TON payment selected & receiving wallet not yet configured
    $("merchant-setup-notice").hidden = !(q.isTonPay && !merchantWallet);

    // Checkout button label & styling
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
      cta.textContent = "Confirm Booking Request";
    }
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

    // Rewards list
    $("reward-list").innerHTML = CFG.LOYALTY_REWARDS.map((r) => {
      const unlocked = pts >= r.points;
      const applied = state.appliedRewardId === r.id;
      return `
        <div class="reward-item">
          <div>
            <div class="reward-title">${escapeHtml(r.label)} &middot; <span class="mono">${r.points} pts</span></div>
            <div class="reward-detail">${escapeHtml(r.detail)}</div>
          </div>
          <button
            class="btn-secondary"
            type="button"
            data-reward-id="${r.id}"
            ${unlocked ? "" : "disabled"}
          >
            ${applied ? "Applied ✓" : unlocked ? "Apply" : `Need ${r.points - pts}`}
          </button>
        </div>
      `;
    }).join("");

    $("reward-list").querySelectorAll("[data-reward-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.rewardId;
        state.appliedRewardId = state.appliedRewardId === id ? null : id;
        showToast(state.appliedRewardId ? "Loyalty credit applied to your quote!" : "Loyalty credit removed.");
        renderRewardsAndBookings();
        renderCheckout();
      });
    });

    // Bookings list
    const histEl = $("booking-history-list");
    if (bookings.length === 0) {
      histEl.innerHTML = `
        <div class="empty-state">
          <p style="margin: 0 0 10px; font-weight: 700; color: var(--ink-primary);">No bookings yet</p>
          <p style="margin: 0;">Your scheduled Clean Portland visits and Tonkeeper payment receipts will appear here.</p>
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
        <div style="font-size: 0.84rem; color: var(--ink-secondary); margin-bottom: 8px;">
          ${escapeHtml(b.date)} &middot; ${escapeHtml(b.timeWindow)} &middot; ${escapeHtml(b.address)}
        </div>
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
    if (activeWallet && !input.value) {
      input.value = activeWallet;
    }

    const statusEl = $("merchant-wallet-status");
    const copyBlock = $("config-copy-block");
    if (activeWallet) {
      statusEl.innerHTML = `Active CleanPortland receiving address: <strong class="mono">${escapeHtml(shortAddress(activeWallet))}</strong> — Live Tonkeeper payments are enabled.`;
      copyBlock.hidden = false;
      $("config-snippet").textContent = `MERCHANT_WALLET: "${activeWallet}",`;
    } else {
      statusEl.textContent = "Not set yet. Paste your full CleanPortland Tonkeeper address (48 characters starting with UQ or EQ) to activate live Toncoin payments.";
      copyBlock.hidden = true;
    }
  }

  // ---------- Checkout Execution ----------
  function showCheckoutError(msg) {
    const el = $("checkout-error");
    if (!msg) {
      el.hidden = true;
      el.textContent = "";
    } else {
      el.hidden = false;
      el.textContent = msg;
    }
  }

  function validateForm() {
    const date = $("input-date").value.trim();
    const address = $("input-address").value.trim();
    const name = $("input-name").value.trim();
    const phone = $("input-phone").value.trim();

    if (!date) return "Please choose your preferred service date.";
    if (address.length < 5) return "Please enter your Portland street address.";
    if (name.length < 2) return "Please enter your name.";
    if (phone.length < 5) return "Please enter a phone number or email for arrival confirmation.";
    return "";
  }

  function generateBookingId() {
    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `CP-${ymd}-${rand}`;
  }

  function openReceiptModal(booking) {
    state.latestReceipt = booking;
    $("receipt-status-eyebrow").textContent =
      booking.paymentMethod === "onsite" ? "Booking Request Saved" : "Tonkeeper Payment Sent";

    const rows = [
      ["Booking Reference", `<span class="mono"><strong>${escapeHtml(booking.id)}</strong></span>`],
      ["Services", escapeHtml(booking.services.join(", "))],
      ["Property", escapeHtml(booking.propertySize)],
      ["Schedule", `${escapeHtml(booking.date)} (${escapeHtml(booking.timeWindow)})`],
      ["Location", `${escapeHtml(booking.address)} (${escapeHtml(booking.area)})`],
      ["Customer", `${escapeHtml(booking.name)} &middot; ${escapeHtml(booking.contact)}`],
      ["Total Estimate", `<strong>${formatUsd(booking.totalUsd)}</strong>`],
      ["Payment Status", escapeHtml(booking.paymentStatus)],
      ["Loyalty Earned", `<strong style="color: var(--ink-success);">+${booking.pointsEarned} pts</strong>`]
    ];

    if (booking.paidTon > 0) {
      rows.splice(7, 0, ["Paid via Tonkeeper", `<span class="mono"><strong>${formatTon(booking.paidTon)}</strong></span>`]);
    }

    $("receipt-details").innerHTML = rows
      .map(([k, v]) => `<div class="receipt-row"><span>${k}</span><span style="text-align: right;">${v}</span></div>`)
      .join("");

    const summaryText =
      `Clean Portland Booking ${booking.id}\n` +
      `Services: ${booking.services.join(", ")}\n` +
      `Property: ${booking.propertySize}\n` +
      `When: ${booking.date} (${booking.timeWindow})\n` +
      `Address: ${booking.address}, ${booking.area}\n` +
      `Customer: ${booking.name} (${booking.contact})\n` +
      `Estimate: ${formatUsd(booking.totalUsd)} | ${booking.paymentStatus}` +
      (booking.notes ? `\nNotes: ${booking.notes}` : "");

    $("btn-receipt-sms").href = `sms:${CFG.BUSINESS.phoneHref}?&body=${encodeURIComponent(summaryText)}`;
    $("btn-receipt-email").href = `mailto:${CFG.BUSINESS.email}?subject=${encodeURIComponent(`Clean Portland Booking ${booking.id}`)}&body=${encodeURIComponent(summaryText)}`;
    $("btn-receipt-copy").dataset.summary = summaryText;

    $("receipt-modal").classList.add("is-open");
  }

  async function handleCheckout() {
    showCheckoutError("");
    const q = computeQuote();
    const merchantWallet = getMerchantWallet();

    if (q.items.length === 0) {
      showCheckoutError("Please select at least one exterior service.");
      return;
    }

    if (q.isTonPay && !state.connectedWallet) {
      if (state.tonConnectUI) {
        await state.tonConnectUI.openModal();
      } else {
        showCheckoutError("TON Connect UI is unavailable offline. Switch to 'Pay On-Site' or open over HTTPS.");
      }
      return;
    }

    if (q.isTonPay && !merchantWallet) {
      switchTab("ton");
      showToast("Paste your CleanPortland Tonkeeper address to enable live TON payments.");
      $("input-merchant-wallet").focus();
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
        const transaction = {
          validUntil: Math.floor(Date.now() / 1000) + 300,
          messages: [
            {
              address: merchantWallet,
              amount: tonToNanotons(q.dueNowTon)
            }
          ]
        };
        const result = await state.tonConnectUI.sendTransaction(transaction);
        txBoc = (result && result.boc) || "signed";
      } catch (err) {
        btn.disabled = false;
        renderCheckout();
        const message = (err && err.message) || "Transaction was canceled in Tonkeeper.";
        showCheckoutError(message);
        triggerHaptic("error");
        return;
      }
      btn.disabled = false;
    }

    // Deduct redeemed points if applied, then add earned points
    const redeemedPts = q.reward ? q.reward.points : 0;
    adjustLoyaltyPoints(q.pointsEarned - redeemedPts);
    state.appliedRewardId = null;

    const booking = {
      id: bookingId,
      createdAt: new Date().toISOString(),
      services: q.items.map((i) => i.shortName),
      propertySize: q.size.label,
      seasonalPlan: state.seasonalPlan,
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
    triggerHaptic("success");
    renderCheckout();
    renderRewardsAndBookings();
    openReceiptModal(booking);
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------- Event Wiring ----------
  function bindEvents() {
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    $("seasonal-plan-toggle").addEventListener("change", (e) => {
      state.seasonalPlan = Boolean(e.target.checked);
      triggerHaptic("light");
      renderCheckout();
    });

    document.querySelectorAll(".pay-option").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.paymentMethod = btn.dataset.pay;
        showCheckoutError("");
        triggerHaptic("light");
        renderCheckout();
      });
    });

    $("btn-checkout").addEventListener("click", handleCheckout);

    $("btn-open-wallet-setup").addEventListener("click", () => {
      switchTab("ton");
      $("input-merchant-wallet").focus();
    });

    $("btn-new-booking-shortcut").addEventListener("click", () => switchTab("book"));

    // Owner wallet setup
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
      triggerHaptic("success");
    });

    $("btn-use-connected-wallet").addEventListener("click", async () => {
      if (!state.connectedWallet) {
        if (state.tonConnectUI) {
          await state.tonConnectUI.openModal();
        } else {
          showToast("Connect Tonkeeper first using the top-right button.");
        }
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
      showToast("Local override cleared.");
    });

    $("btn-copy-config-snippet").addEventListener("click", async () => {
      const snippet = $("config-snippet").textContent;
      try {
        await navigator.clipboard.writeText(snippet);
        showToast("Copied! Paste into config.js on GitHub.");
      } catch (_) {
        showToast("Select and copy the snippet above.");
      }
    });

    // Receipt modal
    $("btn-close-modal").addEventListener("click", () => {
      $("receipt-modal").classList.remove("is-open");
    });

    $("receipt-modal").addEventListener("click", (e) => {
      if (e.target === $("receipt-modal")) {
        $("receipt-modal").classList.remove("is-open");
      }
    });

    $("btn-receipt-copy").addEventListener("click", async (e) => {
      const text = e.currentTarget.dataset.summary || "";
      try {
        await navigator.clipboard.writeText(text);
        showToast("Booking summary copied!");
      } catch (_) {
        showToast("Unable to access clipboard.");
      }
    });
  }

  // ---------- Boot ----------
  function init() {
    initTelegram();
    renderAreasAndDefaultDate();
    renderPropertySizes();
    renderTimeWindows();
    renderServices();
    renderCheckout();
    renderRewardsAndBookings();
    renderSetupStatus();
    bindEvents();
    initTonConnect();
    fetchLiveTonPrice();
  }

  document.addEventListener("DOMContentLoaded", init);
})();

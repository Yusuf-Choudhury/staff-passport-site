(() => {
  const SUPABASE_URL = "https://wcsnisrmqrdyngqyyyxy.supabase.co/rest/v1";
  const SUPABASE_KEY = "sb_publishable_c4yUWF1AqgPxWNOAuZKH2A_th9E0k2W";
  const EVENT_ALLOW = new Set([
    "page_view",
    "sample_start",
    "sample_complete",
    "cta_click",
    "pricing_select",
    "waitlist_submit",
    "waitlist_success",
    "waitlist_error",
    "referral_copy"
  ]);
  const META_ALLOW = new Set([
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_content",
    "utm_term",
    "tier",
    "sample_type",
    "ref_present",
    "cta"
  ]);

  const configEl = document.getElementById("venture-config");
  const config = JSON.parse(configEl.textContent);
  const params = new URLSearchParams(window.location.search);

  function cleanTag(value) {
    if (!value) return null;
    const trimmed = String(value).trim().slice(0, 80);
    if (!trimmed) return null;
    if (!/^[A-Za-z0-9._~-]+$/.test(trimmed)) return null;
    return trimmed;
  }

  const utm = {
    utm_source: cleanTag(params.get("utm_source")),
    utm_medium: cleanTag(params.get("utm_medium")),
    utm_campaign: cleanTag(params.get("utm_campaign")),
    utm_content: cleanTag(params.get("utm_content")),
    utm_term: cleanTag(params.get("utm_term"))
  };
  const referredBy = cleanTag(params.get("ref"));

  function randomRef() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let out = "";
    for (let i = 0; i < 8; i++) out += alphabet[bytes[i] % alphabet.length];
    return out;
  }

  function ownRef() {
    const key = "wl_ref_" + config.slug;
    try {
      const existing = localStorage.getItem(key);
      if (existing && /^[A-Z0-9]{8}$/.test(existing)) return existing;
      const next = randomRef();
      localStorage.setItem(key, next);
      return next;
    } catch (err) {
      return randomRef();
    }
  }

  function headers() {
    return {
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + SUPABASE_KEY,
      "Content-Type": "application/json",
      Prefer: "return=minimal"
    };
  }

  function trackEvent(eventName, meta) {
    if (!EVENT_ALLOW.has(eventName)) return;
    const safe = {};
    const source = meta && typeof meta === "object" ? meta : {};
    for (const key of Object.keys(source)) {
      if (!META_ALLOW.has(key)) continue;
      const value = source[key];
      if (typeof value === "boolean") safe[key] = value;
      else if (typeof value === "string") {
        const cleaned = cleanTag(value);
        if (cleaned) safe[key] = cleaned;
      }
    }
    for (const key of Object.keys(utm)) {
      if (utm[key]) safe[key] = utm[key];
    }
    if (referredBy) safe.ref_present = true;
    const body = JSON.stringify({
      venture_slug: config.slug,
      event_name: eventName,
      meta: safe
    });
    try {
      fetch(SUPABASE_URL + "/ventures_events", {
        method: "POST",
        headers: headers(),
        body,
        keepalive: true
      }).catch(() => {});
    } catch (err) {}
  }

  trackEvent("page_view", { sample_type: config.sampleType });

  /* keep campaign tags and referral code across internal page links */
  (function preserveQuery() {
    const keep = new URLSearchParams();
    for (const key of Object.keys(utm)) if (utm[key]) keep.set(key, utm[key]);
    if (referredBy) keep.set("ref", referredBy);
    const qs = keep.toString();
    if (!qs) return;
    document.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute("href");
      if (!href || /^(https?:|mailto:|tel:)/i.test(href)) return;
      try {
        const url = new URL(href, window.location.href);
        if (url.origin !== window.location.origin) return;
        keep.forEach((v, k) => url.searchParams.set(k, v));
        a.setAttribute("href", url.pathname + url.search + url.hash);
      } catch (err) {}
    });
  })();

  /* mobile drawer */
  const menuBtn = document.querySelector(".menu-btn");
  const drawer = document.getElementById("mobile-drawer");
  if (menuBtn && drawer) {
    const setOpen = (open) => {
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
      menuBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      drawer.hidden = !open;
    };
    menuBtn.addEventListener("click", () => setOpen(drawer.hidden));
    drawer.addEventListener("click", (e) => { if (e.target.closest("a")) setOpen(false); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !drawer.hidden) { setOpen(false); menuBtn.focus(); }
    });
    window.addEventListener("resize", () => { if (window.innerWidth > 820 && !drawer.hidden) setOpen(false); });
  }

  document.querySelectorAll("[data-cta]").forEach((el) => {
    el.addEventListener("click", () => {
      trackEvent("cta_click", { cta: el.getAttribute("data-cta") || "cta" });
    });
  });

  const tierSelect = document.getElementById("tier");
  document.querySelectorAll("[data-tier]").forEach((el) => {
    el.addEventListener("click", () => {
      const tier = el.getAttribute("data-tier");
      if (tierSelect && tier) tierSelect.value = tier;
      trackEvent("pricing_select", { tier: tier || "waitlist" });
    });
  });

  function money(n) {
    return "£" + Math.round(n).toLocaleString("en-GB");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  function redact(value) {
    const text = String(value);
    if (text.length <= 8) return "••••";
    return text.slice(0, 4) + "…" + text.slice(-2);
  }

  function scanLeaks(text) {
    const rules = [
      { kind: "OpenAI-style key", re: /\bsk-[A-Za-z0-9_-]{12,}\b/g },
      { kind: "AWS access key id", re: /\bAKIA[0-9A-Z]{16}\b/g },
      { kind: "GitHub token", re: /\bghp_[A-Za-z0-9]{20,}\b/g },
      { kind: "Private key block", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g }
    ];
    const findings = [];
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
      rules.forEach((rule) => {
        rule.re.lastIndex = 0;
        let match;
        while ((match = rule.re.exec(line))) {
          findings.push({ line: index + 1, kind: rule.kind, preview: redact(match[0]) });
        }
      });
    });
    return findings;
  }

  /* workbench tabs */
  document.querySelectorAll("[data-workbench]").forEach((wb) => {
    const tabs = Array.from(wb.querySelectorAll("[data-wb-tab]"));
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const name = tab.getAttribute("data-wb-tab");
        tabs.forEach((t) => t.setAttribute("aria-selected", t === tab ? "true" : "false"));
        wb.querySelectorAll("[data-wb-panel]").forEach((panel) => {
          panel.hidden = panel.getAttribute("data-wb-panel") !== name;
        });
      });
    });
  });

  /* Latchkey */
  document.querySelectorAll('[data-workbench="latchkey"]').forEach((wb) => {
    const input = wb.querySelector("#lk-env");
    const gutter = wb.querySelector("[data-lk-gutter]");
    const results = wb.querySelector("[data-lk-results]");
    const status = wb.querySelector("[data-lk-status]");
    const original = input.value;
    function gutters() {
      const n = input.value.replace(/\r?\n$/, "").split(/\r?\n/).length;
      let html = "";
      for (let i = 1; i <= n; i++) html += "<span>" + i + "</span>";
      gutter.innerHTML = html;
      wb.querySelector("[data-lk-lines]").textContent = String(n);
    }
    gutters();
    input.addEventListener("input", gutters);
    input.addEventListener("scroll", () => { gutter.scrollTop = input.scrollTop; });
    wb.querySelector("[data-lk-scan]").addEventListener("click", () => {
      trackEvent("sample_start", { sample_type: "leak-scan" });
      const findings = scanLeaks(input.value);
      wb.querySelector("[data-lk-findings]").textContent = String(findings.length);
      wb.querySelector("[data-lk-redacted]").textContent = String(findings.length);
      wb.querySelector("[data-lk-count]").textContent = String(findings.length);
      status.className = "status " + (findings.length ? "is-bad" : "is-ok");
      status.textContent = findings.length ? "Review findings" : "No patterns found";
      if (!findings.length) {
        results.innerHTML = '<p class="result-title">No key-shaped strings found in this text.</p><p class="hint">This preview only checks common key patterns. It is not a full audit.</p>';
      } else {
        const rows = findings.map((f) => "<tr><td>" + f.line + "</td><td>" + escapeHtml(f.kind) + "</td><td class=\"mono\">" + escapeHtml(f.preview) + "</td></tr>").join("");
        results.innerHTML = '<p class="result-title">' + findings.length + " possible leak" + (findings.length === 1 ? "" : "s") + ' found locally</p><table class="findings"><thead><tr><th>Line</th><th>Pattern</th><th>Redacted</th></tr></thead><tbody>' + rows + '</tbody></table><p class="hint">Values are redacted on this page. Nothing was uploaded.</p>';
      }
      trackEvent("sample_complete", { sample_type: "leak-scan" });
    });
    wb.querySelector("[data-lk-reset]").addEventListener("click", () => {
      input.value = original;
      gutters();
      results.innerHTML = '<p class="hint">Run the scan to list key-shaped strings with redacted values.</p>';
      status.className = "status";
      status.textContent = "Not scanned";
      wb.querySelector("[data-lk-findings]").textContent = "–";
      wb.querySelector("[data-lk-redacted]").textContent = "–";
    });

    function pending() {
      const left = Array.from(wb.querySelectorAll("[data-lk-request]:not([data-lk-done])")).filter((li) => !li.getAttribute("data-state")).length;
      wb.querySelector("[data-lk-pending]").textContent = String(left);
      wb.querySelector("[data-lk-approval-status]").textContent = left ? left + " pending" : "All decided";
    }
    wb.querySelectorAll("[data-lk-request]:not([data-lk-done])").forEach((li) => {
      const decide = (state, label, cls) => {
        li.setAttribute("data-state", state);
        const badge = li.querySelector("[data-lk-decision]");
        badge.textContent = label;
        badge.className = "status " + cls;
        li.querySelectorAll("button").forEach((b) => { b.disabled = true; });
        pending();
      };
      li.querySelector("[data-lk-approve]").addEventListener("click", () => decide("approved", "Approved once", "is-ok"));
      li.querySelector("[data-lk-deny]").addEventListener("click", () => decide("denied", "Denied", "is-bad"));
    });
  });

  /* Holdslot */
  const HS_LABEL = { held: "Held · deposit paid", awaiting: "Deposit requested", gap: "Gap", none: "No deposit asked", offered: "Gap offered" };
  document.querySelectorAll('[data-workbench="holdslot"]').forEach((wb) => {
    const slots = Array.from(wb.querySelectorAll("[data-hs-slot]"));
    const live = wb.querySelector("[data-hs-live]");
    const deposit = 25;
    function render() {
      const count = (s) => slots.filter((el) => el.getAttribute("data-status") === s).length;
      wb.querySelector("[data-hs-held]").textContent = String(count("held"));
      wb.querySelector("[data-hs-awaiting]").textContent = String(count("awaiting"));
      wb.querySelector("[data-hs-gaps]").textContent = String(count("gap"));
      wb.querySelector("[data-hs-value]").textContent = money(count("held") * deposit);
      slots.forEach((el) => { el.querySelector("[data-hs-label]").textContent = HS_LABEL[el.getAttribute("data-status")]; });
      const gapList = wb.querySelector("[data-hs-gaplist]");
      const gaps = slots.filter((el) => ["gap", "offered"].includes(el.getAttribute("data-status")));
      gapList.innerHTML = gaps.length ? gaps.map((el) => {
        const clone = el.cloneNode(true);
        clone.removeAttribute("hidden");
        return clone.outerHTML;
      }).join("") : '<li class="hs-slot"><span>No gaps in this sample day.</span></li>';
    }
    function act(button) {
      const slot = button.closest("[data-hs-slot]");
      if (!slot) return;
      const time = slot.querySelector(".hs-time").textContent;
      if (button.hasAttribute("data-hs-request")) {
        slot.setAttribute("data-status", "awaiting");
        slot.querySelector(".hs-act").innerHTML = '<button class="btn btn-xs btn-ghost" type="button" data-hs-paid>Mark deposit paid</button>';
        live.textContent = "Deposit SMS marked as sent for " + time + " in this synthetic diary. No SMS was sent.";
      } else if (button.hasAttribute("data-hs-paid")) {
        slot.setAttribute("data-status", "held");
        slot.querySelector(".hs-act").innerHTML = '<span class="hs-done">✓</span>';
        live.textContent = time + " is now held. The deposit is credited to treatment when the patient attends.";
      } else if (button.hasAttribute("data-hs-offer")) {
        slot.setAttribute("data-status", "offered");
        slot.querySelector(".hs-act").innerHTML = '<span class="hs-done">Offered</span>';
        live.textContent = "Gap at " + time + " marked as offered in this synthetic diary.";
      }
      render();
      applyFilter();
    }
    wb.addEventListener("click", (e) => {
      const button = e.target.closest("button");
      if (button && (button.hasAttribute("data-hs-request") || button.hasAttribute("data-hs-paid") || button.hasAttribute("data-hs-offer"))) act(button);
    });
    let filter = "all";
    function applyFilter() {
      slots.forEach((el) => {
        const s = el.getAttribute("data-status");
        const show = filter === "all" || s === filter || (filter === "gap" && s === "offered");
        el.hidden = !show;
      });
    }
    wb.querySelectorAll("[data-hs-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        filter = btn.getAttribute("data-hs-filter");
        wb.querySelectorAll("[data-hs-filter]").forEach((b) => b.setAttribute("aria-pressed", b === btn ? "true" : "false"));
        applyFilter();
      });
    });
    render();

    const calc = wb.querySelector("[data-hs-calc]");
    calc.addEventListener("click", () => {
      trackEvent("sample_start", { sample_type: "dna-recovery" });
      const a = Number(wb.querySelector("#appointments").value);
      const r = Number(wb.querySelector("#missed-rate").value);
      const f = Number(wb.querySelector("#average-fee").value);
      const d = Number(wb.querySelector("#deposit").value);
      const error = wb.querySelector("#sample-error");
      if (![a, r, f, d].every((n) => Number.isFinite(n)) || a < 0 || r < 0 || r > 100 || f < 0 || d < 0) {
        error.textContent = "Enter appointments, a missed rate from 0 to 100, an average fee, and a deposit.";
        return;
      }
      error.textContent = "";
      const missed = a * (r / 100);
      wb.querySelector("[data-hs-calc-result]").innerHTML =
        '<p class="result-title">Illustration from the figures entered</p><dl class="metrics">' +
        "<div><dt>Missed appointments</dt><dd>" + missed.toFixed(1) + "</dd></div>" +
        "<div><dt>Fee exposure</dt><dd>" + money(missed * f) + "</dd></div>" +
        "<div><dt>If each missed slot had a deposit</dt><dd>" + money(missed * d) + "</dd></div>" +
        "<div><dt>Deposit entered</dt><dd>" + money(d) + "</dd></div></dl>" +
        '<p class="hint">Illustration only. Not a forecast, and not a promise that deposits will be collected.</p>';
      trackEvent("sample_complete", { sample_type: "dna-recovery" });
    });
  });

  /* Staff Passport */
  document.querySelectorAll('[data-workbench="passports"]').forEach((wb) => {
    const asOf = wb.getAttribute("data-asof") || "2026-12-25";
    const asOfDate = new Date(asOf + "T00:00:00");
    const labels = { rtw: "Right to work", dbs: "DBS", train: "Training" };
    function classify(value) {
      if (value === "valid-indef") return { status: "Valid", cls: "flag-ok", group: "ok", days: Infinity, date: "No expiry" };
      if (!value || value === "missing") return { status: "Missing", cls: "flag-bad", group: "bad", days: -Infinity, date: "—" };
      const exp = new Date(value + "T00:00:00");
      const days = Math.round((exp - asOfDate) / 86400000);
      if (Number.isNaN(days)) return { status: "Missing", cls: "flag-bad", group: "bad", days: -Infinity, date: "—" };
      if (days < 0) return { status: "Expired", cls: "flag-bad", group: "bad", days, date: value };
      if (days <= 30) return { status: days + " days", cls: "flag-soon", group: "soon", days, date: value };
      if (days <= 60) return { status: days + " days", cls: "flag-soon", group: "soon", days, date: value };
      return { status: "Valid", cls: "flag-ok", group: "ok", days, date: value };
    }
    const rows = Array.from(wb.querySelectorAll("[data-sp-row]"));
    const data = rows.map((row) => {
      const recs = ["rtw", "dbs", "train"].map((k) => ({ key: k, ...classify(row.getAttribute("data-" + k)) }));
      recs.forEach((r) => {
        row.querySelector('[data-sp-cell="' + r.key + '"]').innerHTML = '<span class="flag ' + r.cls + '">' + escapeHtml(r.status) + "</span>";
      });
      return { row, name: row.getAttribute("data-name"), role: row.getAttribute("data-role"), recs };
    });
    const all = data.flatMap((d) => d.recs.map((r) => ({ ...r, name: d.name })));
    wb.querySelector("[data-sp-expired]").textContent = String(all.filter((r) => r.status === "Expired").length);
    wb.querySelector("[data-sp-soon]").textContent = String(all.filter((r) => r.group === "soon").length);
    wb.querySelector("[data-sp-missing]").textContent = String(all.filter((r) => r.status === "Missing").length);

    const pack = wb.querySelector("[data-sp-pack]");
    function showPack(d) {
      data.forEach((x) => x.row.setAttribute("aria-selected", x === d ? "true" : "false"));
      const issues = d.recs.filter((r) => r.group !== "ok").length;
      pack.innerHTML = "<h4>Evidence pack · " + escapeHtml(d.name) + '</h4><span class="role">' + escapeHtml(d.role) + "</span><ul>" +
        d.recs.map((r) => "<li><span>" + labels[r.key] + "<small>" + escapeHtml(r.date) + '</small></span><span class="flag ' + r.cls + '">' + escapeHtml(r.status) + "</span></li>").join("") +
        '</ul><p class="hint" style="margin-top:12px">' + (issues ? issues + " record" + (issues === 1 ? "" : "s") + " to review." : "All records in date.") + " Synthetic. Not a compliance decision.</p>";
    }
    data.forEach((d) => {
      d.row.addEventListener("click", () => showPack(d));
      d.row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showPack(d); } });
    });
    showPack(data.find((d) => d.recs.some((r) => r.group !== "ok")) || data[0]);

    wb.querySelectorAll("[data-sp-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const f = btn.getAttribute("data-sp-filter");
        wb.querySelectorAll("[data-sp-filter]").forEach((b) => b.setAttribute("aria-pressed", b === btn ? "true" : "false"));
        data.forEach((d) => {
          const show = f === "all" || (f === "bad" && d.recs.some((r) => r.group === "bad")) || (f === "soon" && d.recs.some((r) => r.group === "soon"));
          d.row.hidden = !show;
        });
      });
    });

    const expiry = wb.querySelector("[data-sp-expiry]");
    expiry.innerHTML = all.filter((r) => r.status !== "Missing").sort((a, b) => a.days - b.days).map((r) =>
      '<li><span class="mono">' + escapeHtml(r.date) + "</span><span>" + escapeHtml(r.name) + "</span><span>" + labels[r.key] + '</span><span class="flag ' + r.cls + '">' + escapeHtml(r.status) + "</span></li>"
    ).join("") + all.filter((r) => r.status === "Missing").map((r) =>
      '<li><span class="mono">—</span><span>' + escapeHtml(r.name) + "</span><span>" + labels[r.key] + '</span><span class="flag flag-bad">Missing</span></li>'
    ).join("");

    const check = wb.querySelector("[data-sp-check]");
    check.addEventListener("click", () => {
      trackEvent("sample_start", { sample_type: "expiry-check" });
      const error = wb.querySelector("#sample-error");
      const list = Array.from(wb.querySelectorAll("[data-staff-row]"));
      let bad = false;
      const checked = list.map((row) => {
        const expires = row.querySelector("input").value.trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(expires)) bad = true;
        const c = classify(expires);
        return { name: row.getAttribute("data-name"), record: row.getAttribute("data-record"), expires, status: c.status === "Valid" || c.group !== "ok" ? c.status : c.status, cls: c.cls, group: c.group };
      });
      if (bad) {
        error.textContent = "Each row needs an expiry date as YYYY-MM-DD.";
        return;
      }
      error.textContent = "";
      const body = checked.map((r) => "<tr><td>" + escapeHtml(r.name) + "</td><td>" + escapeHtml(r.record) + "</td><td>" + escapeHtml(r.expires) + '</td><td><span class="flag ' + r.cls + '">' + escapeHtml(r.status) + "</span></td></tr>").join("");
      const expired = checked.filter((r) => r.status === "Expired").length;
      const soon = checked.filter((r) => r.group === "soon").length;
      wb.querySelector("[data-sp-check-result]").innerHTML = '<p class="result-title">' + expired + " expired, " + soon + ' due within 60 days</p><table class="roster"><thead><tr><th>Staff</th><th>Record</th><th>Expires</th><th>Status</th></tr></thead><tbody>' + body + '</tbody></table><p class="hint">Checked against ' + escapeHtml(asOf) + ". Synthetic roster. Not a compliance decision.</p>";
      trackEvent("sample_complete", { sample_type: "expiry-check" });
    });
  });

  /* waitlist */
  const form = document.getElementById("waitlist-form");
  const success = document.getElementById("waitlist-success");
  const formError = document.getElementById("form-error");
  const emailInput = document.getElementById("email");

  function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }

  function referralLink(code) {
    const url = new URL(window.location.href);
    if (Number(document.body.getAttribute("data-depth") || "0") > 0) {
      url.pathname = url.pathname.replace(/index\.html$/, "").replace(/[^/]+\/$/, "");
    }
    url.search = "";
    url.hash = "";
    url.searchParams.set("ref", code);
    return url.toString();
  }

  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = (emailInput.value || "").trim();
      const tier = tierSelect ? tierSelect.value : "waitlist";
      if (!email) {
        formError.textContent = "Enter an email address.";
        emailInput.focus();
        return;
      }
      if (!validEmail(email)) {
        formError.textContent = "Enter a valid email address.";
        emailInput.focus();
        return;
      }
      formError.textContent = "";
      const refCode = ownRef();
      const payload = {
        venture_slug: config.slug,
        email,
        tier,
        ref_code: refCode,
        referred_by: referredBy,
        utm_source: utm.utm_source,
        utm_medium: utm.utm_medium,
        utm_campaign: utm.utm_campaign,
        utm_content: utm.utm_content,
        utm_term: utm.utm_term
      };
      const submit = form.querySelector("button[type=submit]");
      submit.disabled = true;
      trackEvent("waitlist_submit", { tier, sample_type: config.sampleType });
      try {
        const response = await fetch(SUPABASE_URL + "/ventures_waitlist", {
          method: "POST",
          headers: headers(),
          body: JSON.stringify(payload)
        });
        if (!response.ok && response.status !== 409) {
          throw new Error("save failed");
        }
        trackEvent("waitlist_success", { tier });
        form.hidden = true;
        success.hidden = false;
        const link = referralLink(refCode);
        const refInput = document.getElementById("referral-link");
        refInput.value = link;
        document.getElementById("referral-code").textContent = refCode;
        success.focus();
      } catch (err) {
        trackEvent("waitlist_error", { tier });
        formError.textContent = "Could not save that just now. Please try again.";
      } finally {
        submit.disabled = false;
      }
    });
  }

  const copyBtn = document.getElementById("copy-referral");
  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      const refInput = document.getElementById("referral-link");
      const status = document.getElementById("copy-status");
      try {
        await navigator.clipboard.writeText(refInput.value);
        status.textContent = "Referral link copied.";
      } catch (err) {
        refInput.focus();
        refInput.select();
        status.textContent = "Select the link and copy it.";
      }
      trackEvent("referral_copy", {});
    });
  }
})();

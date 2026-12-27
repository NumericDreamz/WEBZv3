(function () {
  "use strict";

  console.log("[Tier1Page] build 2026-12-21_04 loaded");

  const STATUS_KEY = "backlog_status_map_v1";
  const BRIEFING_KEY = "portal_tier1_briefing_v1";
  const LTI_STORE_KEY = "portal_lti_base_ymd_v1";
  const LTI_DEFAULT_BASE_YMD = "2025-08-27"; // 481 days as of 2026-12-21
  const POLL_MS = 60 * 1000;

  function $(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function safeLoad(key) {
    const store = window.PortalApp?.Storage;
    if (store && typeof store.load === "function") {
      const v = store.load(key);
      return (v && typeof v === "object") ? v : {};
    }
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "{}");
      return (parsed && typeof parsed === "object") ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function getTodayYmdChicago() {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Chicago",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(new Date());
    } catch (_) {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
  }

  function formatDueDate(ymdRaw) {
    const s = String(ymdRaw || "").trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      try {
        const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
        return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
      } catch (_) {}
    }
    return s || "—";
  }

  function pillFor(status) {
    if (status === "awaiting_parts") return { cls: "backlogStatus-awaiting_parts", text: "Attention Required" };
    if (status === "in_progress")    return { cls: "backlogStatus-in_progress",    text: "In Progress" };
    if (status === "on_order")       return { cls: "backlogStatus-on_order",       text: "On Order" };
    if (status === "contractor")     return { cls: "backlogStatus-contractor",     text: "Contractor" };
    if (status === "scheduled")      return { cls: "backlogStatus-scheduled",      text: "Kitted" };
    if (status === "complete")       return { cls: "backlogStatus-complete",       text: "Complete" };
    if (status === "hold")           return { cls: "backlogStatus-hold",           text: "HOLD" };
    return { cls: "backlogStatus-awaiting_parts", text: "Attention Required" };
  }

  function normalizeBacklogStatus(raw) {
    const s = String(raw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!s) return "";
    if (s === "attention_required" || s === "attention_needed" || s === "awaiting_parts" || s === "awaiting") return "awaiting_parts";
    if (s === "scheduled" || s === "kitted") return "scheduled";
    if (s === "hold") return "hold";
    if (s === "on_order") return "on_order";
    if (s === "in_progress") return "in_progress";
    if (s === "contractor") return "contractor";
    if (s === "complete" || s === "completed") return "complete";
    return s;
  }

  function computeDaysSinceYmd(baseYmd) {
    const todayYmd = getTodayYmdChicago();
    const m1 = String(baseYmd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const m2 = String(todayYmd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m1 || !m2) return 0;
    const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]), 12, 0, 0);
    const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]), 12, 0, 0);
    return Math.max(0, Math.floor((t2 - t1) / 86400000));
  }

  function getLtiBaseYmd() {
    const raw = safeLoad(LTI_STORE_KEY);
    const saved = String(raw?.baseYmd || "").trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(saved) ? saved : LTI_DEFAULT_BASE_YMD;
  }

  function saveLtiBaseYmd(baseYmd) {
    const payload = { baseYmd: String(baseYmd || "").trim(), updatedAt: new Date().toISOString() };
    const store = window.PortalApp?.Storage;
    if (store && typeof store.save === "function") {
      try { store.save(LTI_STORE_KEY, payload); } catch (_) {}
    } else {
      try { localStorage.setItem(LTI_STORE_KEY, JSON.stringify(payload)); } catch (_) {}
    }
  }

  function formatLongDateYmd(ymd) {
    const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(ymd || "");
    try {
      const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
      return dt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
    } catch (_) {
      return ymd;
    }
  }

  function updateLtiCount() {
    const baseYmd = getLtiBaseYmd();
    const el = $("t1LtiDays");
    if (el) el.textContent = String(computeDaysSinceYmd(baseYmd));
    const sinceEl = $("t1LtiSince");
    if (sinceEl) sinceEl.textContent = `Since ${formatLongDateYmd(baseYmd)}`;
  }

  function initLtiResetModal() {
    const openBtn = $("t1LtiResetBtn");
    const backdrop = $("t1LtiConfirmBackdrop");
    const cancelBtn = $("t1LtiCancelBtn");
    const confirmBtn = $("t1LtiConfirmBtn");
    if (!openBtn || !backdrop || !cancelBtn || !confirmBtn) return;

    function openModal() {
      backdrop.classList.add("is-open");
      backdrop.setAttribute("aria-hidden", "false");
      setTimeout(() => { try { cancelBtn.focus(); } catch (_) {} }, 0);
    }

    function closeModal() {
      backdrop.classList.remove("is-open");
      backdrop.setAttribute("aria-hidden", "true");
    }

    openBtn.addEventListener("click", openModal);
    cancelBtn.addEventListener("click", closeModal);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && backdrop.classList.contains("is-open")) {
        closeModal();
      }
    });
    confirmBtn.addEventListener("click", () => {
      saveLtiBaseYmd(getTodayYmdChicago());
      updateLtiCount();
      closeModal();
    });
  }

  function updateBriefingCount() {
    const raw = safeLoad(BRIEFING_KEY);
    const items = Array.isArray(raw?.items) ? raw.items : [];
    const el = $("t1SumBriefing");
    if (el) el.textContent = String(items.length);
  }

  function renderPastDue(items) {
    const grid = $("t1PastDueGrid");
    const countEl = $("t1PastDueCount");
    const sumEl = $("t1SumPastDue");
    if (!grid) return;

    const todayYmd = getTodayYmdChicago();
    const filtered = (Array.isArray(items) ? items : []).filter((it) => {
      const subloc = String(it?.Sublocation || "").trim();
      if (subloc && !subloc.includes("200")) return false;
      const due = String(it?.["Compliance Finish"] || "").trim().slice(0, 10);
      const state = String(it?.["Due State"] || "").trim().toLowerCase();
      if (/^\d{4}-\d{2}-\d{2}$/.test(due)) {
        return due <= todayYmd;
      }
      return state === "past_due" || state === "due_today";
    });

    if (countEl) countEl.textContent = String(filtered.length);
    if (sumEl) sumEl.textContent = String(filtered.length);

    if (!filtered.length) {
      grid.innerHTML = `<div class="t1-empty">No past due or due today Plant 200 PMs/PdMs.</div>`;
      return;
    }

    grid.innerHTML = filtered.map((it) => {
      const taskNum = String(it?.["Task Number"] || "").trim() || "—";
      const assetDesc = String(it?.["Asset Description"] || "").trim() || String(it?.Sublocation || "").trim() || "Asset";
      const assignedTech = String(it?.["Assigned Tech"] || "").trim();
      const techLabel = assignedTech || "Unassigned";
      const dueRaw = String(it?.["Compliance Finish"] || "").trim().slice(0, 10);
      const isOverdue = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw)
        ? dueRaw < todayYmd
        : String(it?.["Due State"] || "").trim().toLowerCase() === "past_due";
      const dueStr = formatDueDate(it?.["Compliance Finish"]);
      const taskType = String(it?.["Task Type"] || "").trim().toUpperCase();
      const cls = isOverdue ? "is-overdue" : "is-due-today";
      const tag = isOverdue ? "PAST DUE" : "DUE TODAY";

      return `
        <div class="pd-tile ${cls}">
          <div class="pd-tileTop">
            <span class="pd-taskNum">#${esc(taskNum)}</span>
            <span class="pd-stateTag ${cls}">${tag}</span>
          </div>
          <div class="pd-assetDesc">${esc(assetDesc)}</div>
          <div class="pd-tech ${assignedTech ? "" : "is-unassigned"}">Tech: ${esc(techLabel)}</div>
          <div class="pd-tileFoot">
            <span class="pd-dueText">Due: ${esc(dueStr)}</span>
            ${taskType ? `<span class="pd-typePill">${esc(taskType)}</span>` : ""}
          </div>
        </div>
      `;
    }).join("");
  }

  function renderCurrentTasks(items) {
    const grid = $("t1CurrentGrid");
    const countEl = $("t1CurrentCount");
    const sumEl = $("t1SumCurrent");
    if (!grid) return;

    const list = Array.isArray(items) ? items : [];
    const statusMap = safeLoad(STATUS_KEY);

    if (countEl) countEl.textContent = String(list.length);
    if (sumEl) sumEl.textContent = String(list.length);

    if (!list.length) {
      grid.innerHTML = `<div class="t1-empty">No active New Tasks right now.</div>`;
      return;
    }

    grid.innerHTML = list.map((it) => {
      const taskNum = String(it?.["Task Number"] || "").trim() || "—";
      const assetDesc = String(it?.["Asset Description"] || "").trim() || String(it?.Sublocation || "").trim() || "Asset";
      const opRaw = String(it?.["Operating Status"] || "").trim().toLowerCase();
      const stateCls = opRaw === "down" ? "is-down" : opRaw === "reduced" ? "is-reduced" : "";
      const opTag = stateCls === "is-down" ? `<span class="ct-opTag is-down">DOWN</span>`
                  : stateCls === "is-reduced" ? `<span class="ct-opTag is-reduced">REDUCED</span>`
                  : "";
      const manual = taskNum !== "—" ? String(statusMap?.[taskNum] || "").trim() : "";
      const flag = pillFor(normalizeBacklogStatus(manual || it?.["Auto Status"] || "awaiting_parts"));

      return `
        <div class="ct-tile ${stateCls}">
          <div class="ct-tileTop">
            <span class="ct-taskNum">#${esc(taskNum)}</span>
            ${opTag}
          </div>
          <div class="ct-assetDesc">${esc(assetDesc)}</div>
          <div class="ct-tileFoot">
            <span class="backlogStatusPill ${esc(flag.cls)}">${esc(flag.text)}</span>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderStatusMonitor(items) {
    const grid = $("t1StatusGrid");
    const countEl = $("t1StatusCount");
    const sumEl = $("t1SumStatus");
    if (!grid) return;

    const list = (Array.isArray(items) ? items : []).filter((it) => {
      const subloc = String(it?.subLocation || it?.["Sub-Location"] || it?.sublocation || "").trim();
      const opLow = String(it?.operationalStatus || it?.["Operational Status"] || "").trim().toLowerCase();
      return subloc.includes("200") && (opLow === "down" || opLow === "reduced");
    });

    const rank = (it) => {
      const st = String(it?.operationalStatus || it?.["Operational Status"] || "").trim().toLowerCase();
      if (st === "down") return 0;
      if (st === "reduced") return 1;
      return 2;
    };
    list.sort((a, b) => rank(a) - rank(b));

    if (countEl) countEl.textContent = String(list.length);
    if (sumEl) sumEl.textContent = String(list.length);

    if (!list.length) {
      grid.innerHTML = `<div class="t1-empty">No Plant 200 Down or Reduced items on the Status Monitor.</div>`;
      return;
    }

    grid.innerHTML = list.map((it) => {
      const op = String(it?.operationalStatus || it?.["Operational Status"] || "").trim();
      const opLow = op.toLowerCase();
      const cardCls = opLow === "down" ? "is-down" : opLow === "reduced" ? "is-reduced" : "is-complete";
      const tagLabel = opLow === "down" ? "DOWN" : opLow === "reduced" ? "REDUCED" : (op || "UP").toUpperCase();
      const assetDesc = String(it?.assetDescription || it?.["Asset Description"] || it?.assetId || "Asset").trim();
      const assetId = String(it?.assetId || it?.["Asset ID"] || "").trim();
      const subloc = String(it?.subLocation || it?.["Sub-Location"] || "").trim();
      const woNum = String(it?.workOrderNumber || it?.["Work Order #"] || "").trim();
      const woDesc = String(it?.workOrderDescription || it?.["WO Description"] || "").trim();
      const woStatus = String(it?.workOrderStatus || it?.["WO Status"] || "").trim();
      const metaLine = [
        assetId ? `Asset ${assetId}` : "",
        subloc,
        woNum ? `WO/Task ${woNum}` : "",
        woStatus
      ].filter(Boolean).join(" • ");

      return `
        <div class="t1-statusCard ${cardCls}">
          <div class="t1-statusTop">
            <span class="t1-statusAsset">${esc(assetDesc)}</span>
            <span class="ct-opTag ${cardCls === "is-down" ? "is-down" : cardCls === "is-reduced" ? "is-reduced" : ""}">${esc(tagLabel)}</span>
          </div>
          ${woDesc ? `<div class="t1-statusMeta">${esc(woDesc)}</div>` : ""}
          ${metaLine ? `<div class="t1-muted">${esc(metaLine)}</div>` : ""}
        </div>
      `;
    }).join("");
  }

  function renderBacklog(items) {
    const listEl = $("t1BacklogList");
    const countEl = $("t1BacklogCount");
    const sumEl = $("t1SumBacklog");
    if (!listEl) return;

    const statusMap = safeLoad(STATUS_KEY);
    const wanted = (Array.isArray(items) ? items : []).map((it) => {
      const taskNum = String(it?.["Task Number"] || "").trim();
      const manual = taskNum ? String(statusMap?.[taskNum] || "").trim() : "";
      const eff = normalizeBacklogStatus(manual || it?.["Auto Status"] || "");
      return { item: it, taskNum, eff };
    }).filter(({ eff }) => eff === "awaiting_parts" || eff === "scheduled");

    // Show Attention Required first, then Scheduled
    wanted.sort((a, b) => {
      const ra = a.eff === "awaiting_parts" ? 0 : 1;
      const rb = b.eff === "awaiting_parts" ? 0 : 1;
      if (ra !== rb) return ra - rb;
      return String(a.taskNum).localeCompare(String(b.taskNum), undefined, { numeric: true });
    });

    if (countEl) countEl.textContent = String(wanted.length);
    if (sumEl) sumEl.textContent = String(wanted.length);

    if (!wanted.length) {
      listEl.innerHTML = `<div class="t1-empty">No backlog items flagged as Attention Required or Kitted.</div>`;
      return;
    }

    listEl.innerHTML = wanted.map(({ item, taskNum, eff }) => {
      const desc = String(item?.Description || "").trim() || "No description";
      const assetDesc = String(item?.["Asset Description"] || "").trim();
      const wo = String(item?.WO || "").trim();
      const subLine = [assetDesc, wo ? `WO ${wo}` : ""].filter(Boolean).join(" • ");
      const pill = pillFor(eff);

      return `
        <div class="t1-blRow">
          <div class="t1-blTask">#${esc(taskNum || "—")}</div>
          <div class="t1-blMain">
            <div class="t1-blDesc" title="${esc(desc)}">${esc(desc)}</div>
            ${subLine ? `<div class="t1-blSub">${esc(subLine)}</div>` : ""}
          </div>
          <span class="backlogStatusPill ${esc(pill.cls)}">${esc(pill.text)}</span>
        </div>
      `;
    }).join("");
  }

  function setError(elId, countId, sumId, msg) {
    const el = $(elId);
    if (el) el.innerHTML = `<div class="t1-empty">${esc(msg)}</div>`;
    const c = $(countId);
    if (c) c.textContent = "!";
    const s = $(sumId);
    if (s) s.textContent = "—";
  }

  async function refreshAll(forceSync = false) {
    const btn = $("t1RefreshAllBtn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Refreshing…";
    }

    const efp = window.PortalApp?.EFP;
    if (!efp) {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Refresh All";
      }
      return;
    }

    updateLtiCount();
    updateBriefingCount();

    const jobs = [
      efp.getPastDue({ forceSync, limit: 200 })
        .then((res) => {
          if (!res || res.ok !== true) throw new Error(res?.error || "Past Due unavailable");
          renderPastDue(res.items);
        })
        .catch(() => setError("t1PastDueGrid", "t1PastDueCount", "t1SumPastDue", "Past Due unavailable.")),

      efp.getCurrentTasks({ forceSync, limit: 200 })
        .then((res) => {
          if (!res || res.ok !== true) throw new Error(res?.error || "New Tasks unavailable");
          renderCurrentTasks(res.items);
        })
        .catch(() => setError("t1CurrentGrid", "t1CurrentCount", "t1SumCurrent", "New Tasks unavailable.")),

      efp.getStatusItems({ forceSync })
        .then((res) => {
          if (!res || res.ok !== true) throw new Error(res?.error || "Status Monitor unavailable");
          renderStatusMonitor(res.items);
        })
        .catch(() => setError("t1StatusGrid", "t1StatusCount", "t1SumStatus", "Status Monitor unavailable.")),

      efp.getBacklog({ forceSync, limit: 200 })
        .then((res) => {
          if (!res || res.ok !== true) throw new Error(res?.error || "Backlog unavailable");
          renderBacklog(res.items);
        })
        .catch(() => setError("t1BacklogList", "t1BacklogCount", "t1SumBacklog", "Backlog unavailable."))
    ];

    await Promise.allSettled(jobs);

    const updEl = $("t1UpdatedText");
    if (updEl) {
      const ts = new Date().toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: "America/Chicago"
      });
      updEl.textContent = `Plant 200 shift briefing snapshot • Updated ${ts} CT`;
    }

    if (btn) {
      btn.disabled = false;
      btn.textContent = "Refresh All";
    }
  }

  async function boot() {
    try {
      const store = window.PortalApp?.Storage;
      if (store && typeof store.init === "function") {
        try { await store.init(); } catch (_) {}
      }

      // Live interactive Tier 1 Briefing widget (synced with Home)
      window.PortalWidgets?.Tier1Briefing?.init("t1-briefing-slot");
      updateLtiCount();
    updateBriefingCount();

      // Keep summary badge in sync when user adds/completes briefing items
      const briefingSlot = $("t1-briefing-slot");
      if (briefingSlot) {
        const obs = new MutationObserver(() => updateBriefingCount());
        obs.observe(briefingSlot, { childList: true, subtree: true });
      }

      $("t1RefreshAllBtn")?.addEventListener("click", () => refreshAll(true));
      initLtiResetModal();

      await refreshAll(false);

      setInterval(() => {
        if (!document.hidden) refreshAll(false);
      }, POLL_MS);
    } catch (err) {
      console.error("[Tier1Page] boot failed:", err);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();

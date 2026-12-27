(function () {
  "use strict";

  console.log("[Tier1TV] build 2026-12-21_06 loaded");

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

  function formatDueShort(ymdRaw) {
    const s = String(ymdRaw || "").trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      try {
        const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
        return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
      } catch (_) {}
    }
    return s || "—";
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

  function pillMeta(status) {
    if (status === "awaiting_parts") return { cls: "is-attn", text: "Attention Required" };
    if (status === "in_progress") return { cls: "is-progress", text: "In Progress" };
    if (status === "on_order") return { cls: "is-order", text: "On Order" };
    if (status === "contractor") return { cls: "is-contractor", text: "Contractor" };
    if (status === "scheduled") return { cls: "is-sched", text: "Kitted" };
    if (status === "complete") return { cls: "is-done", text: "Complete" };
    if (status === "hold") return { cls: "is-hold", text: "HOLD" };
    return { cls: "is-attn", text: "Attention Required" };
  }

  function setCount(id, val, mode) {
    const el = $(id);
    if (!el) return;
    el.textContent = String(val);
    el.classList.remove("is-alert", "is-ok");
    if (mode === "alert") el.classList.add("is-alert");
    if (mode === "ok") el.classList.add("is-ok");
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
    const el = $("tvLtiDays");
    if (el) el.textContent = String(computeDaysSinceYmd(baseYmd));
    const sinceEl = $("tvLtiSince");
    if (sinceEl) sinceEl.textContent = `Since ${formatLongDateYmd(baseYmd)}`;
  }

  function updateClock() {
    updateLtiCount();
    const now = new Date();
    const tEl = $("tvClockTime");
    const dEl = $("tvClockDate");
    if (tEl) {
      tEl.textContent = now.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: "America/Chicago"
      });
    }
    if (dEl) {
      dEl.textContent = now.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: "America/Chicago"
      });
    }
  }

  function renderNotes() {
    const inner = $("tvNotesInner");
    if (!inner) return;
    const raw = safeLoad(BRIEFING_KEY);
    const items = Array.isArray(raw?.items) ? raw.items : [];
    setCount("tvNotesCount", items.length, items.length > 0 ? "" : "ok");

    if (!items.length) {
      inner.innerHTML = `<div class="tv-empty is-clear">No communication items.</div>`;
      return;
    }

    inner.innerHTML = items.map((it) => {
      const text = String(it?.text || "").trim();
      const done = Boolean(it?.completed);
      return `
        <div class="tv-noteRow ${done ? "is-done" : ""}">
          <span>${esc(text)}</span>
          ${done ? `<span class="tv-pill is-done">Done</span>` : ""}
        </div>
      `;
    }).join("");
  }

  function renderStatusMonitor(items) {
    const inner = $("tvStatusInner");
    if (!inner) return;
    const list = (Array.isArray(items) ? items : []).filter((it) => {
      const subloc = String(it?.subLocation || it?.["Sub-Location"] || it?.sublocation || "").trim();
      const opLow = String(it?.operationalStatus || it?.["Operational Status"] || "").trim().toLowerCase();
      return subloc.includes("200") && (opLow === "down" || opLow === "reduced");
    });

    list.sort((a, b) => {
      const sa = String(a?.operationalStatus || a?.["Operational Status"] || "").toLowerCase();
      const sb = String(b?.operationalStatus || b?.["Operational Status"] || "").toLowerCase();
      return (sa === "down" ? 0 : 1) - (sb === "down" ? 0 : 1);
    });

    setCount("tvStatusCount", list.length, list.length > 0 ? "alert" : "ok");

    if (!list.length) {
      inner.innerHTML = `<div class="tv-empty is-clear">All Plant 200 Assets Operational</div>`;
      return;
    }

    inner.innerHTML = list.map((it) => {
      const opLow = String(it?.operationalStatus || it?.["Operational Status"] || "").trim().toLowerCase();
      const isDown = opLow === "down";
      const asset = String(it?.assetDescription || it?.["Asset Description"] || it?.assetId || "Asset").trim();
      const issue = String(it?.workOrderDescription || it?.["WO Description"] || "").trim();
      return `
        <div class="tv-smCard ${isDown ? "is-down" : "is-reduced"}">
          <div class="tv-smTop">
            <span class="tv-smAsset">${esc(asset)}</span>
            <span class="tv-pill ${isDown ? "is-down" : "is-reduced"}">${isDown ? "DOWN" : "REDUCED"}</span>
          </div>
          ${issue ? `<div class="tv-smIssue">${esc(issue)}</div>` : ""}
        </div>
      `;
    }).join("");
  }

  function renderPastDue(items) {
    const inner = $("tvPmInner");
    if (!inner) return;
    const todayYmd = getTodayYmdChicago();

    const list = (Array.isArray(items) ? items : []).filter((it) => {
      const subloc = String(it?.Sublocation || "").trim();
      if (subloc && !subloc.includes("200")) return false;
      const due = String(it?.["Compliance Finish"] || "").trim().slice(0, 10);
      const state = String(it?.["Due State"] || "").trim().toLowerCase();
      if (/^\d{4}-\d{2}-\d{2}$/.test(due)) return due <= todayYmd;
      return state === "past_due" || state === "due_today";
    });

    const hasOverdue = list.some((it) => {
      const due = String(it?.["Compliance Finish"] || "").trim().slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(due)
        ? due < todayYmd
        : String(it?.["Due State"] || "").trim().toLowerCase() === "past_due";
    });

    setCount("tvPmCount", list.length, hasOverdue ? "alert" : (list.length === 0 ? "ok" : ""));

    if (!list.length) {
      inner.innerHTML = `<div class="tv-empty is-clear">All Plant 200 PMs &amp; PdMs Current</div>`;
      return;
    }

    inner.innerHTML = list.map((it) => {
      const taskNum = String(it?.["Task Number"] || "").trim() || "—";
      const asset = String(it?.["Asset Description"] || "").trim() || String(it?.Sublocation || "").trim() || "Asset";
      const tech = String(it?.["Assigned Tech"] || "").trim() || "Unassigned";
      const dueRaw = String(it?.["Compliance Finish"] || "").trim().slice(0, 10);
      const isOverdue = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw)
        ? dueRaw < todayYmd
        : String(it?.["Due State"] || "").trim().toLowerCase() === "past_due";
      const dueStr = formatDueShort(it?.["Compliance Finish"]);

      return `
        <div class="tv-pmCard ${isOverdue ? "is-overdue" : "is-due-today"}">
          <div class="tv-pmTop">
            <span class="tv-taskNum">#${esc(taskNum)}</span>
            <span class="tv-pill ${isOverdue ? "is-overdue" : "is-due-today"}">${isOverdue ? "PAST DUE" : "DUE TODAY"}</span>
          </div>
          <div class="tv-asset">${esc(asset)}</div>
          <div class="tv-pmMeta">
            <span class="tv-tech">${esc(tech)}</span>
            <span class="tv-due">${esc(dueStr)}</span>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderCurrentTasks(items) {
    const inner = $("tvCurrentInner");
    if (!inner) return;
    const list = Array.isArray(items) ? items : [];
    const statusMap = safeLoad(STATUS_KEY);

    setCount("tvCurrentCount", list.length, list.length === 0 ? "ok" : "");

    if (!list.length) {
      inner.innerHTML = `<div class="tv-empty is-clear">No Active New Tasks</div>`;
      return;
    }

    inner.innerHTML = list.map((it) => {
      const taskNum = String(it?.["Task Number"] || "").trim() || "—";
      const asset = String(it?.["Asset Description"] || "").trim() || String(it?.Sublocation || "").trim() || "Asset";
      const opLow = String(it?.["Operating Status"] || "").trim().toLowerCase();
      const cardCls = opLow === "down" ? "is-down" : opLow === "reduced" ? "is-reduced" : "";
      const manual = taskNum !== "—" ? String(statusMap?.[taskNum] || "").trim() : "";
      const pill = pillMeta(normalizeBacklogStatus(manual || it?.["Auto Status"] || "awaiting_parts"));

      return `
        <div class="tv-ctCard ${cardCls}">
          <div class="tv-pmTop">
            <span class="tv-taskNum">#${esc(taskNum)}</span>
            <span class="tv-pill ${pill.cls}">${esc(pill.text)}</span>
          </div>
          <div class="tv-asset">${esc(asset)}</div>
        </div>
      `;
    }).join("");
  }

  function renderBacklog(items) {
    const inner = $("tvBacklogInner");
    if (!inner) return;
    const statusMap = safeLoad(STATUS_KEY);

    const wanted = (Array.isArray(items) ? items : []).map((it) => {
      const taskNum = String(it?.["Task Number"] || "").trim();
      const manual = taskNum ? String(statusMap?.[taskNum] || "").trim() : "";
      const eff = normalizeBacklogStatus(manual || it?.["Auto Status"] || "");
      return { item: it, taskNum, eff };
    }).filter(({ eff }) => eff === "awaiting_parts" || eff === "scheduled");

    wanted.sort((a, b) => {
      const ra = a.eff === "awaiting_parts" ? 0 : 1;
      const rb = b.eff === "awaiting_parts" ? 0 : 1;
      if (ra !== rb) return ra - rb;
      return String(a.taskNum).localeCompare(String(b.taskNum), undefined, { numeric: true });
    });

    const attnCount = wanted.filter((w) => w.eff === "awaiting_parts").length;
    setCount("tvBacklogCount", wanted.length, attnCount > 0 ? "alert" : (wanted.length === 0 ? "ok" : ""));

    if (!wanted.length) {
      inner.innerHTML = `<div class="tv-empty is-clear">No Attention Required or Kitted Backlog Items</div>`;
      return;
    }

    inner.innerHTML = wanted.map(({ item, taskNum, eff }) => {
      const desc = String(item?.Description || "").trim() || "No description";
      const pill = pillMeta(eff);
      return `
        <div class="tv-blRow">
          <span class="tv-taskNum">#${esc(taskNum || "—")}</span>
          <span class="tv-blDesc">${esc(desc)}</span>
          <span class="tv-pill ${pill.cls}">${esc(pill.text)}</span>
        </div>
      `;
    }).join("");
  }

  async function refreshAll() {
    const livePill = $("tvLivePill");
    const liveText = $("tvLiveText");
    const efp = window.PortalApp?.EFP;
    const store = window.PortalApp?.Storage;

    if (store && typeof store.init === "function") {
      try { await store.init(); } catch (_) {}
    }
    renderNotes();

    if (!efp) return;

    let anyError = false;
    let authProblem = false;

    const jobs = [
      efp.getStatusItems({ forceSync: false })
        .then((res) => {
          if (!res || res.ok !== true) throw new Error("status");
          renderStatusMonitor(res.items);
        })
        .catch(() => { anyError = true; }),

      efp.getPastDue({ forceSync: false, limit: 200 })
        .then((res) => {
          if (!res || res.ok !== true) throw new Error("pastDue");
          renderPastDue(res.items);
        })
        .catch(() => { anyError = true; }),

      efp.getCurrentTasks({ forceSync: false, limit: 200 })
        .then((res) => {
          if (!res || res.ok !== true) throw new Error("current");
          renderCurrentTasks(res.items);
        })
        .catch(() => { anyError = true; }),

      efp.getBacklog({ forceSync: false, limit: 200 })
        .then((res) => {
          if (!res || res.ok !== true) throw new Error("backlog");
          renderBacklog(res.items);
        })
        .catch(() => { anyError = true; }),

      efp.getTokenStatus()
        .then((res) => {
          if (res?.ok && res?.tokenStatus && (!res.tokenStatus.hasToken || res.tokenStatus.isExpired || res.tokenStatus.missingTenant)) {
            authProblem = true;
          }
        })
        .catch(() => {})
    ];

    await Promise.allSettled(jobs);

    if (livePill && liveText) {
      if (authProblem) {
        livePill.classList.add("is-warn");
        liveText.textContent = "Session Refresh Needed";
      } else if (anyError) {
        livePill.classList.add("is-warn");
        liveText.textContent = "Partial Update";
      } else {
        livePill.classList.remove("is-warn");
        const ts = new Date().toLocaleTimeString("en-US", {
          hour: "numeric",
          minute: "2-digit",
          timeZone: "America/Chicago"
        });
        liveText.textContent = `Updated ${ts}`;
      }
    }
  }

  async function boot() {
    updateClock();
    setInterval(updateClock, 1000);
    await refreshAll();
    setInterval(() => {
      if (!document.hidden) refreshAll();
    }, POLL_MS);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();

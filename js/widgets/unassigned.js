(function () {
  "use strict";

  console.log("[Unassigned] build 2026-12-31_03 loaded");

  window.PortalWidgets = window.PortalWidgets || {};

  const POLL_MS = 60 * 1000;

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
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

  function daysUntilYmd(ymdRaw) {
    const m = String(ymdRaw || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const today = getTodayYmdChicago().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!today) return null;
    const tNow = Date.UTC(Number(today[1]), Number(today[2]) - 1, Number(today[3]), 12, 0, 0);
    const tTarget = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
    return Math.round((tTarget - tNow) / 86400000);
  }

  function startUrgency(startYmd) {
    const d = daysUntilYmd(startYmd);
    if (d === null) return { rowCls: "ua-yellow", tagCls: "ua-tag-yellow", label: "" };
    if (d <= 1) return { rowCls: "ua-red", tagCls: "ua-tag-red", label: d < 0 ? `${Math.abs(d)}d past start` : d === 0 ? "Starts today" : "Starts tomorrow" };
    if (d === 2) return { rowCls: "ua-orange", tagCls: "ua-tag-orange", label: "Starts in 2d" };
    if (d < 5) return { rowCls: "ua-yellow", tagCls: "ua-tag-yellow", label: `Starts in ${d}d` };
    return { rowCls: "ua-green", tagCls: "ua-tag-green", label: `Starts in ${d}d` };
  }

  function formatDue(ymdRaw) {
    const s = String(ymdRaw || "").trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      try {
        const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
        return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
      } catch (_) {}
    }
    return s;
  }

  function ensureStyles() {
    if (document.getElementById("unassigned200Styles")) return;
    const style = document.createElement("style");
    style.id = "unassigned200Styles";
    style.textContent = `
      .unassignedWidget .ua-actions{
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .unassignedWidget .ua-list{
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .unassignedWidget .ua-row{
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 12px;
        border: 1px solid rgba(251, 191, 36, 0.55);
        background: rgba(161, 98, 7, 0.16);
      }
      .unassignedWidget .ua-row.ua-green{
        border-color: rgba(74, 222, 128, 0.58);
        background: rgba(22, 101, 52, 0.24);
      }
      .unassignedWidget .ua-row.ua-yellow{
        border-color: rgba(250, 204, 21, 0.72);
        background: rgba(161, 98, 7, 0.24);
      }
      .unassignedWidget .ua-row.ua-orange{
        border-color: rgba(251, 146, 60, 0.76);
        background: rgba(194, 65, 12, 0.28);
      }
      .unassignedWidget .ua-row.ua-red{
        border-color: rgba(248, 113, 113, 0.82);
        background: rgba(153, 27, 27, 0.34);
      }
      .unassignedWidget .ua-tag-green{
        background: rgba(22, 101, 52, 0.45);
        border-color: rgba(74, 222, 128, 0.78);
        color: #dcfce7;
      }
      .unassignedWidget .ua-tag-yellow{
        background: rgba(161, 98, 7, 0.48);
        border-color: rgba(250, 204, 21, 0.82);
        color: #fef9c3;
      }
      .unassignedWidget .ua-tag-orange{
        background: rgba(194, 65, 12, 0.50);
        border-color: rgba(251, 146, 60, 0.85);
        color: #ffedd5;
      }
      .unassignedWidget .ua-tag-red{
        background: rgba(153, 27, 27, 0.54);
        border-color: rgba(248, 113, 113, 0.88);
        color: #fee2e2;
      }
      .unassignedWidget .ua-main{
        min-width: 0;
        flex: 1 1 auto;
      }
      .unassignedWidget .ua-top{
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 7px;
        margin-bottom: 3px;
      }
      .unassignedWidget .ua-num{
        font-size: 14px;
        font-weight: 800;
      }
      .unassignedWidget .ua-desc{
        font-size: 13px;
        font-weight: 600;
        line-height: 1.3;
      }
      .unassignedWidget .ua-sub{
        font-size: 11.5px;
        opacity: 0.78;
        margin-top: 2px;
      }
      .unassignedWidget .ua-tag{
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        padding: 2px 7px;
        border-radius: 999px;
        border: 1px solid rgba(255,255,255,0.2);
        background: rgba(255,255,255,0.08);
        white-space: nowrap;
      }
      .unassignedWidget .ua-countWarn{
        background: rgba(161, 98, 7, 0.42);
        border-color: rgba(251, 191, 36, 0.78);
        color: #fef3c7;
      }
      :root[data-theme="light"] .unassignedWidget .ua-row{
        border-color: rgba(180, 83, 9, 0.45);
        background: rgba(251, 191, 36, 0.14);
      }
    `;
    document.head.appendChild(style);
  }

  function render(root, state) {
    const list = Array.isArray(state.items) ? state.items : [];
    const listEl = root.querySelector("#uaList");
    const countEl = root.querySelector("#uaCount");
    const toggleBtn = root.querySelector("#uaToggleBtn");

    // Module stays completely hidden unless there are items to populate it
    if (!list.length) {
      root.hidden = true;
      if (listEl) listEl.innerHTML = "";
      return;
    }

    root.hidden = false;

    if (countEl) {
      countEl.textContent = String(list.length);
      countEl.classList.add("ua-countWarn");
    }

    if (toggleBtn) {
      toggleBtn.textContent = state.listOpen ? "Hide Items" : `Show Items (${list.length})`;
      toggleBtn.setAttribute("aria-expanded", state.listOpen ? "true" : "false");
    }

    if (!listEl) return;
    if (!state.listOpen) {
      listEl.hidden = true;
      listEl.innerHTML = "";
      return;
    }

    listEl.hidden = false;
    listEl.innerHTML = list.map((it) => {
      const urg = startUrgency(it.complianceStart);
      const subParts = [
        it.assetDescription || it.sublocation || "",
        it.assetId ? `ID: ${it.assetId}` : "",
        it.complianceStart ? `Start ${formatDue(it.complianceStart)}` : "",
        it.complianceFinish ? `Due ${formatDue(it.complianceFinish)}` : ""
      ].filter(Boolean);
      return `
        <div class="ua-row ${urg.rowCls}">
          <div class="ua-main">
            <div class="ua-top">
              <span class="ua-num">#${esc(it.taskNumber || "—")}</span>
              ${it.taskType ? `<span class="ua-tag">${esc(it.taskType)}</span>` : ""}
              ${urg.label ? `<span class="ua-tag ${urg.tagCls}">${esc(urg.label)}</span>` : ""}
              <span class="ua-tag ${urg.tagCls}">Unassigned</span>
              <span class="ua-tag">Ready For Execution</span>
            </div>
            <div class="ua-desc">${esc(it.description || "No description")}</div>
            <div class="ua-sub">${esc(subParts.join(" • "))}</div>
          </div>
        </div>
      `;
    }).join("");
  }

  async function fetchUnassigned200() {
    if (window.PortalApp?.EFP?.getUnassigned200) {
      return await window.PortalApp.EFP.getUnassigned200({ limit: 100 });
    }
    const url = (window.PORTALSTATE_WEBAPP_URL || "").trim();
    const token = (window.PORTALSTATE_TOKEN || "").trim();
    if (!url || !token) throw new Error("Missing Web App config.");
    const res = await fetch(`${url}?action=unassigned_200&token=${encodeURIComponent(token)}&limit=100&_=${Date.now()}`);
    return await res.json();
  }

  window.PortalWidgets.Unassigned = {
    init: function (rootId) {
      const root = (typeof rootId === "string") ? document.getElementById(rootId) : rootId;
      if (!root || root.dataset.uaInited === "1") return;
      root.dataset.uaInited = "1";
      ensureStyles();

      const state = {
        items: [],
        listOpen: true
      };

      const refreshBtn = root.querySelector("#uaRefreshBtn");
      const toggleBtn = root.querySelector("#uaToggleBtn");

      async function load() {
        if (refreshBtn) { refreshBtn.disabled = true; refreshBtn.textContent = "Loading…"; }
        try {
          const res = await fetchUnassigned200();
          if (!res || res.ok !== true) throw new Error(res?.error || "Unavailable");
          state.items = Array.isArray(res.items) ? res.items : [];
        } catch (_) {
          state.items = [];
        } finally {
          if (refreshBtn) { refreshBtn.disabled = false; refreshBtn.textContent = "Refresh"; }
          render(root, state);
        }
      }

      if (toggleBtn) {
        toggleBtn.addEventListener("click", () => {
          state.listOpen = !state.listOpen;
          render(root, state);
        });
      }

      if (refreshBtn) refreshBtn.addEventListener("click", load);
      load();

      if (!root.__uaPollTimer) {
        root.__uaPollTimer = setInterval(() => {
          if (!document.hidden) load();
        }, POLL_MS);
      }
    }
  };
})();

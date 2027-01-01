(function () {
  "use strict";

  console.log("[Completed200] build 2026-12-29_01 loaded");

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

  function fmtDt(iso) {
    const ms = Date.parse(String(iso || ""));
    if (!Number.isFinite(ms)) return "—";
    try {
      return new Date(ms).toLocaleString("en-US", {
        month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
        timeZone: "America/Chicago"
      });
    } catch (_) {
      return String(iso);
    }
  }

  function slaMeta(iso) {
    const ms = Date.parse(String(iso || ""));
    if (!Number.isFinite(ms)) return { text: "", cls: "" };
    const hrs = Math.max(0, (Date.now() - ms) / 3600000);
    if (hrs >= 24) return { text: `${Math.floor(hrs)}h (PAST 24h)`, cls: "c2-sla-red" };
    const rem = Math.max(0, Math.ceil(24 - hrs));
    if (rem <= 4) return { text: `${Math.floor(hrs)}h (${rem}h left)`, cls: "c2-sla-amber" };
    return { text: `${Math.floor(hrs)}h (${rem}h left)`, cls: "c2-sla-green" };
  }

  function ensureStyles() {
    if (document.getElementById("completed200Styles")) return;
    const style = document.createElement("style");
    style.id = "completed200Styles";
    style.textContent = `
      .completed200Widget .c2-list{
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .completed200Widget .c2-row{
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 12px;
        border: 1px solid rgba(255,255,255,0.12);
        background: rgba(255,255,255,0.035);
      }
      .completed200Widget .c2-row.is-urgent{
        border-color: rgba(248, 113, 113, 0.72);
        background: rgba(153, 27, 27, 0.22);
      }
      .completed200Widget .c2-main{
        min-width: 0;
        flex: 1 1 auto;
      }
      .completed200Widget .c2-top{
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 7px;
        margin-bottom: 3px;
      }
      .completed200Widget .c2-num{
        font-size: 14px;
        font-weight: 800;
      }
      .completed200Widget .c2-desc{
        font-size: 13px;
        font-weight: 600;
        line-height: 1.3;
      }
      .completed200Widget .c2-sub{
        font-size: 11.5px;
        opacity: 0.72;
        margin-top: 2px;
      }
      .completed200Widget .c2-tag{
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        padding: 2px 7px;
        border-radius: 999px;
        border: 1px solid rgba(255,255,255,0.18);
        background: rgba(255,255,255,0.06);
        white-space: nowrap;
      }
      .completed200Widget .c2-sla-green{
        background: rgba(22, 101, 52, 0.36);
        border-color: rgba(74, 222, 128, 0.65);
        color: #dcfce7;
      }
      .completed200Widget .c2-sla-amber{
        background: rgba(161, 98, 7, 0.38);
        border-color: rgba(251, 191, 36, 0.75);
        color: #fef3c7;
      }
      .completed200Widget .c2-sla-red{
        background: rgba(153, 27, 27, 0.48);
        border-color: rgba(248, 113, 113, 0.85);
        color: #fee2e2;
      }
      .completed200Widget .c2-countOk{
        background: rgba(22, 101, 52, 0.34);
        border-color: rgba(74, 222, 128, 0.55);
        color: #dcfce7;
      }
      .completed200Widget .c2-countWarn{
        background: rgba(153, 27, 27, 0.42);
        border-color: rgba(248, 113, 113, 0.75);
        color: #fee2e2;
      }
      :root[data-theme="light"] .completed200Widget .c2-row{
        border-color: rgba(0,0,0,0.12);
        background: rgba(0,0,0,0.025);
      }
    `;
    document.head.appendChild(style);
  }

  function render(root, items, errorMsg) {
    const listEl = root.querySelector("#c2List");
    const countEl = root.querySelector("#c2Count");
    if (!listEl) return;

    const list = Array.isArray(items) ? items : [];
    const hasPast24 = list.some((it) => {
      const ms = Date.parse(String(it?.completedAt || ""));
      return Number.isFinite(ms) && (Date.now() - ms) >= 24 * 3600000;
    });

    if (countEl) {
      countEl.textContent = String(list.length);
      countEl.classList.toggle("c2-countOk", list.length === 0);
      countEl.classList.toggle("c2-countWarn", hasPast24);
    }

    if (errorMsg && !list.length) {
      root.hidden = false;
      listEl.innerHTML = `<div class="ct-empty">${esc(errorMsg)}</div>`;
      return;
    }

    if (!list.length) {
      root.hidden = true;
      listEl.innerHTML = "";
      return;
    }

    root.hidden = false;

    listEl.innerHTML = list.map((it) => {
      const sla = slaMeta(it.completedAt);
      const urgent = sla.cls === "c2-sla-red";
      const subParts = [
        it.assetDescription || it.sublocation || "",
        it.assetId ? `ID: ${it.assetId}` : "",
        it.completedAt ? `Completed ${fmtDt(it.completedAt)}` : ""
      ].filter(Boolean);
      return `
        <div class="c2-row ${urgent ? "is-urgent" : ""}">
          <div class="c2-main">
            <div class="c2-top">
              <span class="c2-num">#${esc(it.taskNumber || "—")}</span>
              ${it.taskType ? `<span class="c2-tag">${esc(it.taskType)}</span>` : ""}
              ${sla.text ? `<span class="c2-tag ${esc(sla.cls)}">${esc(sla.text)}</span>` : ""}
              ${it.matchedBy ? `<span class="c2-tag" title="Matched 200 criteria">${esc(it.matchedBy)}</span>` : ""}
            </div>
            <div class="c2-desc">${esc(it.description || "No description")}</div>
            <div class="c2-sub">${esc(subParts.join(" • "))}</div>
          </div>
        </div>
      `;
    }).join("");
  }

  async function fetchCompleted200() {
    if (window.PortalApp?.EFP?.getCompleted200) {
      return await window.PortalApp.EFP.getCompleted200({ limit: 100 });
    }
    const url = (window.PORTALSTATE_WEBAPP_URL || "").trim();
    const token = (window.PORTALSTATE_TOKEN || "").trim();
    if (!url || !token) throw new Error("Missing Web App config.");
    const res = await fetch(`${url}?action=completed_200&token=${encodeURIComponent(token)}&limit=100&_=${Date.now()}`);
    return await res.json();
  }

  window.PortalWidgets.Completed200 = {
    init: function (rootId) {
      const root = (typeof rootId === "string") ? document.getElementById(rootId) : rootId;
      if (!root || root.dataset.c2Inited === "1") return;
      root.dataset.c2Inited = "1";
      ensureStyles();

      const btn = root.querySelector("#c2RefreshBtn");

      async function load() {
        if (btn) { btn.disabled = true; btn.textContent = "Loading…"; }
        try {
          const res = await fetchCompleted200();
          if (!res || res.ok !== true) throw new Error(res?.error || "Unavailable");
          render(root, res.items, "");
        } catch (err) {
          render(root, [], "Completed 200 check unavailable.");
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = "Refresh"; }
        }
      }

      if (btn) btn.addEventListener("click", load);
      load();

      if (!root.__c2PollTimer) {
        root.__c2PollTimer = setInterval(() => {
          if (!document.hidden) load();
        }, POLL_MS);
      }
    }
  };
})();

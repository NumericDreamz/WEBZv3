(function () {
  "use strict";

  console.log("[PastDue] build 2026-12-21_03 loaded");

  window.PortalWidgets = window.PortalWidgets || {};

  const POLL_MS = 60 * 1000;
  const TOGGLE_KEY = "past_due_filter_toggles_v1";

  function loadToggles() {
    const defaults = { past_due: true, due_today: true, due_tomorrow: true };
    try {
      const raw = localStorage.getItem(TOGGLE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return defaults;
      return {
        past_due: parsed.past_due !== false,
        due_today: parsed.due_today !== false,
        due_tomorrow: parsed.due_tomorrow !== false
      };
    } catch (_) {
      return defaults;
    }
  }

  function saveToggles(toggles) {
    try {
      localStorage.setItem(TOGGLE_KEY, JSON.stringify({
        past_due: !!toggles.past_due,
        due_today: !!toggles.due_today,
        due_tomorrow: !!toggles.due_tomorrow
      }));
    } catch (_) {}
  }

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function formatDueDate(ymdRaw) {
    const s = String(ymdRaw || "").trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      try {
        const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
        return dt.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC"
        });
      } catch (_) {}
    }
    return s || "—";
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

  function addDaysToYmd(ymd, days) {
    const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return "";
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
    dt.setUTCDate(dt.getUTCDate() + days);
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
  }

  function resolveDueState(item, todayYmd, tomorrowYmd) {
    const rawDue = String(item?.["Compliance Finish"] || "").trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDue)) {
      if (rawDue < todayYmd) return "past_due";
      if (rawDue === todayYmd) return "due_today";
      if (rawDue === tomorrowYmd) return "due_tomorrow";
    }
    const serverState = String(item?.["Due State"] || "").trim().toLowerCase();
    if (serverState === "past_due" || serverState === "due_today" || serverState === "due_tomorrow") {
      return serverState;
    }
    return "due_tomorrow";
  }

  function metaForState(dueState) {
    if (dueState === "past_due") {
      return { cls: "is-overdue", tagCls: "is-overdue", label: "PAST DUE" };
    }
    if (dueState === "due_today") {
      return { cls: "is-due-today", tagCls: "is-due-today", label: "DUE TODAY" };
    }
    return { cls: "is-due-tomorrow", tagCls: "is-due-tomorrow", label: "DUE TOMORROW" };
  }

  function buildTileHtml(item, dueState, isExpanded) {
    const taskNum = String(item?.["Task Number"] || "").trim() || "—";
    const woNum = String(item?.WO || "").trim();
    const assetDesc = String(item?.["Asset Description"] || "").trim() || String(item?.Sublocation || "").trim() || "Asset";
    const assetId = String(item?.["Asset ID"] || "").trim();
    const subloc = String(item?.Sublocation || "").trim();
    const bldg = String(item?.["Building Location"] || "").trim();
    const desc = String(item?.Description || "").trim() || "No description provided.";
    const taskType = String(item?.["Task Type"] || "").trim().toUpperCase();
    const statusText = String(item?.Status || "").trim();
    const priority = String(item?.Priority || "").trim();
    const team = String(item?.Team || "").trim();
    const assignedTech = String(item?.["Assigned Tech"] || "").trim();
    const techLabel = assignedTech || "Unassigned";
    const dueStr = formatDueDate(item?.["Compliance Finish"]);
    const info = metaForState(dueState);

    if (!isExpanded) {
      return `
        <button type="button"
                class="pd-tile ${esc(info.cls)}"
                data-task="${esc(taskNum)}"
                aria-expanded="false"
                title="Task ${esc(taskNum)} — ${esc(assetDesc)} (${esc(techLabel)}, Due ${esc(dueStr)})">
          <div class="pd-tileTop">
            <span class="pd-taskNum">#${esc(taskNum)}</span>
            <span class="pd-stateTag ${esc(info.tagCls)}">${esc(info.label)}</span>
          </div>
          <div class="pd-assetDesc">${esc(assetDesc)}</div>
          <div class="pd-tech ${assignedTech ? "" : "is-unassigned"}" title="${esc(techLabel)}">Tech: ${esc(techLabel)}</div>
          <div class="pd-tileFoot">
            <span class="pd-dueText">Due: ${esc(dueStr)}</span>
            ${taskType ? `<span class="pd-typePill">${esc(taskType)}</span>` : ""}
          </div>
        </button>
      `;
    }

    const metaParts = [
      woNum ? `WO ${woNum}` : "",
      assignedTech ? `Tech: ${assignedTech}` : "",
      assetId ? `Asset ${assetId}` : "",
      subloc,
      bldg ? `Bldg ${bldg}` : "",
      taskType,
      priority ? `Priority ${priority}` : "",
      team,
      statusText
    ].filter(Boolean);

    return `
      <div class="pd-tile is-expanded ${esc(info.cls)}" data-task="${esc(taskNum)}">
        <div class="pd-expHead" role="button" tabindex="0" data-pd-collapse="1" aria-expanded="true">
          <div class="pd-expTitleWrap">
            <div class="pd-expTitleLine">
              <span class="pd-taskNum">#${esc(taskNum)}</span>
              <span class="pd-stateTag ${esc(info.tagCls)}">${esc(info.label)}</span>
              <span class="pd-expAsset">${esc(assetDesc)}</span>
            </div>
            <div class="pd-expMeta">${esc(metaParts.join(" • "))}</div>
          </div>
          <div class="pd-expRight">
            <span class="pd-duePill ${esc(info.tagCls)}">Due ${esc(dueStr)}</span>
            <button type="button" class="pd-closeBtn" data-pd-collapse="1" aria-label="Collapse task ${esc(taskNum)}">×</button>
          </div>
        </div>

        <div class="pd-expandedBody">
          <div class="pd-section">
            <div class="pd-sectionLabel">Description</div>
            <div class="pd-descText">${esc(desc)}</div>
          </div>
          <div class="pd-detailGrid">
            <div class="pd-detailCell">
              <div class="pd-detailLabel">Assigned Tech</div>
              <div class="pd-detailVal">${esc(techLabel)}</div>
            </div>
            <div class="pd-detailCell">
              <div class="pd-detailLabel">Compliance Finish</div>
              <div class="pd-detailVal">${esc(dueStr)}</div>
            </div>
            <div class="pd-detailCell">
              <div class="pd-detailLabel">Task Type</div>
              <div class="pd-detailVal">${esc(taskType || "—")}</div>
            </div>
            <div class="pd-detailCell">
              <div class="pd-detailLabel">Sublocation</div>
              <div class="pd-detailVal">${esc(subloc || "—")}</div>
            </div>
            <div class="pd-detailCell">
              <div class="pd-detailLabel">Status</div>
              <div class="pd-detailVal">${esc(statusText || "—")}</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function updateToggleBtn(btn, count, label, isShown) {
    if (!btn) return;
    btn.textContent = `${count} ${label}`;
    btn.setAttribute("aria-pressed", isShown ? "true" : "false");
    btn.classList.toggle("is-collapsed", !isShown);
    btn.classList.toggle("is-empty", count === 0);
  }

  function render(root, state) {
    const grid = root.querySelector("#pdGrid");
    const countEl = root.querySelector("#pdCount");
    const btnOverdue = root.querySelector("#pdToggleOverdue");
    const btnDueToday = root.querySelector("#pdToggleDueToday");
    const btnDueTomorrow = root.querySelector("#pdToggleDueTomorrow");
    if (!grid) return;

    const todayYmd = getTodayYmdChicago();
    const tomorrowYmd = addDaysToYmd(todayYmd, 1);
    const items = Array.isArray(state.items) ? state.items : [];
    const toggles = state.toggles || { past_due: true, due_today: true, due_tomorrow: true };

    const counts = { past_due: 0, due_today: 0, due_tomorrow: 0 };
    const classified = items.map(it => {
      const dueState = resolveDueState(it, todayYmd, tomorrowYmd);
      counts[dueState] = (counts[dueState] || 0) + 1;
      return { item: it, dueState };
    });

    if (countEl) countEl.textContent = String(items.length);
    updateToggleBtn(btnOverdue, counts.past_due, "Overdue", toggles.past_due);
    updateToggleBtn(btnDueToday, counts.due_today, "Due Today", toggles.due_today);
    updateToggleBtn(btnDueTomorrow, counts.due_tomorrow, "Due Tomorrow", toggles.due_tomorrow);

    if (state.error && !items.length) {
      root.hidden = false;
      grid.innerHTML = `<div class="pd-empty">${esc(state.error)}</div>`;
      return;
    }

    if (!items.length) {
      root.hidden = true;
      grid.innerHTML = "";
      return;
    }

    root.hidden = false;

    const visible = classified.filter(({ dueState }) => toggles[dueState] !== false);
    if (!visible.length) {
      grid.innerHTML = `<div class="pd-empty">All task categories are collapsed. Click a toggle above to show them.</div>`;
      return;
    }

    if (state.expandedTask && !visible.some(({ item }) => String(item?.["Task Number"] || "").trim() === state.expandedTask)) {
      state.expandedTask = "";
    }

    grid.innerHTML = visible.map(({ item, dueState }) => {
      const taskNum = String(item?.["Task Number"] || "").trim();
      const expanded = Boolean(state.expandedTask && taskNum && state.expandedTask === taskNum);
      return buildTileHtml(item, dueState, expanded);
    }).join("");
  }

  async function loadPastDue(forceSync = false) {
    if (window.PortalApp?.EFP?.getPastDue) {
      return await window.PortalApp.EFP.getPastDue({ forceSync, limit: 200 });
    }
    const url = (window.PORTALSTATE_WEBAPP_URL || "").trim();
    const token = (window.PORTALSTATE_TOKEN || "").trim();
    if (!url || !token) throw new Error("Missing Web App config.");
    const res = await fetch(`${url}?action=past_due&token=${encodeURIComponent(token)}&limit=200&_=${Date.now()}`);
    return await res.json();
  }

  function init(rootId) {
    const root = (typeof rootId === "string") ? document.getElementById(rootId) : rootId;
    if (!root || root.dataset.pdInited === "1") return;
    root.dataset.pdInited = "1";

    const state = {
      items: [],
      expandedTask: "",
      error: "",
      toggles: loadToggles()
    };

    const refreshBtn = root.querySelector("#pdRefreshBtn");
    const grid = root.querySelector("#pdGrid");
    const toggleWrap = root.querySelector(".pd-toggles");

    function setBusy(busy) {
      if (!refreshBtn) return;
      refreshBtn.disabled = !!busy;
      refreshBtn.textContent = busy ? "Loading…" : "Refresh";
    }

    async function refresh(forceSync = false) {
      setBusy(true);
      try {
        const res = await loadPastDue(forceSync);
        if (!res || res.ok !== true) {
          throw new Error(String(res?.error || "Past Due fetch failed"));
        }
        if (res.syncWarning) console.warn("[PastDue]", res.syncWarning);

        state.items = Array.isArray(res.items) ? res.items : [];
        state.error = "";
        if (state.expandedTask && !state.items.some(it => String(it?.["Task Number"] || "").trim() === state.expandedTask)) {
          state.expandedTask = "";
        }
        render(root, state);
      } catch (err) {
        console.warn("[PastDue] refresh failed:", err);
        state.error = "Past Due unavailable.";
        render(root, state);
      } finally {
        setBusy(false);
      }
    }

    if (grid) {
      grid.addEventListener("click", (e) => {
        const collapseBtn = e.target.closest("[data-pd-collapse]");
        if (collapseBtn) {
          state.expandedTask = "";
          render(root, state);
          return;
        }
        const tileBtn = e.target.closest("button.pd-tile[data-task]");
        if (!tileBtn) return;
        const taskNum = String(tileBtn.getAttribute("data-task") || "").trim();
        state.expandedTask = (state.expandedTask === taskNum) ? "" : taskNum;
        render(root, state);
      });

      grid.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const collapseHead = e.target.closest(".pd-expHead[data-pd-collapse]");
        if (!collapseHead || e.target.closest("button")) return;
        e.preventDefault();
        state.expandedTask = "";
        render(root, state);
      });
    }

    if (toggleWrap) {
      toggleWrap.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-pd-toggle]");
        if (!btn) return;
        const cat = String(btn.getAttribute("data-pd-toggle") || "").trim();
        if (!cat || !(cat in state.toggles)) return;
        state.toggles[cat] = !state.toggles[cat];
        saveToggles(state.toggles);
        render(root, state);
      });
    }

    if (refreshBtn) {
      refreshBtn.addEventListener("click", () => refresh(true));
    }

    refresh(false);

    if (!root.__pdPollTimer) {
      root.__pdPollTimer = setInterval(() => {
        if (!document.hidden) refresh(false);
      }, POLL_MS);
    }
  }

  window.PortalWidgets.PastDue = { init };
})();

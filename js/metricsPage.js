(function () {
  "use strict";

  console.log("[MetricsPage] build 2026-12-18_01 loaded");

  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTH_FULL = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const POLL_MS = 5 * 60 * 1000;

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function todayChicagoYmd() {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Chicago",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).formatToParts(new Date());
      const y = parts.find(p => p.type === "year")?.value;
      const m = parts.find(p => p.type === "month")?.value;
      const d = parts.find(p => p.type === "day")?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch (_) {}
    return new Date().toISOString().slice(0, 10);
  }

  function parseYmdUtcNoon(ymd) {
    const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  }

  function addDaysYmd(ymd, delta) {
    const dt = parseYmdUtcNoon(ymd);
    if (!dt) return ymd;
    const next = new Date(dt.getTime() + delta * 86400000);
    return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
  }

  function mondayOfWeekYmd(ymd) {
    const dt = parseYmdUtcNoon(ymd);
    if (!dt) return ymd;
    const dow = dt.getUTCDay(); // 0=Sun..6=Sat
    const diff = dow === 0 ? -6 : (1 - dow);
    return addDaysYmd(ymd, diff);
  }

  function formatDayLabel(ymd, todayYmd) {
    const dt = parseYmdUtcNoon(ymd);
    if (!dt) return ymd;
    const base = `${MONTH_NAMES[dt.getUTCMonth()]} ${dt.getUTCDate()}, ${dt.getUTCFullYear()}`;
    return ymd === todayYmd ? `${base} (Today)` : base;
  }

  function formatWeekLabel(monYmd, currentMonYmd) {
    const dt = parseYmdUtcNoon(monYmd);
    if (!dt) return monYmd;
    const sunYmd = addDaysYmd(monYmd, 6);
    const dtSun = parseYmdUtcNoon(sunYmd);
    const startLbl = `${MONTH_NAMES[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
    const endLbl = dtSun ? `${MONTH_NAMES[dtSun.getUTCMonth()]} ${dtSun.getUTCDate()}, ${dtSun.getUTCFullYear()}` : "";
    const text = `${startLbl} – ${endLbl}`;
    return monYmd === currentMonYmd ? `${text} (This Week)` : text;
  }

  function formatMonthLabel(ym, currentYm) {
    const m = String(ym || "").match(/^(\d{4})-(\d{2})$/);
    if (!m) return ym;
    const name = `${MONTH_FULL[Number(m[2]) - 1] || m[2]} ${m[1]}`;
    return ym === currentYm ? `${name} (Current)` : name;
  }

  function formatHourAxis(h) {
    if (h === 0) return "12a";
    if (h < 12) return `${h}a`;
    if (h === 12) return "12p";
    return `${h - 12}p`;
  }

  function formatHourTooltip(h) {
    const next = (h + 1) % 24;
    return `${formatHourAxis(h)} – ${formatHourAxis(next)}`;
  }

  function niceCeiling(maxVal) {
    if (maxVal <= 4) return 4;
    if (maxVal <= 8) return 8;
    if (maxVal <= 10) return 10;
    const mag = Math.pow(10, Math.floor(Math.log10(maxVal)));
    const norm = maxVal / mag;
    if (norm <= 1.2) return Math.ceil(1.2 * mag);
    if (norm <= 1.5) return Math.ceil(1.5 * mag);
    if (norm <= 2) return 2 * mag;
    if (norm <= 3) return 3 * mag;
    if (norm <= 5) return 5 * mag;
    if (norm <= 8) return 8 * mag;
    return 10 * mag;
  }

  function buildDaySeries(byDate, ymd) {
    const rec = byDate[ymd] || null;
    const cHours = Array.isArray(rec?.createdHourly) && rec.createdHourly.length === 24
      ? rec.createdHourly
      : new Array(24).fill(0);
    const dHours = Array.isArray(rec?.completedHourly) && rec.completedHourly.length === 24
      ? rec.completedHourly
      : new Array(24).fill(0);

    return Array.from({ length: 24 }, (_, h) => ({
      axisLabel: (h % 3 === 0) ? formatHourAxis(h) : "",
      tipLabel: `${ymd} • ${formatHourTooltip(h)} CT`,
      completed: Number(dHours[h] || 0) || 0,
      created: Number(cHours[h] || 0) || 0
    }));
  }

  function buildWeekSeries(byDate, monYmd) {
    return Array.from({ length: 7 }, (_, i) => {
      const ymd = addDaysYmd(monYmd, i);
      const rec = byDate[ymd] || null;
      const parts = ymd.split("-");
      const shortDate = `${Number(parts[1])}/${Number(parts[2])}`;
      return {
        axisLabel: `${WEEKDAY_NAMES[i]} ${shortDate}`,
        tipLabel: `${WEEKDAY_NAMES[i]} (${ymd})`,
        completed: Number(rec?.completed || 0) || 0,
        created: Number(rec?.reactiveCreated || 0) || 0
      };
    });
  }

  function buildMonthSeries(byDate, ym) {
    const m = String(ym || "").match(/^(\d{4})-(\d{2})$/);
    if (!m) return [];
    const yr = Number(m[1]);
    const mo = Number(m[2]);
    const daysInMonth = new Date(Date.UTC(yr, mo, 0)).getUTCDate();

    return Array.from({ length: daysInMonth }, (_, idx) => {
      const day = idx + 1;
      const ymd = `${ym}-${pad2(day)}`;
      const rec = byDate[ymd] || null;
      const showTick = (day === 1 || day % 5 === 0 || day === daysInMonth);
      return {
        axisLabel: showTick ? String(day) : "",
        tipLabel: `${MONTH_NAMES[mo - 1]} ${day}, ${yr}`,
        completed: Number(rec?.completed || 0) || 0,
        created: Number(rec?.reactiveCreated || 0) || 0
      };
    });
  }

  function buildYearSeries(items, yrStr) {
    const monthly = Array.from({ length: 12 }, (_, idx) => ({
      axisLabel: MONTH_NAMES[idx],
      tipLabel: `${MONTH_FULL[idx]} ${yrStr}`,
      completed: 0,
      created: 0
    }));

    items.forEach(it => {
      if (!it?.date || !it.date.startsWith(yrStr + "-")) return;
      const moIdx = parseInt(it.date.slice(5, 7), 10) - 1;
      if (moIdx < 0 || moIdx > 11) return;
      monthly[moIdx].completed += Number(it.completed || 0) || 0;
      monthly[moIdx].created += Number(it.reactiveCreated || 0) || 0;
    });
    return monthly;
  }

  function renderComboChart(hostEl, summaryEl, buckets) {
    if (!hostEl) return;

    const totalCompleted = buckets.reduce((acc, b) => acc + (b.completed || 0), 0);
    const totalCreated = buckets.reduce((acc, b) => acc + (b.created || 0), 0);
    const net = totalCreated - totalCompleted;
    const netLabel = (net > 0 ? `+${net}` : String(net));

    if (summaryEl) {
      summaryEl.innerHTML = `
        <span class="mc-stat is-green">Completed: <strong>${esc(totalCompleted)}</strong></span>
        <span class="mc-stat is-red">Reactive Created: <strong>${esc(totalCreated)}</strong></span>
        <span class="mc-stat is-net">Net: <strong>${esc(netLabel)}</strong></span>
      `;
    }

    if (!buckets.length) {
      hostEl.innerHTML = `<div class="mc-empty">No data in this range yet.</div>`;
      return;
    }

    const W = 720;
    const H = 250;
    const padL = 38;
    const padR = 16;
    const padT = 16;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    let rawMax = 0;
    for (const b of buckets) {
      if (b.completed > rawMax) rawMax = b.completed;
      if (b.created > rawMax) rawMax = b.created;
    }
    const yMax = niceCeiling(rawMax);
    const tickCount = 4;

    const yFor = (val) => padT + plotH - (Math.max(0, val) / yMax) * plotH;
    const n = buckets.length;
    const stepW = plotW / n;
    const barW = Math.max(4, Math.min(34, stepW * 0.56));

    // Gridlines & Y labels
    let gridSvg = "";
    for (let t = 0; t <= tickCount; t++) {
      const val = Math.round((yMax / tickCount) * t);
      const y = yFor(val);
      gridSvg += `
        <line class="mc-gridLine" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" />
        <text class="mc-yTick" x="${padL - 7}" y="${(y + 4).toFixed(1)}" text-anchor="end">${val}</text>
      `;
    }

    // Bars, X labels, Line points & Hit targets
    let barsSvg = "";
    let labelsSvg = "";
    let dotsSvg = "";
    let hitsSvg = "";
    const linePts = [];

    buckets.forEach((b, idx) => {
      const cx = padL + stepW * (idx + 0.5);
      const xBar = cx - barW / 2;
      const yZero = yFor(0);
      const yBar = yFor(b.completed);
      const hBar = Math.max(0, yZero - yBar);

      if (hBar > 0) {
        barsSvg += `
          <rect class="mc-bar"
                x="${xBar.toFixed(2)}"
                y="${yBar.toFixed(2)}"
                width="${barW.toFixed(2)}"
                height="${hBar.toFixed(2)}"
                rx="3" ry="3" />
        `;
      }

      const yLine = yFor(b.created);
      linePts.push(`${cx.toFixed(2)},${yLine.toFixed(2)}`);

      dotsSvg += `
        <circle class="mc-dot" data-idx="${idx}" cx="${cx.toFixed(2)}" cy="${yLine.toFixed(2)}" r="3.4" />
      `;

      if (b.axisLabel) {
        labelsSvg += `
          <text class="mc-xTick" x="${cx.toFixed(2)}" y="${H - 10}" text-anchor="middle">${esc(b.axisLabel)}</text>
        `;
      }

      const hx = padL + stepW * idx;
      hitsSvg += `
        <rect class="mc-hit"
              data-idx="${idx}"
              x="${hx.toFixed(2)}"
              y="${padT}"
              width="${stepW.toFixed(2)}"
              height="${plotH}" />
      `;
    });

    const lineSvg = linePts.length
      ? `<polyline class="mc-line" fill="none" points="${linePts.join(" ")}" />`
      : "";

    hostEl.innerHTML = `
      <div class="mc-svgWrap">
        <svg class="mc-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Completed vs Reactive Created chart">
          ${gridSvg}
          <line class="mc-axisLine" x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" />
          <line class="mc-axisLine" x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" />
          <line class="mc-hoverGuide" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" style="display:none" />
          ${barsSvg}
          ${lineSvg}
          ${dotsSvg}
          ${labelsSvg}
          ${hitsSvg}
        </svg>
        <div class="mc-tooltip" hidden></div>
      </div>
    `;

    const svgWrap = hostEl.querySelector(".mc-svgWrap");
    const svg = hostEl.querySelector(".mc-svg");
    const tip = hostEl.querySelector(".mc-tooltip");
    const guide = hostEl.querySelector(".mc-hoverGuide");
    if (!svgWrap || !svg || !tip) return;

    function showIdx(idx, clientX, clientY) {
      const b = buckets[idx];
      if (!b) return;
      const cx = padL + stepW * (idx + 0.5);
      if (guide) {
        guide.setAttribute("x1", cx.toFixed(2));
        guide.setAttribute("x2", cx.toFixed(2));
        guide.style.display = "block";
      }
      svg.querySelectorAll(".mc-dot.is-hot").forEach(el => el.classList.remove("is-hot"));
      const dot = svg.querySelector(`.mc-dot[data-idx="${idx}"]`);
      if (dot) dot.classList.add("is-hot");

      const delta = b.created - b.completed;
      const deltaTxt = delta > 0 ? `+${delta}` : String(delta);
      tip.innerHTML = `
        <div class="mc-tipTitle">${esc(b.tipLabel)}</div>
        <div class="mc-tipRow"><span class="mc-swatch is-green"></span>Completed: <strong>${esc(b.completed)}</strong></div>
        <div class="mc-tipRow"><span class="mc-swatch is-red"></span>Reactive Created: <strong>${esc(b.created)}</strong></div>
        <div class="mc-tipRow mc-tipDelta">Net Created − Completed: <strong>${esc(deltaTxt)}</strong></div>
      `;
      tip.hidden = false;

      const rect = svgWrap.getBoundingClientRect();
      const relX = (clientX !== undefined) ? (clientX - rect.left) : ((cx / W) * rect.width);
      const relY = (clientY !== undefined) ? (clientY - rect.top) : 28;
      const tipW = tip.offsetWidth || 170;
      const leftPx = Math.max(8, Math.min(rect.width - tipW - 8, relX + 12 > rect.width - tipW ? relX - tipW - 12 : relX + 12));
      const topPx = Math.max(6, Math.min(rect.height - (tip.offsetHeight || 72) - 6, relY - 24));
      tip.style.left = `${leftPx}px`;
      tip.style.top = `${topPx}px`;
    }

    function hideTip() {
      tip.hidden = true;
      if (guide) guide.style.display = "none";
      svg.querySelectorAll(".mc-dot.is-hot").forEach(el => el.classList.remove("is-hot"));
    }

    svg.addEventListener("mousemove", (e) => {
      const hit = e.target.closest(".mc-hit[data-idx]");
      if (!hit) return hideTip();
      showIdx(Number(hit.getAttribute("data-idx")), e.clientX, e.clientY);
    });
    svg.addEventListener("mouseleave", hideTip);
    svg.addEventListener("click", (e) => {
      const hit = e.target.closest(".mc-hit[data-idx]");
      if (!hit) return hideTip();
      showIdx(Number(hit.getAttribute("data-idx")), e.clientX, e.clientY);
    });
  }

  function populateSelect(selectEl, options, prevVal, fallbackVal) {
    if (!selectEl) return "";
    if (!options.length) {
      selectEl.innerHTML = `<option value="">No history</option>`;
      selectEl.disabled = true;
      return "";
    }
    selectEl.disabled = false;
    selectEl.innerHTML = options.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
    const chosen = (prevVal && options.some(o => o.value === prevVal)) ? prevVal : (fallbackVal && options.some(o => o.value === fallbackVal) ? fallbackVal : options[0].value);
    selectEl.value = chosen;
    return chosen;
  }

  function buildHistoryOptions(items, todayYmd) {
    const byDate = {};
    const weekSet = new Set();
    const monthSet = new Set();
    const yearSet = new Set();

    items.forEach(it => {
      if (!it?.date) return;
      byDate[it.date] = it;
      weekSet.add(mondayOfWeekYmd(it.date));
      monthSet.add(it.date.slice(0, 7));
      yearSet.add(it.date.slice(0, 4));
    });

    // Always ensure today's date/week/month/year exist in dropdowns
    weekSet.add(mondayOfWeekYmd(todayYmd));
    monthSet.add(todayYmd.slice(0, 7));
    yearSet.add(todayYmd.slice(0, 4));

    const dateList = Array.from(new Set([...Object.keys(byDate), todayYmd])).sort().reverse();
    const currentMon = mondayOfWeekYmd(todayYmd);
    const currentMonth = todayYmd.slice(0, 7);
    const currentYear = todayYmd.slice(0, 4);

    return {
      byDate,
      days: dateList.map(d => ({ value: d, label: formatDayLabel(d, todayYmd) })),
      weeks: Array.from(weekSet).sort().reverse().map(w => ({ value: w, label: formatWeekLabel(w, currentMon) })),
      months: Array.from(monthSet).sort().reverse().map(m => ({ value: m, label: formatMonthLabel(m, currentMonth) })),
      years: Array.from(yearSet).sort().reverse().map(y => ({ value: y, label: y === currentYear ? `${y} (Current)` : y }))
    };
  }

  function monthsForPreset(preset, todayYmd) {
    const curYear = Number(todayYmd.slice(0, 4));
    const curMonth = Number(todayYmd.slice(5, 7));
    const list = [];

    if (preset === "last_90d") {
      for (let i = 0; i < 3; i++) {
        let y = curYear;
        let m = curMonth - i;
        while (m <= 0) { m += 12; y -= 1; }
        list.push(`${y}-${pad2(m)}`);
      }
      return list.reverse();
    }

    const yrMatch = String(preset || "").match(/^year_(\d{4})$/);
    if (yrMatch) {
      const targetYear = Number(yrMatch[1]);
      const maxMo = (targetYear === curYear) ? curMonth : 12;
      for (let m = 1; m <= maxMo; m++) {
        list.push(`${targetYear}-${pad2(m)}`);
      }
      return list;
    }

    return [`${curYear}-${pad2(curMonth)}`];
  }

  async function init() {
    const state = {
      items: [],
      todayYmd: todayChicagoYmd(),
      selected: { day: "", week: "", month: "", year: "" },
      busy: false
    };

    const statusEl = $("metricsStatus");
    const refreshBtn = $("metricsRefreshBtn");
    const historyPreset = $("metricsHistoryPreset");
    const backfillBtn = $("metricsBackfillBtn");

    const daySelect = $("dailySelect");
    const weekSelect = $("weeklySelect");
    const monthSelect = $("monthlySelect");
    const yearSelect = $("yearlySelect");

    function setStatus(msg) {
      if (statusEl) statusEl.textContent = msg;
    }

    function renderAll() {
      const hist = buildHistoryOptions(state.items, state.todayYmd);

      state.selected.day = populateSelect(daySelect, hist.days, state.selected.day, state.todayYmd);
      state.selected.week = populateSelect(weekSelect, hist.weeks, state.selected.week, mondayOfWeekYmd(state.todayYmd));
      state.selected.month = populateSelect(monthSelect, hist.months, state.selected.month, state.todayYmd.slice(0, 7));
      state.selected.year = populateSelect(yearSelect, hist.years, state.selected.year, state.todayYmd.slice(0, 4));

      renderComboChart($("dailyChart"), $("dailySummary"), buildDaySeries(hist.byDate, state.selected.day));
      renderComboChart($("weeklyChart"), $("weeklySummary"), buildWeekSeries(hist.byDate, state.selected.week));
      renderComboChart($("monthlyChart"), $("monthlySummary"), buildMonthSeries(hist.byDate, state.selected.month));
      renderComboChart($("yearlyChart"), $("yearlySummary"), buildYearSeries(state.items, state.selected.year));
    }

    async function load(forceSync = false) {
      if (state.busy) return;
      state.busy = true;
      if (refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.textContent = forceSync ? "Syncing…" : "Loading…";
      }
      if (backfillBtn) backfillBtn.disabled = true;

      try {
        if (!window.PortalApp?.EFP?.getMetrics) {
          throw new Error("Metrics API unavailable.");
        }
        const res = await window.PortalApp.EFP.getMetrics({ forceSync });
        if (!res || res.ok !== true) {
          throw new Error(String(res?.error || "Metrics fetch failed"));
        }
        state.items = Array.isArray(res.items) ? res.items : [];
        if (res.todayYmd) state.todayYmd = String(res.todayYmd);

        renderAll();

        if (res.syncWarning) {
          setStatus(`Warning: ${res.syncWarning}`);
        } else {
          const daysCount = state.items.length;
          setStatus(`Updated ${new Date().toLocaleTimeString()} • ${daysCount} day${daysCount === 1 ? "" : "s"} cached`);
        }
      } catch (err) {
        console.error("[MetricsPage] load failed:", err);
        setStatus(`Metrics unavailable: ${err?.message || err}`);
        renderAll();
      } finally {
        state.busy = false;
        if (refreshBtn) {
          refreshBtn.disabled = false;
          refreshBtn.textContent = "Refresh (7d)";
        }
        if (backfillBtn) backfillBtn.disabled = false;
      }
    }

    async function runHistoryBackfill() {
      if (state.busy) return;
      const preset = String(historyPreset?.value || "year_2026");
      const months = monthsForPreset(preset, state.todayYmd);
      if (!months.length) return;

      state.busy = true;
      if (refreshBtn) refreshBtn.disabled = true;
      if (backfillBtn) backfillBtn.disabled = true;

      try {
        for (let i = 0; i < months.length; i++) {
          const ym = months[i];
          setStatus(`Backfilling ${ym} (${i + 1}/${months.length})…`);
          const res = await window.PortalApp.EFP.syncMetricsMonth(ym);
          const mRes = res?.results?.metrics;
          if (mRes && mRes.ok === false) {
            throw new Error(mRes.error || `Failed syncing ${ym}`);
          }
        }
        state.busy = false;
        await load(false);
      } catch (err) {
        console.error("[MetricsPage] backfill failed:", err);
        setStatus(`History sync failed: ${err?.message || err}`);
      } finally {
        state.busy = false;
        if (refreshBtn) refreshBtn.disabled = false;
        if (backfillBtn) backfillBtn.disabled = false;
      }
    }

    daySelect?.addEventListener("change", () => {
      state.selected.day = daySelect.value;
      const hist = buildHistoryOptions(state.items, state.todayYmd);
      renderComboChart($("dailyChart"), $("dailySummary"), buildDaySeries(hist.byDate, state.selected.day));
    });
    weekSelect?.addEventListener("change", () => {
      state.selected.week = weekSelect.value;
      const hist = buildHistoryOptions(state.items, state.todayYmd);
      renderComboChart($("weeklyChart"), $("weeklySummary"), buildWeekSeries(hist.byDate, state.selected.week));
    });
    monthSelect?.addEventListener("change", () => {
      state.selected.month = monthSelect.value;
      const hist = buildHistoryOptions(state.items, state.todayYmd);
      renderComboChart($("monthlyChart"), $("monthlySummary"), buildMonthSeries(hist.byDate, state.selected.month));
    });
    yearSelect?.addEventListener("change", () => {
      state.selected.year = yearSelect.value;
      renderComboChart($("yearlyChart"), $("yearlySummary"), buildYearSeries(state.items, state.selected.year));
    });

    refreshBtn?.addEventListener("click", () => load(true));
    backfillBtn?.addEventListener("click", runHistoryBackfill);

    await load(false);

    setInterval(() => {
      if (!document.hidden && !state.busy) load(false);
    }, POLL_MS);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

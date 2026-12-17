// js/config.js
// Central environment + persistence config for WEBZ v3.
// This file is intentionally loaded FIRST.
// NOTE: Never put the employer Bearer token in this file.
// The employer Bearer token lives exclusively in Google Apps Script ScriptProperties.

(function () {
  "use strict";

  const STORE_KEY = "ats_portal_dataset_mode_v3";
  const BUILD_CHANNEL = "v3";

  // Dedicated v3 dataset targeting the v3 Google Apps Script Web App
  // and the *_v3 tabs in PortalState (isolated from v2).
  const DATASETS = {
    v3: {
      key: "v3",
      label: "WEBZ v3 (API Dev)",
      dashboardId: "ats-portal-v3",
      webAppUrl: "https://script.google.com/macros/s/AKfycbz5nKZodJRZPd8kby10LcMQNyT3i4Dv0L6O4baM0Gt8TUZNyczAcaQeUrs0FOpxRI0q/exec",
      token: "pQcijhyc7VmmaWORNvBUC12N95Qia2LD"
    }
  };

  function defaultDatasetKey() {
    return "v3";
  }

  function normalizeKey(k) {
    k = (k || "").toString().trim().toLowerCase();
    return DATASETS[k] ? k : "";
  }

  function getDatasetKey() {
    const fromStore = normalizeKey(localStorage.getItem(STORE_KEY));
    return fromStore || defaultDatasetKey();
  }

  function setDatasetKey(k) {
    const nk = normalizeKey(k);
    if (!nk) return false;
    localStorage.setItem(STORE_KEY, nk);
    return true;
  }

  function getRemoteConfig() {
    const key = getDatasetKey();
    const ds = DATASETS[key] || DATASETS[defaultDatasetKey()];
    return {
      datasetKey: ds.key,
      label: ds.label,
      dashboardId: ds.dashboardId,
      webAppUrl: ds.webAppUrl,
      token: ds.token,
      buildChannel: BUILD_CHANNEL
    };
  }

  window.PortalApp = window.PortalApp || {};
  window.PortalApp.Env = {
    buildChannel: BUILD_CHANNEL,
    datasets: DATASETS,
    getDatasetKey,
    setDatasetKey,
    getRemoteConfig
  };

  // Back-compat globals
  const cfg = getRemoteConfig();
  window.PORTALSTATE_WEBAPP_URL = cfg.webAppUrl;
  window.PORTALSTATE_TOKEN = cfg.token;
  window.PORTALSTATE_DASHBOARD_ID = cfg.dashboardId;
  window.PORTALSTATE_DATASET = cfg.datasetKey;
})();

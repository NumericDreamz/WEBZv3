/**
 * Code.gs — WEBZ v3 Google Apps Script Backend (Single-File Modular Bundle)
 *
 * Targets dedicated *_v3 tabs in PortalState (1HT_CbFVBLKAGBhQBAirOWZLbQYZOHK1Owtn2s5zBsaM)
 * so v2 remains completely untouched.
 *
 * Required Script Property:
 *   - V3_PORTAL_AUTH_TOKEN : Shared app token matching js/config.js
 *
 * Managed via Settings UI / Auth Prompt / Script Properties:
 *   - V3_EMPLOYER_BEARER_TOKEN : 24-hour eFactoryPro Bearer token (never stored in Sheets or GitHub)
 *   - V3_EMPLOYER_BEARER_SET_AT
 *   - V3_EFP_ODATA_URL         : Defaults to https://work.efactorypro.com/tasks/odata/tasks
 *   - V3_EFP_ODATA_FILTER      : Optional OData $filter
 *   - V3_EFP_ODATA_TOP         : Defaults to 250
 */

/* ============================================================================
 * 1. V3Config
 * ============================================================================ */
var V3Config = (function () {
  var SPREADSHEET_ID = "1HT_CbFVBLKAGBhQBAirOWZLbQYZOHK1Owtn2s5zBsaM";

  var SHEETS = {
    kv: "PortalStateKV_v3",
    backlog: "backlogState_v3",
    status: "statusMonitor_v3",
    currentTasks: "currentTasks_v3",
    pastDue: "pastDue_v3",
    metrics: "metricsDaily_v3",
    syncHealth: "syncHealth_v3"
  };

  var PROP_KEYS = {
    portalToken: "V3_PORTAL_AUTH_TOKEN",
    bearerToken: "V3_EMPLOYER_BEARER_TOKEN",
    bearerSetAt: "V3_EMPLOYER_BEARER_SET_AT",
    odataUrl: "V3_EFP_ODATA_URL",
    odataFilter: "V3_EFP_ODATA_FILTER",
    odataTop: "V3_EFP_ODATA_TOP"
  };

  var DEFAULTS = {
    siteId: "487A6172-4529-41D3-81A2-9ED514098FCC",
    odataUrl: "https://api.ats.k8p.efactorypro.com/tasks/odata/tasks",
    odataExpand: "obj",
    odataFilter: "(obj/siteid eq '487A6172-4529-41D3-81A2-9ED514098FCC') and ((obj/status eq 'new') or (obj/status eq 'hold') or (obj/status eq 'in planning') or (obj/status eq 'in progress') or (obj/status eq 'ready for execution'))",
    odataTop: 100,
    odataOrderBy: "obj/gridproperties/displayidnumber desc",
    statusUrl: "https://api.ats.k8p.efactorypro.com/grids/odata/siteassets",
    statusOrderBy: "displayid asc"
  };

  function getSiteId() {
    var filter = getProp(PROP_KEYS.odataFilter, DEFAULTS.odataFilter);
    var m = filter.match(/(?:SiteId|obj\/siteid)\s+eq\s+'([0-9a-fA-F-]{36})'/i);
    return (m && m[1]) ? m[1] : DEFAULTS.siteId;
  }

  function getStatusFilter() {
    var siteId = getSiteId();
    return "(SiteId eq '" + siteId + "') and (tolower(TenantId) eq '1') and ((tolower(OperatingStatus) eq 'down') or (tolower(OperatingStatus) eq 'reduced'))";
  }

  var TOKEN_TTL_HOURS = 24;

  function getProps() {
    return PropertiesService.getScriptProperties();
  }

  function getSpreadsheet() {
    return SpreadsheetApp.openById(SPREADSHEET_ID);
  }

  function getProp(key, fallback) {
    var val = getProps().getProperty(key);
    return (val !== null && val !== undefined && String(val).trim() !== "")
      ? String(val).trim()
      : (fallback !== undefined ? String(fallback) : "");
  }

  function setProp(key, value) {
    var cleaned = String(value !== null && value !== undefined ? value : "").trim();
    if (!cleaned) {
      getProps().deleteProperty(key);
    } else {
      getProps().setProperty(key, cleaned);
    }
  }

  function getODataConfig() {
    var topNum = parseInt(getProp(PROP_KEYS.odataTop, DEFAULTS.odataTop), 10);
    if (isNaN(topNum) || topNum < 1) topNum = DEFAULTS.odataTop;
    if (topNum > 1000) topNum = 1000;

    return {
      odataUrl: getProp(PROP_KEYS.odataUrl, DEFAULTS.odataUrl),
      odataFilter: getProp(PROP_KEYS.odataFilter, DEFAULTS.odataFilter),
      odataTop: topNum,
      odataOrderBy: DEFAULTS.odataOrderBy
    };
  }

  function setODataConfig(cfg) {
    var c = cfg || {};
    if (c.odataUrl !== undefined) {
      var url = String(c.odataUrl || "").trim();
      if (url && !/^https:\/\/([a-z0-9-]+\.)*efactorypro\.com\//i.test(url)) {
        throw new Error("OData URL must be an https://*.efactorypro.com/ endpoint");
      }
      setProp(PROP_KEYS.odataUrl, url || DEFAULTS.odataUrl);
    }
    if (c.odataFilter !== undefined) {
      setProp(PROP_KEYS.odataFilter, String(c.odataFilter || "").trim());
    }
    if (c.odataTop !== undefined) {
      var n = parseInt(String(c.odataTop || DEFAULTS.odataTop), 10);
      if (isNaN(n) || n < 1) n = DEFAULTS.odataTop;
      if (n > 1000) n = 1000;
      setProp(PROP_KEYS.odataTop, String(n));
    }
    return getODataConfig();
  }

  return {
    SPREADSHEET_ID: SPREADSHEET_ID,
    SHEETS: SHEETS,
    PROP_KEYS: PROP_KEYS,
    DEFAULTS: DEFAULTS,
    TOKEN_TTL_HOURS: TOKEN_TTL_HOURS,
    getProps: getProps,
    getSpreadsheet: getSpreadsheet,
    getProp: getProp,
    setProp: setProp,
    getODataConfig: getODataConfig,
    setODataConfig: setODataConfig,
    getSiteId: getSiteId,
    getStatusFilter: getStatusFilter
  };
})();

/* ============================================================================
 * 2. TokenService
 * ============================================================================ */
var TokenService = (function () {
  function extractTokenInput(rawInput) {
    var s = String(rawInput || "").trim();
    if (!s) return "";
    if (s.charAt(0) === "{") {
      try {
        var parsed = JSON.parse(s);
        if (parsed && parsed.access_token) s = String(parsed.access_token).trim();
      } catch (_) {}
    }
    return s.replace(/^Bearer\s+/i, "").trim();
  }

  function decodeJwtPayload(jwt) {
    try {
      var parts = String(jwt || "").split(".");
      if (parts.length !== 3) return null;
      var b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      var jsonStr = Utilities.newBlob(Utilities.base64Decode(b64)).getDataAsString();
      return JSON.parse(jsonStr);
    } catch (_) {
      return null;
    }
  }

  function decodeJwtExpMs(jwt) {
    var payload = decodeJwtPayload(jwt);
    return payload && payload.exp ? Number(payload.exp) * 1000 : 0;
  }

  function getSafeClaims(jwt) {
    var p = decodeJwtPayload(jwt);
    if (!p || typeof p !== "object") return null;
    var perms = Array.isArray(p.permissions) ? p.permissions : [];
    return {
      aud: p.aud || null,
      azp: p.azp || null,
      orgId: p.org_id || null,
      tenant: p["https://efactorypro.com/tenant"] || null,
      siteId: p["https://efactorypro.com/siteid"] || null,
      roles: p["https://efactorypro.com/roles"] || null,
      permCount: perms.length,
      hasReadTask: perms.indexOf("read:task") !== -1,
      hasReadWorkorder: perms.indexOf("read:workorder") !== -1
    };
  }

  function setBearerToken(rawToken) {
    var cleaned = extractTokenInput(rawToken);
    if (!cleaned) {
      throw new Error("Bearer token cannot be empty.");
    }
    V3Config.setProp(V3Config.PROP_KEYS.bearerToken, cleaned);
    V3Config.setProp(V3Config.PROP_KEYS.bearerSetAt, String(Date.now()));
    return getTokenStatus();
  }

  function clearBearerToken() {
    var props = V3Config.getProps();
    props.deleteProperty(V3Config.PROP_KEYS.bearerToken);
    props.deleteProperty(V3Config.PROP_KEYS.bearerSetAt);
    return getTokenStatus();
  }

  function getBearerToken() {
    return V3Config.getProp(V3Config.PROP_KEYS.bearerToken, "");
  }

  function getTokenStatus() {
    var token = getBearerToken();
    var hasToken = Boolean(token);
    var setAtMs = Number(V3Config.getProp(V3Config.PROP_KEYS.bearerSetAt, "0")) || 0;
    var jwtExpMs = hasToken ? decodeJwtExpMs(token) : 0;
    var ttlMs = V3Config.TOKEN_TTL_HOURS * 3600 * 1000;

    var ageMs = (hasToken && setAtMs > 0) ? Math.max(0, Date.now() - setAtMs) : null;
    var remainingMs = null;
    if (jwtExpMs > 0) {
      remainingMs = Math.max(0, jwtExpMs - Date.now());
    } else if (ageMs !== null) {
      remainingMs = Math.max(0, ttlMs - ageMs);
    }

    var isExpired = !hasToken || (remainingMs !== null && remainingMs <= 0);
    var claims = hasToken ? getSafeClaims(token) : null;
    var missingTenant = Boolean(hasToken && claims && !claims.tenant && !claims.orgId);

    return {
      hasToken: hasToken,
      setAtIso: setAtMs > 0 ? new Date(setAtMs).toISOString() : null,
      expiresAtIso: jwtExpMs > 0 ? new Date(jwtExpMs).toISOString() : null,
      ageHours: ageMs !== null ? Number((ageMs / 3600000).toFixed(2)) : null,
      expiresInHours: remainingMs !== null ? Number((remainingMs / 3600000).toFixed(2)) : null,
      isExpired: isExpired,
      missingTenant: missingTenant,
      claims: claims
    };
  }

  return {
    setBearerToken: setBearerToken,
    clearBearerToken: clearBearerToken,
    getBearerToken: getBearerToken,
    getTokenStatus: getTokenStatus
  };
})();

/* ============================================================================
 * 3. HttpClient (eFactoryPro OData GET + Bearer client with pagination)
 * ============================================================================ */
var HttpClient = (function () {
  function pick(obj, keys) {
    if (!obj || typeof obj !== "object") return "";
    for (var i = 0; i < keys.length; i++) {
      var val = obj[keys[i]];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        return val;
      }
    }
    return "";
  }

  function buildODataUrl(baseUrl, opts) {
    var o = opts || {};
    var cleanBase = String(baseUrl || V3Config.DEFAULTS.odataUrl).trim().replace(/\/+$/, "");
    var parts = [];

    var expand = String(o.expand !== undefined ? o.expand : V3Config.DEFAULTS.odataExpand).trim();
    if (expand) {
      parts.push("$expand=" + encodeURIComponent(expand));
    }

    var filters = [];
    if (o.siteFilter && String(o.siteFilter).trim()) {
      filters.push("(" + String(o.siteFilter).trim() + ")");
    }
    if (o.extraFilter && String(o.extraFilter).trim()) {
      filters.push("(" + String(o.extraFilter).trim() + ")");
    }
    if (filters.length) {
      parts.push("$filter=" + encodeURIComponent(filters.length === 1 ? filters[0] : filters.join(" and ")));
    }

    var topRaw = (o.top !== undefined) ? o.top : V3Config.DEFAULTS.odataTop;
    var top = parseInt(String(topRaw), 10);
    if (!isNaN(top) && top > 0) {
      parts.push("$top=" + encodeURIComponent(String(top)));
    }

    var skip = parseInt(String(o.skip || 0), 10);
    if (!isNaN(skip) && skip > 0) {
      parts.push("$skip=" + encodeURIComponent(String(skip)));
    }

    var orderBy = String(o.orderBy !== undefined ? o.orderBy : V3Config.DEFAULTS.odataOrderBy).trim();
    if (orderBy) {
      parts.push("$orderby=" + encodeURIComponent(orderBy));
    }

    parts.push("$count=true");

    return cleanBase + (parts.length ? ("?" + parts.join("&")) : "");
  }

  function extractRows(payload) {
    if (Array.isArray(payload)) return payload;
    if (payload && Array.isArray(payload.value)) return payload.value;
    if (payload && Array.isArray(payload.items)) return payload.items;
    if (payload && Array.isArray(payload.data)) return payload.data;
    if (payload && Array.isArray(payload.results)) return payload.results;
    return [];
  }

  function getJson(url, bearerToken, extraHeaders) {
    var targetUrl = String(url || "").trim();
    if (!targetUrl) {
      return { ok: false, httpStatus: 0, authError: false, error: "Endpoint URL is not configured." };
    }

    if (!/^https:\/\/([a-z0-9-]+\.)*efactorypro\.com\//i.test(targetUrl)) {
      return { ok: false, httpStatus: 0, authError: false, error: "Target URL must be under https://*.efactorypro.com/" };
    }

    var token = String(bearerToken || "").trim().replace(/^Bearer\s+/i, "");
    if (!token) {
      return { ok: false, httpStatus: 0, authError: true, error: "Employer Bearer token is not set." };
    }

    var headers = {
      "Authorization": "Bearer " + token,
      "Accept": "application/json, text/plain, */*",
      "Origin": "https://work.efactorypro.com",
      "Referer": "https://work.efactorypro.com/"
    };
    if (extraHeaders && typeof extraHeaders === "object") {
      Object.keys(extraHeaders).forEach(function (k) {
        headers[k] = extraHeaders[k];
      });
    }

    try {
      var res = UrlFetchApp.fetch(targetUrl, {
        method: "get",
        headers: headers,
        muteHttpExceptions: true,
        followRedirects: true
      });

      var code = res.getResponseCode();
      var bodyText = res.getContentText() || "";

      if (code === 401 || code === 403) {
        return {
          ok: false,
          httpStatus: code,
          authError: true,
          error: "Bearer token rejected (HTTP " + code + "). Please sign in to eFactoryPro to refresh your 24h token."
        };
      }

      if (code < 200 || code >= 300) {
        return {
          ok: false,
          httpStatus: code,
          authError: false,
          error: "HTTP " + code + ": " + bodyText.slice(0, 240)
        };
      }

      var data = JSON.parse(bodyText);
      var nextLink = (data && data["@odata.nextLink"]) ? String(data["@odata.nextLink"]) : "";
      if (nextLink && !/^https:\/\/([a-z0-9-]+\.)*efactorypro\.com\//i.test(nextLink)) {
        // Rewrite internal azure host nextLink back to public api.ats.k8p.efactorypro.com host
        nextLink = nextLink.replace(/^https?:\/\/[^\/]+/i, "https://api.ats.k8p.efactorypro.com");
      }

      return {
        ok: true,
        httpStatus: code,
        authError: false,
        data: data,
        rows: extractRows(data),
        nextLink: nextLink,
        odataCount: (data && typeof data["@odata.count"] === "number") ? data["@odata.count"] : null
      };
    } catch (err) {
      return {
        ok: false,
        httpStatus: 0,
        authError: false,
        error: String(err && err.message ? err.message : err)
      };
    }
  }

  function fetchODataCollection(baseUrl, opts) {
    var o = opts || {};
    var token = TokenService.getBearerToken();
    var maxPages = o.maxPages || 5;
    var url = buildODataUrl(baseUrl, o);

    var allRows = [];
    var page = 0;
    var lastRes = null;
    var firstUrl = url;

    while (url && page < maxPages) {
      var res = getJson(url, token, o.extraHeaders);
      lastRes = res;
      if (!res.ok) {
        res.requestUrl = url;
        return res;
      }
      if (res.rows && res.rows.length) {
        allRows = allRows.concat(res.rows);
      }

      var nextUrl = "";
      if (!o.singlePage) {
        if (res.nextLink) {
          nextUrl = res.nextLink;
        } else if (
          res.odataCount !== null &&
          allRows.length < res.odataCount &&
          res.rows &&
          res.rows.length > 0
        ) {
          nextUrl = buildODataUrl(baseUrl, {
            expand: o.expand,
            siteFilter: o.siteFilter,
            extraFilter: o.extraFilter,
            top: o.top,
            skip: allRows.length,
            orderBy: o.orderBy
          });
        }
      }
      url = nextUrl;
      page++;
    }

    return {
      ok: true,
      httpStatus: lastRes ? lastRes.httpStatus : 200,
      authError: false,
      requestUrl: firstUrl,
      rows: allRows,
      pagesFetched: page,
      odataCount: lastRes ? lastRes.odataCount : allRows.length
    };
  }

  function fetchODataTasks(opts) {
    var o = opts || {};
    var odataCfg = V3Config.getODataConfig();
    return fetchODataCollection(odataCfg.odataUrl, {
      maxPages: o.maxPages || 5,
      singlePage: Boolean(o.singlePage),
      expand: o.expand !== undefined ? o.expand : V3Config.DEFAULTS.odataExpand,
      top: o.top !== undefined ? o.top : odataCfg.odataTop,
      skip: o.skip || 0,
      siteFilter: o.siteFilter !== undefined ? o.siteFilter : odataCfg.odataFilter,
      extraFilter: o.extraFilter || "",
      orderBy: o.orderBy !== undefined ? o.orderBy : odataCfg.odataOrderBy,
      extraHeaders: o.extraHeaders
    });
  }

  function fetchSiteAssets(opts) {
    var o = opts || {};
    return fetchODataCollection(V3Config.DEFAULTS.statusUrl, {
      maxPages: o.maxPages || 5,
      singlePage: Boolean(o.singlePage),
      expand: "",
      top: o.top !== undefined ? o.top : 0,
      siteFilter: o.siteFilter !== undefined ? o.siteFilter : V3Config.getStatusFilter(),
      extraFilter: o.extraFilter || "",
      orderBy: o.orderBy !== undefined ? o.orderBy : V3Config.DEFAULTS.statusOrderBy,
      extraHeaders: {
        "Origin": "https://esm.efactorypro.com",
        "Referer": "https://esm.efactorypro.com/"
      }
    });
  }

  function probeOData() {
    var res = fetchODataTasks({ top: 3, singlePage: true });
    if (!res.ok) return res;
    var rows = res.rows || [];
    var first = rows.length ? rows[0] : null;
    var keys = first && typeof first === "object" ? Object.keys(first) : [];
    return {
      ok: true,
      httpStatus: res.httpStatus,
      requestUrl: res.requestUrl,
      odataCount: res.odataCount,
      sampleCount: rows.length,
      keys: keys,
      sampleRecord: first
    };
  }

  function fetchJsonBatch(urls, extraHeaders) {
    var results = {};
    var token = TokenService.getBearerToken();
    if (!token || !Array.isArray(urls) || !urls.length) return results;

    var baseHeaders = {
      "Authorization": "Bearer " + token,
      "Accept": "application/json, text/plain, */*",
      "Origin": "https://work.efactorypro.com",
      "Referer": "https://work.efactorypro.com/"
    };
    if (extraHeaders && typeof extraHeaders === "object") {
      Object.keys(extraHeaders).forEach(function (k) { baseHeaders[k] = extraHeaders[k]; });
    }

    var chunkSize = 25;
    for (var start = 0; start < urls.length; start += chunkSize) {
      var slice = urls.slice(start, start + chunkSize);
      var reqs = [];
      var reqUrls = [];
      for (var i = 0; i < slice.length; i++) {
        var u = String(slice[i] || "").trim();
        if (!u || !/^https:\/\/([a-z0-9-]+\.)*efactorypro\.com\//i.test(u)) continue;
        reqs.push({
          url: u,
          method: "get",
          headers: baseHeaders,
          muteHttpExceptions: true,
          followRedirects: true
        });
        reqUrls.push(u);
      }
      if (!reqs.length) continue;

      try {
        var responses = UrlFetchApp.fetchAll(reqs);
        for (var j = 0; j < responses.length; j++) {
          var res = responses[j];
          var code = res.getResponseCode();
          if (code >= 200 && code < 300) {
            try {
              results[reqUrls[j]] = JSON.parse(res.getContentText() || "{}");
            } catch (_) {}
          }
        }
      } catch (_) {}
    }

    return results;
  }

  return {
    pick: pick,
    buildODataUrl: buildODataUrl,
    extractRows: extractRows,
    getJson: getJson,
    fetchJsonBatch: fetchJsonBatch,
    fetchODataCollection: fetchODataCollection,
    fetchODataTasks: fetchODataTasks,
    fetchSiteAssets: fetchSiteAssets,
    probeOData: probeOData
  };
})();

/* ============================================================================
 * 4. SyncHealth (per-module status tracking in syncHealth_v3)
 * ============================================================================ */
var SyncHealth = (function () {
  var HEADERS = ["module", "status", "lastRunAt", "lastSuccessAt", "recordCount", "httpStatus", "message"];

  function getSheet() {
    var ss = V3Config.getSpreadsheet();
    var sheet = ss.getSheetByName(V3Config.SHEETS.syncHealth);
    if (!sheet) {
      sheet = ss.insertSheet(V3Config.SHEETS.syncHealth);
      sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    }
    return sheet;
  }

  function recordModuleHealth(moduleName, result) {
    var nowMs = Date.now();
    var nowIso = new Date(nowMs).toISOString();
    var ok = Boolean(result && result.ok);
    var status = ok ? "ok" : (result && result.authError ? "auth_expired" : "error");
    var recordCount = ok ? Number(result.recordCount || 0) : "";
    var httpStatus = result && result.httpStatus ? Number(result.httpStatus) : "";
    var message = ok
      ? ("Synced " + recordCount + " records")
      : String((result && result.error) || "Unknown sync error");

    var propKey = "V3_HEALTH_" + moduleName;
    var prevProp = null;
    try {
      var rawPrev = V3Config.getProp(propKey, "");
      if (rawPrev) prevProp = JSON.parse(rawPrev);
    } catch (_) {}

    var lastSuccessAt = ok ? nowIso : (prevProp && prevProp.lastSuccessAt ? prevProp.lastSuccessAt : "");
    var sheetUnchangedOk = Boolean(
      ok &&
      result && result.skippedSheetWrite &&
      prevProp &&
      prevProp.status === "ok" &&
      Number(prevProp.recordCount) === Number(recordCount) &&
      prevProp.sheetWrittenAt &&
      (nowMs - Number(prevProp.sheetWrittenAt)) < 300000
    );

    var entry = {
      module: moduleName,
      status: status,
      lastRunAt: nowIso,
      lastSuccessAt: lastSuccessAt,
      recordCount: recordCount,
      httpStatus: httpStatus,
      message: message,
      sheetWrittenAt: sheetUnchangedOk ? Number(prevProp.sheetWrittenAt) : nowMs
    };
    try { V3Config.setProp(propKey, JSON.stringify(entry)); } catch (_) {}

    if (sheetUnchangedOk) {
      return;
    }

    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var sheet = getSheet();
      var values = sheet.getDataRange().getValues();

      var rowIdx = -1;
      var sheetPrevSuccess = "";
      for (var i = 1; i < values.length; i++) {
        if (String(values[i][0] || "").trim() === moduleName) {
          rowIdx = i + 1;
          sheetPrevSuccess = String(values[i][3] || "");
          break;
        }
      }

      if (!ok && !lastSuccessAt && sheetPrevSuccess) {
        lastSuccessAt = sheetPrevSuccess;
      }

      var rowData = [moduleName, status, nowIso, lastSuccessAt, recordCount, httpStatus, message];
      if (rowIdx > 0) {
        sheet.getRange(rowIdx, 1, 1, HEADERS.length).setValues([rowData]);
      } else {
        sheet.appendRow(rowData);
      }
    } finally {
      lock.releaseLock();
    }
  }

  function readAllModuleHealth() {
    var byMod = {};
    try {
      var sheet = getSheet();
      var values = sheet.getDataRange().getValues();
      if (values.length > 1) {
        var headers = values[0].map(function (h) { return String(h || "").trim(); });
        for (var i = 1; i < values.length; i++) {
          var obj = {};
          for (var c = 0; c < headers.length; c++) {
            obj[headers[c]] = values[i][c];
          }
          if (obj.module) byMod[String(obj.module)] = obj;
        }
      }
    } catch (_) {}

    ["backlog", "statusMonitor"].forEach(function (mod) {
      try {
        var raw = V3Config.getProp("V3_HEALTH_" + mod, "");
        if (!raw) return;
        var cached = JSON.parse(raw);
        if (cached && cached.module) {
          byMod[mod] = {
            module: cached.module,
            status: cached.status,
            lastRunAt: cached.lastRunAt,
            lastSuccessAt: cached.lastSuccessAt,
            recordCount: cached.recordCount,
            httpStatus: cached.httpStatus,
            message: cached.message
          };
        }
      } catch (_) {}
    });

    return Object.keys(byMod).map(function (k) { return byMod[k]; });
  }

  return {
    recordModuleHealth: recordModuleHealth,
    readAllModuleHealth: readAllModuleHealth
  };
})();

/* ============================================================================
 * 5. SheetStore (PortalStateKV_v3, backlogState_v3, statusMonitor_v3)
 * ============================================================================ */
var SheetStore = (function () {
  var KV_HEADERS = ["dashboardId", "key", "updatedAt", "deviceId", "json"];

  function getOrCreateSheet(sheetName, headers) {
    var ss = V3Config.getSpreadsheet();
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      if (headers && headers.length) {
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      }
    }
    return sheet;
  }

  function toNum(v) {
    if (typeof v === "number" && isFinite(v)) return v;
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }

  function safeParse(s) {
    try { return s ? JSON.parse(s) : null; } catch (_) { return null; }
  }

  function readKvState(dashboardId) {
    var sheet = getOrCreateSheet(V3Config.SHEETS.kv, KV_HEADERS);
    var values = sheet.getDataRange().getValues();
    if (values.length <= 1) return null;

    var state = { __meta: { updatedAt: 0, deviceId: "server", keys: {}, dataset: "v3" } };
    var found = false;
    var maxUpdatedAt = 0;

    for (var i = 1; i < values.length; i++) {
      var rowDash = String(values[i][0] || "").trim();
      var key = String(values[i][1] || "").trim();
      var updatedAt = toNum(values[i][2]);
      var deviceId = String(values[i][3] || "").trim();
      var rawJson = String(values[i][4] || "").trim();

      if (rowDash !== dashboardId || !key) continue;
      found = true;

      state[key] = safeParse(rawJson);
      state.__meta.keys[key] = { updatedAt: updatedAt, deviceId: deviceId || "server" };
      if (updatedAt > maxUpdatedAt) maxUpdatedAt = updatedAt;
    }

    if (!found) return null;
    state.__meta.updatedAt = maxUpdatedAt || Date.now();
    return state;
  }

  function readKvKey(dashboardId, key) {
    var sheet = getOrCreateSheet(V3Config.SHEETS.kv, KV_HEADERS);
    var values = sheet.getDataRange().getValues();
    for (var i = 1; i < values.length; i++) {
      var rowDash = String(values[i][0] || "").trim();
      var rowKey = String(values[i][1] || "").trim();
      if (rowDash === dashboardId && rowKey === key) {
        return {
          ok: true,
          key: key,
          value: safeParse(String(values[i][4] || "")),
          updatedAt: toNum(values[i][2]),
          deviceId: String(values[i][3] || "") || "unknown"
        };
      }
    }
    return { ok: true, key: key, value: null, updatedAt: 0, deviceId: "server" };
  }

  function upsertKvEntries(dashboardId, entries) {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) {
      return { ok: false, error: "busy_lock_timeout" };
    }
    try {
      var sheet = getOrCreateSheet(V3Config.SHEETS.kv, KV_HEADERS);
      var values = sheet.getDataRange().getValues();
      var rowByKey = {};

      for (var i = 1; i < values.length; i++) {
        var rowDash = String(values[i][0] || "").trim();
        var rowKey = String(values[i][1] || "").trim();
        if (rowDash === dashboardId && rowKey) {
          rowByKey[rowKey] = i;
        }
      }

      var applied = 0;
      var skippedOlder = 0;
      var updated = 0;
      var appended = 0;

      Object.keys(entries).forEach(function (key) {
        if (!key || key === "__meta") return;
        var entry = entries[key];
        var t = toNum(entry.updatedAt) || Date.now();
        var deviceId = String(entry.deviceId || "client");
        var jsonStr = JSON.stringify(entry.value !== undefined ? entry.value : null);

        var idx = rowByKey[key];
        if (idx === undefined) {
          sheet.appendRow([dashboardId, key, t, deviceId, jsonStr]);
          appended++;
          applied++;
          return;
        }

        var existingT = toNum(values[idx][2]);
        if (t < existingT) {
          skippedOlder++;
          return;
        }

        sheet.getRange(idx + 1, 1, 1, KV_HEADERS.length).setValues([[dashboardId, key, t, deviceId, jsonStr]]);
        updated++;
        applied++;
      });

      return { ok: true, applied: applied, skippedOlder: skippedOlder, updated: updated, appended: appended };
    } finally {
      try { lock.releaseLock(); } catch (_) {}
    }
  }

  function setKvState(dashboardId, stateObj) {
    var meta = (stateObj && stateObj.__meta) || {};
    var metaKeys = (meta && meta.keys) || {};
    var defaultUpdatedAt = toNum(meta.updatedAt) || Date.now();
    var defaultDeviceId = String(meta.deviceId || "client");

    var entries = {};
    Object.keys(stateObj || {}).forEach(function (key) {
      if (key === "__meta") return;
      var ks = metaKeys[key] || {};
      entries[key] = {
        value: stateObj[key],
        updatedAt: toNum(ks.updatedAt) || defaultUpdatedAt,
        deviceId: String(ks.deviceId || defaultDeviceId)
      };
    });

    return upsertKvEntries(dashboardId, entries);
  }

  function patchKvState(dashboardId, patchPayload) {
    var keysObj = {};
    if (patchPayload && patchPayload.keys && typeof patchPayload.keys === "object") {
      keysObj = patchPayload.keys;
    } else if (patchPayload && typeof patchPayload === "object") {
      var meta = patchPayload.__meta || {};
      var metaKeys = meta.keys || {};
      Object.keys(patchPayload).forEach(function (k) {
        if (k === "__meta") return;
        var ks = metaKeys[k] || {};
        keysObj[k] = {
          value: patchPayload[k],
          updatedAt: toNum(ks.updatedAt || meta.updatedAt) || Date.now(),
          deviceId: String(ks.deviceId || meta.deviceId || "client")
        };
      });
    }

    return upsertKvEntries(dashboardId, keysObj);
  }

  function toDisplayValue(v) {
    return (v instanceof Date) ? v.toISOString() : v;
  }

  function readBacklog(limit) {
    var sheet = V3Config.getSpreadsheet().getSheetByName(V3Config.SHEETS.backlog);
    if (!sheet) return { ok: false, error: "Missing sheet: " + V3Config.SHEETS.backlog };

    var values = sheet.getDataRange().getValues();
    if (!values.length) return { ok: true, columns: [], items: [] };

    var headers = values[0].map(function (c, i) {
      var s = String(c || "").trim();
      return s || ("col" + (i + 1));
    });
    if (values.length < 2) return { ok: true, columns: headers, items: [] };

    var headersLower = headers.map(function (h) { return h.toLowerCase(); });
    var taskCol = -1;
    var descCol = -1;
    ["task", "task #", "task#", "task number", "tasknumber", "task id", "taskid", "id", "#"].some(function (cand) {
      var idx = headersLower.indexOf(cand);
      if (idx !== -1) { taskCol = idx; return true; }
      return false;
    });
    ["description", "desc", "details", "task description"].some(function (cand) {
      var idx = headersLower.indexOf(cand);
      if (idx !== -1) { descCol = idx; return true; }
      return false;
    });
    if (taskCol === -1) taskCol = 0;
    if (descCol === -1) descCol = 1;

    var max = Math.min(values.length - 1, Math.max(1, limit || 200));
    var items = [];
    for (var r = 1; r < values.length && items.length < max; r++) {
      var row = values[r] || [];
      var hasAny = row.some(function (cell) { return String(cell !== null && cell !== undefined ? cell : "").trim() !== ""; });
      if (!hasAny) continue;

      var obj = {};
      for (var c = 0; c < headers.length; c++) {
        obj[headers[c]] = toDisplayValue(row[c]);
      }
      obj.task = String(row[taskCol] !== null && row[taskCol] !== undefined ? row[taskCol] : "").trim();
      obj.description = String(row[descCol] !== null && row[descCol] !== undefined ? row[descCol] : "").trim();
      items.push(obj);
    }

    return { ok: true, columns: headers, items: items };
  }

  function readMetrics() {
    var sheet = V3Config.getSpreadsheet().getSheetByName(V3Config.SHEETS.metrics);
    var todayYmd = Utilities.formatDate(new Date(), "America/Chicago", "yyyy-MM-dd");
    if (!sheet) return { ok: true, columns: METRICS_HEADERS, items: [], todayYmd: todayYmd };

    var values = sheet.getDataRange().getValues();
    if (!values.length) return { ok: true, columns: METRICS_HEADERS, items: [], todayYmd: todayYmd };

    var headers = values[0].map(function (c, i) {
      var s = String(c || "").trim();
      return s || ("col" + (i + 1));
    });
    if (values.length < 2) return { ok: true, columns: headers, items: [], todayYmd: todayYmd };

    var items = [];
    for (var r = 1; r < values.length; r++) {
      var row = values[r] || [];
      var dateRaw = row[0];
      var ymd = (dateRaw instanceof Date)
        ? Utilities.formatDate(dateRaw, "America/Chicago", "yyyy-MM-dd")
        : String(dateRaw || "").trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;

      var createdHours = [];
      var completedHours = [];
      try { createdHours = JSON.parse(String(row[3] || "[]")); } catch (_) {}
      try { completedHours = JSON.parse(String(row[4] || "[]")); } catch (_) {}
      if (!Array.isArray(createdHours) || createdHours.length !== 24) createdHours = new Array(24).fill(0);
      if (!Array.isArray(completedHours) || completedHours.length !== 24) completedHours = new Array(24).fill(0);

      items.push({
        date: ymd,
        reactiveCreated: Number(row[1] || 0) || 0,
        completed: Number(row[2] || 0) || 0,
        createdHourly: createdHours.map(function (n) { return Number(n || 0) || 0; }),
        completedHourly: completedHours.map(function (n) { return Number(n || 0) || 0; }),
        updatedAt: toDisplayValue(row[5] || "")
      });
    }

    items.sort(function (a, b) { return a.date.localeCompare(b.date); });
    return { ok: true, columns: headers, items: items, todayYmd: todayYmd };
  }

  function upsertMetricsDailyRows(bucketMap, nowIso) {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) {
      throw new Error("busy_lock_timeout");
    }
    try {
      var sheet = getOrCreateSheet(V3Config.SHEETS.metrics, METRICS_HEADERS);
      var values = sheet.getDataRange().getValues();
      var byDate = {};

      for (var r = 1; r < values.length; r++) {
        var row = values[r] || [];
        var d = row[0];
        var ymd = (d instanceof Date)
          ? Utilities.formatDate(d, "America/Chicago", "yyyy-MM-dd")
          : String(d || "").trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;
        byDate[ymd] = [
          ymd,
          Number(row[1] || 0) || 0,
          Number(row[2] || 0) || 0,
          String(row[3] || "[]"),
          String(row[4] || "[]"),
          toDisplayValue(row[5] || "")
        ];
      }

      var stamp = nowIso || new Date().toISOString();
      Object.keys(bucketMap || {}).forEach(function (ymd) {
        var b = bucketMap[ymd];
        if (!b) return;
        byDate[ymd] = [
          ymd,
          Number(b.reactiveCreated || 0) || 0,
          Number(b.completed || 0) || 0,
          JSON.stringify(b.createdHourly || new Array(24).fill(0)),
          JSON.stringify(b.completedHourly || new Array(24).fill(0)),
          stamp
        ];
      });

      var dates = Object.keys(byDate).sort();
      var rows = dates.map(function (ymd) { return byDate[ymd]; });
      var output = [METRICS_HEADERS].concat(rows);
      sheet.clearContents();
      var range = sheet.getRange(1, 1, output.length, METRICS_HEADERS.length);
      sheet.getRange(1, 1, output.length, 1).setNumberFormat("@");
      range.setValues(output);
      return { ok: true, totalDays: rows.length, updatedDays: Object.keys(bucketMap || {}).length };
    } finally {
      try { lock.releaseLock(); } catch (_) {}
    }
  }

  function readCurrentTasks(limit) {
    var sheet = V3Config.getSpreadsheet().getSheetByName(V3Config.SHEETS.currentTasks);
    if (!sheet) return { ok: true, columns: [], items: [] };

    var values = sheet.getDataRange().getValues();
    if (!values.length) return { ok: true, columns: [], items: [] };

    var headers = values[0].map(function (c, i) {
      var s = String(c || "").trim();
      return s || ("col" + (i + 1));
    });
    if (values.length < 2) return { ok: true, columns: headers, items: [] };

    var max = Math.min(values.length - 1, Math.max(1, limit || 200));
    var items = [];
    for (var r = 1; r < values.length && items.length < max; r++) {
      var row = values[r] || [];
      var hasAny = row.some(function (cell) { return String(cell !== null && cell !== undefined ? cell : "").trim() !== ""; });
      if (!hasAny) continue;

      var obj = {};
      for (var c = 0; c < headers.length; c++) {
        obj[headers[c]] = toDisplayValue(row[c]);
      }
      items.push(obj);
    }

    return { ok: true, columns: headers, items: items };
  }

  function readMetrics() {
    var sheet = V3Config.getSpreadsheet().getSheetByName(V3Config.SHEETS.metrics);
    var todayYmd = Utilities.formatDate(new Date(), "America/Chicago", "yyyy-MM-dd");
    if (!sheet) return { ok: true, columns: METRICS_HEADERS, items: [], todayYmd: todayYmd };

    var values = sheet.getDataRange().getValues();
    if (!values.length) return { ok: true, columns: METRICS_HEADERS, items: [], todayYmd: todayYmd };

    var headers = values[0].map(function (c, i) {
      var s = String(c || "").trim();
      return s || ("col" + (i + 1));
    });
    if (values.length < 2) return { ok: true, columns: headers, items: [], todayYmd: todayYmd };

    var items = [];
    for (var r = 1; r < values.length; r++) {
      var row = values[r] || [];
      var dateRaw = row[0];
      var ymd = (dateRaw instanceof Date)
        ? Utilities.formatDate(dateRaw, "America/Chicago", "yyyy-MM-dd")
        : String(dateRaw || "").trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;

      var createdHours = [];
      var completedHours = [];
      try { createdHours = JSON.parse(String(row[3] || "[]")); } catch (_) {}
      try { completedHours = JSON.parse(String(row[4] || "[]")); } catch (_) {}
      if (!Array.isArray(createdHours) || createdHours.length !== 24) createdHours = new Array(24).fill(0);
      if (!Array.isArray(completedHours) || completedHours.length !== 24) completedHours = new Array(24).fill(0);

      items.push({
        date: ymd,
        reactiveCreated: Number(row[1] || 0) || 0,
        completed: Number(row[2] || 0) || 0,
        createdHourly: createdHours.map(function (n) { return Number(n || 0) || 0; }),
        completedHourly: completedHours.map(function (n) { return Number(n || 0) || 0; }),
        updatedAt: toDisplayValue(row[5] || "")
      });
    }

    items.sort(function (a, b) { return a.date.localeCompare(b.date); });
    return { ok: true, columns: headers, items: items, todayYmd: todayYmd };
  }

  function upsertMetricsDailyRows(bucketMap, nowIso) {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) {
      throw new Error("busy_lock_timeout");
    }
    try {
      var sheet = getOrCreateSheet(V3Config.SHEETS.metrics, METRICS_HEADERS);
      var values = sheet.getDataRange().getValues();
      var byDate = {};

      for (var r = 1; r < values.length; r++) {
        var row = values[r] || [];
        var d = row[0];
        var ymd = (d instanceof Date)
          ? Utilities.formatDate(d, "America/Chicago", "yyyy-MM-dd")
          : String(d || "").trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;
        byDate[ymd] = [
          ymd,
          Number(row[1] || 0) || 0,
          Number(row[2] || 0) || 0,
          String(row[3] || "[]"),
          String(row[4] || "[]"),
          toDisplayValue(row[5] || "")
        ];
      }

      var stamp = nowIso || new Date().toISOString();
      Object.keys(bucketMap || {}).forEach(function (ymd) {
        var b = bucketMap[ymd];
        if (!b) return;
        byDate[ymd] = [
          ymd,
          Number(b.reactiveCreated || 0) || 0,
          Number(b.completed || 0) || 0,
          JSON.stringify(b.createdHourly || new Array(24).fill(0)),
          JSON.stringify(b.completedHourly || new Array(24).fill(0)),
          stamp
        ];
      });

      var dates = Object.keys(byDate).sort();
      var rows = dates.map(function (ymd) { return byDate[ymd]; });
      var output = [METRICS_HEADERS].concat(rows);
      sheet.clearContents();
      var range = sheet.getRange(1, 1, output.length, METRICS_HEADERS.length);
      sheet.getRange(1, 1, output.length, 1).setNumberFormat("@");
      range.setValues(output);
      return { ok: true, totalDays: rows.length, updatedDays: Object.keys(bucketMap || {}).length };
    } finally {
      try { lock.releaseLock(); } catch (_) {}
    }
  }

  function readStatusMonitor() {
    var sheet = V3Config.getSpreadsheet().getSheetByName(V3Config.SHEETS.status);
    if (!sheet) return { ok: false, error: "Missing sheet: " + V3Config.SHEETS.status };

    var values = sheet.getDataRange().getValues();
    if (!values.length) return { ok: true, columns: [], items: [] };

    var headers = values[0].map(function (c, i) {
      var s = String(c || "").trim();
      return s || ("col" + (i + 1));
    });
    if (values.length < 2) return { ok: true, columns: headers, items: [] };

    var items = [];
    for (var r = 1; r < values.length; r++) {
      var row = values[r] || [];
      var hasAny = row.some(function (cell) { return String(cell !== null && cell !== undefined ? cell : "").trim() !== ""; });
      if (!hasAny) continue;

      var obj = {};
      for (var c = 0; c < headers.length; c++) {
        obj[headers[c]] = toDisplayValue(row[c]);
      }
      items.push(obj);
    }

    items.sort(function (a, b) {
      var aOpen = String(a.operationalStatus || "").toLowerCase().trim() !== "up";
      var bOpen = String(b.operationalStatus || "").toLowerCase().trim() !== "up";
      if (aOpen !== bOpen) return aOpen ? -1 : 1;
      var at = Date.parse(a.escalatedAt || a.emailReceivedAt || "") || 0;
      var bt = Date.parse(b.escalatedAt || b.emailReceivedAt || "") || 0;
      return bt - at;
    });

    return { ok: true, columns: headers, items: items };
  }

  function readMetrics() {
    var sheet = V3Config.getSpreadsheet().getSheetByName(V3Config.SHEETS.metrics);
    var todayYmd = Utilities.formatDate(new Date(), "America/Chicago", "yyyy-MM-dd");
    if (!sheet) return { ok: true, columns: METRICS_HEADERS, items: [], todayYmd: todayYmd };

    var values = sheet.getDataRange().getValues();
    if (!values.length) return { ok: true, columns: METRICS_HEADERS, items: [], todayYmd: todayYmd };

    var headers = values[0].map(function (c, i) {
      var s = String(c || "").trim();
      return s || ("col" + (i + 1));
    });
    if (values.length < 2) return { ok: true, columns: headers, items: [], todayYmd: todayYmd };

    var items = [];
    for (var r = 1; r < values.length; r++) {
      var row = values[r] || [];
      var dateRaw = row[0];
      var ymd = (dateRaw instanceof Date)
        ? Utilities.formatDate(dateRaw, "America/Chicago", "yyyy-MM-dd")
        : String(dateRaw || "").trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;

      var createdHours = [];
      var completedHours = [];
      try { createdHours = JSON.parse(String(row[3] || "[]")); } catch (_) {}
      try { completedHours = JSON.parse(String(row[4] || "[]")); } catch (_) {}
      if (!Array.isArray(createdHours) || createdHours.length !== 24) createdHours = new Array(24).fill(0);
      if (!Array.isArray(completedHours) || completedHours.length !== 24) completedHours = new Array(24).fill(0);

      items.push({
        date: ymd,
        reactiveCreated: Number(row[1] || 0) || 0,
        completed: Number(row[2] || 0) || 0,
        createdHourly: createdHours.map(function (n) { return Number(n || 0) || 0; }),
        completedHourly: completedHours.map(function (n) { return Number(n || 0) || 0; }),
        updatedAt: toDisplayValue(row[5] || "")
      });
    }

    items.sort(function (a, b) { return a.date.localeCompare(b.date); });
    return { ok: true, columns: headers, items: items, todayYmd: todayYmd };
  }

  function upsertMetricsDailyRows(bucketMap, nowIso) {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) {
      throw new Error("busy_lock_timeout");
    }
    try {
      var sheet = getOrCreateSheet(V3Config.SHEETS.metrics, METRICS_HEADERS);
      var values = sheet.getDataRange().getValues();
      var byDate = {};

      for (var r = 1; r < values.length; r++) {
        var row = values[r] || [];
        var d = row[0];
        var ymd = (d instanceof Date)
          ? Utilities.formatDate(d, "America/Chicago", "yyyy-MM-dd")
          : String(d || "").trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;
        byDate[ymd] = [
          ymd,
          Number(row[1] || 0) || 0,
          Number(row[2] || 0) || 0,
          String(row[3] || "[]"),
          String(row[4] || "[]"),
          toDisplayValue(row[5] || "")
        ];
      }

      var stamp = nowIso || new Date().toISOString();
      Object.keys(bucketMap || {}).forEach(function (ymd) {
        var b = bucketMap[ymd];
        if (!b) return;
        byDate[ymd] = [
          ymd,
          Number(b.reactiveCreated || 0) || 0,
          Number(b.completed || 0) || 0,
          JSON.stringify(b.createdHourly || new Array(24).fill(0)),
          JSON.stringify(b.completedHourly || new Array(24).fill(0)),
          stamp
        ];
      });

      var dates = Object.keys(byDate).sort();
      var rows = dates.map(function (ymd) { return byDate[ymd]; });
      var output = [METRICS_HEADERS].concat(rows);
      sheet.clearContents();
      var range = sheet.getRange(1, 1, output.length, METRICS_HEADERS.length);
      sheet.getRange(1, 1, output.length, 1).setNumberFormat("@");
      range.setValues(output);
      return { ok: true, totalDays: rows.length, updatedDays: Object.keys(bucketMap || {}).length };
    } finally {
      try { lock.releaseLock(); } catch (_) {}
    }
  }

  function replaceTableRows(sheetName, headers, rowArrays) {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) {
      throw new Error("busy_lock_timeout");
    }
    try {
      var sheet = getOrCreateSheet(sheetName, headers);
      sheet.clearContents();
      var output = [headers].concat(rowArrays || []);
      sheet.getRange(1, 1, output.length, headers.length).setValues(output);
      return { ok: true, rowCount: (rowArrays || []).length };
    } finally {
      try { lock.releaseLock(); } catch (_) {}
    }
  }

  function computeDigest(payload) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(payload || []));
    return Utilities.base64EncodeWebSafe(bytes);
  }

  function replaceTableRowsIfChanged(sheetName, headers, rowArrays, digestPropKey, stablePayload) {
    var hash = computeDigest(stablePayload !== undefined ? stablePayload : rowArrays);
    if (digestPropKey && V3Config.getProp(digestPropKey, "") === hash) {
      return { ok: true, skippedSheetWrite: true, rowCount: (rowArrays || []).length };
    }
    var out = replaceTableRows(sheetName, headers, rowArrays);
    if (digestPropKey) {
      try { V3Config.setProp(digestPropKey, hash); } catch (_) {}
    }
    out.skippedSheetWrite = false;
    return out;
  }

  var METRICS_HEADERS = ["Date", "Reactive Created", "Completed", "Created Hourly", "Completed Hourly", "Updated At"];

  function readPastDue(limit) {
    var sheet = V3Config.getSpreadsheet().getSheetByName(V3Config.SHEETS.pastDue);
    if (!sheet) return { ok: true, columns: [], items: [] };

    var values = sheet.getDataRange().getValues();
    if (!values.length) return { ok: true, columns: [], items: [] };

    var headers = values[0].map(function (c, i) {
      var s = String(c || "").trim();
      return s || ("col" + (i + 1));
    });
    if (values.length < 2) return { ok: true, columns: headers, items: [] };

    var max = Math.min(values.length - 1, Math.max(1, limit || 200));
    var items = [];
    for (var r = 1; r < values.length && items.length < max; r++) {
      var row = values[r] || [];
      var hasAny = row.some(function (cell) { return String(cell !== null && cell !== undefined ? cell : "").trim() !== ""; });
      if (!hasAny) continue;

      var obj = {};
      for (var c = 0; c < headers.length; c++) {
        obj[headers[c]] = toDisplayValue(row[c]);
      }
      items.push(obj);
    }

    return { ok: true, columns: headers, items: items };
  }

  return {
    readKvState: readKvState,
    readKvKey: readKvKey,
    setKvState: setKvState,
    patchKvState: patchKvState,
    readBacklog: readBacklog,
    readCurrentTasks: readCurrentTasks,
    readPastDue: readPastDue,
    readMetrics: readMetrics,
    upsertMetricsDailyRows: upsertMetricsDailyRows,
    readStatusMonitor: readStatusMonitor,
    replaceTableRows: replaceTableRows,
    replaceTableRowsIfChanged: replaceTableRowsIfChanged
  };
})();

/* ============================================================================
 * 5b. EfpTaskHelpers (shared status, sublocation-200 & closed-window query helpers)
 * ============================================================================ */
var EfpTaskHelpers = (function () {
  var EXCLUDED_STATUSES = {
    "closed": true,
    "canceled": true,
    "cancelled": true,
    "reviewed": true,
    "canceled-reviewed": true,
    "cancelled-reviewed": true,
    "canceledreviewed": true,
    "cancelledreviewed": true,
    "complete": true,
    "completed": true,
    "closed": true
  };

  function isExcludedStatusValue(val) {
    var s = String(val || "").trim().toLowerCase().replace(/\s*-\s*/g, "-");
    if (!s) return false;
    if (EXCLUDED_STATUSES[s]) return true;
    var compact = s.replace(/[\s-]+/g, "");
    return Boolean(EXCLUDED_STATUSES[compact]);
  }

  function isClosedOrCanceled(raw) {
    var o = (raw && raw.obj) ? raw.obj : (raw || {});
    var gp = o.gridproperties || {};
    var wo = gp.workorder || {};
    return isExcludedStatusValue(o.status) || isExcludedStatusValue(wo.status);
  }

  function matchesSublocation200(o, ae) {
    var subLoc = String(HttpClient.pick(ae, ["sublocationname"]) || "").trim();
    if (subLoc) {
      return subLoc.toLowerCase().indexOf("200") !== -1;
    }
    var assignedType = String(o.assignedentitytype || "").trim().toLowerCase();
    if (assignedType === "sublocation") {
      var fallbackLoc = String(HttpClient.pick(ae, ["description", "displayid", "secondaryid"]) || "").trim();
      return fallbackLoc.toLowerCase().indexOf("200") !== -1;
    }
    return false;
  }

  function fetchClosedTasksSince(sinceMs, opts) {
    var o = opts || {};
    var maxPages = o.maxPages || 5;
    var extraFilter = String(o.extraFilter || "").trim();
    var siteId = V3Config.getSiteId();
    var closedFilter = "(obj/siteid eq '" + siteId + "') and ((obj/status eq 'completed') or (obj/status eq 'closed') or (obj/status eq 'reviewed') or (obj/status eq 'canceled') or (obj/status eq 'canceled-reviewed'))";
    var sinceIso = new Date(sinceMs).toISOString().replace(/\.\d{3}Z$/, "Z");
    var dateFilter = "obj/modifieddt ge " + sinceIso;

    function runClosedQuery(filterExtra) {
      return HttpClient.fetchODataTasks({
        maxPages: maxPages,
        singlePage: false,
        top: 100,
        siteFilter: closedFilter,
        extraFilter: filterExtra || "",
        orderBy: "obj/gridproperties/displayidnumber desc"
      });
    }

    var combinedExtra = extraFilter ? ("(" + dateFilter + ") and (" + extraFilter + ")") : dateFilter;
    var res = runClosedQuery(combinedExtra);
    if (!res.ok && !res.authError && res.httpStatus === 400 && extraFilter) {
      res = runClosedQuery(dateFilter);
    }
    if (!res.ok && !res.authError && res.httpStatus === 400) {
      res = runClosedQuery("");
    }
    if (!res || !res.ok) {
      var err = new Error((res && res.error) || "Closed tasks OData query failed.");
      err.httpStatus = (res && res.httpStatus) || 0;
      err.authError = Boolean(res && res.authError);
      throw err;
    }

    var rows = Array.isArray(res.rows) ? res.rows : [];
    var kept = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i] || {};
      if (r.meta && r.meta.isDeleted) continue;
      var obj = (r && r.obj) ? r.obj : r;
      var modTs = Date.parse(obj.modifieddt || "") || 0;
      var compRaw = String(obj.completeddt || "").trim();
      var compTs = Date.parse(compRaw) || 0;
      // Only let completeddt override/extend modifieddt when it carries an explicit time component
      // (date-only strings parse as 00:00:00Z = 18:00 CST the prior evening).
      var compHasTime = /T\d{2}:\d{2}/.test(compRaw);
      var closedTs = Math.max(modTs, compHasTime ? compTs : 0) || compTs || Date.parse(obj.createddt || "") || 0;
      if (closedTs >= sinceMs) {
        kept.push(r);
      }
    }
    return kept;
  }

  function getPeopleNameMap() {
    var cacheProp = "V3_PEOPLE_NAME_MAP_JSON";
    var cacheTimeProp = "V3_PEOPLE_NAME_MAP_AT_MS";
    var nowMs = Date.now();
    try {
      var cachedAt = Number(V3Config.getProp(cacheTimeProp, "0")) || 0;
      var cachedJson = V3Config.getProp(cacheProp, "");
      if (cachedJson && cachedAt > 0 && (nowMs - cachedAt) < 12 * 3600 * 1000) {
        return JSON.parse(cachedJson);
      }
    } catch (_) {}

    var map = {};
    try {
      var res = HttpClient.fetchODataCollection(
        "https://api.ats.k8p.efactorypro.com/people/odata/peopleworkingfromcurrentsite",
        { maxPages: 5, expand: "obj", top: 0, siteFilter: "", extraFilter: "", orderBy: "" }
      );
      if (res && res.ok && Array.isArray(res.rows) && res.rows.length) {
        for (var i = 0; i < res.rows.length; i++) {
          var r = res.rows[i] || {};
          var o = (r.obj && typeof r.obj === "object") ? r.obj : r;
          var id = String(o.id || r.id || "").trim().toLowerCase();
          var fullName = [o.firstname || "", o.lastname || ""].map(function (s) { return String(s).trim(); }).filter(Boolean).join(" ");
          if (id && fullName) {
            map[id] = fullName;
          }
        }
        try {
          V3Config.setProp(cacheProp, JSON.stringify(map));
          V3Config.setProp(cacheTimeProp, String(nowMs));
        } catch (_) {}
      }
    } catch (_) {}
    return map;
  }

  function getDailyResetStartMs(nowDate) {
    var now = nowDate || new Date();
    var hour = parseInt(Utilities.formatDate(now, "America/Chicago", "HH"), 10);
    // Daily completed/closed window resets each morning at 06:00 AM America/Chicago
    var targetDay = (hour < 6) ? new Date(now.getTime() - 86400000) : now;
    var ymd = Utilities.formatDate(targetDay, "America/Chicago", "yyyy-MM-dd");
    var offset = Utilities.formatDate(targetDay, "America/Chicago", "XXX");
    return Date.parse(ymd + "T06:00:00" + offset) || 0;
  }

  var EXCLUDED_DESC_PREFIXES = ["aci", "pdm", "mhm"];

  function isReactive200AreaCandidate(raw) {
    var meta = (raw && raw.meta) || {};
    if (meta.isDeleted) return false;

    var o = (raw && raw.obj) ? raw.obj : (raw || {});
    var gp = o.gridproperties || {};
    var ae = gp.assignedentity || {};
    var wo = gp.workorder || {};

    // Task Type != PM / PD / PdM
    var oType = String(o.type || "").trim().toLowerCase();
    var woType = String(wo.type || "").trim().toLowerCase();
    var excludedTypes = { pm: true, pd: true, pdm: true };
    if (excludedTypes[oType] || (!oType && excludedTypes[woType])) return false;

    // Sublocation contains "200"
    if (!matchesSublocation200(o, ae)) return false;

    // Description does not start with ACI, PdM, or MHM (including optional leading "0564_" / "200 " prefix)
    var desc = String(HttpClient.pick(o, ["description"]) || "").trim().toLowerCase();
    var descNoSitePrefix = desc.replace(/^(?:0?564|200)[\s_-]+/, "");
    for (var i = 0; i < EXCLUDED_DESC_PREFIXES.length; i++) {
      var pfx = EXCLUDED_DESC_PREFIXES[i];
      if (desc.indexOf(pfx) === 0 || descNoSitePrefix.indexOf(pfx) === 0) {
        return false;
      }
    }

    return true;
  }

  function summarizePromisedByDate(unallocatedParts) {
    if (!unallocatedParts || !unallocatedParts.length) return "";
    var dates = [];
    var seen = {};
    var hasMissing = false;
    for (var i = 0; i < unallocatedParts.length; i++) {
      var raw = String((unallocatedParts[i] && unallocatedParts[i].promisedbydt) || "").trim();
      var dateOnly = raw ? raw.slice(0, 10) : "";
      if (!dateOnly) {
        hasMissing = true;
      } else if (!seen[dateOnly]) {
        seen[dateOnly] = true;
        dates.push(dateOnly);
      }
    }
    dates.sort();
    if (!dates.length) return "Awaiting PBD";
    if (hasMissing) return dates.join(", ") + ", Awaiting PBD";
    return dates.join(", ");
  }

  function extractTechNotes(ch, peopleMap) {
    var notesArr = (ch && Array.isArray(ch.notes)) ? ch.notes : [];
    if (!notesArr.length) return "";
    var pMap = peopleMap || {};
    var out = [];
    for (var i = 0; i < notesArr.length; i++) {
      var note = notesArr[i] || {};
      if (note.meta && note.meta.isDeleted) continue;
      var no = (note.obj && typeof note.obj === "object") ? note.obj : {};
      var text = String(no.text || "").trim();
      if (!text) continue;
      var ts = Date.parse(no.createddt || no.modifieddt || "") || 0;
      var dateStr = ts ? Utilities.formatDate(new Date(ts), "America/Chicago", "yyyy-MM-dd") : "";
      var creatorId = String(no.createdby || no.modifiedby || "").trim().toLowerCase();
      var author = creatorId && pMap[creatorId] ? pMap[creatorId] : "";
      out.push({
        id: "efp_" + String(note.id || no.id || i),
        date: dateStr,
        createdAt: ts,
        author: author,
        text: text,
        source: "efp"
      });
    }
    if (!out.length) return "";
    out.sort(function (a, b) {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
    if (out.length > 25) out = out.slice(out.length - 25);
    var json = JSON.stringify(out);
    while (json.length > 40000 && out.length > 1) {
      out.shift();
      json = JSON.stringify(out);
    }
    return json;
  }

  function extractOrderedParts(ch) {
    var rawParts = (ch && Array.isArray(ch.partneeds)) ? ch.partneeds : [];
    if (!rawParts.length) return "";
    var out = [];
    for (var i = 0; i < rawParts.length; i++) {
      var pn = rawParts[i] || {};
      if (pn.meta && pn.meta.isDeleted) continue;
      var po = (pn.obj && typeof pn.obj === "object") ? pn.obj : {};
      var pnStatus = String(po.status || "").trim().toLowerCase();
      if (pnStatus === "canceled" || pnStatus === "cancelled") continue;
      var qtyObj = (po.quantity && typeof po.quantity === "object") ? po.quantity : {};
      var requested = Number(qtyObj.requested || 0) || 0;
      if (requested <= 0) continue;

      var allocs = Array.isArray(qtyObj.allocations) ? qtyObj.allocations : [];
      var allocSum = 0;
      for (var a = 0; a < allocs.length; a++) {
        allocSum += Number((allocs[a] && allocs[a].quantity) || 0) || 0;
      }
      var issued = Number(qtyObj.issued || 0) || 0;
      var covered = Math.max(allocSum, issued);
      var pbdRaw = String(HttpClient.pick(po, ["promisedbydt"]) || "").trim();
      var needRaw = String(HttpClient.pick(po, ["needbydt"]) || "").trim();
      out.push({
        displayId: String(HttpClient.pick(po, ["displayid"]) || "").trim(),
        mfgPartNumber: String(HttpClient.pick(po, ["manufacturerpartnumber"]) || "").trim(),
        manufacturer: String(HttpClient.pick(po, ["manufacturer"]) || "").trim(),
        description: String(HttpClient.pick(po, ["description"]) || "").trim(),
        requested: requested,
        allocated: covered,
        issued: issued,
        status: pnStatus || "entered",
        needByDate: needRaw ? needRaw.slice(0, 10) : "",
        promisedByDate: pbdRaw ? pbdRaw.slice(0, 10) : ""
      });
    }
    if (!out.length) return "";
    var json = JSON.stringify(out);
    while (json.length > 40000 && out.length > 1) {
      out.pop();
      json = JSON.stringify(out);
    }
    return json;
  }

  function evaluateTaskChildren(rawTask, children, nowMs, peopleMap) {
    var ch = (children && typeof children === "object") ? children : null;
    var techNotesJson = extractTechNotes(ch, peopleMap);
    var partsJson = extractOrderedParts(ch);

    if (isClosedOrCanceled(rawTask)) {
      return { autoStatus: "complete", promisedByDate: "", techNotesJson: techNotesJson, partsJson: partsJson };
    }

    var o = (rawTask && rawTask.obj) ? rawTask.obj : (rawTask || {});
    var gp = o.gridproperties || {};

    // 1. Check active partneeds
    var rawParts = (ch && Array.isArray(ch.partneeds)) ? ch.partneeds : [];
    var activeParts = [];
    var unallocatedParts = [];
    for (var i = 0; i < rawParts.length; i++) {
      var pn = rawParts[i] || {};
      if (pn.meta && pn.meta.isDeleted) continue;
      var po = (pn.obj && typeof pn.obj === "object") ? pn.obj : {};
      var pnStatus = String(po.status || "").trim().toLowerCase();
      if (pnStatus === "canceled" || pnStatus === "cancelled") continue;
      var qtyObj = (po.quantity && typeof po.quantity === "object") ? po.quantity : {};
      var requested = Number(qtyObj.requested || 0) || 0;
      if (requested <= 0) continue;

      var allocs = Array.isArray(qtyObj.allocations) ? qtyObj.allocations : [];
      var allocSum = 0;
      for (var a = 0; a < allocs.length; a++) {
        allocSum += Number((allocs[a] && allocs[a].quantity) || 0) || 0;
      }
      var issued = Number(qtyObj.issued || 0) || 0;
      var covered = Math.max(allocSum, issued);
      var item = {
        requested: requested,
        allocated: covered,
        promisedbydt: HttpClient.pick(po, ["promisedbydt"])
      };
      activeParts.push(item);
      if (covered < requested) {
        unallocatedParts.push(item);
      }
    }

    if (activeParts.length > 0) {
      if (unallocatedParts.length > 0) {
        return {
          autoStatus: "on_order",
          promisedByDate: summarizePromisedByDate(unallocatedParts),
          techNotesJson: techNotesJson,
          partsJson: partsJson
        };
      }
      return { autoStatus: "scheduled", promisedByDate: "", techNotesJson: techNotesJson, partsJson: partsJson };
    }

    // 2. No active parts on order -> inspect labor entries and notes within the past 24 hours
    var cutoff24h = nowMs - (24 * 60 * 60 * 1000);
    var hasRecentLabor = false;
    var hasRecentNote = false;

    if (ch) {
      var laborArr = Array.isArray(ch.labor) ? ch.labor : [];
      for (var l = 0; l < laborArr.length; l++) {
        var lab = laborArr[l] || {};
        if (lab.meta && lab.meta.isDeleted) continue;
        var lo = (lab.obj && typeof lab.obj === "object") ? lab.obj : {};
        var lTs = Date.parse(lo.enddt || lo.modifieddt || lo.createddt || lo.startdt || "") || 0;
        if (lTs >= cutoff24h) {
          hasRecentLabor = true;
          break;
        }
      }

      var notesArr = Array.isArray(ch.notes) ? ch.notes : [];
      for (var n = 0; n < notesArr.length; n++) {
        var note = notesArr[n] || {};
        if (note.meta && note.meta.isDeleted) continue;
        var no = (note.obj && typeof note.obj === "object") ? note.obj : {};
        var nTs = Date.parse(no.modifieddt || no.createddt || "") || 0;
        if (nTs >= cutoff24h) {
          hasRecentNote = true;
          break;
        }
      }
    } else {
      var lastLaborMs = Date.parse(gp.lastlaborenddate || "") || 0;
      if (lastLaborMs >= cutoff24h) hasRecentLabor = true;
    }

    if (hasRecentLabor || hasRecentNote) {
      return { autoStatus: "in_progress", promisedByDate: "", techNotesJson: techNotesJson, partsJson: partsJson };
    }

    return { autoStatus: "awaiting_parts", promisedByDate: "", techNotesJson: techNotesJson, partsJson: partsJson };
  }

  return {
    isClosedOrCanceled: isClosedOrCanceled,
    matchesSublocation200: matchesSublocation200,
    isReactive200AreaCandidate: isReactive200AreaCandidate,
    fetchClosedTasksSince: fetchClosedTasksSince,
    getDailyResetStartMs: getDailyResetStartMs,
    getPeopleNameMap: getPeopleNameMap,
    evaluateTaskChildren: evaluateTaskChildren
  };
})();

/* ============================================================================
 * 6. BacklogSync (isolated eFactoryPro OData + /children -> backlogState_v3)
 *    Filters:
 *      1) Status NOT IN (Canceled, Reviewed, Canceled-Reviewed, Completed, Closed)
 *         — PLUS keeps tasks closed today since 06:00 AM CT flagged "complete"
 *      2) Task Type != PM
 *      3) Sublocation contains "200"
 *      4) Description does NOT start with ACI, PdM, or MHM (even with 0564_/200 prefix)
 *    Auto Status rules:
 *      - Completed/Closed/Reviewed/Canceled/Canceled-Reviewed -> "complete"
 *      - Active partneeds where allocated < requested -> "on_order"
 *      - Active partneeds where allocated >= requested -> "scheduled"
 *      - No active partneeds + labor or note within 24h -> "in_progress"
 *      - Otherwise (no active parts, no labor/notes in 24h) -> "awaiting_parts" ("Attention Required")
 * ============================================================================ */
var BacklogSync = (function () {
  var MODULE_NAME = "backlog";
  var HEADERS = [
    "WO", "Task Number", "Description", "Task Type", "Created",
    "Asset Description", "First Name", "Last Name", "Status",
    "Asset ID", "Priority", "Site", "Auto Status", "Promised By Date", "Tech Notes"
  ];

  function isBacklogAreaCandidate(raw) {
    return EfpTaskHelpers.isReactive200AreaCandidate(raw);
  }

  function isBacklogCandidate(raw) {
    if (EfpTaskHelpers.isClosedOrCanceled(raw)) return false;
    return isBacklogAreaCandidate(raw);
  }

  function isCreatedBeforeDailyWindow(raw, dailyStartMs) {
    var o = (raw && raw.obj) ? raw.obj : (raw || {});
    var gp = o.gridproperties || {};
    var wo = gp.workorder || {};
    var createdMs = Date.parse(o.createddt || wo.createddt || "") || 0;
    return !createdMs || createdMs < dailyStartMs;
  }

  function fetchDailyClosedTasks(dailyStartMs) {
    return EfpTaskHelpers.fetchClosedTasksSince(dailyStartMs, {
      maxPages: 3,
      extraFilter: "obj/type ne 'pm'"
    }).filter(function (t) {
      return isBacklogAreaCandidate(t) && isCreatedBeforeDailyWindow(t, dailyStartMs);
    });
  }

  function mapBacklogItem(raw, evalRes) {
    var r = raw || {};
    var o = (r.obj && typeof r.obj === "object") ? r.obj : r;
    var gp = o.gridproperties || {};
    var ae = gp.assignedentity || {};
    var wo = gp.workorder || {};
    var ev = evalRes || {};

    var taskNum = HttpClient.pick(o, ["displayid"]) || HttpClient.pick(gp, ["displayidnumber"]) || HttpClient.pick(r, ["displayid", "id"]);
    var woNum = HttpClient.pick(wo, ["displayidnumber"]) || HttpClient.pick(o, ["workorderid"]);
    var statusText = [o.status || "", o.statusreason || ""].filter(function (s) { return String(s).trim() !== ""; }).join(" — ");
    var taskType = String(HttpClient.pick(o, ["type"]) || HttpClient.pick(wo, ["type"]) || "").trim().toUpperCase();

    return [
      woNum,
      taskNum,
      HttpClient.pick(o, ["description"]),
      taskType,
      HttpClient.pick(o, ["createddt"]) || HttpClient.pick(wo, ["createddt"]),
      HttpClient.pick(ae, ["description"]),
      HttpClient.pick(wo, ["requestorfirstname"]),
      HttpClient.pick(wo, ["requestorlastname"]),
      statusText || HttpClient.pick(wo, ["status"]),
      HttpClient.pick(ae, ["secondaryid", "displayid"]),
      HttpClient.pick(wo, ["priority"]) || HttpClient.pick(o, ["priority"]),
      HttpClient.pick(gp, ["teamname", "teamdisplayid"]) || HttpClient.pick(r, ["partition_key"]),
      String(ev.autoStatus || ""),
      String(ev.promisedByDate || ""),
      String(ev.techNotesJson || "")
    ];
  }

  function syncBacklog() {
    var result;
    try {
      // Try filtering out PM tasks server-side first for fast single-page sync; fall back if OData rejects ne
      var res = HttpClient.fetchODataTasks({ maxPages: 15, top: 100, extraFilter: "obj/type ne 'pm'" });
      if (!res.ok && !res.authError && res.httpStatus === 400) {
        res = HttpClient.fetchODataTasks({ maxPages: 15, top: 100 });
      }
      if (!res.ok) {
        result = res;
      } else {
        var nowMs = Date.now();
        var dailyStartMs = EfpTaskHelpers.getDailyResetStartMs(new Date(nowMs));
        var allRows = res.rows || [];
        var openChosen = allRows.filter(function (t) {
          return isBacklogCandidate(t) && isCreatedBeforeDailyWindow(t, dailyStartMs);
        });
        var closedToday = fetchDailyClosedTasks(dailyStartMs);

        // Merge open + closed-today tasks without duplicates
        var combined = [];
        var seenIds = {};
        openChosen.concat(closedToday).forEach(function (t) {
          var o = (t && t.obj) ? t.obj : (t || {});
          var tid = String(t.id || o.id || o.displayid || "").trim().toLowerCase();
          if (!tid || seenIds[tid]) return;
          seenIds[tid] = true;
          combined.push(t);
        });

        // Sort oldest-first (ascending by Created timestamp, tie-break by task displayidnumber)
        combined.sort(function (a, b) {
          var oa = (a && a.obj) ? a.obj : (a || {});
          var ob = (b && b.obj) ? b.obj : (b || {});
          var woa = (oa.gridproperties && oa.gridproperties.workorder) || {};
          var wob = (ob.gridproperties && ob.gridproperties.workorder) || {};
          var ta = Date.parse(oa.createddt || woa.createddt || "") || 0;
          var tb = Date.parse(ob.createddt || wob.createddt || "") || 0;
          if (ta !== tb) return ta - tb;
          var na = Number(oa.displayid || (oa.gridproperties && oa.gridproperties.displayidnumber) || 0) || 0;
          var nb = Number(ob.displayid || (ob.gridproperties && ob.gridproperties.displayidnumber) || 0) || 0;
          return na - nb;
        });

        // Fetch /children (partneeds, labor, notes) concurrently for Backlog items (including weekly Complete)
        var childUrls = [];
        var urlByTaskId = {};
        combined.slice(0, 40).forEach(function (t) {
          var o = (t && t.obj) ? t.obj : (t || {});
          var tid = String(t.id || o.id || "").trim();
          if (!tid) return;
          var cUrl = "https://api.ats.k8p.efactorypro.com/tasks/api/tasks/" + encodeURIComponent(tid) + "/children";
          childUrls.push(cUrl);
          urlByTaskId[tid.toLowerCase()] = cUrl;
        });
        var childrenByUrl = HttpClient.fetchJsonBatch(childUrls);
        var peopleMap = EfpTaskHelpers.getPeopleNameMap();

        var rows = combined.map(function (t) {
          var o = (t && t.obj) ? t.obj : (t || {});
          var tid = String(t.id || o.id || "").trim().toLowerCase();
          var cUrl = urlByTaskId[tid] || "";
          var children = cUrl ? (childrenByUrl[cUrl] || null) : null;
          var evalRes = EfpTaskHelpers.evaluateTaskChildren(t, children, nowMs, peopleMap);
          return mapBacklogItem(t, evalRes);
        });

        var writeRes = SheetStore.replaceTableRowsIfChanged(
          V3Config.SHEETS.backlog,
          HEADERS,
          rows,
          "V3_LAST_BACKLOG_HASH",
          rows
        );
        try { V3Config.setProp("V3_LAST_BACKLOG_SYNC_MS", String(Date.now())); } catch (_) {}
        result = {
          ok: true,
          httpStatus: res.httpStatus,
          recordCount: rows.length,
          fetchedCount: allRows.length,
          pagesFetched: res.pagesFetched || 1,
          skippedSheetWrite: Boolean(writeRes && writeRes.skippedSheetWrite)
        };
      }
    } catch (err) {
      result = {
        ok: false,
        httpStatus: (err && err.httpStatus) || 0,
        authError: Boolean(err && err.authError),
        error: String(err && err.message ? err.message : err)
      };
    }

    try { SyncHealth.recordModuleHealth(MODULE_NAME, result); } catch (_) {}
    return result;
  }

  return { HEADERS: HEADERS, syncBacklog: syncBacklog };
})();

/* ============================================================================
 * 7. StatusSync (eFactoryPro ESM siteassets -> statusMonitor_v3, + optional WO lookup)
 * ============================================================================ */
var StatusSync = (function () {
  var MODULE_NAME = "statusMonitor";
  var HEADERS = [
    "workOrderNumber", "equipmentId", "assetId", "assetDescription", "site",
    "subLocation", "bldgLocation", "operationalStatus", "workOrderStatus",
    "workOrderDescription", "equipmentCriticality", "workOrderPriority",
    "workOrderType", "taskTemplate", "workOrderDateTime", "escalatedAt",
    "malfunctionStart", "malfunctionStop", "assignedTechnician", "notes",
    "eventMonitorName", "eventMonitorDescription", "subject", "emailReceivedAt",
    "firstSeenAt", "lastUpdatedAt", "resolvedAt", "processedMessageId", "processedThreadId"
  ];

  function titleStatus(raw) {
    var s = String(raw || "").trim().toLowerCase();
    if (s === "down") return "Down";
    if (s === "reduced") return "Reduced";
    if (s === "up") return "Up";
    return raw ? String(raw) : "";
  }

  function extractSiteCode(asset) {
    var submodel = String(HttpClient.pick(asset, ["submodelid"]) || "").trim();
    var m = submodel.match(/^(\d{3,6})\b/);
    if (m && m[1]) return m[1];
    return String(HttpClient.pick(asset, ["sitedisplayid"]) || "");
  }

  function scoreTaskForStatus(rawTask) {
    var o = (rawTask && rawTask.obj) ? rawTask.obj : (rawTask || {});
    var gp = o.gridproperties || {};
    var wo = gp.workorder || {};
    var taskType = String(o.type || "").toLowerCase();
    var woType = String(wo.type || "").toLowerCase();
    var malf = String(gp.malfunctiontype || "").toLowerCase();
    var score = 0;
    if (malf === "down" || malf === "reduced") score += 100;
    if (taskType && taskType !== "pm") score += 50;
    if (woType && woType !== "mpro") score += 25;
    var ts = Date.parse(o.modifieddt || o.createddt || wo.createddt || "") || 0;
    return (score * 1e13) + ts;
  }

  function fetchOpenTasksByAssetId(assetRows) {
    var map = {};
    try {
      var ids = [];
      var seen = {};
      for (var i = 0; i < assetRows.length; i++) {
        var id = String((assetRows[i] && assetRows[i].id) || "").trim();
        if (!id) continue;
        var key = id.toLowerCase();
        if (seen[key]) continue;
        seen[key] = true;
        ids.push(id);
      }
      if (!ids.length) return map;

      var siteId = V3Config.getSiteId();
      var idClauses = ids.slice(0, 25).map(function (id) {
        return "(obj/assignedentityid eq '" + id.replace(/'/g, "") + "')";
      }).join(" or ");
      var statusClauses = "(obj/status eq 'new') or (obj/status eq 'hold') or (obj/status eq 'in planning') or (obj/status eq 'in progress') or (obj/status eq 'ready for execution')";
      var res = HttpClient.fetchODataTasks({
        maxPages: 2,
        top: 100,
        siteFilter: "(obj/siteid eq '" + siteId + "') and (" + idClauses + ") and (" + statusClauses + ")",
        orderBy: "obj/modifieddt desc"
      });
      if (!res || !res.ok || !Array.isArray(res.rows)) return map;

      for (var j = 0; j < res.rows.length; j++) {
        var t = res.rows[j];
        var o = (t && t.obj) ? t.obj : {};
        var aid = String(o.assignedentityid || "").trim().toLowerCase();
        if (!aid) continue;
        if (!map[aid] || scoreTaskForStatus(t) > scoreTaskForStatus(map[aid])) {
          map[aid] = t;
        }
      }
    } catch (_) {}
    return map;
  }

  function mapStatusAsset(asset, task, nowIso) {
    var a = asset || {};
    var t = task || {};
    var o = (t.obj && typeof t.obj === "object") ? t.obj : {};
    var gp = o.gridproperties || {};
    var wo = gp.workorder || {};

    var opStatus = titleStatus(HttpClient.pick(a, ["operatingstatus"]));
    var woStatusParts = [o.status || "", o.statusreason || ""].filter(function (s) { return String(s).trim() !== ""; });
    var woStatus = HttpClient.pick(wo, ["status"]) || woStatusParts.join(" — ");
    var woNumber = HttpClient.pick(wo, ["displayidnumber"]) || HttpClient.pick(o, ["displayid"]);
    var minStart = HttpClient.pick(a, ["minstart"]);
    var modifiedDt = HttpClient.pick(a, ["modifieddt"]);
    var escalatedAt = minStart || modifiedDt || HttpClient.pick(o, ["modifieddt", "createddt"]);

    return [
      woNumber,
      HttpClient.pick(a, ["displayid"]),
      HttpClient.pick(a, ["assetid"]),
      HttpClient.pick(a, ["assetdescription"]),
      extractSiteCode(a) || HttpClient.pick(t, ["partition_key"]),
      HttpClient.pick(a, ["subname"]),
      HttpClient.pick(a, ["buildinglocation"]),
      opStatus,
      woStatus,
      HttpClient.pick(o, ["description"]),
      HttpClient.pick(a, ["criticalityid"]),
      HttpClient.pick(wo, ["priority"]) || HttpClient.pick(o, ["priority"]),
      HttpClient.pick(wo, ["type"]) || HttpClient.pick(o, ["type"]),
      HttpClient.pick(gp, ["jobplandisplayid"]),
      HttpClient.pick(wo, ["createddt"]) || HttpClient.pick(o, ["createddt"]),
      escalatedAt,
      minStart,
      HttpClient.pick(a, ["maxstop"]),
      "",
      HttpClient.pick(o, ["statusreason"]),
      "eFactoryPro ESM (siteassets)", "", "", "",
      minStart || modifiedDt || nowIso,
      nowIso,
      "",
      "", ""
    ];
  }

  function mapCompletedStatusTask(raw, nowIso) {
    var r = raw || {};
    var o = (r.obj && typeof r.obj === "object") ? r.obj : r;
    var gp = o.gridproperties || {};
    var ae = gp.assignedentity || {};
    var wo = gp.workorder || {};

    var closedIso = HttpClient.pick(o, ["completeddt", "modifieddt", "createddt"]) || nowIso;
    var woNum = HttpClient.pick(wo, ["displayidnumber"]) || HttpClient.pick(o, ["displayid"]);
    var taskType = String(HttpClient.pick(o, ["type"]) || HttpClient.pick(wo, ["type"]) || "").trim().toUpperCase();
    var notesParts = [o.status || "", o.statusreason || ""].filter(function (s) { return String(s).trim() !== ""; });
    var siteLabel = HttpClient.pick(gp, ["teamname", "teamdisplayid"]) || HttpClient.pick(r, ["partition_key"]);
    var m = String(siteLabel).match(/^(\d{3,6})\b/);
    var siteCode = (m && m[1]) ? m[1] : siteLabel;

    return [
      woNum,
      HttpClient.pick(ae, ["displayid"]),
      HttpClient.pick(ae, ["secondaryid", "displayid"]),
      HttpClient.pick(ae, ["description"]),
      siteCode,
      HttpClient.pick(ae, ["sublocationname"]) || HttpClient.pick(ae, ["description"]),
      HttpClient.pick(ae, ["buildinglocation"]),
      "Up",
      "Complete",
      HttpClient.pick(o, ["description"]),
      HttpClient.pick(ae, ["criticality"]),
      HttpClient.pick(wo, ["priority"]) || HttpClient.pick(o, ["priority"]),
      taskType,
      HttpClient.pick(gp, ["jobplandisplayid"]),
      HttpClient.pick(wo, ["createddt"]) || HttpClient.pick(o, ["createddt"]),
      closedIso,
      "",
      closedIso,
      "",
      notesParts.join(" — "),
      "eFactoryPro Tasks (200 Daily Completed)", "", "", "",
      HttpClient.pick(o, ["createddt"]) || closedIso,
      nowIso,
      closedIso,
      "", ""
    ];
  }

  function syncStatusMonitor() {
    var result;
    try {
      var res = HttpClient.fetchSiteAssets({ maxPages: 3 });
      if (!res.ok) {
        result = res;
      } else {
        var nowMs = Date.now();
        var nowIso = new Date(nowMs).toISOString();
        var dailyStartMs = EfpTaskHelpers.getDailyResetStartMs(new Date(nowMs));
        var rawAssets = Array.isArray(res.rows) ? res.rows : [];
        var uniqueAssets = [];
        var seenAssetIds = {};
        for (var i = 0; i < rawAssets.length; i++) {
          var a = rawAssets[i] || {};
          var key = String(a.id || a.displayid || i).toLowerCase();
          if (seenAssetIds[key]) continue;
          seenAssetIds[key] = true;
          uniqueAssets.push(a);
        }

        var taskByAsset = fetchOpenTasksByAssetId(uniqueAssets);
        var mappedDownReduced = uniqueAssets.map(function (asset) {
          var aid = String((asset && asset.id) || "").trim().toLowerCase();
          return mapStatusAsset(asset, taskByAsset[aid] || null, nowIso);
        });

        // Include all Plant 200 completed/reviewed/canceled tasks since 06:00 AM CT today (PMs & PdMs included)
        var completedToday = EfpTaskHelpers.fetchClosedTasksSince(dailyStartMs, { maxPages: 5 }).filter(function (t) {
          var o = (t && t.obj) ? t.obj : (t || {});
          var gp = o.gridproperties || {};
          var ae = gp.assignedentity || {};
          return EfpTaskHelpers.matchesSublocation200(o, ae);
        });
        var mappedCompleted = completedToday.map(function (t) {
          return mapCompletedStatusTask(t, nowIso);
        });

        var mapped = mappedDownReduced.concat(mappedCompleted);
        var stablePayload = mapped.map(function (row) { return [row.slice(0, 24), row[26]]; });
        var writeRes = SheetStore.replaceTableRowsIfChanged(
          V3Config.SHEETS.status,
          HEADERS,
          mapped,
          "V3_LAST_STATUS_HASH",
          stablePayload
        );
        try { V3Config.setProp("V3_LAST_STATUS_SYNC_MS", String(nowMs)); } catch (_) {}
        result = {
          ok: true,
          httpStatus: res.httpStatus,
          recordCount: mapped.length,
          downReducedCount: mappedDownReduced.length,
          daily200CompletedCount: mappedCompleted.length,
          skippedSheetWrite: Boolean(writeRes && writeRes.skippedSheetWrite)
        };
      }
    } catch (err) {
      result = {
        ok: false,
        httpStatus: (err && err.httpStatus) || 0,
        authError: Boolean(err && err.authError),
        error: String(err && err.message ? err.message : err)
      };
    }

    try { SyncHealth.recordModuleHealth(MODULE_NAME, result); } catch (_) {}
    return result;
  }

  return { HEADERS: HEADERS, syncStatusMonitor: syncStatusMonitor };
})();

/* ============================================================================
 * 7b. CurrentTasksSync (isolated reactive 200 tasks created since 06:00 AM CT -> currentTasks_v3)
 *    Filters:
 *      - Created >= 06:00 AM America/Chicago (resets daily at 06:00 AM CT)
 *      - Sublocation contains "200"
 *      - Non-PM & excludes ACI / PdM / MHM descriptions
 *      - Excludes completed, closed, reviewed, canceled, canceled-reviewed (falls off immediately)
 * ============================================================================ */
var CurrentTasksSync = (function () {
  var MODULE_NAME = "currentTasks";
  var HEADERS = [
    "Task Number", "WO", "Description", "Task Type", "Created",
    "Asset ID", "Asset Description", "Sublocation", "Building Location",
    "Requestor", "Status", "Operating Status", "Auto Status",
    "Promised By Date", "Tech Notes", "Parts"
  ];

  function normalizeOpStatus(raw) {
    var s = String(raw || "").trim().toLowerCase();
    if (!s) return "";
    if (s === "down") return "Down";
    if (s === "reduced") return "Reduced";
    if (s === "up") return "Up";
    if (s === "idle") return "Idle";
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function mapCurrentTaskItem(raw, evalRes, liveAssetMap) {
    var r = raw || {};
    var o = (r.obj && typeof r.obj === "object") ? r.obj : r;
    var gp = o.gridproperties || {};
    var ae = gp.assignedentity || {};
    var wo = gp.workorder || {};
    var ev = evalRes || {};

    var taskNum = HttpClient.pick(o, ["displayid"]) || HttpClient.pick(gp, ["displayidnumber"]) || HttpClient.pick(r, ["displayid", "id"]);
    var woNum = HttpClient.pick(wo, ["displayidnumber"]) || HttpClient.pick(o, ["workorderid"]);
    var taskType = String(HttpClient.pick(o, ["type"]) || HttpClient.pick(wo, ["type"]) || "").trim().toUpperCase();
    var statusText = [o.status || "", o.statusreason || ""].filter(function (s) { return String(s).trim() !== ""; }).join(" — ");
    var requestor = [wo.requestorfirstname || "", wo.requestorlastname || ""]
      .map(function (s) { return String(s).trim(); })
      .filter(Boolean)
      .join(" ");

    var assignedId = String(o.assignedentityid || "").trim().toLowerCase();
    var equipKey = String(HttpClient.pick(ae, ["displayid"]) || "").trim().toLowerCase();
    var assetKey = String(HttpClient.pick(ae, ["secondaryid"]) || "").trim().toLowerCase();
    var opStatus = "";
    if (liveAssetMap && liveAssetMap.ok) {
      opStatus = liveAssetMap.byKey[assignedId] || liveAssetMap.byKey[equipKey] || liveAssetMap.byKey[assetKey] || "Up";
    } else {
      opStatus = normalizeOpStatus(HttpClient.pick(ae, ["operatingstatus"]) || HttpClient.pick(gp, ["malfunctiontype"]));
    }

    return [
      taskNum,
      woNum,
      HttpClient.pick(o, ["description"]),
      taskType,
      HttpClient.pick(o, ["createddt"]) || HttpClient.pick(wo, ["createddt"]),
      HttpClient.pick(ae, ["secondaryid", "displayid"]),
      HttpClient.pick(ae, ["description"]) || HttpClient.pick(ae, ["sublocationname"]),
      HttpClient.pick(ae, ["sublocationname"]),
      HttpClient.pick(ae, ["buildinglocation"]),
      requestor,
      statusText || HttpClient.pick(wo, ["status"]),
      opStatus,
      String(ev.autoStatus || ""),
      String(ev.promisedByDate || ""),
      String(ev.techNotesJson || ""),
      String(ev.partsJson || "")
    ];
  }

  function syncCurrentTasks() {
    var result;
    try {
      var nowMs = Date.now();
      var dailyStartMs = EfpTaskHelpers.getDailyResetStartMs(new Date(nowMs));
      var dailyStartIso = new Date(dailyStartMs).toISOString().replace(/\.\d{3}Z$/, "Z");
      var dateFilter = "obj/createddt ge " + dailyStartIso;

      var res = HttpClient.fetchODataTasks({
        maxPages: 5,
        top: 100,
        extraFilter: "(" + dateFilter + ") and (obj/type ne 'pm')"
      });
      if (!res.ok && !res.authError && res.httpStatus === 400) {
        res = HttpClient.fetchODataTasks({
          maxPages: 5,
          top: 100,
          extraFilter: dateFilter
        });
      }
      if (!res.ok && !res.authError && res.httpStatus === 400) {
        res = HttpClient.fetchODataTasks({ maxPages: 5, top: 100 });
      }

      if (!res.ok) {
        result = res;
      } else {
        var allRows = Array.isArray(res.rows) ? res.rows : [];
        var chosen = allRows.filter(function (t) {
          if (EfpTaskHelpers.isClosedOrCanceled(t)) return false;
          if (!EfpTaskHelpers.isReactive200AreaCandidate(t)) return false;
          var o = (t && t.obj) ? t.obj : (t || {});
          var gp = o.gridproperties || {};
          var wo = gp.workorder || {};
          var createdMs = Date.parse(o.createddt || wo.createddt || "") || 0;
          return createdMs >= dailyStartMs;
        });

        // Deduplicate & sort newest-first so newly called-in items appear first
        var unique = [];
        var seenIds = {};
        for (var i = 0; i < chosen.length; i++) {
          var t = chosen[i];
          var o = (t && t.obj) ? t.obj : (t || {});
          var tid = String(t.id || o.id || o.displayid || "").trim().toLowerCase();
          if (!tid || seenIds[tid]) continue;
          seenIds[tid] = true;
          unique.push(t);
        }
        unique.sort(function (a, b) {
          var oa = (a && a.obj) ? a.obj : (a || {});
          var ob = (b && b.obj) ? b.obj : (b || {});
          var woa = (oa.gridproperties && oa.gridproperties.workorder) || {};
          var wob = (ob.gridproperties && ob.gridproperties.workorder) || {};
          var ta = Date.parse(oa.createddt || woa.createddt || "") || 0;
          var tb = Date.parse(ob.createddt || wob.createddt || "") || 0;
          if (tb !== ta) return tb - ta;
          var na = Number(oa.displayid || (oa.gridproperties && oa.gridproperties.displayidnumber) || 0) || 0;
          var nb = Number(ob.displayid || (ob.gridproperties && ob.gridproperties.displayidnumber) || 0) || 0;
          return nb - na;
        });

        // Live asset status from ESM siteassets (Down = red, Reduced = orange)
        var liveAssetMap = { ok: false, byKey: {} };
        try {
          var saRes = HttpClient.fetchSiteAssets({ maxPages: 3 });
          if (saRes && saRes.ok) {
            liveAssetMap.ok = true;
            var saRows = Array.isArray(saRes.rows) ? saRes.rows : [];
            for (var s = 0; s < saRows.length; s++) {
              var a = saRows[s] || {};
              var st = normalizeOpStatus(a.operatingstatus);
              if (!st) continue;
              [a.id, a.displayid, a.assetid].forEach(function (k) {
                var key = String(k || "").trim().toLowerCase();
                if (key) liveAssetMap.byKey[key] = st;
              });
            }
          }
        } catch (_) {}

        var childUrls = [];
        var urlByTaskId = {};
        unique.slice(0, 40).forEach(function (t) {
          var o = (t && t.obj) ? t.obj : (t || {});
          var tid = String(t.id || o.id || "").trim();
          if (!tid) return;
          var cUrl = "https://api.ats.k8p.efactorypro.com/tasks/api/tasks/" + encodeURIComponent(tid) + "/children";
          childUrls.push(cUrl);
          urlByTaskId[tid.toLowerCase()] = cUrl;
        });
        var childrenByUrl = childUrls.length ? HttpClient.fetchJsonBatch(childUrls) : {};
        var peopleMap = childUrls.length ? EfpTaskHelpers.getPeopleNameMap() : {};

        var rows = unique.map(function (t) {
          var o = (t && t.obj) ? t.obj : (t || {});
          var tid = String(t.id || o.id || "").trim().toLowerCase();
          var cUrl = urlByTaskId[tid] || "";
          var children = cUrl ? (childrenByUrl[cUrl] || null) : null;
          var evalRes = EfpTaskHelpers.evaluateTaskChildren(t, children, nowMs, peopleMap);
          return mapCurrentTaskItem(t, evalRes, liveAssetMap);
        });

        var writeRes = SheetStore.replaceTableRowsIfChanged(
          V3Config.SHEETS.currentTasks,
          HEADERS,
          rows,
          "V3_LAST_CURRENT_TASKS_HASH",
          rows
        );
        try { V3Config.setProp("V3_LAST_CURRENT_TASKS_SYNC_MS", String(Date.now())); } catch (_) {}
        result = {
          ok: true,
          httpStatus: res.httpStatus,
          recordCount: rows.length,
          fetchedCount: allRows.length,
          skippedSheetWrite: Boolean(writeRes && writeRes.skippedSheetWrite)
        };
      }
    } catch (err) {
      result = {
        ok: false,
        httpStatus: (err && err.httpStatus) || 0,
        authError: Boolean(err && err.authError),
        error: String(err && err.message ? err.message : err)
      };
    }

    try { SyncHealth.recordModuleHealth(MODULE_NAME, result); } catch (_) {}
    return result;
  }

  return { HEADERS: HEADERS, syncCurrentTasks: syncCurrentTasks };
})();

/* ============================================================================
 * 7c. PastDueSync (Plant 200 PM & PdM compliance finish tracker -> pastDue_v3)
 *    - Checks Compliance Finish date (obj.compliancefinishdt) on open Plant 200 PM & PdM tasks
 *    - Includes tasks due tomorrow, due today, or past due (<= tomorrow in America/Chicago)
 *    - Completed/closed/reviewed/canceled tasks fall off automatically
 *    - Overdue (due date < today) flagged "past_due" (flashes red in UI)
 * ============================================================================ */
var PastDueSync = (function () {
  var MODULE_NAME = "pastDue";
  var HEADERS = [
    "Task Number", "WO", "Description", "Task Type", "Compliance Finish",
    "Due State", "Assigned Tech", "Asset ID", "Asset Description", "Sublocation",
    "Building Location", "Status", "Priority", "Team"
  ];

  function extractYmd(rawDt) {
    var s = String(rawDt || "").trim();
    if (!s) return "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var isoDateOnly = s.match(/^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.0+)?(?:Z|[+-]00:00)?$/i);
    if (isoDateOnly) return isoDateOnly[1];
    var ms = Date.parse(s);
    if (!ms || isNaN(ms)) return s.slice(0, 10);
    return Utilities.formatDate(new Date(ms), "America/Chicago", "yyyy-MM-dd");
  }

  function addDaysToYmd(ymd, days) {
    var m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return "";
    var dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
    dt.setUTCDate(dt.getUTCDate() + days);
    var y = dt.getUTCFullYear();
    var mo = String(dt.getUTCMonth() + 1);
    if (mo.length < 2) mo = "0" + mo;
    var d = String(dt.getUTCDate());
    if (d.length < 2) d = "0" + d;
    return y + "-" + mo + "-" + d;
  }

  function isPmOrPdmTask(raw) {
    var meta = (raw && raw.meta) || {};
    if (meta.isDeleted) return false;
    if (EfpTaskHelpers.isClosedOrCanceled(raw)) return false;

    var o = (raw && raw.obj) ? raw.obj : (raw || {});
    var gp = o.gridproperties || {};
    var ae = gp.assignedentity || {};
    var wo = gp.workorder || {};

    // Only Plant 200 PMs and PdMs
    if (!EfpTaskHelpers.matchesSublocation200(o, ae)) return false;

    var oType = String(o.type || "").trim().toLowerCase();
    var woType = String(wo.type || "").trim().toLowerCase();
    if (oType === "pm" || oType === "pd" || oType === "pdm") return true;
    if (!oType && (woType === "pm" || woType === "pd" || woType === "pdm")) return true;

    var desc = String(HttpClient.pick(o, ["description"]) || "").trim().toLowerCase();
    var descNoPrefix = desc.replace(/^(?:0?564|200)[\s_-]+/, "");
    if (/^(?:pdm|mhm)\b/.test(desc) || /^(?:pdm|mhm)\b/.test(descNoPrefix)) return true;
    return false;
  }

  function classifyDueState(dueYmd, todayYmd, tomorrowYmd) {
    if (!dueYmd) return "";
    if (dueYmd < todayYmd) return "past_due";
    if (dueYmd === todayYmd) return "due_today";
    if (dueYmd === tomorrowYmd) return "due_tomorrow";
    return "";
  }

  function extractAssignedTech(gp, peopleMap) {
    var list = (gp && Array.isArray(gp.skillsets)) ? gp.skillsets : [];
    var names = [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var s = list[i] || {};
      var full = [s.firstname || "", s.lastname || ""]
        .map(function (p) { return String(p).trim(); })
        .filter(Boolean)
        .join(" ");
      if (!full && s.technicianid && peopleMap) {
        full = String(peopleMap[String(s.technicianid).trim().toLowerCase()] || "").trim();
      }
      if (!full) continue;
      var key = full.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      names.push(full);
    }
    return names.join(", ");
  }

  function mapPastDueItem(raw, dueYmd, dueState, peopleMap) {
    var r = raw || {};
    var o = (r.obj && typeof r.obj === "object") ? r.obj : r;
    var gp = o.gridproperties || {};
    var ae = gp.assignedentity || {};
    var wo = gp.workorder || {};

    var taskNum = HttpClient.pick(o, ["displayid"]) || HttpClient.pick(gp, ["displayidnumber"]) || HttpClient.pick(r, ["displayid", "id"]);
    var woNum = HttpClient.pick(wo, ["displayidnumber"]) || HttpClient.pick(o, ["workorderid"]);
    var taskType = String(HttpClient.pick(o, ["type"]) || HttpClient.pick(wo, ["type"]) || "").trim().toUpperCase();
    var statusText = [o.status || "", o.statusreason || ""].filter(function (s) { return String(s).trim() !== ""; }).join(" — ");
    var assignedTech = extractAssignedTech(gp, peopleMap);

    return [
      taskNum,
      woNum,
      HttpClient.pick(o, ["description"]),
      taskType,
      dueYmd,
      dueState,
      assignedTech,
      HttpClient.pick(ae, ["secondaryid", "displayid"]),
      HttpClient.pick(ae, ["description"]) || HttpClient.pick(ae, ["sublocationname"]),
      HttpClient.pick(ae, ["sublocationname"]),
      HttpClient.pick(ae, ["buildinglocation"]),
      statusText || HttpClient.pick(wo, ["status"]),
      HttpClient.pick(wo, ["priority"]) || HttpClient.pick(o, ["priority"]),
      HttpClient.pick(gp, ["teamname", "teamdisplayid"]) || HttpClient.pick(r, ["partition_key"])
    ];
  }

  function syncPastDue() {
    var result;
    try {
      var res = HttpClient.fetchODataTasks({
        maxPages: 12,
        top: 100,
        extraFilter: "(obj/type eq 'pm') or (obj/type eq 'pd') or (obj/type eq 'pdm')"
      });
      if (!res.ok && !res.authError && res.httpStatus === 400) {
        res = HttpClient.fetchODataTasks({ maxPages: 12, top: 100 });
      }

      if (!res.ok) {
        result = res;
      } else {
        var now = new Date();
        var todayYmd = Utilities.formatDate(now, "America/Chicago", "yyyy-MM-dd");
        var tomorrowYmd = addDaysToYmd(todayYmd, 1);

        var allRows = Array.isArray(res.rows) ? res.rows : [];
        var candidates = [];
        var seenIds = {};
        for (var i = 0; i < allRows.length; i++) {
          var t = allRows[i];
          if (!isPmOrPdmTask(t)) continue;
          var o = (t && t.obj) ? t.obj : (t || {});
          var dueYmd = extractYmd(o.compliancefinishdt);
          var dueState = classifyDueState(dueYmd, todayYmd, tomorrowYmd);
          if (!dueState) continue;

          var tid = String(t.id || o.id || o.displayid || "").trim().toLowerCase();
          if (!tid || seenIds[tid]) continue;
          seenIds[tid] = true;
          candidates.push({ raw: t, dueYmd: dueYmd, dueState: dueState });
        }

        // Most overdue first, then ascending task number
        candidates.sort(function (a, b) {
          if (a.dueYmd !== b.dueYmd) return a.dueYmd < b.dueYmd ? -1 : 1;
          var oa = (a.raw && a.raw.obj) ? a.raw.obj : (a.raw || {});
          var ob = (b.raw && b.raw.obj) ? b.raw.obj : (b.raw || {});
          var na = Number(oa.displayid || (oa.gridproperties && oa.gridproperties.displayidnumber) || 0) || 0;
          var nb = Number(ob.displayid || (ob.gridproperties && ob.gridproperties.displayidnumber) || 0) || 0;
          return na - nb;
        });

        var peopleMap = candidates.length ? EfpTaskHelpers.getPeopleNameMap() : {};
        var rows = candidates.map(function (c) {
          return mapPastDueItem(c.raw, c.dueYmd, c.dueState, peopleMap);
        });

        var writeRes = SheetStore.replaceTableRowsIfChanged(
          V3Config.SHEETS.pastDue,
          HEADERS,
          rows,
          "V3_LAST_PAST_DUE_HASH",
          rows
        );
        try { V3Config.setProp("V3_LAST_PAST_DUE_SYNC_MS", String(Date.now())); } catch (_) {}
        result = {
          ok: true,
          httpStatus: res.httpStatus,
          recordCount: rows.length,
          todayYmd: todayYmd,
          tomorrowYmd: tomorrowYmd,
          skippedSheetWrite: Boolean(writeRes && writeRes.skippedSheetWrite)
        };
      }
    } catch (err) {
      result = {
        ok: false,
        httpStatus: (err && err.httpStatus) || 0,
        authError: Boolean(err && err.authError),
        error: String(err && err.message ? err.message : err)
      };
    }

    try { SyncHealth.recordModuleHealth(MODULE_NAME, result); } catch (_) {}
    return result;
  }

  return { HEADERS: HEADERS, syncPastDue: syncPastDue };
})();

/* ============================================================================
 * 7c. MetricsSync (Plant 200 hourly/daily reactive created vs completed -> metricsDaily_v3)
 *    - Reactive Created: Non-PM Plant 200 tasks (excludes ACI/PdM/MHM), bucketed by createddt (CT)
 *    - Completed: All Plant 200 tasks (PMs & PdMs included) with status completed/closed/reviewed,
 *      bucketed by completeddt/modifieddt (CT)
 * ============================================================================ */
var MetricsSync = (function () {
  var MODULE_NAME = "metrics";
  var COMPLETED_STATUSES = {
    "complete": true,
    "completed": true,
    "closed": true,
    "reviewed": true
  };

  function makeEmptyDayBucket() {
    return {
      reactiveCreated: 0,
      completed: 0,
      createdHourly: new Array(24).fill(0),
      completedHourly: new Array(24).fill(0)
    };
  }

  function addDaysYmd(ymd, deltaDays) {
    var parts = String(ymd || "").split("-");
    var utcNoon = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
    return Utilities.formatDate(new Date(utcNoon + deltaDays * 86400000), "UTC", "yyyy-MM-dd");
  }

  function enumerateDates(startYmd, endYmd) {
    var list = [];
    var cur = startYmd;
    var guard = 0;
    while (cur <= endYmd && guard < 400) {
      list.push(cur);
      cur = addDaysYmd(cur, 1);
      guard++;
    }
    return list;
  }

  function getChicagoDayBounds(startYmd, endYmd) {
    // Convert YYYY-MM-DD 00:00 CT cleanly using noon anchor offset check
    function dayStartMs(ymd) {
      var p = ymd.split("-");
      var noonUtc = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 18, 0, 0));
      var offset = Utilities.formatDate(noonUtc, "America/Chicago", "XXX");
      return Date.parse(ymd + "T00:00:00" + offset) || 0;
    }
    var startMs = dayStartMs(startYmd);
    var nextDayYmd = addDaysYmd(endYmd, 1);
    var endMs = dayStartMs(nextDayYmd);
    return {
      startMs: startMs,
      endMs: endMs,
      startIso: new Date(startMs).toISOString().replace(/\.\d{3}Z$/, "Z"),
      endIso: new Date(endMs).toISOString().replace(/\.\d{3}Z$/, "Z")
    };
  }

  function toChicagoBucketKey(tsMs) {
    var formatted = Utilities.formatDate(new Date(tsMs), "America/Chicago", "yyyy-MM-dd HH");
    var spaceIdx = formatted.indexOf(" ");
    return {
      ymd: formatted.slice(0, spaceIdx),
      hour: Math.min(23, Math.max(0, parseInt(formatted.slice(spaceIdx + 1), 10) || 0))
    };
  }

  function isMetricsCompletedTask(raw) {
    if (raw && raw.meta && raw.meta.isDeleted) return false;
    var o = (raw && raw.obj) ? raw.obj : (raw || {});
    var st = String(o.status || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!COMPLETED_STATUSES[st]) return false;
    var gp = o.gridproperties || {};
    var ae = gp.assignedentity || {};
    return EfpTaskHelpers.matchesSublocation200(o, ae);
  }

  function resolveCompletedTs(o) {
    var modTs = Date.parse(o.modifieddt || "") || 0;
    var compRaw = String(o.completeddt || "").trim();
    var compTs = Date.parse(compRaw) || 0;
    var compHasTime = /T\d{2}:\d{2}/.test(compRaw);
    return (compHasTime ? compTs : 0) || modTs || compTs || Date.parse(o.createddt || "") || 0;
  }

  function fetchAllWindowTasks(siteFilter, dateFilter, fallbackExtra) {
    var res = HttpClient.fetchODataTasks({
      maxPages: 15,
      top: 100,
      siteFilter: siteFilter,
      extraFilter: fallbackExtra ? ("(" + dateFilter + ") and (" + fallbackExtra + ")") : dateFilter,
      orderBy: "obj/gridproperties/displayidnumber desc"
    });
    if (!res.ok && !res.authError && res.httpStatus === 400 && fallbackExtra) {
      res = HttpClient.fetchODataTasks({
        maxPages: 15,
        top: 100,
        siteFilter: siteFilter,
        extraFilter: dateFilter,
        orderBy: "obj/gridproperties/displayidnumber desc"
      });
    }
    return res;
  }

  function syncMetricsWindow(startYmd, endYmd, opts) {
    var o = opts || {};
    var recordHealth = o.recordHealth !== false;
    var result;
    try {
      var siteId = V3Config.getSiteId();
      var bounds = getChicagoDayBounds(startYmd, endYmd);
      var todayYmd = Utilities.formatDate(new Date(), "America/Chicago", "yyyy-MM-dd");
      var capEndYmd = (endYmd > todayYmd) ? todayYmd : endYmd;

      var createdRes = fetchAllWindowTasks(
        "obj/siteid eq '" + siteId + "'",
        "(obj/createddt ge " + bounds.startIso + ") and (obj/createddt lt " + bounds.endIso + ")",
        "obj/type ne 'pm'"
      );
      if (!createdRes.ok) {
        result = createdRes;
      } else {
        var completedFilter = "(obj/siteid eq '" + siteId + "') and ((obj/status eq 'completed') or (obj/status eq 'closed') or (obj/status eq 'reviewed'))";
        var completedRes = fetchAllWindowTasks(
          completedFilter,
          "(obj/modifieddt ge " + bounds.startIso + ") and (obj/modifieddt lt " + bounds.endIso + ")",
          ""
        );
        if (!completedRes.ok) {
          result = completedRes;
        } else {
          var bucketMap = {};
          enumerateDates(startYmd, capEndYmd).forEach(function (ymd) {
            bucketMap[ymd] = makeEmptyDayBucket();
          });

          var seenCreated = {};
          var createdRows = Array.isArray(createdRes.rows) ? createdRes.rows : [];
          for (var i = 0; i < createdRows.length; i++) {
            var cr = createdRows[i] || {};
            if (!EfpTaskHelpers.isReactive200AreaCandidate(cr)) continue;
            var co = (cr.obj && typeof cr.obj === "object") ? cr.obj : cr;
            var cid = String(cr.id || co.id || co.displayid || "").trim().toLowerCase();
            if (!cid || seenCreated[cid]) continue;
            seenCreated[cid] = true;

            var cwo = (co.gridproperties && co.gridproperties.workorder) || {};
            var cTs = Date.parse(co.createddt || cwo.createddt || "") || 0;
            if (!cTs || cTs < bounds.startMs || cTs >= bounds.endMs) continue;
            var ck = toChicagoBucketKey(cTs);
            if (!bucketMap[ck.ymd]) continue;
            bucketMap[ck.ymd].reactiveCreated += 1;
            bucketMap[ck.ymd].createdHourly[ck.hour] += 1;
          }

          var seenCompleted = {};
          var completedRows = Array.isArray(completedRes.rows) ? completedRes.rows : [];
          for (var j = 0; j < completedRows.length; j++) {
            var dr = completedRows[j] || {};
            if (!isMetricsCompletedTask(dr)) continue;
            var doObj = (dr.obj && typeof dr.obj === "object") ? dr.obj : dr;
            var did = String(dr.id || doObj.id || doObj.displayid || "").trim().toLowerCase();
            if (!did || seenCompleted[did]) continue;
            seenCompleted[did] = true;

            var dTs = resolveCompletedTs(doObj);
            if (!dTs || dTs < bounds.startMs || dTs >= bounds.endMs) continue;
            var dk = toChicagoBucketKey(dTs);
            if (!bucketMap[dk.ymd]) continue;
            bucketMap[dk.ymd].completed += 1;
            bucketMap[dk.ymd].completedHourly[dk.hour] += 1;
          }

          var writeRes = SheetStore.upsertMetricsDailyRows(bucketMap, new Date().toISOString());
          var totalCreated = 0;
          var totalCompleted = 0;
          Object.keys(bucketMap).forEach(function (ymd) {
            totalCreated += bucketMap[ymd].reactiveCreated;
            totalCompleted += bucketMap[ymd].completed;
          });

          result = {
            ok: true,
            httpStatus: 200,
            startYmd: startYmd,
            endYmd: capEndYmd,
            updatedDays: writeRes.updatedDays,
            recordCount: writeRes.totalDays,
            windowCreated: totalCreated,
            windowCompleted: totalCompleted
          };
        }
      }
    } catch (err) {
      result = {
        ok: false,
        httpStatus: (err && err.httpStatus) || 0,
        authError: Boolean(err && err.authError),
        error: String(err && err.message ? err.message : err)
      };
    }

    if (recordHealth) {
      try { SyncHealth.recordModuleHealth(MODULE_NAME, result); } catch (_) {}
    }
    return result;
  }

  function getMonthRangeYmd(ym) {
    var m = String(ym || "").trim().match(/^(\d{4})-(\d{2})$/);
    if (!m) return null;
    var yr = parseInt(m[1], 10);
    var mo = parseInt(m[2], 10);
    if (mo < 1 || mo > 12) return null;
    var lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return {
      startYmd: yr + "-" + pad(mo) + "-01",
      endYmd: yr + "-" + pad(mo) + "-" + pad(lastDay)
    };
  }

  function syncRecentMetrics() {
    var todayYmd = Utilities.formatDate(new Date(), "America/Chicago", "yyyy-MM-dd");
    var startYmd = addDaysYmd(todayYmd, -6);
    var res = syncMetricsWindow(startYmd, todayYmd, { recordHealth: true });
    if (res && res.ok) {
      try { V3Config.setProp("V3_LAST_METRICS_SYNC_MS", String(Date.now())); } catch (_) {}
    }
    return res;
  }

  function syncMetricsByOptions(opts) {
    var o = opts || {};
    var todayYmd = Utilities.formatDate(new Date(), "America/Chicago", "yyyy-MM-dd");
    if (o.month) {
      var mr = getMonthRangeYmd(o.month);
      if (!mr) return { ok: false, error: "Invalid month format (expected YYYY-MM)." };
      if (mr.startYmd > todayYmd) return { ok: true, skippedFuture: true, startYmd: mr.startYmd, endYmd: mr.endYmd };
      var endCapped = (mr.endYmd > todayYmd) ? todayYmd : mr.endYmd;
      return syncMetricsWindow(mr.startYmd, endCapped, { recordHealth: true });
    }
    if (o.startDate && o.endDate) {
      return syncMetricsWindow(String(o.startDate).slice(0, 10), String(o.endDate).slice(0, 10), { recordHealth: true });
    }
    return syncRecentMetrics();
  }

  return {
    syncRecentMetrics: syncRecentMetrics,
    syncMetricsWindow: syncMetricsWindow,
    syncMetricsByOptions: syncMetricsByOptions
  };
})();

/* ============================================================================
 * 8. Router & Scheduled Trigger Entrypoints
 * ============================================================================ */
function jsonOut(obj, callbackName) {
  var json = JSON.stringify(obj);
  if (callbackName && /^[A-Za-z0-9_.$]+$/.test(callbackName)) {
    return ContentService
      .createTextOutput(callbackName + "(" + json + ");")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

function xmlEscape(s) {
  return String(s === null || s === undefined ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function rssOut(xmlStr) {
  return ContentService
    .createTextOutput(String(xmlStr || ""))
    .setMimeType(ContentService.MimeType.RSS);
}

var Tier1Feed = (function () {
  var LTI_DEFAULT_BASE_YMD = "2025-08-27"; // 481 days as of 2026-12-21

  function todayYmdChicago() {
    return Utilities.formatDate(new Date(), "America/Chicago", "yyyy-MM-dd");
  }

  function daysSinceYmd(baseYmd, todayYmd) {
    var m1 = String(baseYmd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    var m2 = String(todayYmd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m1 || !m2) return 0;
    var t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]), 12, 0, 0);
    var t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]), 12, 0, 0);
    return Math.max(0, Math.floor((t2 - t1) / 86400000));
  }

  function normalizeBacklogStatus(raw) {
    var s = String(raw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!s) return "";
    if (s === "attention_required" || s === "attention_needed" || s === "awaiting_parts" || s === "awaiting") return "awaiting_parts";
    if (s === "scheduled") return "scheduled";
    return s;
  }

  function shortHash(obj) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(obj || {}));
    return Utilities.base64EncodeWebSafe(bytes).replace(/[^a-zA-Z0-9]/g, "").slice(0, 12);
  }

  function buildSnapshot(dashboardId) {
    var dash = String(dashboardId || "ats-portal-v3").trim();
    var now = new Date();
    var todayYmd = todayYmdChicago();
    var pubDateRfc = now.toUTCString();

    var ltiKv = SheetStore.readKvKey(dash, "portal_lti_base_ymd_v1");
    var baseYmd = (ltiKv && ltiKv.value && /^\d{4}-\d{2}-\d{2}$/.test(String(ltiKv.value.baseYmd || "").trim()))
      ? String(ltiKv.value.baseYmd).trim()
      : LTI_DEFAULT_BASE_YMD;
    var ltiDays = daysSinceYmd(baseYmd, todayYmd);

    var briefingKv = SheetStore.readKvKey(dash, "portal_tier1_briefing_v1");
    var commRaw = (briefingKv && briefingKv.value && Array.isArray(briefingKv.value.items)) ? briefingKv.value.items : [];
    var communication = commRaw.map(function (it) {
      return {
        id: String((it && it.id) || "").trim(),
        text: String((it && it.text) || "").trim(),
        completed: Boolean(it && it.completed)
      };
    }).filter(function (it) { return it.text !== ""; });

    var statusMapKv = SheetStore.readKvKey(dash, "backlog_status_map_v1");
    var statusMap = (statusMapKv && statusMapKv.value && typeof statusMapKv.value === "object") ? statusMapKv.value : {};

    var smRes = SheetStore.readStatusMonitor();
    var statusMonitor200 = (smRes && Array.isArray(smRes.items) ? smRes.items : []).filter(function (it) {
      var subloc = String(it.subLocation || "").trim();
      var opLow = String(it.operationalStatus || "").trim().toLowerCase();
      return subloc.indexOf("200") !== -1 && (opLow === "down" || opLow === "reduced");
    }).map(function (it) {
      return {
        assetId: String(it.assetId || "").trim(),
        asset: String(it.assetDescription || it.assetId || "Asset").trim(),
        status: String(it.operationalStatus || "").trim().toUpperCase(),
        issue: String(it.workOrderDescription || "").trim(),
        subLocation: String(it.subLocation || "").trim(),
        wo: String(it.workOrderNumber || "").trim()
      };
    });

    var pdRes = SheetStore.readPastDue(200);
    var pmsDue = (pdRes && Array.isArray(pdRes.items) ? pdRes.items : []).filter(function (it) {
      var subloc = String(it.Sublocation || "").trim();
      if (subloc && subloc.indexOf("200") === -1) return false;
      var due = String(it["Compliance Finish"] || "").trim().slice(0, 10);
      var state = String(it["Due State"] || "").trim().toLowerCase();
      if (/^\d{4}-\d{2}-\d{2}$/.test(due)) return due <= todayYmd;
      return state === "past_due" || state === "due_today";
    }).map(function (it) {
      var due = String(it["Compliance Finish"] || "").trim().slice(0, 10);
      var isOverdue = /^\d{4}-\d{2}-\d{2}$/.test(due)
        ? (due < todayYmd)
        : (String(it["Due State"] || "").trim().toLowerCase() === "past_due");
      return {
        taskNumber: String(it["Task Number"] || "").trim(),
        asset: String(it["Asset Description"] || it.Sublocation || "Asset").trim(),
        tech: String(it["Assigned Tech"] || "Unassigned").trim(),
        dueDate: due,
        dueState: isOverdue ? "PAST DUE" : "DUE TODAY",
        taskType: String(it["Task Type"] || "PM").trim().toUpperCase()
      };
    });

    var ctRes = SheetStore.readCurrentTasks(200);
    var newTasks = (ctRes && Array.isArray(ctRes.items) ? ctRes.items : []).map(function (it) {
      return {
        taskNumber: String(it["Task Number"] || "").trim(),
        asset: String(it["Asset Description"] || it.Sublocation || "Asset").trim(),
        description: String(it.Description || "").trim(),
        operatingStatus: String(it["Operating Status"] || "").trim(),
        status: String(it["Auto Status"] || "").trim()
      };
    });

    var blRes = SheetStore.readBacklog(200);
    var backlog = (blRes && Array.isArray(blRes.items) ? blRes.items : []).map(function (it) {
      var taskNum = String(it["Task Number"] || "").trim();
      var manual = taskNum ? String(statusMap[taskNum] || "").trim() : "";
      var eff = normalizeBacklogStatus(manual || it["Auto Status"] || "");
      return {
        taskNumber: taskNum,
        description: String(it.Description || "").trim(),
        asset: String(it["Asset Description"] || "").trim(),
        statusKey: eff,
        statusLabel: eff === "awaiting_parts" ? "Attention Required" : (eff === "scheduled" ? "Kitted" : "")
      };
    }).filter(function (it) {
      return it.statusKey === "awaiting_parts" || it.statusKey === "scheduled";
    });

    return {
      ok: true,
      generatedAtIso: now.toISOString(),
      pubDateRfc: pubDateRfc,
      todayYmd: todayYmd,
      lti: { days: ltiDays, sinceYmd: baseYmd },
      communication: communication,
      statusMonitor200: statusMonitor200,
      pmsDue: pmsDue,
      newTasks: newTasks,
      backlog: backlog,
      counts: {
        communication: communication.length,
        statusMonitor200: statusMonitor200.length,
        pmsDue: pmsDue.length,
        pastDueOnly: pmsDue.filter(function (p) { return p.dueState === "PAST DUE"; }).length,
        newTasks: newTasks.length,
        backlog: backlog.length
      }
    };
  }

  function buildRssXml(dashboardId) {
    var snap = buildSnapshot(dashboardId);
    var pub = xmlEscape(snap.pubDateRfc);
    var lines = [];

    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push('<rss version="2.0">');
    lines.push('<channel>');
    lines.push('  <title>Tier 1 Dashboard — Plant 200</title>');
    lines.push('  <link>https://numericdreamz.github.io/WEBZv3/tier1-tv.html</link>');
    lines.push('  <description>Live Plant 200 Tier 1 shift snapshot for Gemini Spark alerts.</description>');
    lines.push('  <lastBuildDate>' + pub + '</lastBuildDate>');
    lines.push('  <ttl>5</ttl>');

    // 1. Pinned SMS-friendly Summary Snapshot item (GUID changes when any data changes)
    var digestSig = shortHash({
      today: snap.todayYmd,
      lti: snap.lti.days,
      comm: snap.communication,
      sm: snap.statusMonitor200,
      pm: snap.pmsDue,
      nt: snap.newTasks,
      bl: snap.backlog
    });
    var summaryParts = [];
    summaryParts.push("Safety: " + snap.lti.days + " days without a lost time incident (since " + snap.lti.sinceYmd + ").");
    summaryParts.push("Status Monitor (200): " + snap.counts.statusMonitor200 + " Down/Reduced" + (
      snap.statusMonitor200.length
        ? " — " + snap.statusMonitor200.map(function (s) { return s.asset + " (" + s.status + (s.issue ? ": " + s.issue : "") + ")"; }).join("; ")
        : ""
    ) + ".");
    summaryParts.push("PMs/PdMs Due: " + snap.counts.pmsDue + " total (" + snap.counts.pastDueOnly + " past due)" + (
      snap.pmsDue.length
        ? " — " + snap.pmsDue.map(function (p) { return "#" + p.taskNumber + " " + p.asset + " [" + p.dueState + ", " + p.tech + "]"; }).join("; ")
        : ""
    ) + ".");
    summaryParts.push("New Tasks: " + snap.counts.newTasks + (
      snap.newTasks.length
        ? " — " + snap.newTasks.map(function (t) { return "#" + t.taskNumber + " " + t.asset; }).join("; ")
        : ""
    ) + ".");
    summaryParts.push("Backlog (Attn/Sched): " + snap.counts.backlog + (
      snap.backlog.length
        ? " — " + snap.backlog.map(function (b) { return "#" + b.taskNumber + " " + b.description + " [" + b.statusLabel + "]"; }).join("; ")
        : ""
    ) + ".");
    if (snap.communication.length) {
      summaryParts.push("Communication: " + snap.communication.map(function (c) { return c.text + (c.completed ? " (Done)" : ""); }).join("; ") + ".");
    }

    lines.push('  <item>');
    lines.push('    <title>' + xmlEscape("Tier 1 Snapshot — " + snap.lti.days + "d LTI | " + snap.counts.statusMonitor200 + " Down/Red | " + snap.counts.pmsDue + " PMs | " + snap.counts.newTasks + " New | " + snap.counts.backlog + " Backlog") + '</title>');
    lines.push('    <description>' + xmlEscape(summaryParts.join(" | ")) + '</description>');
    lines.push('    <category>Summary</category>');
    lines.push('    <guid isPermaLink="false">tier1-summary-' + digestSig + '</guid>');
    lines.push('    <pubDate>' + pub + '</pubDate>');
    lines.push('  </item>');

    // 2. Safety LTI item (1 per day)
    lines.push('  <item>');
    lines.push('    <title>' + xmlEscape("Safety: " + snap.lti.days + " Days Without a Lost Time Incident") + '</title>');
    lines.push('    <description>' + xmlEscape("Since " + snap.lti.sinceYmd) + '</description>');
    lines.push('    <category>Safety</category>');
    lines.push('    <guid isPermaLink="false">lti-' + xmlEscape(snap.todayYmd + "-" + snap.lti.days) + '</guid>');
    lines.push('    <pubDate>' + pub + '</pubDate>');
    lines.push('  </item>');

    // 3. Status Monitor (200 Down/Reduced)
    snap.statusMonitor200.forEach(function (s) {
      var idKey = (s.assetId || s.asset).replace(/[^a-zA-Z0-9_-]/g, "_");
      lines.push('  <item>');
      lines.push('    <title>' + xmlEscape(s.status + ": " + s.asset) + '</title>');
      lines.push('    <description>' + xmlEscape([s.issue, s.subLocation, s.wo ? "WO/Task " + s.wo : ""].filter(Boolean).join(" • ")) + '</description>');
      lines.push('    <category>Status Monitor</category>');
      lines.push('    <guid isPermaLink="false">status-' + xmlEscape(idKey + "-" + s.status + "-" + shortHash(s.issue)) + '</guid>');
      lines.push('    <pubDate>' + pub + '</pubDate>');
      lines.push('  </item>');
    });

    // 4. Past Due & Due Today PMs / PdMs (Plant 200)
    snap.pmsDue.forEach(function (p) {
      lines.push('  <item>');
      lines.push('    <title>' + xmlEscape(p.dueState + " " + p.taskType + " #" + p.taskNumber + ": " + p.asset) + '</title>');
      lines.push('    <description>' + xmlEscape("Assigned Tech: " + p.tech + " • Due: " + p.dueDate) + '</description>');
      lines.push('    <category>' + xmlEscape(p.dueState === "PAST DUE" ? "Past Due PM" : "Due Today PM") + '</category>');
      lines.push('    <guid isPermaLink="false">pm-' + xmlEscape(p.taskNumber + "-" + p.dueState.replace(/\s+/g, "_") + "-" + p.dueDate) + '</guid>');
      lines.push('    <pubDate>' + pub + '</pubDate>');
      lines.push('  </item>');
    });

    // 5. New Tasks
    snap.newTasks.forEach(function (t) {
      lines.push('  <item>');
      lines.push('    <title>' + xmlEscape("New Task #" + t.taskNumber + ": " + t.asset) + '</title>');
      lines.push('    <description>' + xmlEscape([t.description, t.operatingStatus ? "Asset: " + t.operatingStatus : "", t.status ? "Status: " + t.status : ""].filter(Boolean).join(" • ")) + '</description>');
      lines.push('    <category>New Task</category>');
      lines.push('    <guid isPermaLink="false">newtask-' + xmlEscape(t.taskNumber) + '</guid>');
      lines.push('    <pubDate>' + pub + '</pubDate>');
      lines.push('  </item>');
    });

    // 6. Backlog (Attention Required & Scheduled)
    snap.backlog.forEach(function (b) {
      lines.push('  <item>');
      lines.push('    <title>' + xmlEscape("Backlog #" + b.taskNumber + " [" + b.statusLabel + "]: " + b.description) + '</title>');
      lines.push('    <description>' + xmlEscape([b.asset, "Flag: " + b.statusLabel].filter(Boolean).join(" • ")) + '</description>');
      lines.push('    <category>Backlog</category>');
      lines.push('    <guid isPermaLink="false">backlog-' + xmlEscape(b.taskNumber + "-" + b.statusKey) + '</guid>');
      lines.push('    <pubDate>' + pub + '</pubDate>');
      lines.push('  </item>');
    });

    // 7. Communication items
    snap.communication.forEach(function (c) {
      lines.push('  <item>');
      lines.push('    <title>' + xmlEscape("Communication" + (c.completed ? " (Done)" : "") + ": " + c.text) + '</title>');
      lines.push('    <description>' + xmlEscape(c.text) + '</description>');
      lines.push('    <category>Communication</category>');
      lines.push('    <guid isPermaLink="false">comm-' + xmlEscape((c.id || shortHash(c.text)) + (c.completed ? "-done" : "")) + '</guid>');
      lines.push('    <pubDate>' + pub + '</pubDate>');
      lines.push('  </item>');
    });

    lines.push('</channel>');
    lines.push('</rss>');
    return lines.join('\n');
  }

  return { buildSnapshot: buildSnapshot, buildRssXml: buildRssXml };
})();

function textOut(msg) {
  return ContentService
    .createTextOutput(String(msg || ""))
    .setMimeType(ContentService.MimeType.TEXT);
}

function isAuthorized(tokenParam) {
  var expected = V3Config.getProp(V3Config.PROP_KEYS.portalToken, "");
  if (!expected) return false;
  return String(tokenParam || "").trim() === expected;
}

function readCompletedTasks200(limit) {
  var token = TokenService.getBearerToken();
  if (!token) {
    return { ok: false, error: "No WEBZ v3 Bearer token set.", items: [] };
  }
  var siteId = V3Config.DEFAULTS.siteId;
  var top = Math.min(200, Math.max(1, parseInt(limit || 100, 10) || 100));
  var filter = "(obj/siteid eq '" + siteId + "') and ((obj/status eq 'complete') or (obj/status eq 'completed'))";
  var url = "https://api.ats.k8p.efactorypro.com/tasks/odata/tasks" +
    "?$expand=" + encodeURIComponent("obj") +
    "&$filter=" + encodeURIComponent(filter) +
    "&$top=" + top +
    "&$orderby=" + encodeURIComponent("obj/gridproperties/displayidnumber desc") +
    "&$count=true";

  var resp = UrlFetchApp.fetch(url, {
    method: "get",
    muteHttpExceptions: true,
    headers: { "Authorization": "Bearer " + token, "Accept": "application/json" }
  });
  var code = resp.getResponseCode();
  if (code < 200 || code >= 300) {
    return { ok: false, httpStatus: code, authError: (code === 401 || code === 403), error: "EFP HTTP " + code, items: [] };
  }
  var json = null;
  try { json = JSON.parse(resp.getContentText() || "{}"); } catch (_) {}
  var rows = (json && Array.isArray(json.value)) ? json.value : [];

  var items = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i] || {};
    var o = (r.obj && typeof r.obj === "object") ? r.obj : r;
    var gp = o.gridproperties || {};
    var ae = gp.assignedentity || {};
    var wo = gp.workorder || {};

    var subloc = String(ae.sublocationname || "").trim();
    var sublocFallback = (String(o.assignedentitytype || "").toLowerCase() === "sublocation")
      ? String(ae.description || ae.displayid || "").trim()
      : "";
    var assetId = String(ae.secondaryid || ae.displayid || "").trim();
    var desc = String(o.description || "").trim();
    var assetDesc = String(ae.description || "").trim();

    var hasSubloc200 = (subloc + " " + sublocFallback).indexOf("200") !== -1;
    var hasAsset200 = !subloc && /(?:^|[^0-9])200(?:[^0-9]|$)/.test(assetId + " " + String(ae.displayid || ""));
    var hasDesc200 = !subloc && /(?:^|[^0-9])200(?:[^0-9]|$)/.test(desc + " " + assetDesc);

    if (subloc) {
      if (subloc.indexOf("200") === -1) continue;
    } else if (!hasSubloc200 && !hasAsset200 && !hasDesc200) {
      continue;
    }

    var completedAt = "";
    if (Array.isArray(o.statushistory)) {
      for (var h = o.statushistory.length - 1; h >= 0; h--) {
        var hist = o.statushistory[h] || {};
        var st = String(hist.status || "").toLowerCase();
        if ((st === "completed" || st === "complete") && hist.startdt) {
          completedAt = String(hist.startdt);
          break;
        }
      }
    }
    if (!completedAt) completedAt = String(o.completeddt || o.modifieddt || "");

    var matches = [];
    if (hasSubloc200) matches.push("Subloc");
    if (hasAsset200) matches.push("Asset ID");
    if (hasDesc200) matches.push("Desc");

    items.push({
      id: String(r.id || o.id || ""),
      taskNumber: String(o.displayid || gp.displayidnumber || ""),
      woNumber: String(wo.displayidnumber || ""),
      taskType: String(o.type || wo.type || "").toUpperCase(),
      description: desc,
      assetId: assetId,
      assetDescription: assetDesc || subloc,
      sublocation: subloc || sublocFallback,
      completedAt: completedAt,
      matchedBy: matches.join(", ")
    });
  }

  items.sort(function (a, b) {
    return (Date.parse(a.completedAt || "") || 0) - (Date.parse(b.completedAt || "") || 0);
  });

  return { ok: true, count: items.length, items: items };
}

function readUnassigned200(limit) {
  var token = TokenService.getBearerToken();
  if (!token) {
    return { ok: false, error: "No WEBZ v3 Bearer token set.", items: [] };
  }
  var siteId = V3Config.DEFAULTS.siteId;
  var top = Math.min(200, Math.max(1, parseInt(limit || 100, 10) || 100));
  var filter = "(obj/siteid eq '" + siteId + "') and (obj/status eq 'ready for execution')";
  var url = "https://api.ats.k8p.efactorypro.com/tasks/odata/tasks" +
    "?$expand=" + encodeURIComponent("obj") +
    "&$filter=" + encodeURIComponent(filter) +
    "&$top=" + top +
    "&$orderby=" + encodeURIComponent("obj/gridproperties/displayidnumber desc") +
    "&$count=true";

  var resp = UrlFetchApp.fetch(url, {
    method: "get",
    muteHttpExceptions: true,
    headers: { "Authorization": "Bearer " + token, "Accept": "application/json" }
  });
  var code = resp.getResponseCode();
  if (code < 200 || code >= 300) {
    return { ok: false, httpStatus: code, authError: (code === 401 || code === 403), error: "EFP HTTP " + code, items: [] };
  }
  var json = null;
  try { json = JSON.parse(resp.getContentText() || "{}"); } catch (_) {}
  var rows = (json && Array.isArray(json.value)) ? json.value : [];
  var peopleMap = {};
  try { peopleMap = EfpTaskHelpers.getPeopleNameMap(); } catch (_) {}

  var items = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i] || {};
    var o = (r.obj && typeof r.obj === "object") ? r.obj : r;
    var meta = r.meta || {};
    if (meta.isDeleted) continue;

    var st = String(o.status || "").trim().toLowerCase();
    if (st !== "ready for execution") continue;

    var gp = o.gridproperties || {};
    var ae = gp.assignedentity || {};
    var wo = gp.workorder || {};

    // Task Type must be PM / PD / PdM (or description starts with PdM / MHM)
    var oType = String(o.type || "").trim().toLowerCase();
    var woType = String(wo.type || "").trim().toLowerCase();
    var desc = String(o.description || "").trim();
    var descLow = desc.toLowerCase();
    var descNoPrefix = descLow.replace(/^(?:0?564|200)[\s_-]+/, "");
    var isPmFamily = (oType === "pm" || oType === "pd" || oType === "pdm") ||
                     (!oType && (woType === "pm" || woType === "pd" || woType === "pdm")) ||
                     /^(?:pdm|mhm)\b/.test(descLow) || /^(?:pdm|mhm)\b/.test(descNoPrefix);
    if (!isPmFamily) continue;

    // Must meet the 200 criteria (sublocation, asset ID, or description contains "200")
    var subloc = String(ae.sublocationname || "").trim();
    var sublocFallback = (String(o.assignedentitytype || "").toLowerCase() === "sublocation")
      ? String(ae.description || ae.displayid || "").trim()
      : "";
    var assetId = String(ae.secondaryid || ae.displayid || "").trim();
    var assetDesc = String(ae.description || "").trim();

    var hasSubloc200 = (subloc + " " + sublocFallback).indexOf("200") !== -1;
    if (subloc) {
      if (subloc.indexOf("200") === -1) continue;
    } else {
      var has200 = hasSubloc200 ||
                   /(?:^|[^0-9])200(?:[^0-9]|$)/.test(assetId + " " + String(ae.displayid || "")) ||
                   /(?:^|[^0-9])200(?:[^0-9]|$)/.test(desc + " " + assetDesc);
      if (!has200) continue;
    }

    // Must be UNASSIGNED (no technician name in skillsets)
    var skillsets = Array.isArray(gp.skillsets) ? gp.skillsets : [];
    var hasTech = false;
    for (var s = 0; s < skillsets.length; s++) {
      var sk = skillsets[s] || {};
      var full = [sk.firstname || "", sk.lastname || ""]
        .map(function (p) { return String(p).trim(); })
        .filter(Boolean)
        .join(" ");
      if (!full && sk.technicianid && peopleMap) {
        full = String(peopleMap[String(sk.technicianid).trim().toLowerCase()] || "").trim();
      }
      if (full) {
        hasTech = true;
        break;
      }
    }
    if (hasTech) continue;

    var startRaw = String(o.compliancestartdt || "").trim().slice(0, 10);
    var dueRaw = String(o.compliancefinishdt || "").trim().slice(0, 10);
    items.push({
      id: String(r.id || o.id || ""),
      taskNumber: String(o.displayid || gp.displayidnumber || ""),
      woNumber: String(wo.displayidnumber || ""),
      taskType: String(o.type || wo.type || "").toUpperCase(),
      description: desc,
      assetId: assetId,
      assetDescription: assetDesc || subloc,
      sublocation: subloc || sublocFallback,
      complianceStart: startRaw,
      complianceFinish: dueRaw
    });
  }

  items.sort(function (a, b) {
    if (a.complianceFinish && b.complianceFinish && a.complianceFinish !== b.complianceFinish) {
      return a.complianceFinish < b.complianceFinish ? -1 : 1;
    }
    return (Number(a.taskNumber) || 0) - (Number(b.taskNumber) || 0);
  });

  return { ok: true, count: items.length, items: items };
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (String(p.page || "").trim().toLowerCase() === "super") {
    return superRenderApp();
  }
  var cb = p.callback ? String(p.callback).trim() : "";

  if (!isAuthorized(p.token)) {
    return cb ? jsonOut({ ok: false, error: "Unauthorized" }, cb) : textOut("Unauthorized");
  }

  var action = String(p.action || "get").trim().toLowerCase();
  var dashboardId = String(p.dashboardId || "ats-portal-v3").trim();

  try {
    if (action === "get") {
      return jsonOut({ ok: true, state: SheetStore.readKvState(dashboardId) }, cb);
    }
    if (action === "getkey") {
      var key = String(p.key || "").trim();
      if (!key) return jsonOut({ ok: false, error: "Missing key" }, cb);
      return jsonOut(SheetStore.readKvKey(dashboardId, key), cb);
    }
    if (action === "backlog") {
      var limit = parseInt(String(p.limit || "200"), 10);
      if (isNaN(limit) || limit < 1) limit = 200;
      return jsonOut(SheetStore.readBacklog(limit), cb);
    }
    if (action === "current_tasks" || action === "currenttasks") {
      var ctLimit = parseInt(String(p.limit || "200"), 10);
      if (isNaN(ctLimit) || ctLimit < 1) ctLimit = 200;
      return jsonOut(SheetStore.readCurrentTasks(ctLimit), cb);
    }
    if (action === "past_due" || action === "pastdue") {
      var pdLimit = parseInt(String(p.limit || "200"), 10);
      if (isNaN(pdLimit) || pdLimit < 1) pdLimit = 200;
      return jsonOut(SheetStore.readPastDue(pdLimit), cb);
    }
    if (action === "completed_200" || action === "completed200") {
      var c2Limit = parseInt(String(p.limit || "100"), 10);
      if (isNaN(c2Limit) || c2Limit < 1) c2Limit = 100;
      return jsonOut(readCompletedTasks200(c2Limit), cb);
    }
    if (action === "unassigned_200" || action === "unassigned200") {
      var u2Limit = parseInt(String(p.limit || "100"), 10);
      if (isNaN(u2Limit) || u2Limit < 1) u2Limit = 100;
      return jsonOut(readUnassigned200(u2Limit), cb);
    }
    if (action === "metrics") {
      return jsonOut(SheetStore.readMetrics(), cb);
    }
    if (action === "status" || action === "status_get") {
      return jsonOut(SheetStore.readStatusMonitor(), cb);
    }
    if (action === "sync_health") {
      return jsonOut({
        ok: true,
        tokenStatus: TokenService.getTokenStatus(),
        odataConfig: V3Config.getODataConfig(),
        modules: SyncHealth.readAllModuleHealth()
      }, cb);
    }
    if (action === "token_status") {
      return jsonOut({ ok: true, tokenStatus: TokenService.getTokenStatus() }, cb);
    }
    if (action === "efp_config_get") {
      return jsonOut({
        ok: true,
        odataConfig: V3Config.getODataConfig(),
        tokenStatus: TokenService.getTokenStatus()
      }, cb);
    }
    if (action === "efp_probe") {
      return jsonOut(HttpClient.probeOData(), cb);
    }
    if (action === "tier1_rss" || action === "tier1_feed") {
      return rssOut(Tier1Feed.buildRssXml(dashboardId));
    }
    if (action === "tier1_json") {
      return jsonOut(Tier1Feed.buildSnapshot(dashboardId), cb);
    }
    return jsonOut({ ok: false, error: "Unknown action: " + action }, cb);
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) }, cb);
  }
}

function doPost(e) {
  var p = (e && e.parameter) || {};
  if (!isAuthorized(p.token)) {
    return textOut("Unauthorized");
  }

  var action = String(p.action || "set").trim().toLowerCase();
  var dashboardId = String(p.dashboardId || "ats-portal-v3").trim();

  try {
    if (action === "set") {
      var stateObj = p.payload ? JSON.parse(p.payload) : {};
      return jsonOut(SheetStore.setKvState(dashboardId, stateObj));
    }
    if (action === "patch") {
      var patchObj = p.payload ? JSON.parse(p.payload) : {};
      return jsonOut(SheetStore.patchKvState(dashboardId, patchObj));
    }
    if (action === "token_set") {
      var tokenBody = p.payload ? JSON.parse(p.payload) : {};
      var status = TokenService.setBearerToken(tokenBody.bearerToken || p.bearerToken || "");
      return jsonOut({ ok: true, tokenStatus: status });
    }
    if (action === "token_clear") {
      return jsonOut({ ok: true, tokenStatus: TokenService.clearBearerToken() });
    }
    if (action === "efp_config_set") {
      var cfgBody = p.payload ? JSON.parse(p.payload) : {};
      var savedCfg = V3Config.setODataConfig(cfgBody);
      var tokenStatus = TokenService.getTokenStatus();
      if (cfgBody.bearerToken && String(cfgBody.bearerToken).trim()) {
        tokenStatus = TokenService.setBearerToken(cfgBody.bearerToken);
      }
      return jsonOut({ ok: true, odataConfig: savedCfg, tokenStatus: tokenStatus });
    }
    if (action === "sync_now") {
      var payloadBody = p.payload ? JSON.parse(p.payload) : {};
      var target = String(payloadBody.module || p.module || "all").trim().toLowerCase();
      var forceSync = Boolean(payloadBody.force);
      var results = {};
      if (target === "all" || target === "backlog") {
        results.backlog = BacklogSync.syncBacklog();
      }
      if (target === "all" || target === "currenttasks" || target === "current_tasks") {
        results.currentTasks = CurrentTasksSync.syncCurrentTasks();
      }
      if (target === "all" || target === "pastdue" || target === "past_due") {
        results.pastDue = PastDueSync.syncPastDue();
      }
      if (target === "all" || target === "metrics") {
        results.metrics = MetricsSync.syncMetricsByOptions(payloadBody);
      }
      if (target === "all" || target === "status" || target === "statusmonitor") {
        var lastStatusMs = Number(V3Config.getProp("V3_LAST_STATUS_SYNC_MS", "0")) || 0;
        if (!forceSync && lastStatusMs > 0 && (Date.now() - lastStatusMs) < 45000) {
          results.statusMonitor = { ok: true, throttled: true, message: "Using recent sync (<45s ago)." };
        } else {
          results.statusMonitor = StatusSync.syncStatusMonitor();
        }
      }
      return jsonOut({
        ok: true,
        tokenStatus: TokenService.getTokenStatus(),
        modules: SyncHealth.readAllModuleHealth(),
        results: results
      });
    }
    return jsonOut({ ok: false, error: "Unknown action: " + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function isShopActiveWindow() {
  var now = new Date();
  // Format "u" returns ISO weekday 1 (Mon) .. 7 (Sun); "HH" returns 00..23 in America/Chicago
  var dow = parseInt(Utilities.formatDate(now, "America/Chicago", "u"), 10);
  var hour = parseInt(Utilities.formatDate(now, "America/Chicago", "HH"), 10);
  return dow >= 1 && dow <= 5 && hour >= 6 && hour < 15;
}

function shouldRunScheduledModule(e, lastSyncPropKey, offShiftMs) {
  // Manual runs from the editor (no triggerUid) or Sync All always run immediately
  if (!e || !e.triggerUid) return true;

  var tokenStatus = TokenService.getTokenStatus();
  var inActiveShift = isShopActiveWindow();
  if (inActiveShift && !tokenStatus.isExpired) {
    return true;
  }

  var lastMs = Number(V3Config.getProp(lastSyncPropKey, "0")) || 0;
  return !lastMs || (Date.now() - lastMs) >= offShiftMs;
}

function scheduledBacklogSync(e) {
  // On-shift (Mon-Fri 06:00-15:00 CT): runs every trigger tick (5-10 min); off-shift or expired token: relaxes to 30 min
  if (!shouldRunScheduledModule(e, "V3_LAST_BACKLOG_SYNC_MS", 30 * 60 * 1000)) {
    return { ok: true, skippedOffShift: true };
  }
  var blRes = BacklogSync.syncBacklog();
  try {
    PastDueSync.syncPastDue();
  } catch (_) {}
  try {
    MetricsSync.syncRecentMetrics();
  } catch (_) {}
  return blRes;
}

function scheduledStatusSync(e) {
  // On-shift (Mon-Fri 06:00-15:00 CT): runs every trigger tick (1 min); off-shift or expired token: relaxes to 15 min
  if (!shouldRunScheduledModule(e, "V3_LAST_STATUS_SYNC_MS", 15 * 60 * 1000)) {
    return { ok: true, skippedOffShift: true };
  }
  var statusRes = StatusSync.syncStatusMonitor();
  // Keep Current Tasks fresh (~2 min on-shift, ~15 min off-shift) inside an isolated try/catch
  try {
    var ctMinGap = (isShopActiveWindow() && !TokenService.getTokenStatus().isExpired) ? (2 * 60 * 1000) : (15 * 60 * 1000);
    var lastCtMs = Number(V3Config.getProp("V3_LAST_CURRENT_TASKS_SYNC_MS", "0")) || 0;
    if (!e || !e.triggerUid || !lastCtMs || (Date.now() - lastCtMs) >= ctMinGap) {
      CurrentTasksSync.syncCurrentTasks();
    }
  } catch (_) {}
  return statusRes;
}

function scheduledCurrentTasksSync(e) {
  if (!shouldRunScheduledModule(e, "V3_LAST_CURRENT_TASKS_SYNC_MS", 15 * 60 * 1000)) {
    return { ok: true, skippedOffShift: true };
  }
  return CurrentTasksSync.syncCurrentTasks();
}

function scheduledPastDueSync(e) {
  if (!shouldRunScheduledModule(e, "V3_LAST_PAST_DUE_SYNC_MS", 30 * 60 * 1000)) {
    return { ok: true, skippedOffShift: true };
  }
  return PastDueSync.syncPastDue();
}

function scheduledMetricsSync(e) {
  if (!shouldRunScheduledModule(e, "V3_LAST_METRICS_SYNC_MS", 30 * 60 * 1000)) {
    return { ok: true, skippedOffShift: true };
  }
  return MetricsSync.syncRecentMetrics();
}

function backfillMetrics2026() {
  var out = [];
  for (var m = 1; m <= 12; m++) {
    var ym = "2026-" + (m < 10 ? "0" : "") + m;
    out.push(MetricsSync.syncMetricsByOptions({ month: ym }));
  }
  return out;
}

function scheduledSyncAll() {
  return {
    backlog: BacklogSync.syncBacklog(),
    currentTasks: CurrentTasksSync.syncCurrentTasks(),
    pastDue: PastDueSync.syncPastDue(),
    metrics: MetricsSync.syncRecentMetrics(),
    statusMonitor: StatusSync.syncStatusMonitor()
  };
}

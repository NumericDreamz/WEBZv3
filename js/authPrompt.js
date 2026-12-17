// js/authPrompt.js
// Automatic eFactoryPro session prompt modal when the 24h Bearer token is missing or expired.
// Provides:
//  1) Auto-detection on page load + on 401/403 sync failures
//  2) 1-click "Open eFactoryPro Sign-In" button
//  3) Draggable 1-click Bookmarklet that extracts the Auth0 token on work.efactorypro.com and POSTs it to WEBZ v3
//  4) Smart paste box (accepts raw JWT or full /oauth/token JSON response)

(function () {
  "use strict";

  console.log("[Portal] authPrompt.js v3 loaded");

  const DISMISS_KEY = "ats_v3_auth_prompt_dismissed_ts";
  const DISMISS_TTL_MS = 15 * 60 * 1000; // Don't nag again for 15 minutes if explicitly dismissed

  let modalEl = null;
  let onTokenSavedCallback = null;

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function getRemoteCfg() {
    try {
      const env = window.PortalApp && window.PortalApp.Env;
      if (env && typeof env.getRemoteConfig === "function") {
        return env.getRemoteConfig();
      }
    } catch (_) {}
    return {
      webAppUrl: String(window.PORTALSTATE_WEBAPP_URL || "").trim(),
      token: String(window.PORTALSTATE_TOKEN || "").trim(),
      dashboardId: String(window.PORTALSTATE_DASHBOARD_ID || "ats-portal-v3").trim()
    };
  }

  function buildBookmarkletHref() {
    const c = getRemoteCfg();
    const endpoint = String(c?.webAppUrl || "").trim();
    const portalTok = String(c?.token || "").trim();
    const dashId = String(c?.dashboardId || "ats-portal-v3").trim();

    // Runs on work.efactorypro.com origin when clicked from bookmarks bar.
    const fn = `(function(){
      function findJwt(obj, depth){
        if(!obj || depth>5) return "";
        if(typeof obj==="string"){
          var s=obj.trim();
          if(s.indexOf("eyJ")===0 && s.split(".").length===3) return s;
          if(s.charAt(0)==="{"){ try{ return findJwt(JSON.parse(s), depth+1); }catch(e){} }
          return "";
        }
        if(typeof obj==="object"){
          if(typeof obj.access_token==="string" && obj.access_token.indexOf("eyJ")===0) return obj.access_token;
          var keys=Object.keys(obj);
          for(var i=0;i<keys.length;i++){
            var v=findJwt(obj[keys[i]], depth+1);
            if(v) return v;
          }
        }
        return "";
      }
      var tok="";
      [localStorage, sessionStorage].forEach(function(st){
        if(tok) return;
        for(var i=0;i<st.length;i++){
          var k=st.key(i)||"";
          var val=st.getItem(k)||"";
          if(k.indexOf("auth0")!==-1 || val.indexOf("access_token")!==-1 || val.indexOf("eyJ")!==-1){
            var found=findJwt(val, 0);
            if(found){ tok=found; break; }
          }
        }
      });
      if(!tok){
        alert("Could not find an Auth0 access_token in storage (eFactoryPro may hold it in memory only). In DevTools -> Network -> filter 'token', copy the JSON response and paste it into WEBZ v3.");
        return;
      }
      var body="action=token_set&dashboardId="+encodeURIComponent(${JSON.stringify(dashId)})+"&token="+encodeURIComponent(${JSON.stringify(portalTok)})+"&payload="+encodeURIComponent(JSON.stringify({bearerToken:tok}));
      fetch(${JSON.stringify(endpoint)}, {method:"POST", headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"}, body:body})
        .then(function(r){ return r.json(); })
        .then(function(d){
          if(d && d.ok){ alert("WEBZ v3 token updated! You can return to WEBZ v3 and refresh."); }
          else { alert("Token send failed: " + JSON.stringify(d)); }
        })
        .catch(function(err){ alert("Network error sending token: " + err); });
    })();`;

    return "javascript:" + encodeURIComponent(fn.replace(/\s+/g, " ").trim());
  }

  function injectStyles() {
    if (document.getElementById("efp-auth-modal-styles")) return;
    const style = document.createElement("style");
    style.id = "efp-auth-modal-styles";
    style.textContent = `
      .efp-auth-backdrop {
        position: fixed;
        inset: 0;
        z-index: 9999;
        background: rgba(0, 0, 0, 0.72);
        backdrop-filter: blur(4px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
        box-sizing: border-box;
      }
      .efp-auth-backdrop.is-open { display: flex; }
      .efp-auth-dialog {
        width: 100%;
        max-width: 520px;
        background: #14161a;
        color: #f3f5f8;
        border: 1px solid rgba(255,255,255,0.16);
        border-radius: 16px;
        padding: 18px;
        box-shadow: 0 18px 50px rgba(0,0,0,0.55);
        box-sizing: border-box;
      }
      .efp-auth-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 10px;
      }
      .efp-auth-title {
        font-size: 14px;
        font-weight: 900;
        letter-spacing: 0.1em;
        text-transform: uppercase;
      }
      .efp-auth-msg {
        font-size: 13px;
        line-height: 1.45;
        opacity: 0.85;
        margin: 0 0 12px 0;
      }
      .efp-auth-step {
        border: 1px solid rgba(255,255,255,0.1);
        background: rgba(255,255,255,0.03);
        border-radius: 12px;
        padding: 12px;
        margin-bottom: 10px;
      }
      .efp-auth-stepTitle {
        font-size: 11px;
        font-weight: 900;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        opacity: 0.8;
        margin-bottom: 8px;
      }
      .efp-auth-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .efp-auth-btn {
        border: 1px solid rgba(255,255,255,0.18);
        background: rgba(255,255,255,0.08);
        color: inherit;
        border-radius: 10px;
        padding: 8px 12px;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        cursor: pointer;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .efp-auth-btn:hover { background: rgba(255,255,255,0.14); }
      .efp-auth-btn.primary {
        background: #2563eb;
        border-color: #3b82f6;
        color: #fff;
      }
      .efp-auth-btn.primary:hover { background: #1d4ed8; }
      .efp-auth-textarea {
        width: 100%;
        min-height: 70px;
        box-sizing: border-box;
        border: 1px solid rgba(255,255,255,0.16);
        background: rgba(0,0,0,0.4);
        color: inherit;
        border-radius: 10px;
        padding: 8px 10px;
        font-size: 12px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        resize: vertical;
      }
      .efp-auth-status {
        font-size: 12px;
        margin-top: 8px;
        min-height: 16px;
        opacity: 0.9;
      }
    `;
    document.head.appendChild(style);
  }

  function ensureModal() {
    if (modalEl) return modalEl;
    injectStyles();

    const wrap = document.createElement("div");
    wrap.id = "efpAuthModal";
    wrap.className = "efp-auth-backdrop";
    wrap.setAttribute("aria-hidden", "true");

    const bmHref = buildBookmarkletHref();

    wrap.innerHTML = `
      <div class="efp-auth-dialog" role="dialog" aria-modal="true" aria-label="eFactoryPro Session Login">
        <div class="efp-auth-head">
          <div class="efp-auth-title">eFactoryPro Session Required</div>
          <button type="button" class="efp-auth-btn" data-efp-action="dismiss">Dismiss</button>
        </div>
        <p class="efp-auth-msg" id="efpAuthReason">
          Your 24-hour eFactoryPro Bearer token is missing or expired. Sign into eFactoryPro via Microsoft SSO to refresh it.
        </p>

        <div class="efp-auth-step">
          <div class="efp-auth-stepTitle">1. Sign in via Microsoft SSO</div>
          <div class="efp-auth-actions">
            <a class="efp-auth-btn primary" href="https://work.efactorypro.com/" target="_blank" rel="noopener noreferrer">Open eFactoryPro Login</a>
            <a class="efp-auth-btn" id="efpBookmarkletLink" href="${esc(bmHref)}" title="Drag this button to your bookmarks bar, then click it while on work.efactorypro.com">★ Send Token Bookmarklet</a>
          </div>
          <div style="font-size:11px; opacity:.65; margin-top:8px;">
            Tip: Drag the bookmarklet to your bookmarks bar once—clicking it while signed into eFactoryPro automatically sends your token to WEBZ v3 (if stored in browser storage).
          </div>
        </div>

        <div class="efp-auth-step">
          <div class="efp-auth-stepTitle">2. Or paste token / /oauth/token JSON</div>
          <textarea id="efpAuthTokenInput" class="efp-auth-textarea" placeholder='Paste raw Bearer token OR the full {"access_token":"..."} JSON response from DevTools…'></textarea>
          <div class="efp-auth-actions" style="margin-top:8px;">
            <button type="button" class="efp-auth-btn primary" data-efp-action="save-sync">Save Token &amp; Sync</button>
            <button type="button" class="efp-auth-btn" data-efp-action="check-again">I Used Bookmarklet — Check Now</button>
          </div>
          <div class="efp-auth-status" id="efpAuthStatus"></div>
        </div>
      </div>
    `;

    document.body.appendChild(wrap);

    wrap.addEventListener("click", async (e) => {
      if (e.target === wrap) {
        dismiss();
        return;
      }
      const btn = e.target.closest("[data-efp-action]");
      if (!btn) return;
      const act = btn.getAttribute("data-efp-action");

      if (act === "dismiss") {
        dismiss();
        return;
      }

      const statusEl = wrap.querySelector("#efpAuthStatus");
      const efp = window.PortalApp && window.PortalApp.EFP;

      if (act === "save-sync") {
        const inputEl = wrap.querySelector("#efpAuthTokenInput");
        const raw = String(inputEl ? inputEl.value : "").trim();
        if (!raw) {
          if (statusEl) statusEl.textContent = "Paste a token or /oauth/token JSON first.";
          return;
        }
        if (!efp || typeof efp.setToken !== "function") {
          if (statusEl) statusEl.textContent = "PortalApp.EFP not ready.";
          return;
        }

        btn.disabled = true;
        if (statusEl) statusEl.textContent = "Saving token and syncing eFactoryPro…";
        try {
          const saveRes = await efp.setToken(raw);
          if (!saveRes || saveRes.ok !== true) {
            throw new Error(saveRes?.error || "Failed to save token");
          }
          if (inputEl) inputEl.value = "";
          if (typeof efp.syncModule === "function") {
            await efp.syncModule("all");
          }
          if (statusEl) statusEl.textContent = "Token saved and synced!";
          try { sessionStorage.removeItem(DISMISS_KEY); } catch (_) {}
          close();
          if (typeof onTokenSavedCallback === "function") {
            onTokenSavedCallback(saveRes);
          } else {
            location.reload();
          }
        } catch (err) {
          if (statusEl) statusEl.textContent = "Error: " + (err?.message || String(err));
        } finally {
          btn.disabled = false;
        }
      }

      if (act === "check-again") {
        if (!efp || typeof efp.getTokenStatus !== "function") return;
        btn.disabled = true;
        if (statusEl) statusEl.textContent = "Checking Apps Script token status…";
        try {
          const res = await efp.getTokenStatus();
          if (res?.ok && res?.tokenStatus?.hasToken && !res.tokenStatus.isExpired) {
            if (typeof efp.syncModule === "function") {
              await efp.syncModule("all");
            }
            close();
            if (typeof onTokenSavedCallback === "function") onTokenSavedCallback(res);
            else location.reload();
          } else {
            if (statusEl) statusEl.textContent = "Token is still missing or expired in Apps Script.";
          }
        } catch (err) {
          if (statusEl) statusEl.textContent = "Check failed: " + (err?.message || String(err));
        } finally {
          btn.disabled = false;
        }
      }
    });

    modalEl = wrap;
    return modalEl;
  }

  function open(opts = {}) {
    const m = ensureModal();
    const reasonEl = m.querySelector("#efpAuthReason");
    if (reasonEl && opts.reason) {
      reasonEl.textContent = String(opts.reason);
    }
    if (typeof opts.onSuccess === "function") {
      onTokenSavedCallback = opts.onSuccess;
    }
    const statusEl = m.querySelector("#efpAuthStatus");
    if (statusEl) statusEl.textContent = "";

    m.classList.add("is-open");
    m.setAttribute("aria-hidden", "false");
  }

  function close() {
    if (!modalEl) return;
    modalEl.classList.remove("is-open");
    modalEl.setAttribute("aria-hidden", "true");
  }

  function dismiss() {
    try { sessionStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (_) {}
    close();
  }

  function wasRecentlyDismissed() {
    try {
      const ts = Number(sessionStorage.getItem(DISMISS_KEY) || "0");
      return ts > 0 && (Date.now() - ts) < DISMISS_TTL_MS;
    } catch (_) {
      return false;
    }
  }

  async function checkOnBoot() {
    if (wasRecentlyDismissed()) return;
    const efp = window.PortalApp && window.PortalApp.EFP;
    if (!efp || typeof efp.getTokenStatus !== "function") return;
    try {
      const res = await efp.getTokenStatus();
      if (res?.ok && res?.tokenStatus && (!res.tokenStatus.hasToken || res.tokenStatus.isExpired)) {
        const reason = !res.tokenStatus.hasToken
          ? "No eFactoryPro Bearer token is currently saved. Sign into eFactoryPro to load live data."
          : "Your 24-hour eFactoryPro Bearer token has expired. Sign into eFactoryPro to refresh it.";
        open({ reason });
      }
    } catch (_) {}
  }

  window.PortalApp = window.PortalApp || {};
  window.PortalApp.AuthPrompt = { open, close, checkOnBoot };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", checkOnBoot);
  } else {
    checkOnBoot();
  }
})();

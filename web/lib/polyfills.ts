// Runs in <head> before any app code (plain ES5, no imports), so libraries see these too.
// Fills gaps in older iPhone Safari and shields against injected extension errors (e.g. Brave iOS __firefox__):
// - MediaQueryList.addEventListener("change") (Safari < 14 has only addListener)
// - requestIdleCallback / cancelIdleCallback (not in Safari)
// - crypto.randomUUID (Safari < 15.4, and any non-secure http:// origin)
// - Array.prototype.at / String.prototype.at / Object.hasOwn (Safari < 15.4)
// - EventTarget constructor (Safari < 14)
// - Ignore injected browser extension errors (__firefox__, safari-extension://, etc.)
export const POLYFILL_BOOT = `(function () {
  var M = window.MediaQueryList && MediaQueryList.prototype;
  if (M && !M.addEventListener && M.addListener) {
    M.addEventListener = function (t, f) { if (t === "change") this.addListener(f); };
    M.removeEventListener = function (t, f) { if (t === "change") this.removeListener(f); };
  }
  if (!window.requestIdleCallback) {
    window.requestIdleCallback = function (f) {
      var s = Date.now();
      return setTimeout(function () { f({ didTimeout: false, timeRemaining: function () { return Math.max(0, 50 - (Date.now() - s)); } }); }, 1);
    };
    window.cancelIdleCallback = function (id) { clearTimeout(id); };
  }
  var c = window.crypto;
  if (c && c.getRandomValues && !c.randomUUID) {
    var uuid = function () {
      var b = c.getRandomValues(new Uint8Array(16)), h = [], i;
      b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
      for (i = 0; i < 16; i++) h.push((b[i] + 256).toString(16).slice(1));
      return h.slice(0, 4).join("") + "-" + h.slice(4, 6).join("") + "-" + h.slice(6, 8).join("") + "-" + h.slice(8, 10).join("") + "-" + h.slice(10).join("");
    };
    try { c.randomUUID = uuid; } catch (e) {
      try { Object.defineProperty(c, "randomUUID", { value: uuid, configurable: true }); } catch (e2) {}
    }
  }
  function atFn(n) {
    n = Math.trunc(n) || 0;
    if (n < 0) n += this.length;
    if (n < 0 || n >= this.length) return undefined;
    return this[n];
  }
  if (!Array.prototype.at) {
    try { Object.defineProperty(Array.prototype, "at", { value: atFn, writable: true, configurable: true }); } catch (e) {}
  }
  if (!String.prototype.at) {
    try { Object.defineProperty(String.prototype, "at", { value: atFn, writable: true, configurable: true }); } catch (e) {}
  }
  if (!Object.hasOwn) {
    Object.hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  }
  var needET = typeof EventTarget === "undefined";
  if (!needET) { try { new EventTarget(); } catch (e) { needET = true; } }
  if (needET) {
    window.EventTarget = function () { this._l = {}; };
    window.EventTarget.prototype.addEventListener = function (t, f) {
      if (!f) return;
      (this._l[t] = this._l[t] || []).push(f);
    };
    window.EventTarget.prototype.removeEventListener = function (t, f) {
      var a = this._l[t]; if (!a) return;
      this._l[t] = a.filter(function (x) { return x !== f; });
    };
    window.EventTarget.prototype.dispatchEvent = function (ev) {
      var a = this._l[ev.type] || [], i;
      for (i = 0; i < a.length; i++) try { a[i].call(this, ev); } catch (e) {}
      return true;
    };
  }
  var EXT_RE = /__firefox__|webkit\\.messageHandlers|safari-extension:|safari-web-extension:|chrome-extension:|moz-extension:/i;
  function isExtErr(text, src) {
    return (text && EXT_RE.test(String(text))) || (src && EXT_RE.test(String(src)));
  }
  window.addEventListener("error", function (e) {
    var msg = (e && (e.message || (e.error && (e.error.stack || e.error.message)))) || "";
    var src = (e && e.filename) || "";
    if (isExtErr(msg, src)) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); }
  }, true);
  window.addEventListener("unhandledrejection", function (e) {
    var r = e && e.reason;
    var msg = typeof r === "string" ? r : (r && (r.stack || r.message)) || "";
    if (isExtErr(msg, "")) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); }
  }, true);
})();`;

// Runs in <head> before any app code (plain ES5, no imports), so libraries see these too.
// Fills gaps in older iPhone Safari that otherwise crash the page:
// - MediaQueryList.addEventListener("change") (Safari < 14 has only addListener; framer-motion's
//   useReducedMotion calls addEventListener with no fallback)
// - requestIdleCallback / cancelIdleCallback (not in Safari)
// - crypto.randomUUID (Safari < 15.4, and any non-secure http:// origin)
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
    try {
      c.randomUUID = function () {
        var b = c.getRandomValues(new Uint8Array(16)), h = [], i;
        b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
        for (i = 0; i < 16; i++) h.push((b[i] + 256).toString(16).slice(1));
        return h.slice(0, 4).join("") + "-" + h.slice(4, 6).join("") + "-" + h.slice(6, 8).join("") + "-" + h.slice(8, 10).join("") + "-" + h.slice(10).join("");
      };
    } catch (e) {}
  }
})();`;

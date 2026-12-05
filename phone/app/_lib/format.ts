// Display-time formatting only. Money stays integer cents everywhere else.

export function usd(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return "—";
  const whole = cents % 100 === 0;
  return (cents / 100).toLocaleString("en-US", {
    style: "currency", currency: "USD",
    minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2,
  });
}

// Account / routing-like numbers -> ****last4. Applied to every string the app renders from data.
const ACCOUNT = /\b(?:\d[\d -]{4,}\d)\b/g;
export function maskAccounts(text: string | null | undefined): string {
  if (!text) return "";
  return text.replace(ACCOUNT, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length < 6) return m;                     // short numbers (amounts, years) stay
    if (/^\d{4}-\d{2}-\d{2}$/.test(m)) return m;          // ISO dates stay
    return "****" + digits.slice(-4);
  }).replace(/\b(\d{2,})-(\d{3,})\b/g, (_m, _a, b: string) => "****" + b.slice(-4)); // 99-0412 style
}

export function shortHash(h: string | null | undefined, n = 8): string {
  return h ? `${h.slice(0, n)}…` : "—";
}

export function pct(p: number | null | undefined): string {
  return p === null || p === undefined ? "—" : `${Math.round(p * 100)}%`;
}

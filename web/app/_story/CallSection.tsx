"use client";
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { api, ApiError, apiErrorText, eventsUrl, isOfflineError, MOCK } from "@/lib/api";
import { callMood, flagRows, outcomeRows } from "@/lib/callText";
import { Pill } from "../_components/labels";
import { CallRows, Transcript } from "../call/parts";
import { useDemo } from "./demo";
import { useSay } from "./stage";
import { Section, useNear } from "./ui";

const POLL_MS = 1500;

// 2b · On the call: mirrors the newest call (GET /call/latest, refreshed at once when the ledger's
// event stream shows a call event): the transcript, what doesn't add up, the promise and the hand-offs.
export default function CallSection() {
  const d = useDemo();
  const [ref, near] = useNear<HTMLDivElement>();
  const [s, setS] = useState<any>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const next = await api("/call/latest", { signal });
      setS(next); setOffline(false); setError("");
    } catch (e: any) {
      if (e?.name === "AbortError") return;
      if (e instanceof ApiError && e.status === 404) { setS(null); setOffline(false); setError(""); }
      else if (isOfflineError(e)) { setOffline(true); setError(""); }
      else setError(apiErrorText(e));
    }
  }, []);

  useEffect(() => {
    if (!near || MOCK || d.offline || offline) return;
    const ac = new AbortController();
    load(ac.signal);
    const t = setInterval(() => load(), POLL_MS);
    const url = eventsUrl();
    const es = url ? new EventSource(url) : null;
    if (es) es.onmessage = (m) => { try { if (JSON.parse(m.data)?.payload?.call_id) load(); } catch {} };
    return () => { ac.abort(); clearInterval(t); es?.close(); };
  }, [near, d.offline, offline, load]);

  const isOff = d.offline || offline;
  const say = MOCK ? { mood: "sleepy" as const, line: "The call needs the backend." }
    : isOff ? { mood: "sleepy" as const, line: "Backend offline." }
    : !s ? { mood: "idle" as const, line: "When Acme calls, I pick up." }
    : callMood(s);
  useSay("call", say);

  const rows = [...flagRows(s), ...outcomeRows(s)];
  const lines = (s?.transcript ?? []).map((l: any) => ({ speaker: l.speaker === "caller" ? "caller" : "celia", text: l.text, final: true }));

  return (
    <Section id="call" label="On the call" title="Acme calls in." mark="calls in."
      lede={<>Acme phones about the invoice. Celia checks who is calling, compares what they say with the check they hold up, and writes
        down what they promise. She can&apos;t move money, change bank details or forgive debt. That goes to you.</>}>
      <div ref={ref} className="stack-lg">
        {MOCK ? (
          <p className="muted" style={{ margin: 0 }}>The call needs the backend (NEXT_PUBLIC_MOCK=0).</p>
        ) : isOff && !s ? (
          <p className="muted" style={{ margin: 0 }}>Backend offline. Live calls resume when the API is running.</p>
        ) : !s ? (
          <div className="row" style={{ alignItems: "center", flexWrap: "nowrap" }}>
            <CallQr size={104} />
            <p className="muted" style={{ margin: 0 }}>No call yet. Scan to call as Acme, or open <a href="/call">/call</a>.</p>
          </div>
        ) : (
          <>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <div className="label">{s.ended_at ? "The last call" : "Live from the call"}</div>
              <div className="row" style={{ gap: 6 }}>
                <Pill tone={s.verified ? "green" : undefined}>{s.verified ? "caller verified" : "not verified yet"}</Pill>
                {s.ended_at && <Pill>ended</Pill>}
              </div>
            </div>
            <Transcript lines={lines} empty="Ringing…" />
            {rows.length > 0 && <CallRows rows={rows} />}
          </>
        )}
        {error && <p className="red" style={{ fontSize: 15 }}>{error}</p>}
      </div>
    </Section>
  );
}

/** QR code for <this origin>/call. */
export function CallQr({ size = 104 }: { size?: number }) {
  const [img, setImg] = useState("");
  useEffect(() => { QRCode.toDataURL(`${window.location.origin}/call`, { margin: 1, width: 360 }).then(setImg).catch(() => {}); }, []);
  return img ? <img className="qr" src={img} alt="QR code that opens /call" width={size} height={size} style={{ width: size, height: size }} /> : null;
}

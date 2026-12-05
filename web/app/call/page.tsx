"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, apiErrorText, apiForm, isOfflineError, MOCK } from "@/lib/api";
import { callMood, flagRows, outcomeRows } from "@/lib/callText";
import { startFallback, type FallbackCall } from "@/lib/fallbackVoice";
import { startLive, type LiveCall, type Speaker } from "@/lib/live";
import { useTrustTier } from "@/lib/useTrustTier";
import Celia from "../_components/Celia";
import { Camera, Mic } from "../_components/Icons";
import { Pill } from "../_components/labels";
import { Bracket, Framed } from "../_story/ui";
import { CallRows, Transcript, type Line } from "./parts";

// /call: Acme calls in (invoice INV-4471). The mic button starts Celia on Gemini 4 Live with a token
// from POST /call/start + /call/token; if Live can't connect, the browser's own speech-to-text and
// text-to-speech take over with the same endpoints ("Fallback voice"). ?fallback=1 forces it.
type Status = "idle" | "connecting" | "live" | "ended";

export default function CallPage() {
  const tier = useTrustTier();
  const [status, setStatus] = useState<Status>("idle");
  const [mode, setMode] = useState<"live" | "fallback" | null>(null);
  const [callId, setCallId] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [state, setState] = useState<any>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const [typed, setTyped] = useState("");
  const live = useRef<LiveCall | null>(null);
  const fb = useRef<FallbackCall | null>(null);
  const idRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    if (!idRef.current) return;
    try { setState(await api(`/call/${idRef.current}`)); } catch {}
  }, []);

  const onLine = useCallback((speaker: Speaker, text: string, final: boolean) => {
    setLines((prev) => {
      const k = prev.findIndex((l) => l.speaker === speaker && !l.final);
      const line = { speaker, text, final };
      if (k >= 0) { const next = [...prev]; next[k] = line; return next; }
      return [...prev, line];
    });
    if (!final || !idRef.current) return;
    const id = idRef.current;
    if (speaker === "caller") {
      api("/call/turn", { method: "POST", body: { call_id: id, text } })
        .then((form) => fb.current?.react(text, form))
        .catch((e) => setError(String(e?.message || e)))
        .finally(refresh);
    } else if (live.current) {
      api("/call/turn", { method: "POST", body: { call_id: id, text, speaker: "celia" } }).catch(() => {});
    }
  }, [refresh]);

  const onTool = useCallback((name: string, result?: any) => {
    setRunning(result === undefined ? name : null);
    if (result !== undefined) refresh();
  }, [refresh]);

  const goFallback = useCallback((id: string, why?: string) => {
    live.current = null;
    setMode("fallback");
    if (why) setNote(`Gemini Live unavailable (${why}). Using the browser's voice.`);
    fb.current = startFallback(id, { onLine, onTool });
    setStatus("live");
  }, [onLine, onTool]);

  const start = async () => {
    setError(""); setNote(""); setLines([]); setState(null); setStatus("connecting");
    try {
      const { call_id } = await api("/call/start", { method: "POST", body: {} });
      idRef.current = call_id; setCallId(call_id);
      refresh();
      const forced = new URLSearchParams(window.location.search).get("fallback") === "1";
      if (forced) return goFallback(call_id);
      try {
        live.current = await startLive(call_id, {
          onLine, onTool,
          onClose: (why) => { if (idRef.current === call_id && live.current) goFallback(call_id, why || "disconnected"); },
        });
        setMode("live");
        setStatus("live");
      } catch (e: any) {
        goFallback(call_id, String(e?.message || e).slice(0, 120));
      }
    } catch (e: any) {
      if (isOfflineError(e)) setOffline(true);
      else setError(apiErrorText(e));
      setStatus("idle");
    }
  };

  const end = async () => {
    const l = live.current; live.current = null; l?.stop();
    fb.current?.stop(); fb.current = null;
    setStatus("ended"); setRunning(null);
    if (idRef.current) {
      try { setState(await api("/call/end", { method: "POST", body: { call_id: idRef.current } })); } catch {}
    }
  };

  useEffect(() => () => { live.current?.stop(); fb.current?.stop(); }, []);

  const sendTyped = (e: React.FormEvent) => {
    e.preventDefault();
    const t = typed.trim();
    if (!t) return;
    setTyped("");
    onLine("caller", t, true);
  };

  const onScanned = async (out: any, jpegB64: string) => {
    live.current?.sendFrame(jpegB64);
    await refresh();
    await fb.current?.afterScan(out);
  };

  const say = status === "idle" ? { mood: "sleepy" as const, line: "Tap the mic to take Acme's call." }
    : status === "connecting" ? { mood: "thinking" as const, line: "Connecting…" }
    : callMood(state, running);
  const rows = [...flagRows(state), ...outcomeRows(state)];

  if (MOCK) {
    return (
      <div className="phone" style={{ textAlign: "center", paddingTop: 40 }}>
        <Celia mood="sleepy" tier={tier} size={120} />
        <p className="muted">The call needs the backend (NEXT_PUBLIC_MOCK=0).</p>
      </div>
    );
  }

  return (
    <div className="phone">
      <div className="phone-celia">
        <Celia mood={say.mood} tier={tier} size={120} />
        <div key={say.line} className="bubble">{say.line}{"sub" in say && say.sub && <span className="sub">{say.sub}</span>}</div>
      </div>

      <Bracket>On the call</Bracket>
      <Framed>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="label">Acme Corp · INV-4471</div>
          {mode && <Pill>{mode === "live" ? "Gemini 4 Live" : "Fallback voice"}</Pill>}
        </div>

        <div className="mic-wrap">
          <button className={`mic ${status === "live" ? "on" : ""}`} onClick={status === "live" || status === "connecting" ? end : start}
            disabled={status === "connecting"} aria-label={status === "live" ? "End call" : "Start call"}>
            <Mic size={30} />
          </button>
          <div className="muted" style={{ fontSize: 15 }}>
            {status === "idle" ? "Start call" : status === "connecting" ? "Connecting…" : status === "live" ? "Listening · tap to end" : "Call ended · tap to call again"}
          </div>
        </div>

        <Transcript lines={lines} />

        {status === "live" && callId && <CheckCamera callId={callId} onScanned={onScanned} onError={setError} />}

        {status === "live" && mode === "fallback" && (
          <form onSubmit={sendTyped} className="row" style={{ flexWrap: "nowrap", marginTop: 12 }}>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type what the caller says" aria-label="Caller line" style={{ flex: 1, minWidth: 0 }} />
            <button type="submit" className="secondary">Send</button>
          </form>
        )}

        {rows.length > 0 && <div style={{ marginTop: 20 }}><CallRows rows={rows} /></div>}
        {offline && <p className="muted" style={{ fontSize: 15 }}>Backend offline.</p>}
        {note && <p className="faint" style={{ fontSize: 14 }}>{note}</p>}
        {error && <p className="red" style={{ fontSize: 15 }}>{error}</p>}
      </Framed>
    </div>
  );
}

/** "Show check": one frame from the camera, posted to /call/scan. */
function CheckCamera({ callId, onScanned, onError }: { callId: string; onScanned: (out: any, jpegB64: string) => void; onError: (e: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);

  const close = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setOpen(false); };
  useEffect(() => () => close(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const show = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera unavailable in this browser");
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } });
      setOpen(true);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = stream.current; video.current.play().catch(() => {}); } });
    } catch (e: any) { onError(`Camera: ${e?.message || e}`); }
  };

  const capture = async () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    setBusy(true);
    try {
      const c = document.createElement("canvas");
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext("2d")!.drawImage(v, 0, 0);
      const dataUrl = c.toDataURL("image/jpeg", 0.9);
      const blob = await (await fetch(dataUrl)).blob();
      const form = new FormData();
      form.append("call_id", callId);
      form.append("image", blob, "check.jpg");
      const out = await apiForm("/call/scan", form);
      close();
      await onScanned(out, dataUrl.split(",")[1]);
    } catch (e: any) { onError(String(e?.message || e)); } finally { setBusy(false); }
  };

  if (!open) {
    return <div className="row" style={{ marginTop: 16 }}><button className="secondary" onClick={show} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Camera /> Show check</button></div>;
  }
  return (
    <div className="stack" style={{ marginTop: 16 }}>
      <video ref={video} className="cam" playsInline muted />
      <div className="row">
        <button onClick={capture} disabled={busy}>{busy ? "Reading the check…" : "Capture"}</button>
        <button className="secondary" onClick={close} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}

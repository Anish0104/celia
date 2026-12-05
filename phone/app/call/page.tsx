"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, apiForm, MOCK } from "@/lib/api";
import { callMood, flagRows, outcomeRows } from "@/lib/callText";
import { startFallback, type FallbackCall } from "@/lib/fallbackVoice";
import { startLive, type LiveCall, type Speaker } from "@/lib/live";
import { toDesign } from "@/lib/celia";
import { checkHealth, mockForced, setMock } from "../_lib/client";
import { LinkButton } from "../_ui/Button";
import Button from "../_ui/Button";
import Celia from "../_ui/Celia";
import { Camera, Mic } from "../_ui/Icons";
import Pill from "../_ui/Pill";
import SectionHeader from "../_ui/SectionHeader";
import { CallRows, Transcript, type Line } from "./parts";

// /call: Acme calls in (invoice INV-4471). The mic button starts Celia on Gemini 4 Live with a token
// from POST /call/start + /call/token; if Live can't connect, the browser's own speech-to-text and
// text-to-speech take over with the same endpoints ("Fallback voice"). ?fallback=1 forces it.
type Status = "idle" | "connecting" | "live" | "ended";

export default function CallPage() {
  const [status, setStatus] = useState<Status>("idle");
  const [mode, setMode] = useState<"live" | "fallback" | null>(null);
  const [callId, setCallId] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [state, setState] = useState<any>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [typed, setTyped] = useState("");
  const live = useRef<LiveCall | null>(null);
  const fb = useRef<FallbackCall | null>(null);
  const idRef = useRef<string | null>(null);
  // the call needs the real backend (it holds the Gemini key): find out before offering the mic
  const [avail, setAvail] = useState<"checking" | "ok" | "demo" | "offline">("checking");
  const [backendUp, setBackendUp] = useState(false);
  useEffect(() => {
    checkHealth().then((up) => { setBackendUp(up); setAvail(MOCK || mockForced() ? "demo" : up ? "ok" : "offline"); });
  }, []);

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
      setError(`Couldn't start the call. The backend said: ${String(e?.message || e).slice(0, 160)}`); setStatus("idle");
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

  const say = status === "idle" ? { mood: "sleepy" as const, line: "Tap the mic to take Acme's call.",
      sub: "You play Acme, calling about invoice INV-4471. Talk to Celia like a customer would. She checks what you say, and can read a check you hold up to the camera." }
    : status === "connecting" ? { mood: "thinking" as const, line: "Connecting…" }
    : callMood(state, running);
  const rows = [...flagRows(state), ...outcomeRows(state)];

  if (avail === "checking") {
    return <div className="scr" style={{ textAlign: "center" }}><p className="muted mt32" aria-live="polite">Checking the line…</p></div>;
  }
  if (avail !== "ok") {
    const demo = avail === "demo";
    return (
      <div className="scr" style={{ textAlign: "center" }}>
        <div className="mt32" style={{ display: "flex", justifyContent: "center" }}><Celia mood="sleep" size={88} /></div>
        <h1 className="title mt24">{demo ? "Calls don't run in demo mode" : "Celia can't take calls right now"}</h1>
        <p className="muted mt8">In a call, Celia answers Acme by voice, checks what they say against the records, and can read a check held up to the camera.
          {demo ? " That needs the live backend, so it doesn't run on demo data." : " The backend isn't answering, so there's no line to take the call on."}</p>
        {demo && backendUp && <button type="button" className="btn mt24" onClick={() => { setMock(false); window.location.reload(); }}>Switch to live mode</button>}
        <LinkButton variant={demo && backendUp ? "out" : undefined} className="mt12" href="/">Back to inbox</LinkButton>
        <p className="muted mt24" style={{ textAlign: "left", fontSize: 13 }}>For whoever runs the demo: start the backend from the celia folder with
          <code className="mono" style={{ display: "block", margin: "6px 0", color: "#1D1D1F", userSelect: "all" }}>uvicorn server.main:app --port 8000</code>
          It needs GEMINI_API_KEY in .env.{demo ? " Then switch to live mode here." : " Then reload this page."}</p>
      </div>
    );
  }

  return (
    <div className="scr">
      <div className="hstack" style={{ alignItems: "flex-start" }}>
        <Celia mood={toDesign[say.mood]} size={88} />
        <div className="mt8"><p className="quip" key={say.line} aria-live="polite">{say.line}</p>
          {"sub" in say && say.sub && <p className="muted" style={{ fontSize: 14 }}>{say.sub}</p>}</div>
      </div>

      <section className="mt24">
        <SectionHeader title="On the call" meta={<>ACME CORP · INV-4471</>} />
        {mode && <p className="mt8"><Pill tone={mode === "live" ? "ink" : undefined}>{mode === "live" ? "Gemini 4 Live" : "Fallback voice"}</Pill></p>}

        <div className="mt24" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <button type="button" className={`mic ${status === "live" ? "on" : ""}`} onClick={status === "live" || status === "connecting" ? end : start}
            disabled={status === "connecting"} aria-label={status === "live" ? "End call" : "Start call"}>
            <Mic size={30} />
          </button>
          <div className="muted" style={{ fontSize: 15 }} aria-live="polite">
            {status === "idle" ? "Start call" : status === "connecting" ? "Connecting…" : status === "live" ? "Listening · tap to end" : "Call ended · tap to call again"}
          </div>
        </div>

        <Transcript lines={lines} />

        {status === "live" && callId && <CheckCamera callId={callId} onScanned={onScanned} onError={setError} />}

        {status === "live" && mode === "fallback" && (
          <form onSubmit={sendTyped} className="askrow mt12">
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type what the caller says" aria-label="Caller line" className="field" />
            <Button type="submit" variant="out">Send</Button>
          </form>
        )}

        {rows.length > 0 && <div className="mt24"><CallRows rows={rows} /></div>}
        {note && <p className="muted mt12" style={{ fontSize: 14 }}>{note}</p>}
        {error && <p className="red mt12" style={{ fontSize: 15 }}>{error}</p>}
      </section>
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
    return <Button variant="out" className="mt16" onClick={show}><Camera /> Show check</Button>;
  }
  return (
    <div className="stack mt16">
      <video ref={video} className="cam" playsInline muted />
      <Button onClick={capture} disabled={busy}>{busy ? "Reading the check…" : "Capture"}</Button>
      <Button variant="out" onClick={close} disabled={busy}>Cancel</Button>
    </div>
  );
}

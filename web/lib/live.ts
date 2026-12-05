// Celia on the phone over the Gemini Live API (browser side). The server mints a single-use ephemeral
// token with the whole session config locked into it (model, audio, transcription, thinking level,
// Celia's instructions, her 8 tools), so this file never sees an API key and can't change her rules.
// Every tool call is forwarded to POST /call/tool/{name}; the server runs it and enforces the locks.
import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from "@google/genai";
import { api } from "./api";

export type Speaker = "caller" | "celia";
export type LiveHandlers = {
  /** transcript text so far for the current line; `final` once the line is finished */
  onLine: (speaker: Speaker, text: string, final: boolean) => void;
  /** a tool started (result undefined) or finished */
  onTool: (name: string, result?: any) => void;
  onClose: (why?: string) => void;
};
export type LiveCall = { stop: () => void; sendFrame: (jpegBase64: string) => void };

const IN_RATE = 16000;
const OUT_RATE = 24000;

function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** An AudioContext at `rate` if the browser allows it, else at its own rate. Older iOS Safari only has
 *  webkitAudioContext, and some versions refuse a custom sampleRate. */
function audioContext(rate: number): AudioContext {
  const AC: typeof AudioContext | undefined = window.AudioContext || (window as any).webkitAudioContext;
  if (!AC) throw new Error("AudioContext unavailable");
  try { return new AC({ sampleRate: rate }); } catch { return new AC(); }
}

/** Linear resample to `to` Hz (only used when the mic context couldn't run at 16 kHz). */
function resample(f32: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return f32;
  const n = Math.floor(f32.length * to / from);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * from / to, j = Math.floor(x), k = Math.min(j + 1, f32.length - 1);
    out[i] = f32[j] + (f32[k] - f32[j]) * (x - j);
  }
  return out;
}

function pcm16(f32: Float32Array) {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const v = Math.max(-1, Math.min(1, f32[i]));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return new Uint8Array(out.buffer);
}

/** Plays Celia's 24 kHz PCM chunks back to back; cleared when the caller interrupts. */
function player() {
  const ctx = audioContext(OUT_RATE);
  let at = 0;
  const playing = new Set<AudioBufferSourceNode>();
  return {
    play(b64: string) {
      const bin = atob(b64);
      const n = bin.length >> 1;
      const buf = ctx.createBuffer(1, n, OUT_RATE);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < n; i++) {
        const v = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) << 16 >> 16;
        ch[i] = v / 0x8000;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      at = Math.max(at, ctx.currentTime + 0.03);
      src.start(at);
      at += buf.duration;
      playing.add(src);
      src.onended = () => playing.delete(src);
    },
    clear() { playing.forEach((s) => { try { s.stop(); } catch {} }); playing.clear(); at = 0; },
    close() { this.clear(); ctx.close().catch(() => {}); },
  };
}

export async function startLive(callId: string, h: LiveHandlers): Promise<LiveCall> {
  const tok = await api("/call/token", { method: "POST", body: { call_id: callId } });
  const instructions: string = tok.config?.system_instruction ?? "";
  const ai = new GoogleGenAI({ apiKey: tok.token, httpOptions: { apiVersion: "v1beta" } });
  const out = player();
  let caller = "", celia = "";
  let closed = false;

  const flushCaller = () => { if (caller.trim()) h.onLine("caller", caller.trim(), true); caller = ""; };
  const flushCelia = () => { if (celia.trim()) h.onLine("celia", celia.trim(), true); celia = ""; };

  let session: Session | null = null;
  const runTool = async (id: string | undefined, name: string, args: any) => {
    h.onTool(name);
    let result: any;
    try {
      const r = await api(`/call/tool/${name}`, { method: "POST", body: { call_id: callId, args: args ?? {} } });
      result = r.result;
      h.onTool(name, r);
    } catch (e: any) {
      result = { error: String(e?.message || e) };
      h.onTool(name, { tool: name, refused: false, result });
    }
    if (closed || !session) return;
    session.sendToolResponse({ functionResponses: [{ id, name, response: result }] });
    // verified: tell the model it may now use propose_plan / record_promise (the server enforces it anyway).
    // A context update replaces the system instruction, so send Celia's full instruction plus the note.
    if (name === "verify_caller" && result?.verified && result.context_update) {
      try { session.sendContextUpdate({ systemInstruction: `${instructions}\n\n${result.context_update}` }); } catch {}
    }
  };

  const onmessage = (m: LiveServerMessage) => {
    const sc = m.serverContent;
    if (sc?.interrupted) out.clear();
    if (sc?.inputTranscription?.text) { caller += sc.inputTranscription.text; h.onLine("caller", caller.trim(), false); }
    if (sc?.outputTranscription?.text) {
      flushCaller(); // Celia only answers once the caller has finished the line
      celia += sc.outputTranscription.text;
      h.onLine("celia", celia.trim(), false);
    }
    for (const p of sc?.modelTurn?.parts ?? []) if (p.inlineData?.data) out.play(p.inlineData.data);
    if (sc?.turnComplete || sc?.interactionStatus === "IDLE") { flushCaller(); flushCelia(); }
    for (const fc of m.toolCall?.functionCalls ?? []) {
      flushCaller();
      if (fc.name) runTool(fc.id, fc.name, fc.args);
    }
  };

  session = await ai.live.connect({
    model: tok.model,
    // the token's locked config wins; this only repeats it
    config: { responseModalities: [Modality.AUDIO], inputAudioTranscription: {}, outputAudioTranscription: {} },
    callbacks: {
      onmessage,
      onerror: (e: any) => { if (!closed) h.onClose(String(e?.message || "connection error")); },
      onclose: (e: any) => { if (!closed) { closed = true; flushCaller(); flushCelia(); h.onClose(e?.reason || undefined); } },
    },
  });

  // microphone -> 16 kHz PCM -> the session
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone unavailable in this browser");
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const inCtx = audioContext(IN_RATE);
  const src = inCtx.createMediaStreamSource(mic);
  const proc = inCtx.createScriptProcessor(2048, 1, 1);
  const mute = inCtx.createGain();
  mute.gain.value = 0;
  proc.onaudioprocess = (e) => {
    if (closed || !session) return;
    session.sendRealtimeInput({ audio: { data: toBase64(pcm16(resample(e.inputBuffer.getChannelData(0), inCtx.sampleRate, IN_RATE))), mimeType: `audio/pcm;rate=${IN_RATE}` } });
  };
  src.connect(proc); proc.connect(mute); mute.connect(inCtx.destination);

  return {
    stop() {
      if (closed) return;
      closed = true;
      flushCaller(); flushCelia();
      try { session?.sendRealtimeInput({ audioStreamEnd: true }); } catch {}
      try { session?.close(); } catch {}
      mic.getTracks().forEach((t) => t.stop());
      proc.disconnect(); inCtx.close().catch(() => {});
      out.close();
    },
    sendFrame(b64) { if (!closed) session?.sendRealtimeInput({ video: { data: b64, mimeType: "image/jpeg" } }); },
  };
}

"use client";
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import * as THREE from "three";
import { ANGRY_MS, MOOD_TINT, PEARL, SHEEN, SHEEN_LOOP_S, TINT_MS, type Cue, type Mood } from "@/lib/celia";

// Celia in real-time 3D: a soft pearl blob with oval eyes and a small mouth. Her body is one shader:
// an iridescent pearl (a fresnel rim plus a blue -> lilac -> peach sheen drifting across her on a
// 20 s loop) that tints for each mood over ~400 ms. Always breathing and floating; reacts to cues
// (glances, head shake, hop, squish, spin, stretch). Loaded lazily, mounted once, never remounted:
// off screen or in a hidden tab the frame loop stops, nothing else changes. All motion runs on her
// own clock (a sum of clamped frame deltas): R3F resets its clock to 0 whenever the frame loop
// changes, and timers measured on that clock misfired after every pause (the blink flickered).
type Props = {
  mood: Mood; dark: boolean; size: number; bus: EventTarget;
  onReady?: () => void; onLost?: () => void; onRestored?: () => void; onFail?: () => void;
};

class EnvBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() {}
  render() { return this.state.failed ? null : this.props.children; }
}

const damp = THREE.MathUtils.damp;
const L = 6;                         // shape damping: ~95% of the way in ~0.5 s
const LT = 3 / (TINT_MS / 1000);     // colour damping: ~95% of the way in TINT_MS

const SHAPE: Record<Mood, { sx: number; sy: number; distort: number; speed: number; eye: number; mouthX: number; mouthY: number; lean: number }> = {
  idle:     { sx: 1.07, sy: 0.94, distort: 0.30, speed: 1.4, eye: 1.0,  mouthX: 1.0, mouthY: 0.8, lean: 0 },
  thinking: { sx: 1.07, sy: 0.95, distort: 0.42, speed: 3.0, eye: 0.95, mouthX: 0.7, mouthY: 0.5, lean: 0 },
  asking:   { sx: 1.05, sy: 0.97, distort: 0.32, speed: 1.6, eye: 1.2,  mouthX: 0.6, mouthY: 1.0, lean: 0.2 },
  blocked:  { sx: 1.13, sy: 0.86, distort: 0.12, speed: 0.8, eye: 0.82, mouthX: 1.0, mouthY: 0.0, lean: 0 },
  signed:   { sx: 1.06, sy: 0.96, distort: 0.24, speed: 1.8, eye: 1.0,  mouthX: 1.35, mouthY: 1.15, lean: 0 },
  sleepy:   { sx: 1.09, sy: 0.92, distort: 0.18, speed: 0.6, eye: 0.42, mouthX: 0.6, mouthY: 0.4, lean: -0.05 },
};

/** Durations (s) of the one-off motions. */
const DUR = { shake: 0.7, hop: 0.55, poke: 0.9, spin: 0.85, stretch: 0.9, bounce: 0.5, around: 1.8 };

export default function Celia3D({ mood, dark, size, bus, onReady, onLost, onRestored, onFail }: Props) {
  // render only while the tab is visible and this Celia is (nearly) on screen
  const [tabVisible, setTabVisible] = useState(true);
  const [onScreen, setOnScreen] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const cbs = useRef({ onReady, onLost, onRestored, onFail });
  cbs.current = { onReady, onLost, onRestored, onFail };
  useEffect(() => {
    const on = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", on);
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined" && box.current) {
      io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { rootMargin: "120px" });
      io.observe(box.current);
    }
    const onCtxErr = () => cbs.current.onFail?.();
    const el = box.current;
    el?.addEventListener("webglcontextcreationerror", onCtxErr);
    return () => {
      document.removeEventListener("visibilitychange", on);
      io?.disconnect();
      el?.removeEventListener("webglcontextcreationerror", onCtxErr);
    };
  }, []);
  return (
    <div ref={box} style={{ width: size, height: size }} aria-hidden>
      <Canvas dpr={[1, 1.5]} frameloop={tabVisible && onScreen ? "always" : "never"} camera={{ position: [0, 0, 6.2], fov: 34 }}
        // the canvas never moves relative to its box, so don't re-measure (and re-render) on every scroll
        resize={{ scroll: false }}
        fallback={null}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
        onCreated={({ gl }) => {
          // only a real context loss hands back to the 2D Celia; the canvas stays mounted and comes back on restore
          gl.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); cbs.current.onLost?.(); });
          gl.domElement.addEventListener("webglcontextrestored", () => cbs.current.onRestored?.());
          gl.domElement.addEventListener("webglcontextcreationerror", () => cbs.current.onFail?.());
          requestAnimationFrame(() => cbs.current.onReady?.());
        }}>
        <ambientLight intensity={dark ? 0.85 : 1.2} />
        <hemisphereLight args={["#ffffff", "#E6DEFF", dark ? 0.5 : 0.85]} />
        <directionalLight position={[-3, 4, 5]} intensity={dark ? 1.0 : 1.2} />
        <directionalLight position={[-3, 2, -4]} intensity={1.4} color="#C9B8FF" />
        <directionalLight position={[3, -1.5, -4]} intensity={1.4} color="#9DB4F5" />
        <EnvBoundary>
          <Environment resolution={64}>
            <Lightformer form="rect" intensity={2} position={[-1, 3, 4]} scale={[7, 2.4, 1]} />
            <Lightformer form="circle" intensity={1.2} color="#CFE0FF" position={[-4, 1, -2]} scale={3} />
            <Lightformer form="circle" intensity={1.2} color="#FFE1D2" position={[4, -1, -2]} scale={3} />
            <Lightformer form="rect" intensity={0.8} position={[0, -3, 2]} scale={[6, 1, 1]} />
          </Environment>
        </EnvBoundary>
        <Character mood={mood} dark={dark} bus={bus} />
      </Canvas>
    </div>
  );
}

function useCanvasTexture(draw: (g: CanvasRenderingContext2D) => void, deps: unknown[] = []) {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const ctx = c.getContext("2d");
    if (ctx) draw(ctx);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A check mark as a thin tube; its draw range grows so it draws in. */
const CHECK_SEGS = 40, CHECK_RADIAL = 8;
function useCheckGeometry() {
  return useMemo(() => {
    const p = new THREE.CurvePath<THREE.Vector3>();
    const a = new THREE.Vector3(-0.17, 0.0, 0), b = new THREE.Vector3(-0.05, -0.12, 0), c = new THREE.Vector3(0.19, 0.14, 0);
    p.add(new THREE.LineCurve3(a, b));
    p.add(new THREE.LineCurve3(b, c));
    return new THREE.TubeGeometry(p as unknown as THREE.Curve<THREE.Vector3>, CHECK_SEGS, 0.02, CHECK_RADIAL, false);
  }, []);
}

/** The body: a physical material with two additions. Vertex: a slow low-frequency wobble along the
 *  normal. Fragment (after lighting): the pearl sheen and the mood tint, both keyed on a fresnel term. */
function usePearlMaterial() {
  return useMemo(() => {
    const u = {
      uNoise: { value: 0 }, uDistort: { value: 0.3 }, uTime: { value: 0 },
      uS0: { value: new THREE.Color(SHEEN[0]) }, uS1: { value: new THREE.Color(SHEEN[1]) }, uS2: { value: new THREE.Color(SHEEN[2]) },
      uCore: { value: new THREE.Color(PEARL) }, uRim: { value: new THREE.Color(PEARL) },
      uAmt: { value: 0 }, uGlow: { value: 0 }, uDim: { value: 1 },
    };
    const m = new THREE.MeshPhysicalMaterial({ color: PEARL, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.15, toneMapped: false });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = "uniform float uNoise;\nuniform float uDistort;\n" + sh.vertexShader.replace("#include <begin_vertex>", `
        vec3 transformed = vec3(position);
        float wob = (sin(position.x * 1.6 + uNoise) + sin(position.y * 1.9 + uNoise * 1.31) + sin(position.z * 1.4 + uNoise * 0.77)) / 3.0;
        transformed += normal * wob * uDistort * 0.3;`);
      sh.fragmentShader = `uniform float uTime;
uniform vec3 uS0; uniform vec3 uS1; uniform vec3 uS2; uniform vec3 uCore; uniform vec3 uRim;
uniform float uAmt; uniform float uGlow; uniform float uDim;
vec3 sheenLoop(float h) {
  h = fract(h) * 3.0;
  if (h < 1.0) return mix(uS0, uS1, smoothstep(0.0, 1.0, h));
  if (h < 2.0) return mix(uS1, uS2, smoothstep(0.0, 1.0, h - 1.0));
  return mix(uS2, uS0, smoothstep(0.0, 1.0, h - 2.0));
}
` + sh.fragmentShader.replace("#include <opaque_fragment>", `{
        float fr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.2);
        vec3 iri = sheenLoop(0.55 * (normal.x * 0.7 + normal.y * 0.5) + uTime / ${SHEEN_LOOP_S.toFixed(1)});
        // not tone mapped (ACES would wash the mood colours out): compress highlights here instead
        vec3 base = outgoingLight / (1.0 + 0.35 * outgoingLight);
        float lum = clamp(dot(base, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
        float pearl = 1.0 - uAmt;
        vec3 lit = mix(base, base * iri * 1.1, 0.55 * pearl) + iri * fr * 0.3 * pearl;
        vec3 moodC = mix(uCore, uRim, fr);
        lit = mix(lit, moodC * (0.45 + 0.7 * lum), uAmt) + uRim * fr * uGlow;
        outgoingLight = lit * uDim;
      }
      #include <opaque_fragment>`);
    };
    return { m, u };
  }, []);
}

const INK = { light: new THREE.Color("#1D1D1F"), dark: new THREE.Color("#F5F5F7") };
const TINT_C = Object.fromEntries(Object.entries(MOOD_TINT).map(([k, v]) => [k, { core: new THREE.Color(v.core), rim: new THREE.Color(v.rim), amt: v.amt }])) as
  Record<Mood, { core: THREE.Color; rim: THREE.Color; amt: number }>;
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function Character({ mood, dark, bus }: { mood: Mood; dark: boolean; bus: EventTarget }) {
  const { gl } = useThree();
  const root = useRef<THREE.Group>(null!);
  const body = useRef<THREE.Group>(null!);
  const eyes = useRef<THREE.Group>(null!);
  const ovals = useRef<THREE.Group>(null!);
  const happy = useRef<THREE.Group>(null!);
  const brows = useRef<THREE.Group>(null!);
  const smile = useRef<THREE.Mesh>(null!);
  const flat = useRef<THREE.Mesh>(null!);
  const shield = useRef<THREE.Group>(null!);
  const dots = useRef<THREE.Group>(null!);
  const ask = useRef<THREE.Sprite>(null!);
  const zz = useRef<THREE.Sprite>(null!);
  const check = useRef<THREE.Mesh>(null!);
  const shadow = useRef<THREE.Mesh>(null!);
  const { m: pearl, u } = usePearlMaterial();
  const checkGeo = useCheckGeometry();
  const shadowTex = useCanvasTexture((g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(0,0,0,1)"); r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  const askTex = useCanvasTexture((g) => {
    g.strokeStyle = g.fillStyle = "#fff"; g.lineWidth = 4;
    g.beginPath(); g.arc(64, 64, 54, 0, Math.PI * 2); g.stroke();
    g.font = "300 64px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("?", 64, 68);
  });
  const zTex = useCanvasTexture((g) => {
    g.fillStyle = "#fff"; g.font = "500 84px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("z", 64, 60);
  });

  const s = useRef({
    T: 0, noiseT: 0,
    core: TINT_C[mood].core.clone(), rim: TINT_C[mood].rim.clone(), amt: 0, glow: 0, dim: 1,
    sx: 1.07, sy: 0.94, distort: 0.3, speed: 1.4, eye: 1, mouthX: 1, mouthY: 0.8, lean: 0,
    impulse: 0, happy: 0, flat: 0, brow: 0, shield: 0, dots: 0, ask: 0, sleepy: 0, check: 0, dark: dark ? 1 : 0, eyeMul: 1,
    look: new THREE.Vector2(), blinkAt: 2 + Math.random() * 3, blinkStart: -10,
  });
  // start times (on her clock) of the one-off motions
  const fx = useRef({ shake: -99, hop: -99, poke: -99, spin: -99, stretch: -99, bounce: -99, around: -99,
    blockedAt: -99, angryUntil: -99, lookUntil: -99, lookAt: new THREE.Vector2(), scrollUntil: -99, scrollY: 0 });
  const pointer = useRef<THREE.Vector2 | null>(null);
  const prev = useRef<Mood | null>(null);

  /** a screen point -> where she should look (-1..1), relative to where she is on the page */
  const toLook = (x: number, y: number) => {
    const r = gl.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      THREE.MathUtils.clamp((x - (r.left + r.width / 2)) / (window.innerWidth / 2), -1, 1),
      THREE.MathUtils.clamp(-(y - (r.top + r.height / 2)) / (window.innerHeight / 2), -1, 1));
  };

  // mood entries: blocked -> shake "no", turn red (fades after ANGRY_MS), then the shield; signed -> hop
  useEffect(() => {
    if (prev.current === mood) return;
    const first = prev.current === null;
    prev.current = mood;
    const T = s.current.T, f = fx.current;
    if (!first) s.current.impulse = 1; // squash-and-stretch on every change
    if (mood === "blocked") { f.blockedAt = T; f.shake = T; f.angryUntil = T + ANGRY_MS / 1000; }
    else f.angryUntil = -99; // leaving blocked ends the red at once
    if (mood === "signed") f.hop = T;
  }, [mood]);

  // cues: from the page (glance, attack, hop) and from her wrapper (poke, spin, stretch, idle)
  useEffect(() => {
    const on = (e: Event) => {
      const c = (e as CustomEvent<Cue>).detail, T = s.current.T, f = fx.current;
      switch (c.kind) {
        case "look": f.lookAt.copy(toLook(c.x, c.y)); f.lookUntil = T + (c.ms ?? 1200) / 1000; break;
        case "attack": f.shake = T; f.angryUntil = T + ANGRY_MS / 1000; break;
        case "hop": f.hop = T; break;
        case "poke": f.poke = T; break;
        case "spin": f.spin = T; break;
        case "stretch": f.stretch = T; break;
        case "idle": if (c.what === "look") f.around = T; else f.bounce = T; break;
      }
    };
    bus.addEventListener("cue", on);
    return () => bus.removeEventListener("cue", on);
  }, [bus, gl]); // eslint-disable-line react-hooks/exhaustive-deps

  // eyes follow the cursor; on touch screens they follow the scroll direction instead
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch" || !Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
      pointer.current = toLook(e.clientX, e.clientY);
    };
    const coarse = !!window.matchMedia?.("(pointer: coarse)")?.matches;
    let lastY = window.scrollY;
    const scroll = () => {
      const dy = window.scrollY - lastY;
      lastY = window.scrollY;
      if (!coarse || Math.abs(dy) < 2) return;
      fx.current.scrollY = dy > 0 ? -0.55 : 0.45;
      fx.current.scrollUntil = s.current.T + 0.7;
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("scroll", scroll, { passive: true });
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("scroll", scroll); };
  }, [gl]); // eslint-disable-line react-hooks/exhaustive-deps

  const look = useMemo(() => new THREE.Vector2(), []);

  useFrame((_, rawDt) => {
    const st = s.current, f = fx.current, shape = SHAPE[mood];
    const dt = Math.min(rawDt, 0.05);
    st.T += dt;
    const T = st.T;
    const ph = (start: number, dur: number) => { const x = (T - start) / dur; return x >= 0 && x < 1 ? x : -1; };

    // ---- colour: pearl, or the mood's tint; red while angry, then back to pearl even if still blocked
    const angry = T < f.angryUntil;
    const tm: Mood = angry ? "blocked" : mood === "blocked" ? "idle" : mood;
    const k = 1 - Math.exp(-LT * dt);
    st.core.lerp(TINT_C[tm].core, k);
    st.rim.lerp(TINT_C[tm].rim, k);
    const amt = TINT_C[tm].amt + (tm === "thinking" ? 0.14 * Math.sin((T * 2 * Math.PI) / 2.6) : 0);
    st.amt += (amt - st.amt) * k;
    st.glow = damp(st.glow, mood === "signed" ? 0.35 : tm === "blocked" ? 0.15 : 0, LT, dt);
    st.dim = damp(st.dim, mood === "sleepy" ? 0.86 : 1, LT, dt);

    // ---- shape
    for (const key of ["sx", "sy", "distort", "speed", "eye", "mouthX", "mouthY", "lean"] as const) st[key] = damp(st[key], shape[key], L, dt);
    st.happy = damp(st.happy, mood === "signed" ? 1 : 0, L, dt);
    st.flat = damp(st.flat, mood === "blocked" || angry ? 1 : 0, L, dt);
    st.brow = damp(st.brow, angry ? 1 : 0, 9, dt);
    st.shield = damp(st.shield, mood === "blocked" && T - f.blockedAt > 0.5 ? 1 : 0, L, dt);
    st.dots = damp(st.dots, mood === "thinking" ? 1 : 0, L, dt);
    st.ask = damp(st.ask, mood === "asking" ? 1 : 0, L, dt);
    st.sleepy = damp(st.sleepy, mood === "sleepy" ? 1 : 0, L, dt);
    st.check = mood === "signed" ? Math.min(1, st.check + dt / 0.6) : damp(st.check, 0, L, dt);
    st.dark = damp(st.dark, dark ? 1 : 0, 5, dt);
    st.impulse = damp(st.impulse, 0, 3.2, dt);
    st.noiseT += dt * st.speed;

    // breathing, gentle float, squash-and-stretch, and the one-off motions
    const breath = 1 + 0.015 * (1 + Math.sin(T * (mood === "sleepy" ? 1.0 : 1.7)));
    const wobble = Math.sin(T * 16) * 0.07 * st.impulse;
    let sx = st.sx * breath * (1 - wobble), sy = st.sy * breath * (1 + wobble), y = 0, q: number;
    if ((q = ph(f.poke, DUR.poke)) >= 0) { // squish, then a giggle of three small bounces
      const squ = q < 0.2 ? Math.sin((q / 0.2) * Math.PI) : 0;
      sx *= 1 + 0.14 * squ; sy *= 1 - 0.2 * squ;
      if (q >= 0.2) { const g = (q - 0.2) / 0.8; y += Math.abs(Math.sin(g * 3 * Math.PI)) * 0.12 * (1 - g); }
    }
    if ((q = ph(f.stretch, DUR.stretch)) >= 0) { const v = Math.sin(q * Math.PI); sy *= 1 + 0.15 * v; sx *= 1 - 0.06 * v; }
    if ((q = ph(f.hop, DUR.hop)) >= 0) { y += Math.sin(q * Math.PI) * 0.38; const land = q > 0.85 ? Math.sin(((q - 0.85) / 0.15) * Math.PI) : 0; sx *= 1 + 0.08 * land; sy *= 1 - 0.1 * land; }
    if ((q = ph(f.bounce, DUR.bounce)) >= 0) y += Math.sin(q * Math.PI) * 0.12;
    body.current.scale.set(sx, sy, breath);
    const lift0 = Math.sin(T * 0.9) * 0.06 + y + st.happy * Math.abs(Math.sin(T * 5.5)) * 0.03;
    root.current.position.y = lift0;
    shadow.current.scale.set(2.3 - lift0 * 1.2, 0.5 - lift0 * 0.25, 1);
    (shadow.current.material as THREE.MeshBasicMaterial).opacity = (dark ? 0.5 : 0.22) * Math.max(0.2, 1 - lift0 * 1.5);

    // where she looks: a glance cue, an idle look-around, thinking, the cursor, the scroll (touch), or rest
    let rate = 5, eyeMul = 1;
    if (T < f.lookUntil) { look.copy(f.lookAt); rate = 9; eyeMul = 1.12; }
    else if ((q = ph(f.around, DUR.around)) >= 0) look.set(Math.sin(q * 2 * Math.PI) * 0.85, 0.12 + 0.2 * Math.sin(q * Math.PI));
    else if (mood === "thinking") look.set(Math.sin(T * 1.4) * 0.8, 0.35 + Math.cos(T * 0.9) * 0.35);
    else if (pointer.current) look.copy(pointer.current);
    else if (T < f.scrollUntil) look.set(-0.1, f.scrollY);
    else look.set(mood === "asking" || mood === "blocked" ? -0.6 : -0.25, 0.1);
    st.look.x = damp(st.look.x, look.x, rate, dt);
    st.look.y = damp(st.look.y, look.y, rate, dt);
    st.eyeMul = damp(st.eyeMul, eyeMul * (angry ? 0.85 : 1), 9, dt);

    let rotY = st.look.x * 0.28;
    if ((q = ph(f.shake, DUR.shake)) >= 0) rotY += Math.sin(q * 3 * 2 * Math.PI) * 0.38 * (1 - q); // "no", three times
    if ((q = ph(f.spin, DUR.spin)) >= 0) rotY += easeInOut(q) * Math.PI * 2;
    root.current.rotation.y = rotY;
    root.current.rotation.x = -st.look.y * 0.16;
    root.current.rotation.z = st.lean; // asking: tilts her head toward the approval card
    root.current.position.x = -st.lean * 0.6;
    const lift = st.distort * 0.5; // keep the face just above the wobbling surface
    eyes.current.position.set(st.look.x * 0.07, 0.13 + st.look.y * 0.05, lift);
    smile.current.position.z = 0.97 + lift;
    flat.current.position.z = 0.97 + lift;

    // blink every 3-6 s at random (on her own clock, so a pause can never leave her mid-blink)
    if (T >= st.blinkAt) { st.blinkStart = T; st.blinkAt = T + 3 + Math.random() * 3; }
    const bp = (T - st.blinkStart) / 0.16;
    const blink = bp >= 0 && bp < 1 ? 1 - Math.sin(Math.PI * bp) * 0.92 : 1;
    ovals.current.scale.set(1, st.eye * st.eyeMul * blink * (1 - st.happy), 1);
    happy.current.scale.setScalar(Math.max(0.001, st.happy));
    brows.current.scale.setScalar(Math.max(0.001, st.brow));
    brows.current.visible = st.brow > 0.02;

    smile.current.scale.set(st.mouthX, Math.max(0.001, st.mouthY * (1 - st.flat)), 1);
    smile.current.visible = st.mouthY * (1 - st.flat) > 0.05;
    flat.current.scale.set(Math.max(0.001, st.flat), 1, 1);

    shield.current.scale.setScalar(Math.max(0.001, 0.7 + 0.3 * st.shield));
    shield.current.visible = st.shield > 0.02;
    shield.current.children.forEach((c: any) => { if (c.material) c.material.opacity = c.userData.o * st.shield; });

    dots.current.visible = st.dots > 0.02;
    dots.current.children.forEach((d, i) => {
      const a = T * 2.2 + (i * Math.PI * 2) / 3;
      d.position.set(Math.cos(a) * 1.35, 0.95 + Math.sin(a * 2) * 0.08, Math.sin(a) * 0.5);
      d.scale.setScalar(st.dots * (0.8 + 0.4 * Math.sin(T * 6 + i)));
    });

    const ink = dark ? INK.dark : INK.light;
    ask.current.visible = st.ask > 0.02;
    ask.current.scale.setScalar(0.62 * st.ask);
    ask.current.position.set(1.05, 1.0 + Math.sin(T * 2.2) * 0.05, 0.4);
    (ask.current.material as THREE.SpriteMaterial).color.copy(ink);

    // sleepy: a tiny "z" floats up and fades, again and again
    zz.current.visible = st.sleepy > 0.02;
    const zp = (T / 2.4) % 1;
    zz.current.position.set(0.8 + 0.25 * zp, 0.85 + 0.7 * zp, 0.4);
    zz.current.scale.setScalar(0.26 + 0.16 * zp);
    const zm = zz.current.material as THREE.SpriteMaterial;
    zm.opacity = Math.sin(zp * Math.PI) * st.sleepy * 0.8;
    zm.color.copy(ink);

    check.current.visible = st.check > 0.01;
    const drawn = 1 - Math.pow(1 - st.check, 3);
    checkGeo.setDrawRange(0, Math.round(drawn * CHECK_SEGS) * CHECK_RADIAL * 6);
    check.current.position.set(1.05, 1.0 + Math.sin(T * 2.2) * 0.04, 0.4);
    (check.current.material as THREE.MeshBasicMaterial).color.copy(ink);

    u.uNoise.value = st.noiseT;
    u.uDistort.value = st.distort;
    u.uTime.value = T;
    u.uCore.value.copy(st.core);
    u.uRim.value.copy(st.rim);
    u.uAmt.value = st.amt;
    u.uGlow.value = st.glow + 0.08 * st.dark;
    u.uDim.value = st.dim;
  });

  return (
    <>
    <mesh ref={shadow} position={[0, -1.32, -0.2]} rotation={[-Math.PI / 2.3, 0, 0]}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={shadowTex} transparent depthWrite={false} opacity={0.2} />
    </mesh>
    <group ref={root}>
      <group ref={body}>
        <mesh material={pearl}>
          <sphereGeometry args={[1, 96, 96]} />
        </mesh>
        {/* cheeks */}
        {[-1, 1].map((x) => (
          <mesh key={x} position={[x * 0.5, -0.12, 0.86]} rotation={[0, x * 0.52, 0]}>
            <circleGeometry args={[0.1, 24]} />
            <meshBasicMaterial color="#f4a9a8" transparent opacity={0.4} depthWrite={false} />
          </mesh>
        ))}
        <group ref={eyes}>
          <group ref={ovals}>
            {[-1, 1].map((x) => (
              <group key={x} position={[x * 0.29, 0, 0.96]}>
                <mesh scale={[0.105, 0.15, 0.06]}>
                  <sphereGeometry args={[1, 32, 32]} />
                  <meshPhysicalMaterial color="#111114" roughness={0.12} clearcoat={1} clearcoatRoughness={0.05} />
                </mesh>
                <mesh position={[-0.035, 0.06, 0.055]}>
                  <sphereGeometry args={[0.03, 16, 16]} />
                  <meshBasicMaterial color="#ffffff" />
                </mesh>
              </group>
            ))}
          </group>
          {/* signed: happy ^^ eyes */}
          <group ref={happy}>
            {[-1, 1].map((x) => (
              <mesh key={x} position={[x * 0.29, -0.04, 0.97]}>
                <torusGeometry args={[0.09, 0.022, 10, 28, Math.PI]} />
                <meshStandardMaterial color="#111114" />
              </mesh>
            ))}
          </group>
          {/* angry: brows angled down toward the middle */}
          <group ref={brows} position={[0, 0.25, 0]}>
            {[-1, 1].map((x) => (
              <mesh key={x} position={[x * 0.27, 0, 0.95]} rotation={[0, 0, Math.PI / 2 + x * 0.45]}>
                <capsuleGeometry args={[0.022, 0.15, 6, 12]} />
                <meshStandardMaterial color="#111114" />
              </mesh>
            ))}
          </group>
        </group>
        <mesh ref={smile} position={[0, -0.16, 0.97]} rotation={[0, 0, Math.PI]}>
          <torusGeometry args={[0.085, 0.018, 10, 28, Math.PI]} />
          <meshStandardMaterial color="#111114" />
        </mesh>
        <mesh ref={flat} position={[0, -0.24, 0.97]} rotation={[0, 0, Math.PI / 2]}>
          <capsuleGeometry args={[0.018, 0.14, 6, 12]} />
          <meshStandardMaterial color="#111114" />
        </mesh>
      </group>

      {/* blocked: a clear glass shield in front of her, after the head shake */}
      <group ref={shield} position={[0, 0, 1.25]}>
        <mesh userData={{ o: 0.6 }}>
          <torusGeometry args={[1.18, 0.03, 16, 96]} />
          <meshPhysicalMaterial color={dark ? "#d8d8dc" : "#8E8E93"} transparent opacity={0} roughness={0.05} clearcoat={1} depthWrite={false} />
        </mesh>
        <mesh userData={{ o: dark ? 0.06 : 0.16 }}>
          <circleGeometry args={[1.16, 64]} />
          <meshPhysicalMaterial color="#ffffff" transparent opacity={0} roughness={0} clearcoat={1} depthWrite={false} />
        </mesh>
      </group>

      {/* thinking: three tiny orbiting dots */}
      <group ref={dots}>
        {[0, 1, 2].map((i) => (
          <mesh key={i}><sphereGeometry args={[0.07, 16, 16]} /><meshBasicMaterial color="#8E8E93" /></mesh>
        ))}
      </group>

      {/* asking: a small "?" in a thin circle */}
      <sprite ref={ask} position={[1.05, 1, 0.4]}>
        <spriteMaterial map={askTex} transparent depthWrite={false} />
      </sprite>

      {/* sleepy: a tiny "z" */}
      <sprite ref={zz} visible={false}>
        <spriteMaterial map={zTex} transparent depthWrite={false} opacity={0} />
      </sprite>

      {/* signed: a small check mark that draws in */}
      <mesh ref={check} geometry={checkGeo} scale={1.6} visible={false}>
        <meshBasicMaterial color="#1D1D1F" />
      </mesh>
    </group>
    </>
  );
}

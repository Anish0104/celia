"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, MeshDistortMaterial, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import { BRAND, GLOW, TINT, type Mood } from "@/lib/celia";

// Celia in real-time 3D: a soft pearl blob with oval eyes and a small mouth. Always breathing and
// floating; moods blend over ~500 ms. (Trust rings are drawn by the page around her.) Loaded lazily.
type Props = { mood: Mood; dark: boolean; size: number; onReady?: () => void; onLost?: () => void };

const damp = THREE.MathUtils.damp;
const L = 6; // damping rate: ~95% of the way in ~0.5 s

const SHAPE: Record<Mood, { sx: number; sy: number; distort: number; speed: number; eye: number; mouthX: number; mouthY: number; lean: number }> = {
  idle:     { sx: 1.07, sy: 0.94, distort: 0.30, speed: 1.4, eye: 1.0,  mouthX: 1.0, mouthY: 0.8, lean: 0 },
  thinking: { sx: 1.07, sy: 0.95, distort: 0.46, speed: 3.6, eye: 0.95, mouthX: 0.7, mouthY: 0.5, lean: 0 },
  asking:   { sx: 1.05, sy: 0.97, distort: 0.32, speed: 1.6, eye: 1.2,  mouthX: 0.6, mouthY: 1.0, lean: 0.17 },
  blocked:  { sx: 1.13, sy: 0.86, distort: 0.12, speed: 0.8, eye: 0.8,  mouthX: 1.0, mouthY: 0.0, lean: 0 },
  signed:   { sx: 1.06, sy: 0.96, distort: 0.24, speed: 1.8, eye: 1.0,  mouthX: 1.35, mouthY: 1.15, lean: 0 },
  sleepy:   { sx: 1.09, sy: 0.92, distort: 0.20, speed: 0.7, eye: 0.42, mouthX: 0.6, mouthY: 0.4, lean: -0.05 },
};

export default function Celia3D({ mood, dark, size, onReady, onLost }: Props) {
  // render only while the tab is visible and this Celia is on screen
  const [tabVisible, setTabVisible] = useState(true);
  const [onScreen, setOnScreen] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", on);
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { rootMargin: "100px" });
    if (box.current) io.observe(box.current);
    return () => { document.removeEventListener("visibilitychange", on); io.disconnect(); };
  }, []);
  return (
    <div ref={box} style={{ width: size, height: size }} aria-hidden>
      <Canvas dpr={[1, 1.5]} frameloop={tabVisible && onScreen ? "always" : "never"} camera={{ position: [0, 0, 6.2], fov: 34 }}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
        onCreated={({ gl }) => {
          // if the GPU drops the context, hand back to the 2D Celia instead of showing nothing
          gl.domElement.addEventListener("webglcontextlost", () => onLost?.(), { once: true });
          requestAnimationFrame(() => onReady?.());
        }}>
        <ambientLight intensity={dark ? 0.85 : 1.25} />
        <hemisphereLight args={["#ffffff", "#E6DEFF", dark ? 0.5 : 0.9]} />
        {/* soft white key light from the top left */}
        <directionalLight position={[-3, 4, 5]} intensity={dark ? 1.0 : 1.25} />
        {/* lilac-to-blue rim from behind */}
        <directionalLight position={[-3, 2, -4]} intensity={1.6} color="#C9B8FF" />
        <directionalLight position={[3, -1.5, -4]} intensity={1.6} color="#9DB4F5" />
        <Environment resolution={64}>
          <Lightformer form="rect" intensity={2} position={[-1, 3, 4]} scale={[7, 2.4, 1]} />
          <Lightformer form="circle" intensity={1.4} color="#C9B8FF" position={[-4, 1, -2]} scale={3} />
          <Lightformer form="circle" intensity={1.4} color="#9DB4F5" position={[4, -1, -2]} scale={3} />
          <Lightformer form="rect" intensity={0.8} position={[0, -3, 2]} scale={[6, 1, 1]} />
        </Environment>
        <Character mood={mood} dark={dark} />
      </Canvas>
    </div>
  );
}

function useGlowTexture(rgb = "255,255,255") {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, `rgba(${rgb},1)`);
    r.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }, [rgb]);
}

/** "?" in a small brand-gradient bubble (asking). Drawn on a canvas: no font download. */
function useAskTexture() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const lg = g.createLinearGradient(0, 8, 0, 120);
    lg.addColorStop(0, BRAND[0]); lg.addColorStop(0.6, BRAND[1]); lg.addColorStop(1, BRAND[2]);
    g.fillStyle = lg;
    g.beginPath(); g.arc(64, 60, 50, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(40, 98); g.lineTo(30, 124); g.lineTo(62, 106); g.fill();
    g.fillStyle = "#fff";
    g.font = "bold 68px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("?", 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
}

function Character({ mood, dark }: { mood: Mood; dark: boolean }) {
  const { gl } = useThree();
  const root = useRef<THREE.Group>(null!);
  const body = useRef<THREE.Group>(null!);
  const mat = useRef<any>(null);
  const eyes = useRef<THREE.Group>(null!);
  const ovals = useRef<THREE.Group>(null!);
  const happy = useRef<THREE.Group>(null!);
  const smile = useRef<THREE.Mesh>(null!);
  const flat = useRef<THREE.Mesh>(null!);
  const shield = useRef<THREE.Group>(null!);
  const dots = useRef<THREE.Group>(null!);
  const glow = useRef<THREE.Sprite>(null!);
  const glowTex = useGlowTexture();
  const shadowTex = useGlowTexture("40,30,90");
  const askTex = useAskTexture();
  const ask = useRef<THREE.Sprite>(null!);
  const shadow = useRef<THREE.Mesh>(null!);
  const colors = useMemo(() => ({
    tint: Object.fromEntries(Object.entries(TINT).map(([k, v]) => [k, new THREE.Color(v)])) as Record<Mood, THREE.Color>,
    glow: Object.fromEntries(Object.entries(GLOW).map(([k, v]) => [k, new THREE.Color(v)])) as Record<Mood, THREE.Color>,
  }), []);
  const s = useRef({
    tint: new THREE.Color(TINT[mood]), glow: new THREE.Color(GLOW[mood]),
    sx: 1.07, sy: 0.94, distort: 0.3, speed: 1.4, noiseT: 0, eye: 1, mouthX: 1, mouthY: 0.8, lean: 0,
    impulse: 0, happy: 0, flat: 0, shield: 0, dots: 0, ask: 0, dark: dark ? 1 : 0,
    look: new THREE.Vector2(), blinkAt: 2 + Math.random() * 3, blinkStart: -1,
  });
  const pointer = useRef<THREE.Vector2 | null>(null);
  const [burst, setBurst] = useState(false);
  const prev = useRef(mood);

  useEffect(() => {
    if (prev.current === mood) return;
    prev.current = mood;
    s.current.impulse = 1; // squash-and-stretch on every state change
    setBurst(false);
    if (mood === "signed") {
      setBurst(true);
      const t = setTimeout(() => setBurst(false), 1600);
      return () => clearTimeout(t);
    }
  }, [mood]);

  // eyes follow the cursor (relative to where Celia is on the page)
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = gl.domElement.getBoundingClientRect();
      const x = (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2);
      const y = -(e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2);
      pointer.current = new THREE.Vector2(THREE.MathUtils.clamp(x, -1, 1), THREE.MathUtils.clamp(y, -1, 1));
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [gl]);

  useFrame((state, dt) => {
    const st = s.current, t = state.clock.elapsedTime, shape = SHAPE[mood];
    dt = Math.min(dt, 0.05);
    st.tint.lerp(colors.tint[mood], 1 - Math.exp(-L * dt));
    st.glow.lerp(colors.glow[mood], 1 - Math.exp(-L * dt));
    for (const k of ["sx", "sy", "distort", "speed", "eye", "mouthX", "mouthY", "lean"] as const) st[k] = damp(st[k], shape[k], L, dt);
    st.happy = damp(st.happy, mood === "signed" ? 1 : 0, L, dt);
    st.flat = damp(st.flat, mood === "blocked" ? 1 : 0, L, dt);
    st.shield = damp(st.shield, mood === "blocked" ? 1 : 0, L, dt);
    st.dots = damp(st.dots, mood === "thinking" ? 1 : 0, L, dt);
    st.ask = damp(st.ask, mood === "asking" ? 1 : 0, L, dt);
    st.dark = damp(st.dark, dark ? 1 : 0, 5, dt);
    st.impulse = damp(st.impulse, 0, 3.2, dt);
    st.noiseT += dt * st.speed;

    // breathing 1.00 <-> 1.03, gentle float, squash-and-stretch, a happy bounce when signed
    const breath = 1 + 0.015 * (1 + Math.sin(t * (mood === "sleepy" ? 1.0 : 1.7)));
    const wobble = Math.sin(t * 16) * 0.07 * st.impulse;
    body.current.scale.set(st.sx * breath * (1 - wobble), st.sy * breath * (1 + wobble), breath);
    const bounce = st.happy * Math.abs(Math.sin(t * 5.5)) * (0.06 + 0.22 * st.impulse);
    const lift0 = Math.sin(t * 0.9) * 0.06 + bounce;
    root.current.position.y = lift0;
    // contact shadow on the "floor": smaller and lighter as she rises
    shadow.current.scale.set(2.3 - lift0 * 1.2, 0.5 - lift0 * 0.25, 1);
    (shadow.current.material as THREE.MeshBasicMaterial).opacity = (dark ? 0.5 : 0.22) * (1 - lift0 * 1.5);

    // where she looks: cursor, or around while thinking, or toward the content on touch screens
    const look = mood === "thinking" ? new THREE.Vector2(Math.sin(t * 1.4) * 0.8, 0.35 + Math.cos(t * 0.9) * 0.35)
      : pointer.current ?? new THREE.Vector2(mood === "asking" || mood === "blocked" ? -0.6 : -0.25, 0.1);
    st.look.x = damp(st.look.x, look.x, 5, dt);
    st.look.y = damp(st.look.y, look.y, 5, dt);
    root.current.rotation.y = st.look.x * 0.28;
    root.current.rotation.x = -st.look.y * 0.16;
    root.current.rotation.z = st.lean; // asking: leans toward the approval card (to her left)
    root.current.position.x = -st.lean * 0.6;
    // keep the face just above the wobbling surface so the noise never swallows it
    const lift = st.distort * 0.5;
    eyes.current.position.set(st.look.x * 0.07, 0.13 + st.look.y * 0.05, lift);
    smile.current.position.z = 0.97 + lift;
    flat.current.position.z = 0.97 + lift;

    // blink every 3-6 s
    if (t > st.blinkAt) { st.blinkStart = t; st.blinkAt = t + 3 + Math.random() * 3; }
    const bp = st.blinkStart >= 0 ? (t - st.blinkStart) / 0.16 : 1;
    const blink = bp < 1 ? 1 - Math.sin(Math.PI * bp) * 0.92 : 1;
    ovals.current.scale.set(1, st.eye * blink * (1 - st.happy), 1);
    happy.current.scale.setScalar(Math.max(0.001, st.happy));

    smile.current.scale.set(st.mouthX, Math.max(0.001, st.mouthY * (1 - st.flat)), 1);
    flat.current.scale.set(Math.max(0.001, st.flat), 1, 1);

    shield.current.scale.setScalar(Math.max(0.001, 0.7 + 0.3 * st.shield));
    shield.current.visible = st.shield > 0.02;
    shield.current.children.forEach((c: any) => { if (c.material) c.material.opacity = c.userData.o * st.shield; });

    dots.current.visible = st.dots > 0.02;
    dots.current.children.forEach((d, i) => {
      const a = t * 2.2 + (i * Math.PI * 2) / 3;
      d.position.set(Math.cos(a) * 1.35, 0.95 + Math.sin(a * 2) * 0.08, Math.sin(a) * 0.5);
      d.scale.setScalar(st.dots * (0.8 + 0.4 * Math.sin(t * 6 + i)));
    });

    ask.current.visible = st.ask > 0.02;
    ask.current.scale.setScalar(0.62 * st.ask);
    ask.current.position.set(1.05, 1.0 + Math.sin(t * 2.2) * 0.05, 0.4);

    if (mat.current) {
      mat.current.time = st.noiseT;
      mat.current.distort = st.distort;
      mat.current.color.copy(st.tint);
      mat.current.emissive.copy(st.glow);
      mat.current.emissiveIntensity = 0.03 + 0.2 * st.dark;
    }
    const gm = glow.current.material as THREE.SpriteMaterial;
    gm.color.copy(st.glow);
    gm.opacity = 0.14 + 0.36 * st.dark + (mood === "asking" || mood === "blocked" ? 0.12 : 0);
  });

  return (
    <>
    <mesh ref={shadow} position={[0, -1.32, -0.2]} rotation={[-Math.PI / 2.3, 0, 0]}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={shadowTex} transparent depthWrite={false} opacity={0.2} />
    </mesh>
    <group ref={root}>
      <sprite ref={glow} scale={[3.2, 3.2, 1]} position={[0, 0, -1.2]}>
        <spriteMaterial map={glowTex} transparent depthWrite={false} />
      </sprite>
      <group ref={body}>
        <mesh>
          <sphereGeometry args={[1, 96, 96]} />
          <MeshDistortMaterial ref={mat} speed={0} distort={0.3} radius={1} roughness={0.3} metalness={0}
            clearcoat={1} clearcoatRoughness={0.15} sheen={0.6} sheenColor="#D9CCFF" sheenRoughness={0.5}
            iridescence={0.25} iridescenceIOR={1.3} iridescenceThicknessRange={[120, 380]} color={TINT[mood]} />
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
          <group ref={happy}>
            {[-1, 1].map((x) => (
              <mesh key={x} position={[x * 0.29, -0.04, 0.97]}>
                <torusGeometry args={[0.09, 0.022, 10, 28, Math.PI]} />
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

      {/* blocked: a transparent glass shield ring in front of her */}
      <group ref={shield} position={[0, 0, 1.25]}>
        <mesh userData={{ o: 0.55 }}>
          <torusGeometry args={[1.18, 0.045, 16, 96]} />
          <meshPhysicalMaterial color="#B9A8FF" transparent opacity={0} roughness={0.05} clearcoat={1} depthWrite={false} />
        </mesh>
        <mesh userData={{ o: 0.14 }}>
          <circleGeometry args={[1.16, 64]} />
          <meshPhysicalMaterial color="#EDE7FF" transparent opacity={0} roughness={0} depthWrite={false} />
        </mesh>
      </group>

      {/* thinking: three tiny orbiting dots */}
      <group ref={dots}>
        {[0, 1, 2].map((i) => (
          <mesh key={i}><sphereGeometry args={[0.07, 16, 16]} /><meshStandardMaterial color={BRAND[1]} emissive={BRAND[1]} emissiveIntensity={0.5} /></mesh>
        ))}
      </group>

      {/* asking: a small gradient "?" bubble */}
      <sprite ref={ask} position={[1.05, 1, 0.4]}>
        <spriteMaterial map={askTex} transparent depthWrite={false} />
      </sprite>

      {/* signed: a short sparkle burst in the brand colours */}
      {burst && BRAND.map((c) => <Sparkles key={c} count={14} scale={[3.4, 3.4, 2]} size={6} speed={1.2} color={c} opacity={0.95} />)}
    </group>
    </>
  );
}


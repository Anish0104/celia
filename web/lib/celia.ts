// Shared by Celia's 3D character and her 2D fallback, so both are the same character.
export type Mood = "idle" | "thinking" | "asking" | "blocked" | "signed" | "sleepy";

export const MOOD_TEXT: Record<Mood, string> = {
  idle: "calm and breathing slowly",
  thinking: "thinking it through",
  asking: "leaning in to ask for your approval",
  blocked: "blocking an unsafe action behind a glass shield",
  signed: "happy, the plan was signed",
  sleepy: "resting",
};

/** Her pearl body, and the sheen that drifts across it: pale blue -> lilac -> warm peach (20 s loop). */
export const PEARL = "#F7F5FA";
export const SHEEN = ["#CFE0FF", "#E3D5FF", "#FFE1D2"] as const;
export const SHEEN_LOOP_S = 20;

/** Mood tint of the whole body: core colour, rim colour (at her edges) and how much of the pearl it
 *  covers (0 = pure iridescent pearl). Same values in 3D and 2D; blends over TINT_MS. */
export const MOOD_TINT: Record<Mood, { core: string; rim: string; amt: number }> = {
  idle:     { core: PEARL,     rim: PEARL,     amt: 0 },
  thinking: { core: "#A9C4FF", rim: "#DCE8FF", amt: 0.5 },  // cool blue shimmer, pulses slowly
  asking:   { core: "#FFC46E", rim: "#FFE3B8", amt: 0.5 },  // warm amber
  blocked:  { core: "#FF3B30", rim: "#FF8A80", amt: 0.88 }, // red, then back to pearl after ANGRY_MS
  signed:   { core: "#8FE0A9", rim: "#CFF5DA", amt: 0.42 }, // soft green glow
  sleepy:   { core: "#B4AEC4", rim: "#D5CFE3", amt: 0.62 }, // dimmed grey-lilac
};
export const TINT_MS = 400;
/** How long she stays red after blocking something, before fading back to pearl. */
export const ANGRY_MS = 2500;

export function celiaLabel(mood: Mood, tier: number) {
  const rings = tier <= 0 ? "no trust rings yet" : `${tier} trust ring${tier > 1 ? "s" : ""}`;
  return `Celia, ${MOOD_TEXT[mood]}, with ${rings}.`;
}

/** One-off reactions, on top of her mood.
 *  Page-wide (any page code may send them with `celiaCue`; every Celia on the page hears them):
 *  - look: glance at a point on screen (client px), e.g. a money number or the text box being typed in
 *  - attack: shake her head "no" and turn red (also automatic whenever her mood becomes "blocked")
 *  - hop: a happy hop (also automatic whenever her mood becomes "signed")
 *  Sent by her own wrapper: poke (click/tap), spin (double-click), stretch (waking up), idle (look around / bounce). */
export type Cue =
  | { kind: "look"; x: number; y: number; ms?: number }
  | { kind: "attack" } | { kind: "hop" } | { kind: "poke" } | { kind: "spin" } | { kind: "stretch" }
  | { kind: "idle"; what: "look" | "bounce" };

const CUE_EVENT = "celia:cue";
export function celiaCue(cue: Cue) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<Cue>(CUE_EVENT, { detail: cue }));
}
export function onCeliaCue(fn: (cue: Cue) => void) {
  const h = (e: Event) => fn((e as CustomEvent<Cue>).detail);
  window.addEventListener(CUE_EVENT, h);
  return () => window.removeEventListener(CUE_EVENT, h);
}

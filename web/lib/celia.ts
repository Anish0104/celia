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

/** Body tint per mood (pearl white at rest). */
export const TINT: Record<Mood, string> = {
  idle: "#f6f4f1", thinking: "#eef1fb", asking: "#ffe2b3", blocked: "#ffd0d4", signed: "#d6f5e3", sleepy: "#ecebf1",
};
/** Glow colour per mood (used in dark mode and for the halo). */
export const GLOW: Record<Mood, string> = {
  idle: "#cfd8ff", thinking: "#9fb6ff", asking: "#ffb340", blocked: "#ff6961", signed: "#30d158", sleepy: "#a1a1c6",
};
export const RING = "#2997ff";

export function celiaLabel(mood: Mood, tier: number) {
  const rings = tier <= 0 ? "no trust rings yet" : `${tier} trust ring${tier > 1 ? "s" : ""}`;
  return `Celia, ${MOOD_TEXT[mood]}, with ${rings}.`;
}

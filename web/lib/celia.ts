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

/** Body tint per mood: pearl at rest, a faint wash of colour for each mood. */
export const TINT: Record<Mood, string> = {
  idle: "#f4f4f8", thinking: "#eeeffb", asking: "#fff3e2", blocked: "#fbeaee", signed: "#eaf7ef", sleepy: "#efeff4",
};
/** Glow per mood (stronger in dark mode). */
export const GLOW: Record<Mood, string> = {
  idle: "#b9b0ff", thinking: "#8c84f5", asking: "#f7b2fb", blocked: "#e79ab0", signed: "#9be3b5", sleepy: "#b8b8d6",
};
/** The brand gradient's three stops (decorations, sparkles, the shield). */
export const BRAND = ["#F7B2FB", "#786EF1", "#5588FB"] as const;

export function celiaLabel(mood: Mood, tier: number) {
  const rings = tier <= 0 ? "no trust rings yet" : `${tier} trust ring${tier > 1 ? "s" : ""}`;
  return `Celia, ${MOOD_TEXT[mood]}, with ${rings}.`;
}

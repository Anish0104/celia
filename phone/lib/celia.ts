// Celia's moods as the call page names them, and the design's mood classes they map to (app/_ui/Celia.tsx).
import type { Mood as DesignMood } from "../app/_ui/Celia";

export type Mood = "idle" | "thinking" | "asking" | "blocked" | "signed" | "sleepy";
export const toDesign: Record<Mood, DesignMood> = {
  idle: "idle", thinking: "think", asking: "ask", blocked: "block", signed: "boss", sleepy: "idle",
};

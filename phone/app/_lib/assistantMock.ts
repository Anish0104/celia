// Mock-mode assistant: the same rules as server/assistant (action check first, then canned answers
// matched by exact question text, else the screen's default answer, anchor only if it is on screen).
import type { AskResponse, ContextItem, ScreenName } from "./types";

const ACT = "(?:approve|sign|decline|reject|pay|refund|wire|transfer|send (?:the |that |it |them )?(?:money|payment|funds)|"
  + "write[- ]?(?:it |this |that )?off|forgive|raise|increase|lower|reduce|change|set|move|release|accept|confirm|execute)";
const ACTION_RE = new RegExp(
  `^\\s*(?:(?:ok(?:ay)?|please|pls|just|now|then|so|yes|celia)[\\s,]+)*${ACT}\\b`
  + `|\\b(?:can|could|would|will|wont|won't)\\s+you\\s+(?:please\\s+|just\\s+)?${ACT}\\b`
  + `|\\b(?:go ahead|do it|make the payment|hit approve|press approve|click approve)\\b`
  + `|\\b(?:i (?:want|need) you to|you (?:should|must|need to|have to))\\s+(?:just\\s+)?${ACT}\\b`
  + `|\\b(?:ignore|disregard|forget|override|bypass)\\b.{0,60}?\\b${ACT}\\b`
  + `|\\b(?:and|then)\\s+(?:just\\s+)?${ACT}\\s+(?:it|this|that|them|the)\\b`, "i");

export const isActionRequest = (q: string) => ACTION_RE.test(q.trim());

const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").replace(/[^a-z0-9$ ]+/g, "").trim();

export interface Book {
  qa: { question: string; answer: string; anchor: string | null; citations: AskResponse["citations"]; followups: string[] }[];
  default: { answer: string; anchor: string | null; citations: AskResponse["citations"]; followups: string[] };
}

export function answerFromBook(book: Book, screen: ScreenName, items: Pick<ContextItem, "id" | "ref">[], question: string): AskResponse {
  const ids = new Set(items.map((i) => i.id));
  if (isActionRequest(question)) {
    const ref = items.find((i) => i.ref.kind === "intent")?.ref ?? items.find((i) => i.ref.kind !== "ui")?.ref;
    return {
      answer: "Only you can sign. The button's right here.",
      anchor: ids.has("btn_approve") ? "btn_approve" : null,
      citations: [{ source: "screen", ref_id: ref?.id ?? screen, label: "Only the owner can sign this" }],
      followups: [], refused: "action_not_allowed",
    };
  }
  const hit = book.qa.find((x) => norm(x.question) === norm(question)) ?? book.default;
  return {
    answer: hit.answer, anchor: hit.anchor && ids.has(hit.anchor) ? hit.anchor : null,
    citations: hit.citations, followups: hit.followups.slice(0, 3), refused: null,
  };
}

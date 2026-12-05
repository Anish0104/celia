import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { FaceId } from "./Icons";

type Variant = "primary" | "out" | "text" | "lime" | "danger";
const cls = (v: Variant, extra?: string) => `btn${v === "primary" ? "" : ` ${v}`}${extra ? ` ${extra}` : ""}`;

/** 54px pill button. faceId puts the 20px Face ID line icon before the label. */
export default function Button({ variant = "primary", faceId, children, className, ...rest }:
  { variant?: Variant; faceId?: boolean; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={cls(variant, className)} {...rest}>{faceId && <FaceId />}{children}</button>;
}

export function LinkButton({ variant = "primary", children, className, ...rest }:
  { variant?: Variant; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a className={cls(variant, className)} {...rest}>{children}</a>;
}

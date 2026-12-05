import type { HTMLAttributes, ReactNode } from "react";

/** The one dark "metal card" per screen (.iri). */
export default function HeroCard({ children, className = "", ...rest }: { children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return <div className={`iri hero${className ? ` ${className}` : ""}`} {...rest}>{children}</div>;
}

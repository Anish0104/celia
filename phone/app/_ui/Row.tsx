import type { HTMLAttributes, ReactNode } from "react";

/** Label left (grey), value right (500). */
export default function Row({ label, value, ...rest }: { label: ReactNode; value: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return <div className="row" {...rest}><span>{label}</span><span>{value}</span></div>;
}

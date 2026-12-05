// The only icons: inline 1.5px stroke SVGs.
import type { ReactNode } from "react";

function Svg({ size = 20, children, label }: { size?: number; children: ReactNode; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden={label ? undefined : true} role={label ? "img" : undefined} aria-label={label}>
      {children}
    </svg>
  );
}
export const FaceId = ({ size = 20 }: { size?: number }) => (
  <Svg size={size}><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" />
    <path d="M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 15.5c1.4 1.1 3.6 1.1 5 0" /></Svg>);
export const Lock = ({ size = 20 }: { size?: number }) => (
  <Svg size={size}><rect x="5" y="10.5" width="14" height="9.5" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></Svg>);
export const Back = ({ size = 22 }: { size?: number }) => <Svg size={size}><path d="M15 5l-7 7 7 7" /></Svg>;
export const Check = ({ size = 20 }: { size?: number }) => <Svg size={size}><path d="M5 12.5l4.5 4.5L19 7" /></Svg>;
export const Cross = ({ size = 20 }: { size?: number }) => <Svg size={size}><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></Svg>;
export const Mic = ({ size = 28 }: { size?: number }) => (
  <Svg size={size}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></Svg>);
export const Camera = ({ size = 20 }: { size?: number }) => (
  <Svg size={size}><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></Svg>);
export const Home = ({ size = 22 }: { size?: number }) => (
  <Svg size={size}><path d="M4 11l8-6.5 8 6.5V20h-5.5v-5.5h-5V20H4z" /></Svg>);
export const Sun = ({ size = 22 }: { size?: number }) => (
  <Svg size={size}><circle cx="12" cy="12" r="3.8" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" /></Svg>);
export const Shield = ({ size = 22 }: { size?: number }) => (
  <Svg size={size}><path d="M12 3.5l7 2.8v5.2c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6.3z" /><path d="M9 12l2.2 2.2L15.5 10" /></Svg>);
export const Phone = ({ size = 22 }: { size?: number }) => (
  <Svg size={size}><path d="M6.5 3.5h3l1.5 4-2 1.3a10 10 0 0 0 6.2 6.2l1.3-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z" /></Svg>);

// Thin 1.5px stroke icons for the few controls that need one. Decorative: the control carries the label.
import type { ReactNode } from "react";

function Svg({ size = 20, children }: { size?: number; children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.5}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" style={{ display: "block", flex: "none" }}>
      {children}
    </svg>
  );
}

export const Moon = ({ size }: { size?: number }) => <Svg size={size}><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></Svg>;
export const Sun = ({ size }: { size?: number }) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
  </Svg>
);
export const Menu = ({ size }: { size?: number }) => <Svg size={size}><path d="M4 8h16M4 16h16" /></Svg>;
export const Close = ({ size }: { size?: number }) => <Svg size={size}><path d="M6 6l12 12M18 6L6 18" /></Svg>;
export const Arrow = ({ size = 18 }: { size?: number }) => <Svg size={size}><path d="M4 12h15M13 6l6 6-6 6" /></Svg>;
export const Chevron = ({ size = 18 }: { size?: number }) => <Svg size={size}><path d="M9 6l6 6-6 6" /></Svg>;
export const Check = ({ size = 20 }: { size?: number }) => <Svg size={size}><path d="M5 12.5l4.5 4.5L19 7" /></Svg>;
export const Cross = ({ size = 20 }: { size?: number }) => <Svg size={size}><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></Svg>;
export const Mic = ({ size = 28 }: { size?: number }) => (
  <Svg size={size}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></Svg>
);
export const Camera = ({ size = 20 }: { size?: number }) => (
  <Svg size={size}><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></Svg>
);

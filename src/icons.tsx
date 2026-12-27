import type { ReactNode } from "react";

const Svg = ({ children, size = 20 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const Bell = () => (
  <Svg>
    <path d="M2.5 19.2h19l-1.1-2.9H3.6z" />
    <path d="M5 16.2a7 7 0 0 1 14 0" />
    <path d="M12 9.1V6.4M10 6h4" />
    <path d="M8.2 14.2a4.2 4.2 0 0 1 2-2" />
  </Svg>
);

/** The security camera tips down in the overview and levels out while following. */
export const Cam = ({ following }: { following: boolean }) => (
  <Svg>
    <g style={{ transform: `rotate(${following ? 0 : 27}deg)`, transformOrigin: "10px 11px", transition: "transform .5s cubic-bezier(.3,1.4,.5,1)" }}>
      <path d="M3.2 6.6h13.2v7H5.8a2.6 2.6 0 0 1-2.6-2.6z" />
      <path d="m16.4 8.6 4.2-1.5v6l-4.2-1.5" />
      <path d="M6.7 10.1h.01" strokeWidth={2.4} />
    </g>
    <path d="M8.4 14.2v2.2a2.4 2.4 0 0 1-2.4 2.4H3.2M3.2 16.6v4.2" />
  </Svg>
);

export const Move = () => (
  <Svg>
    <path d="M12 2.6v18.8M2.6 12h18.8" />
    <path d="m9.4 5.1 2.6-2.6 2.6 2.6M9.4 18.9l2.6 2.6 2.6-2.6M5.1 9.4 2.5 12l2.6 2.6M18.9 9.4l2.6 2.6-2.6 2.6" />
  </Svg>
);

export const Wand = () => (
  <Svg>
    <path d="M3.4 18.5 18.5 3.4l2.1 2.1L5.5 20.6z" />
    <path d="m14.6 7.3 2.1 2.1" />
    <path d="M6.2 3.6v4.2M4.1 5.7h4.2M18.3 15.2v4.6M16 17.5h4.6M11.2 2.6v2M10.2 3.6h2" />
  </Svg>
);

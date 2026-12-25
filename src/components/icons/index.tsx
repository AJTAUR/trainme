import type { ReactNode, SVGProps } from "react";

/** Small inline-SVG icon set (24x24, stroke based). No icon fonts, no external assets. */
export type IconProps = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number };

function Svg({ size = 24, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const TodayIcon = (p: IconProps) => (
  <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Svg>
);
export const WorkoutsIcon = (p: IconProps) => (
  <Svg {...p}><rect x="4" y="3.5" width="16" height="17" rx="3" /><path d="M8 8.5h8M8 12.5h8M8 16.5h5" /></Svg>
);
export const ProgressIcon = (p: IconProps) => (
  <Svg {...p}><path d="M4 19.5h16" /><path d="M7 16v-4M12 16V7M17 16v-7" /></Svg>
);
export const LibraryIcon = (p: IconProps) => (
  <Svg {...p}><path d="M5 4.5h4v15H5zM10.5 4.5h4v15h-4z" /><path d="m16.5 6.3 3.6-.9 2.2 13.7-3.6.9z" transform="translate(-2 0)" /></Svg>
);
export const SettingsIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 14.5a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h0a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5h0a1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v0a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" />
  </Svg>
);
export const CloseIcon = (p: IconProps) => (
  <Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>
);
export const ChevronRightIcon = (p: IconProps) => (
  <Svg {...p}><path d="m9 5 7 7-7 7" /></Svg>
);
export const ChevronLeftIcon = (p: IconProps) => (
  <Svg {...p}><path d="m15 5-7 7 7 7" /></Svg>
);
export const CheckIcon = (p: IconProps) => (
  <Svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>
);
export const FlameIcon = (p: IconProps) => (
  <Svg {...p} fill="currentColor" strokeWidth={1.2}>
    <path d="M12.5 2.5c.4 3-1.2 4.6-2.7 6.3C8.3 10.5 7 12.1 7 14.5a5 5 0 0 0 10 0c0-1.7-.7-3-1.6-4.1-.3 1-.9 1.7-1.7 1.9.5-3.2-.2-6.5-1.2-9.8Z" />
  </Svg>
);
export const DumbbellIcon = (p: IconProps) => (
  <Svg {...p}><path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" /></Svg>
);
export const CalendarIcon = (p: IconProps) => (
  <Svg {...p}><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></Svg>
);
export const SwapIcon = (p: IconProps) => (
  <Svg {...p}><path d="M5 8h13l-3-3M19 16H6l3 3" /></Svg>
);
export const ListIcon = (p: IconProps) => (
  <Svg {...p}><path d="M9 6.5h11M9 12h11M9 17.5h11" /><circle cx="4.8" cy="6.5" r=".6" /><circle cx="4.8" cy="12" r=".6" /><circle cx="4.8" cy="17.5" r=".6" /></Svg>
);
export const PauseIcon = (p: IconProps) => (
  <Svg {...p} fill="currentColor"><rect x="6.5" y="5" width="3.8" height="14" rx="1.2" /><rect x="13.7" y="5" width="3.8" height="14" rx="1.2" /></Svg>
);
export const PlayIcon = (p: IconProps) => (
  <Svg {...p} fill="currentColor"><path d="M8 5.5v13a.8.8 0 0 0 1.2.7l10-6.5a.8.8 0 0 0 0-1.4l-10-6.5A.8.8 0 0 0 8 5.5Z" /></Svg>
);
export const SkipBackIcon = (p: IconProps) => (
  <Svg {...p}><path d="M6 5v14" /><path d="M19 5.8v12.4a.8.8 0 0 1-1.2.7L9 13.2a1.4 1.4 0 0 1 0-2.4l8.8-5.7A.8.8 0 0 1 19 5.8Z" fill="currentColor" /></Svg>
);
export const DownloadDoneIcon = (p: IconProps) => (
  <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></Svg>
);
export const PlusIcon = (p: IconProps) => (
  <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>
);
export const MoreIcon = (p: IconProps) => (
  <Svg {...p} fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="18.5" cy="12" r="1.7" /></Svg>
);

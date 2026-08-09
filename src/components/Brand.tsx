/**
 * Brand marks and the small icon set, shared by the marketing site and the
 * messenger. Inline SVG rather than an icon package: the product uses about a
 * dozen glyphs, and shipping a library for that is unjustifiable weight.
 */

export function WithraMark({ size = 40 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 44 44"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width={44} height={44} rx={13} fill="#5E5CE6" />
      <path
        d="M12 15.5h13.5a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H18l-4 3.5v-3.5h-2a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3z"
        fill="#fff"
        fillOpacity={0.95}
      />
      <circle cx={31} cy={14} r={4.5} fill="#fff" fillOpacity={0.45} />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span
      className={`text-[0.9375rem] font-semibold tracking-[0.18em] text-ink-900 ${className}`}
    >
      WITHRA
    </span>
  );
}

export function BrandLockup({ size = 32 }: { size?: number }) {
  return (
    <span className="flex items-center gap-2.5">
      <WithraMark size={size} />
      <Wordmark />
    </span>
  );
}

export type IconName =
  | "arrow-left"
  | "arrow-right"
  | "arrow-up"
  | "check"
  | "chevron-right"
  | "close"
  | "compose"
  | "document"
  | "download"
  | "image"
  | "menu"
  | "message"
  | "paperclip"
  | "person"
  | "plus"
  | "search"
  | "trash"
  | "warning";

/** Stroke paths on a 24x24 grid, matched to the mobile icon set. */
const paths: Record<IconName, string[]> = {
  "arrow-left": ["M15 5 8 12l7 7"],
  "arrow-right": ["M9 5l7 7-7 7"],
  "arrow-up": ["M12 19V6", "M6 11.5 12 5.5l6 6"],
  check: ["M5 12.5 9.5 17 19 7"],
  "chevron-right": ["M9.5 6.5 15 12l-5.5 5.5"],
  close: ["M6.5 6.5l11 11", "M17.5 6.5l-11 11"],
  compose: [
    "M4 20h4.5l9-9a2.475 2.475 0 0 0-3.5-3.5l-9 9V20z",
    "M13.5 8.5 15.5 10.5",
  ],
  document: [
    "M13.5 3.5H7a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z",
    "M13.5 3.5v5h5",
  ],
  download: ["M12 4v10", "M7.5 10 12 14.5 16.5 10", "M5 18.5h14"],
  image: [
    "M4.5 5.5h15v13h-15z",
    "M4.5 15.5 9 11l3.5 3.5L15 12l4.5 4.5",
    "M15.25 8.5v.01",
  ],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  message: [
    "M12 4.5c-4.4 0-8 2.9-8 6.5 0 2 1.1 3.8 2.9 5-.2 1-.7 2-1.4 2.8 1.5-.2 2.9-.8 4-1.7 .8.2 1.6.3 2.5.3 4.4 0 8-2.9 8-6.4S16.4 4.5 12 4.5z",
  ],
  paperclip: [
    "M19 11.5l-7.4 7.4a4.1 4.1 0 0 1-5.8-5.8l7.7-7.7a2.75 2.75 0 0 1 3.9 3.9l-7.7 7.7a1.4 1.4 0 0 1-2-2l6.9-6.9",
  ],
  person: [
    "M12 11.5a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5z",
    "M4.75 20c0-3.2 3.25-5.25 7.25-5.25S19.25 16.8 19.25 20",
  ],
  plus: ["M12 5.5v13", "M5.5 12h13"],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M16.2 16.2 20 20"],
  trash: [
    "M4.5 7h15",
    "M9.5 7V4.75h5V7",
    "M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7",
    "M10.5 11v6",
    "M13.5 11v6",
  ],
  warning: ["M12 4.5 21 19.5H3z", "M12 10v4.5", "M12 17.4h.01"],
};

export function Icon({
  name,
  size = 20,
  className = "",
  strokeWidth = 1.75,
}: {
  name: IconName;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {paths[name].map((d, index) => (
        <path key={`${name}-${index}`} d={d} />
      ))}
    </svg>
  );
}

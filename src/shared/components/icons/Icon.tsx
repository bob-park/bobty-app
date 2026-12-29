import cx from 'classnames';

// 24×24 stroke icons, drawn for Bobty.
const PATHS = {
  back: <path d="M15 5l-7 7 7 7" />,
  box: <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  cloud: <path d="M7 18a4 4 0 0 1 0-8 6 6 0 0 1 11 1 3.5 3.5 0 0 1 0 7z" />,
  // The cloud is open where the check or the turning circle sits.
  cloudCheck: (
    <>
      <path d="M10.500 18H7a4 4 0 0 1 0-8 6 6 0 0 1 11 1q1.500 0 2.500 1" />
      <path className="stroke-success" strokeWidth="2.6" d="m13.500 17.500 3.200 3.200 5.800-6.200" />
    </>
  ),
  cloudOff: <path d="M7 18a4 4 0 0 1 0-8 6 6 0 0 1 11 1 3.5 3.5 0 0 1 0 7zM4 4l16 16" />,
  cloudSync: (
    <>
      <path d="M10.500 18H7a4 4 0 0 1 0-8 6 6 0 0 1 11 1q1.500 0 2.500 1" />
      <path
        className="origin-[18.500px_17.500px] motion-safe:animate-spin"
        strokeWidth="2"
        d="M18.500 14a3.500 3.500 0 1 0 3.500 3.500"
      />
    </>
  ),
  code: <path d="m8 7-5 5 5 5M16 7l5 5-5 5" />,
  computer: (
    <>
      <rect x="4" y="4" width="16" height="12" rx="2" />
      <path d="M2 20h20" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 4H4v12" />
    </>
  ),
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
    </>
  ),
  disconnect: <path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-5 5M12 16v5M4 4l16 16" />,
  down: <path d="m6 9 6 6 6-6" />,
  download: <path d="M12 4v11M7 10l5 5 5-5M4 16v4h16v-4" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />,
  expand: <path d="m6 15 6-6 6 6" />,
  eye: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      <path d="M4 3l16 18" />
    </>
  ),
  file: <path d="M6 3h8l4 4v14H6zM14 3v4h4" />,
  folder: <path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  gear: (
    <>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <rect x="14" y="14" width="6" height="6" rx="1" />
    </>
  ),
  history: <path d="M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 8v4.500l3 2" />,
  home: <path d="m3 11 9-8 9 8M5 9.500V20h5v-6h4v6h5V9.500" />,
  import: <path d="M12 4v12M7 11l5 5 5-5M5 20h14" />,
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 9-9M16 7l3 3" />
    </>
  ),
  more: <path strokeWidth="3" d="M5 12h.01M12 12h.01M19 12h.01" />,
  newFile: <path d="M12 21H6V3h8l4 4v5M14 3v4h4M18 15v6M15 18h6" />,
  newFolder: <path d="M12 20H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v3M18 15v6M15 18h6" />,
  log: <path d="M5 5h14M5 10h14M5 15h9M5 20h6" />,
  paste: (
    <>
      <path d="M9 5H6v16h12V5h-3" />
      <rect x="9" y="3" width="6" height="4" rx="1" />
    </>
  ),
  pause: <path d="M9 5v14M15 5v14" />,
  play: <path d="M7 4v16l13-8z" />,
  ports: <path d="M4 8h15l-4-4M20 16H5l4 4" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  left: <path d="M20 12H5M11 6l-6 6 6 6" />,
  pulse: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  redo: <path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7" />,
  right: <path d="M4 12h15M13 6l6 6-6 6" />,
  rows: <path d="M4 6h16M4 12h16M4 18h16" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  server: (
    <>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      <path d="M7 7.5h.01M7 16.5h.01" />
    </>
  ),
  shield: <path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z" />,
  sidebar: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </>
  ),
  sort: <path d="M7 4v16M4 17l3 3 3-3M13 6h7M13 12h5M13 18h3" />,
  /** Turns by itself, see below. */
  spinner: <path d="M12 4a8 8 0 1 0 8 8" />,
  splitDown: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 12h18" />
    </>
  ),
  splitRight: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M12 4v16" />
    </>
  ),
  stop: <rect x="6" y="6" width="12" height="12" rx="1" />,
  terminal: <path d="m5 7 5 5-5 5M13 17h6" />,
  tag: (
    <>
      <path d="M4 4h8l8 8-8 8-8-8z" />
      <path d="M8.500 8.500h.01" />
    </>
  ),
  tools: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
    </>
  ),
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14" />,
  up: <path d="M12 20V5M6 11l6-6 6 6" />,
  upload: <path d="M12 15V4M7 9l5-5 5 5M4 16v4h16v-4" />,
  warning: <path d="M12 3 2 20h20zM12 10v4M12 17h.01" />,
};

export type IconName = keyof typeof PATHS;

/** Decorative. Label the control around it. */
export default function Icon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={cx('block size-4 flex-none', name === 'spinner' && 'motion-safe:animate-spin')}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name]}
    </svg>
  );
}

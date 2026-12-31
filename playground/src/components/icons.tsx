const icon = { viewBox: '0 0 24 24', width: 20, height: 20, 'aria-hidden': true } as const;

export const PlayIcon = () => (
  <svg {...icon}>
    <path
      fill="currentColor"
      d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8Z"
    />
  </svg>
);

export const PauseIcon = () => (
  <svg {...icon}>
    <path fill="currentColor" d="M6 4h4v16H6zM14 4h4v16h-4z" />
  </svg>
);

export const MicrophoneIcon = () => (
  <svg {...icon} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
    <path d="M5 11.500a7 7 0 0 0 14 0M12 18.500V21" />
  </svg>
);

export const FileIcon = () => (
  <svg {...icon} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M6 3h8l4.500 4.500V21H6zM9.500 12.500v4M12.200 11v7M15 13v3" strokeLinecap="round" />
  </svg>
);

export const StopIcon = () => (
  <svg {...icon}>
    <rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" />
  </svg>
);

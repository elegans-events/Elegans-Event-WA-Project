type IconProps = { className?: string; size?: number };

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true as const,
});

export const PhoneIcon = ({ className = "", size = 14 }: IconProps) => (
  <svg {...base(size)} className={className}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" /></svg>
);

export const MailIcon = ({ className = "", size = 14 }: IconProps) => (
  <svg {...base(size)} className={className}><path d="M3 6h18v12H3zM3 7l9 6 9-6" /></svg>
);

export const PinIcon = ({ className = "", size = 14 }: IconProps) => (
  <svg {...base(size)} className={className}><path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11Z" /><circle cx="12" cy="10" r="2.5" /></svg>
);

export const HeartIcon = ({ className = "", size = 14 }: IconProps) => (
  <svg {...base(size)} className={className}><path d="M12 20s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9Z" /></svg>
);

export const StageIcon = ({ className = "", size = 14 }: IconProps) => (
  <svg {...base(size)} className={className}><path d="M3 20h18M6 20V10h12v10M9 10V6h6v4" /></svg>
);

export const GiftIcon = ({ className = "", size = 14 }: IconProps) => (
  <svg {...base(size)} className={className}><path d="M4 8h16v4H4zM6 12v9h12v-9M12 8v13M12 8c-2.5 0-4-1.5-3-3s3-.5 3 3Zm0 0c2.5 0 4-1.5 3-3s-3-.5-3 3Z" /></svg>
);

export const LABEL_ICONS = {
  Weddings: HeartIcon,
  Florals: HeartIcon,
  Corporate: StageIcon,
  Celebration: GiftIcon,
} satisfies Record<string, (props: IconProps) => React.JSX.Element>;

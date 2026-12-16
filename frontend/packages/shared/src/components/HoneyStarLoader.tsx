import React from "react";

interface HoneyStarLoaderProps {
  size?: number;
  label?: string;
}

export const HoneyStarLoader: React.FC<HoneyStarLoaderProps> = ({ size = 40, label }) => {
  return (
    <div className="flex flex-col items-center justify-center gap-3 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        className="hs-loader-hex"
        aria-label={label ?? "加载中"}
      >
        <polygon
          points="32,4 56,18 56,46 32,60 8,46 8,18"
          stroke="var(--accent-honey)"
          strokeWidth="2.5"
          fill="var(--accent-honey-soft)"
        />
        <polygon
          points="32,14 47,23 47,41 32,50 17,41 17,23"
          stroke="var(--accent-star)"
          strokeWidth="1.6"
          strokeDasharray="4 3"
          fill="none"
        />
        <path
          d="M32 20L34.7 29.3L44 32L34.7 34.7L32 44L29.3 34.7L20 32L29.3 29.3L32 20Z"
          fill="var(--accent-honey)"
        />
      </svg>
      {label ? <span className="text-xs tracking-wide text-[var(--text-secondary)]">{label}</span> : null}
    </div>
  );
};

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center">
    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
    </div>
    <p className="text-sm font-medium text-[var(--text-primary)]">{title}</p>
    {description ? (
      <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">{description}</p>
    ) : null}
    {action ? <div className="mt-4">{action}</div> : null}
  </div>
);

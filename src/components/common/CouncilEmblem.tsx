import React from 'react';

interface CouncilEmblemProps {
  logoDataUrl?: string;
  councilName?: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'dark' | 'light';
  className?: string;
}

/**
 * Displays the uploaded official council logo when configured in Settings,
 * or a clean configurable architectural crest placeholder for Thoddoo Council.
 */
export function CouncilEmblem({
  logoDataUrl,
  councilName = 'AA. Thoddoo Council',
  size = 'md',
  variant = 'dark',
  className = '',
}: CouncilEmblemProps) {
  const dims =
    size === 'sm' ? 'h-9 w-9' : size === 'lg' ? 'h-14 w-14' : 'h-10 w-10';

  if (logoDataUrl) {
    return (
      <img
        src={logoDataUrl}
        alt={councilName}
        referrerPolicy="no-referrer"
        className={`${dims} shrink-0 rounded-xl border border-slate-200/30 bg-white object-contain p-1 shadow-xs ${className}`}
      />
    );
  }

  const containerStyle =
    variant === 'light'
      ? 'bg-[#17294B] text-[#009C91] ring-1 ring-[#17294B]/15'
      : 'bg-[#20385F] text-[#009C91] ring-1 ring-white/15';

  return (
    <div
      className={`${dims} flex shrink-0 items-center justify-center rounded-xl ${containerStyle} ${className}`}
      aria-label={councilName}
      title={`${councilName} (configurable in System Settings)`}
    >
      <svg
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={size === 'lg' ? 'h-8 w-8' : 'h-6 w-6'}
        aria-hidden="true"
      >
        <path
          d="M18 3.5L6 8.5V17.5C6 24.9 11.1 31.6 18 33.2C24.9 31.6 30 24.9 30 17.5V8.5L18 3.5Z"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M11.5 23.5H24.5M13 20V14.5M18 20V14.5M23 20V14.5M11 14.5L18 10L25 14.5H11Z"
          stroke="#FFFFFF"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="18" cy="26.8" r="1.4" fill="currentColor" />
      </svg>
    </div>
  );
}

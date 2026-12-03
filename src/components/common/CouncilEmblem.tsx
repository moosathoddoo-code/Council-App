import React from 'react';

interface CouncilEmblemProps {
  logoDataUrl?: string;
  councilName?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function CouncilEmblem({
  logoDataUrl,
  councilName = 'Council Logo',
  size = 'md',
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
        className={`${dims} shrink-0 rounded-lg border border-white/15 bg-white object-cover p-0.5 ${className}`}
      />
    );
  }

  return (
    <div
      className={`${dims} flex shrink-0 items-center justify-center rounded-lg bg-[#0F9D8A]/15 text-[#0F9D8A] ring-1 ring-[#0F9D8A]/35 ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-6 w-6"
      >
        <path
          d="M18 3L5 8.5V17.5C5 25.3 10.55 32.4 18 34C25.45 32.4 31 25.3 31 17.5V8.5L18 3Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M11 23H25M12.5 19.5V14M18 19.5V14M23.5 19.5V14M10.5 14L18 9.5L25.5 14H10.5Z"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

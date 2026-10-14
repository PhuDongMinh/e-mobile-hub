import React from 'react';

export interface AuthHeaderBannerProps {
  title: string;
  subtitle: string;
  portalName?: string;
  className?: string;
}

/**
 * Top header banner for Auth screens.
 * Visual spec: #E7EAE4 gray background, round green "E" logo, dynamic title and subtitle.
 */
export function AuthHeaderBanner({
  title,
  subtitle,
  portalName = 'Student Portal',
  className = '',
}: AuthHeaderBannerProps): React.ReactElement {
  return (
    <div
      className={`w-full h-58 bg-(--color-map-background,#E7EAE4) pt-8 pb-10 px-4 sm:px-6 flex flex-col gap-5.5 transition-colors duration-200 ${className}`.trim()}
    >
      {/* Brand logo & titles row */}
      <div className="flex items-center gap-3">
        {/* Round green logo with black 'E' */}
        <div className="w-11 h-11 bg-(--color-primary-selected,#00DD00) rounded-full flex items-center justify-center shrink-0 shadow-sm">
          <span className="text-[22px] font-semibold text-(--color-ink,#000000) font-['Manrope'] leading-none">
            E
          </span>
        </div>

        {/* Brand identity titles */}
        <div className="flex flex-col justify-center">
          <span className="text-[12px] font-medium text-(--color-ink,#000000) leading-[15.6px] tracking-wider uppercase">
            SMART E-MOBILITY HUB
          </span>
          <span className="text-[12px] font-normal text-(--color-ink-muted,#5B635C)">
            {portalName}
          </span>
        </div>
      </div>

      {/* Screen dynamic headings */}
      <div className="flex flex-col gap-2">
        <h1 className="text-[24px] font-semibold text-(--color-ink,#000000) font-['Manrope'] leading-[28.8px]">
          {title}
        </h1>
        <p className="text-[14px] font-normal text-(--color-ink-muted,#5B635C) leading-relaxed">
          {subtitle}
        </p>
      </div>
    </div>
  );
}

export default AuthHeaderBanner;

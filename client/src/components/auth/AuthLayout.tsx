import React, { PropsWithChildren } from 'react';
import { AuthHeaderBanner } from './AuthHeaderBanner.js';
import { AuthCard } from './AuthCard.js';

export interface AuthLayoutProps extends PropsWithChildren {
  title: string;
  subtitle: string;
  badgeTag: string;
  portalName?: string;
  className?: string;
}

/**
 * Centered responsive wrapper layout for Auth screens.
 * Seamlessly integrates AuthHeaderBanner with AuthCard while solving mobile-first artboard desync.
 */
export function AuthLayout({
  title,
  subtitle,
  badgeTag,
  portalName = 'Student Portal',
  className = '',
  children,
}: AuthLayoutProps): React.ReactElement {
  return (
    <div className="h-full w-full flex flex-col items-center justify-start sm:justify-center p-0 sm:p-6 transition-colors duration-200">
      {/* Centered responsive container (max-w-[420px] on desktop, 100% on mobile) */}
      <div
        className={`w-full max-w-105 flex flex-col sm:rounded-xl sm:shadow-xl sm:overflow-hidden ${className}`.trim()}
      >
        {/* Top Header Banner */}
        <AuthHeaderBanner
          title={title}
          subtitle={subtitle}
          portalName={portalName}
        />

        {/* Floating Auth Card with -mt-6 overlap effect matching Figma */}
        <div className="w-full px-4 pb-8 -mt-10">
          <AuthCard badgeTag={badgeTag}>{children}</AuthCard>
        </div>
      </div>
    </div>
  );
}

export default AuthLayout;

import React from 'react';

export interface AuthNetworkAlertProps {
  message?: string;
  className?: string;
}

/**
 * Figma Screen 3 - Network Disconnection Banner
 * Black rounded banner with a pulsating red status indicator.
 */
export function AuthNetworkAlert({
  message = 'No connection. Check your network and try again.',
  className = '',
}: AuthNetworkAlertProps): React.ReactElement {
  return (
    <div
      className={`w-full bg-(--color-ink,#000000) rounded-xl px-4 py-3 flex items-center gap-2.5 transition-all duration-200 animate-fadeIn ${className}`.trim()}
      role="alert"
    >
      {/* Pulsating red status dot */}
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-(--color-status-unavailable,#C42B2B) opacity-75"></span>
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-(--color-status-unavailable,#C42B2B)"></span>
      </span>

      {/* Alert message */}
      <span className="text-[14px] font-medium text-white leading-[19.6px]">
        {message}
      </span>
    </div>
  );
}

export default AuthNetworkAlert;

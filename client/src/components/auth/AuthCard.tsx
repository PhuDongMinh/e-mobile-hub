import React, { PropsWithChildren } from 'react';

export interface AuthCardProps extends PropsWithChildren {
  badgeTag: string; // "SIGN IN" | "REGISTER"
  className?: string;
}

/**
 * White container card for Auth forms per Figma specification.
 * Features: 24px border radius, 0 8px 24px subtle drop-shadow, 20px padding, uppercase badge tag.
 */
export function AuthCard({
  badgeTag,
  className = '',
  children,
}: AuthCardProps): React.ReactElement {
  return (
    <div
      className={`w-full bg-(--color-surface,#ffffff) rounded-3xl p-5 shadow-[0px_8px_24px_rgba(0,0,0,0.08)] flex flex-col gap-3 transition-all duration-200 border border-(--color-border,#DDE3DA)/40 ${className}`.trim()}
    >
      {/* Category header tag (e.g. "SIGN IN" / "REGISTER") */}
      <div className="text-[12px] font-medium tracking-wider uppercase text-black leading-[15.6px] mb-2 ">
        {badgeTag}
      </div>

      {/* Form slot content */}
      <div className="flex flex-col gap-3 w-full">{children}</div>
    </div>
  );
}

export default AuthCard;

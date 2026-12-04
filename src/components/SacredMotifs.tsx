import React from 'react';

export function BinduMark({
  size = 14,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1" opacity="0.38" />
      <circle cx="12" cy="12" r="3.2" fill="currentColor" />
    </svg>
  );
}

export function LotusDivider({ className = '' }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center gap-3 text-[#A84B2F]/45 ${className}`} aria-hidden="true">
      <span className="h-px flex-1 bg-[#E2DBD0]" />
      <svg width="26" height="16" viewBox="0 0 36 20" fill="none">
        <path
          d="M18 2C15.5 7 15.5 13 18 17C20.5 13 20.5 7 18 2Z"
          stroke="currentColor"
          strokeWidth="1"
        />
        <path
          d="M18 17C13 15.5 9.5 11.5 8 6.5C12.5 8 15.5 11.5 18 17Z"
          stroke="currentColor"
          strokeWidth="1"
        />
        <path
          d="M18 17C23 15.5 26.5 11.5 28 6.5C23.5 8 20.5 11.5 18 17Z"
          stroke="currentColor"
          strokeWidth="1"
        />
        <circle cx="18" cy="10.5" r="1.3" fill="currentColor" />
      </svg>
      <span className="h-px flex-1 bg-[#E2DBD0]" />
    </div>
  );
}

export function PeepalLeafGlyph({
  size = 18,
  filled = false,
  className = '',
}: {
  size?: number;
  filled?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M12 2.2C10.9 5.3 6.2 7.6 5.2 12.6C4.4 16.6 7.4 19.6 12 19.8C16.6 19.6 19.6 16.6 18.8 12.6C17.8 7.6 13.1 5.3 12 2.2Z"
        fill={filled ? 'currentColor' : 'none'}
        fillOpacity={filled ? 0.18 : 0}
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <path
        d="M12 4.5V21.8M12 10.5L8.6 8.6M12 13.6L8 11.8M12 11.8L15.4 9.8M12 15L15.8 13.2"
        stroke="currentColor"
        strokeWidth="1.05"
        strokeLinecap="round"
        opacity="0.75"
      />
    </svg>
  );
}

export function BodhiBudGlyph({
  state = 'dormant',
  size = 18,
  className = '',
}: {
  state?: 'dormant' | 'bud' | 'bloom';
  size?: number;
  className?: string;
}) {
  if (state === 'bloom') {
    return <PeepalLeafGlyph size={size} filled className={className} />;
  }
  if (state === 'bud') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M12 4C9.2 7.8 8 11.5 9.2 15.2C10 17.4 11 18.5 12 19C13 18.5 14 17.4 14.8 15.2C16 11.5 14.8 7.8 12 4Z"
          fill="currentColor"
          fillOpacity="0.2"
          stroke="currentColor"
          strokeWidth="1.4"
        />
        <circle cx="12" cy="12.5" r="2.1" fill="currentColor" />
        <path d="M12 19V21.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle
        cx="12"
        cy="12"
        r="6.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeDasharray="2.5 2.5"
        opacity="0.65"
      />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" opacity="0.5" />
    </svg>
  );
}

export function GoogleLogoSvg() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="block w-full h-full"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

/** Bespoke football tactical SVG icons shared across Team Planner surfaces (zero AI sparkles). */

export function DoctorSuggestIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M10 2.2 16.5 4.8v4.9c0 3.9-2.6 6.8-6.5 8.1-3.9-1.3-6.5-4.2-6.5-8.1V4.8L10 2.2Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="7.4" cy="12.2" r="1.35" fill="currentColor" />
      <path
        d="M8.5 11.1 12.7 7M10.1 7h2.6v2.6"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Bespoke tactical clipboard / formation icon for the GW Plan tab (`خطة الجولة`). */
export function GwPlanTacticalIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="3.2"
        y="3.2"
        width="13.6"
        height="14.2"
        rx="2.4"
        stroke="currentColor"
        strokeWidth="1.55"
      />
      <path
        d="M7.2 3.2V2.6A1.2 1.2 0 0 1 8.4 1.4h3.2a1.2 1.2 0 0 1 1.2 1.2v.6"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
      <circle cx="7.3" cy="8.2" r="1.15" fill="currentColor" />
      <circle cx="12.7" cy="8.2" r="1.15" fill="currentColor" />
      <path
        d="M7.3 13.4c1.3-1.4 4.1-1.4 5.4 0"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M11.1 11.9h1.9v1.9"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

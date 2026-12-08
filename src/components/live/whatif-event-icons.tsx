"use client";

import { cn } from "@/lib/utils";

export type WhatIfEventIconKind =
  | "goal"
  | "assist"
  | "cs"
  | "bonus"
  | "defcon"
  | "saves"
  | "pen_save"
  | "mins60"
  | "yc"
  | "rc"
  | "conc"
  | "og"
  | "pen_miss";

export function WhatIfEventIcon({
  kind,
  cancelled = false,
  className,
}: {
  kind: WhatIfEventIconKind;
  cancelled?: boolean;
  className?: string;
}) {
  const baseClass = cn("size-4 shrink-0", className);

  switch (kind) {
    case "goal":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <circle cx="12" cy="12" r="9.25" className="stroke-current" strokeWidth="1.8" />
          <polygon
            points="12,7.3 15.8,10.1 14.3,14.5 9.7,14.5 8.2,10.1"
            className="fill-current"
          />
          <path
            d="M12 7.3V3.1M15.8 10.1L19.8 8.8M14.3 14.5L17 18.7M9.7 14.5L7 18.7M8.2 10.1L4.2 8.8"
            className="stroke-current"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-danger"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );

    case "assist":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <path
            d="M4 17.5C6.5 11.5 11.5 8 18.5 8"
            className="stroke-current"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M14.8 4.8L19.2 8L15 11.6"
            className="stroke-current"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="5.5" cy="18" r="2.2" className="fill-current" />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-danger"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );

    case "cs":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <path
            d="M12 3L19.5 6.2V11.8C19.5 16.5 16.2 19.8 12 21.2C7.8 19.8 4.5 16.5 4.5 11.8V6.2L12 3Z"
            className="stroke-current"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {cancelled ? (
            <path
              d="M9 9.5L15 15.5M15 9.5L9 15.5"
              className="stroke-current"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M8.8 12.2L11 14.4L15.4 9.8"
              className="stroke-current"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      );

    case "bonus":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <path
            d="M12 3.2L14.5 8.4L20.2 9.2L16.1 13.2L17.1 18.8L12 16.1L6.9 18.8L7.9 13.2L3.8 9.2L9.5 8.4L12 3.2Z"
            className="fill-gold/30 stroke-current"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-danger"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );

    case "defcon":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <rect
            x="3.5"
            y="5.5"
            width="17"
            height="13"
            rx="2"
            className="stroke-current"
            strokeWidth="1.8"
          />
          <path
            d="M3.5 10H20.5M3.5 14.5H20.5M9.2 5.5V10M14.8 5.5V10M12 10V14.5M9.2 14.5V18.5M14.8 14.5V18.5"
            className="stroke-current"
            strokeWidth="1.5"
          />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-danger"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );

    case "saves":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <path
            d="M7 11.5V6.5C7 5.7 7.6 5 8.4 5C9.2 5 9.8 5.7 9.8 6.5V10.5M9.8 10.5V5.4C9.8 4.6 10.4 4 11.2 4C12 4 12.6 4.6 12.6 5.4V10.5M12.6 10.5V6C12.6 5.2 13.2 4.6 14 4.6C14.8 4.6 15.4 5.2 15.4 6V10.8M15.4 10.8V7.4C15.4 6.6 16 6 16.8 6C17.6 6 18.2 6.6 18.2 7.4V13.8C18.2 17.5 15.6 20 12.2 20C9 20 6.6 17.8 5.5 14.8L4.6 12.3C4.3 11.5 4.8 10.7 5.6 10.5C6.3 10.4 7 10.8 7 11.5Z"
            className="stroke-current"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-danger"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );

    case "pen_save":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <path
            d="M3.5 18.5V7.5C3.5 6.4 4.4 5.5 5.5 5.5H18.5C19.6 5.5 20.5 6.4 20.5 7.5V18.5"
            className="stroke-current"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="12" cy="13.5" r="3.6" className="stroke-current" strokeWidth="1.7" />
          <path
            d="M10.4 13.6L11.5 14.7L13.8 12.3"
            className="stroke-current"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-danger"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );

    case "mins60":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <circle cx="12" cy="13" r="7.5" className="stroke-current" strokeWidth="1.8" />
          <path
            d="M9.5 3.5H14.5M12 13V9.2M12 13L15 14.6"
            className="stroke-current"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "yc":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <rect
            x="6.5"
            y="3.5"
            width="11"
            height="16.5"
            rx="2.2"
            transform="rotate(-7 12 12)"
            className="fill-gold stroke-navy/35"
            strokeWidth="1.4"
          />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-pitch-strong"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );

    case "rc":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <rect
            x="6.5"
            y="3.5"
            width="11"
            height="16.5"
            rx="2.2"
            transform="rotate(-7 12 12)"
            className="fill-danger stroke-white/50"
            strokeWidth="1.3"
          />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-pitch-strong"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );

    case "conc":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <path
            d="M12 3L19.2 6V11.8C19.2 16.3 16 19.6 12 21C8 19.6 4.8 16.3 4.8 11.8V6L12 3Z"
            className="stroke-current"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M12.6 6.2L10.3 11.2H13.6L11.2 16.6"
            className="stroke-current"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-pitch-strong"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );

    case "og":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <circle cx="12" cy="12" r="8.8" className="stroke-current" strokeWidth="1.8" />
          <path
            d="M15.5 9.5L8.5 14.5M8.5 14.5V10.6M8.5 14.5H12.4"
            className="stroke-current"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-pitch-strong"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );

    case "pen_miss":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={baseClass}>
          <path
            d="M3.5 18.5V7.5C3.5 6.4 4.4 5.5 5.5 5.5H18.5C19.6 5.5 20.5 6.4 20.5 7.5V18.5"
            className="stroke-current"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M9.5 11L14.5 16M14.5 11L9.5 16"
            className="stroke-current"
            strokeWidth="2"
            strokeLinecap="round"
          />
          {cancelled ? (
            <line
              x1="4"
              y1="20"
              x2="20"
              y2="4"
              className="stroke-pitch-strong"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : null}
        </svg>
      );
  }
}

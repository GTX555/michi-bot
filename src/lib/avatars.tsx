import React from "react";
import type { AvatarShape, BotStatus } from "../types";

export const AVATAR_SHAPES: { id: AvatarShape; label: string }[] = [
  { id: "michi", label: "Michi" },
  { id: "clover", label: "Clover" },
  { id: "orb", label: "Orb" },
  { id: "hex", label: "Hex" },
  { id: "spark", label: "Spark" },
  { id: "diamond", label: "Diamond" },
  { id: "cube", label: "Cube" },
  { id: "ghost", label: "Spirit" },
];

export const ACCENT_COLORS: { hex: string; name: string }[] = [
  { hex: "#22D3EE", name: "Cyan" },
  { hex: "#A78BFA", name: "Violet" },
  { hex: "#34D399", name: "Emerald" },
  { hex: "#FB923C", name: "Amber" },
  { hex: "#FB7185", name: "Rose" },
  { hex: "#38BDF8", name: "Sky" },
  { hex: "#A3E635", name: "Lime" },
  { hex: "#E4E4E7", name: "Silver" },
];

function renderShapeGlyph(shape: string): React.ReactNode {
  switch (shape) {
    case "michi":
      return (
        <g>
          <path
            d="M5.5 11.5L6.3 5.2L10.3 8.2C11.4 7.9 12.6 7.9 13.7 8.2L17.7 5.2L18.5 11.5C19.1 12.8 19.2 14.5 18.4 16.1C17.3 18.2 14.9 19.3 12 19.3C9.1 19.3 6.7 18.2 5.6 16.1C4.8 14.5 4.9 12.8 5.5 11.5Z"
            fill="currentColor"
          />
          <rect x="8.2" y="11.6" width="7.6" height="3.2" rx="1.6" fill="#0B0B0F" />
          <circle cx="10.2" cy="13.2" r="0.95" fill="currentColor" />
          <circle cx="13.8" cy="13.2" r="0.95" fill="currentColor" />
        </g>
      );
    case "clover":
      return (
        <g fill="currentColor">
          <circle cx="9.2" cy="9.2" r="3.6" />
          <circle cx="14.8" cy="9.2" r="3.6" />
          <circle cx="9.2" cy="14.8" r="3.6" />
          <circle cx="14.8" cy="14.8" r="3.6" />
          <circle cx="12" cy="12" r="2.2" fill="#0B0B0F" />
        </g>
      );
    case "hex":
      return (
        <g>
          <polygon
            points="12,3.8 19.1,7.9 19.1,16.1 12,20.2 4.9,16.1 4.9,7.9"
            fill="currentColor"
          />
          <polygon
            points="12,8 15.5,10 15.5,14 12,16 8.5,14 8.5,10"
            fill="#0B0B0F"
          />
        </g>
      );
    case "spark":
      return (
        <path
          d="M12 3.2L14.2 9.8L20.8 12L14.2 14.2L12 20.8L9.8 14.2L3.2 12L9.8 9.8L12 3.2Z"
          fill="currentColor"
        />
      );
    case "diamond":
      return (
        <g>
          <path
            d="M12 3.6L20.4 12L12 20.4L3.6 12L12 3.6Z"
            fill="currentColor"
          />
          <circle cx="12" cy="12" r="2.6" fill="#0B0B0F" />
        </g>
      );
    case "cube":
      return (
        <g fill="currentColor">
          <path d="M12 3.8L19 7.8V16.2L12 20.2L5 16.2V7.8L12 3.8Z" opacity="0.28" />
          <path
            d="M12 3.8L19 7.8L12 11.8L5 7.8L12 3.8ZM5 9.2L11.2 12.8V19.6L5 16V9.2ZM19 9.2V16L12.8 19.6V12.8L19 9.2Z"
          />
        </g>
      );
    case "ghost":
      return (
        <g>
          <path
            d="M12 4.2C8.1 4.2 5.4 7.1 5.4 11V19.2L8.2 17.3L10.3 19.2L12 17.3L13.7 19.2L15.8 17.3L18.6 19.2V11C18.6 7.1 15.9 4.2 12 4.2Z"
            fill="currentColor"
          />
          <circle cx="9.8" cy="11.2" r="1.2" fill="#0B0B0F" />
          <circle cx="14.2" cy="11.2" r="1.2" fill="#0B0B0F" />
        </g>
      );
    case "orb":
    default:
      return (
        <g>
          <circle cx="12" cy="12" r="7.5" fill="currentColor" />
          <path
            d="M7.8 12C9.3 9.5 14.7 9.5 16.2 12"
            stroke="#0B0B0F"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
        </g>
      );
  }
}

export const BotAvatar: React.FC<{
  shape: string;
  color: string;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  status?: BotStatus | string;
}> = ({ shape, color, size = "md", status }) => {
  const dims = {
    xs: "w-6 h-6 rounded-lg",
    sm: "w-8 h-8 rounded-xl",
    md: "w-9 h-9 rounded-xl",
    lg: "w-11 h-11 rounded-2xl",
    xl: "w-14 h-14 rounded-2xl",
  }[size];

  const iconDims = {
    xs: "w-4 h-4",
    sm: "w-5 h-5",
    md: "w-5 h-5",
    lg: "w-7 h-7",
    xl: "w-9 h-9",
  }[size];

  const isActive = status && status !== "idle";
  const statusColor =
    status === "awaiting_approval"
      ? "#F59E0B"
      : status === "running"
      ? "#34D399"
      : "#22D3EE";

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center border ${dims}`}
      style={{
        color,
        backgroundColor: `${color}16`,
        borderColor: `${color}38`,
      }}
    >
      <svg viewBox="0 0 24 24" className={iconDims} aria-hidden="true">
        {renderShapeGlyph(shape)}
      </svg>
      {isActive && (
        <span
          className="status-pulse absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2"
          style={{
            backgroundColor: statusColor,
            color: statusColor,
            borderColor: "var(--bg-sidebar)",
          }}
        />
      )}
    </div>
  );
};

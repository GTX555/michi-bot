import React from "react";
import type { AvatarShape, BotStatus } from "../types";

import classicImg from "../assets/michi/classic.png";
import noirImg from "../assets/michi/noir.png";
import shadesImg from "../assets/michi/shades.png";
import pixelImg from "../assets/michi/pixel.png";
import coderImg from "../assets/michi/coder.png";
import bossImg from "../assets/michi/boss.png";
import sketchImg from "../assets/michi/sketch.png";
import filmImg from "../assets/michi/film.png";

export const MICHI_LOGO = classicImg;

export const MICHI_VARIANTS: { id: AvatarShape; label: string; src: string }[] = [
  { id: "classic", label: "Classic", src: classicImg },
  { id: "noir", label: "Noir", src: noirImg },
  { id: "shades", label: "Shades", src: shadesImg },
  { id: "pixel", label: "Pixel", src: pixelImg },
  { id: "coder", label: "Studio", src: coderImg },
  { id: "boss", label: "Boss", src: bossImg },
  { id: "sketch", label: "Ink", src: sketchImg },
  { id: "film", label: "Film", src: filmImg },
];

export const DEFAULT_ACCENT = "#F4F4F6";

export function getMichiSrc(variant?: string): string {
  const found = MICHI_VARIANTS.find((v) => v.id === variant);
  return found ? found.src : classicImg;
}

export const BotAvatar: React.FC<{
  shape: string;
  color?: string;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  status?: BotStatus | string;
  interactive?: boolean;
}> = ({ shape, size = "md", status, interactive = false }) => {
  const dims = {
    xs: "w-6 h-6 rounded-lg",
    sm: "w-8 h-8 rounded-xl",
    md: "w-9 h-9 rounded-xl",
    lg: "w-12 h-12 rounded-2xl",
    xl: "w-16 h-16 rounded-2xl",
  }[size];

  const isActive = status && status !== "idle";
  const statusColor =
    status === "awaiting_approval"
      ? "#F59E0B"
      : status === "running"
      ? "#E4E4E7"
      : "#FFFFFF";

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden border transition-transform duration-200 ${
        interactive ? "group-hover:scale-105" : ""
      } ${dims}`}
      style={{
        borderColor: "var(--border-strong)",
        backgroundColor: "var(--bg-elevated)",
      }}
    >
      <img
        src={getMichiSrc(shape)}
        alt="Michi"
        draggable={false}
        className="h-full w-full object-cover select-none"
      />
      {isActive && (
        <span
          className="status-pulse absolute bottom-0.5 right-0.5 h-2.5 w-2.5 rounded-full border-2"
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

import React from "react";

export type ModelBrand =
  | "openai"
  | "anthropic"
  | "gemini"
  | "xai"
  | "deepseek"
  | "meta"
  | "ollama"
  | "openrouter"
  | "lmstudio"
  | "agy"
  | "generic";

export function detectModelBrand(model?: string | null, providerKind?: string | null): ModelBrand {
  const m = (model || "").toLowerCase();
  const p = (providerKind || "").toLowerCase();

  if (m.includes("claude") || p === "anthropic") return "anthropic";
  if (m.includes("gemini") || m.includes("orchestrator") || p === "gemini") return "gemini";
  if (m.includes("gpt") || m.startsWith("o1") || m.startsWith("o3") || m.startsWith("o4") || p === "openai") return "openai";
  if (m.includes("grok") || p === "xai") return "xai";
  if (m.includes("deepseek")) return "deepseek";
  if (m.includes("llama") || m.includes("meta-")) return "meta";
  if (p === "agy" || p === "agy-cli") return "agy";
  if (p === "ollama") return "ollama";
  if (p === "openrouter") return "openrouter";
  if (p === "lmstudio") return "lmstudio";
  return "generic";
}

export const ModelLogo: React.FC<{
  model?: string | null;
  providerKind?: string | null;
  size?: number;
  className?: string;
}> = ({ model, providerKind, size = 14, className = "" }) => {
  const brand = detectModelBrand(model, providerKind);

  switch (brand) {
    case "openai":
      // Official OpenAI geometric 6-petal knot
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 4.98 4.18a5.98 5.98 0 0 0-4 2.9 6.05 6.05 0 0 0 .74 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.51 2.9A5.98 5.98 0 0 0 13.26 24a6.06 6.06 0 0 0 5.77-4.21 5.99 5.99 0 0 0 4-2.9 6.06 6.06 0 0 0-.75-7.07ZM13.26 22.43a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.8.8 0 0 0 .39-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.06v5.58a4.5 4.5 0 0 1-4.49 4.49ZM3.6 18.3a4.47 4.47 0 0 1-.54-3.01l.14.08 4.78 2.76a.77.77 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.06L9.74 19.95a4.5 4.5 0 0 1-6.14-1.65ZM2.34 7.9A4.49 4.49 0 0 1 4.71 5.93V11.6a.77.77 0 0 0 .39.68l5.81 3.35-2.02 1.17a.08.08 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.34 7.87Zm16.6 3.86-5.83-3.37 2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.49 4.49 0 0 1-.68 8.1v-5.68a.79.79 0 0 0-.4-.68Zm2.01-3.02-.14-.09-4.77-2.78a.78.78 0 0 0-.79 0L9.41 9.23V6.9a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.68 4.66ZM8.31 12.86l-2.02-1.16a.08.08 0 0 1-.04-.06V6.07a4.5 4.5 0 0 1 7.38-3.45l-.14.08-4.78 2.76a.8.8 0 0 0-.39.68l-.01 6.72Zm1.1-2.37L12 9l2.6 1.5v3L12 15l-2.6-1.5v-3Z" />
        </svg>
      );

    case "anthropic":
      // Official Claude radial starburst
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M12 2.2c.55 0 1 .45 1 1v4.15l2.93-2.93a1 1 0 1 1 1.42 1.42L14.41 8.77l4.02-1.08a1 1 0 1 1 .52 1.93L14.93 10.7l3.6 2.08a1 1 0 1 1-1 1.73l-3.6-2.08 1.08 4.02a1 1 0 1 1-1.93.52L12 12.95V17.1a1 1 0 1 1-2 0v-4.15l-2.93 2.93a1 1 0 0 1-1.42-1.42l2.94-2.93-4.02 1.08a1 1 0 0 1-.52-1.93L8.07 9.6 4.47 7.52a1 1 0 1 1 1-1.73l3.6 2.08L8 3.85a1 1 0 0 1 1.93-.52L11 7.35V3.2c0-.55.45-1 1-1Z" />
        </svg>
      );

    case "gemini":
      // Official Google Gemini 4-point sparkle
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M12 1.5C12.3 7.1 16.9 11.7 22.5 12C16.9 12.3 12.3 16.9 12 22.5C11.7 16.9 7.1 12.3 1.5 12C7.1 11.7 11.7 7.1 12 1.5Z" />
        </svg>
      );

    case "xai":
      // Official xAI / Grok diagonal slash mark
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M3.5 4.2h3.9l5.2 7.2L18.1 4.2h2.4l-6.7 8.8 7 9.8h-3.9l-5.6-7.8-6 7.8H2.9l7.2-9.4L3.5 4.2Z" />
        </svg>
      );

    case "deepseek":
      // DeepSeek crisp fin emblem
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M19.8 7.5c-1.8 0-3.5.9-4.5 2.4-.9-1.9-2.8-3.4-5.4-3.7-.7-.1-1.2.6-.9 1.2.8 1.5.7 3.2-.2 4.5-1.5-.3-3.1.2-4.2 1.4-1.4 1.5-1.4 3.8.1 5.3 1.6 1.6 4.4 2.1 7.6 1.6 4.2-.7 7.5-3.8 8.3-7.8.4-1.9.1-3.6-.8-4.9Zm-8.5 7.4a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Z" />
        </svg>
      );

    case "meta":
      // Official Meta infinity loop
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M6.8 16.5c-2.3 0-3.8-1.7-3.8-4.1 0-2.9 1.9-5.4 4.3-5.4 2.1 0 3.5 1.8 4.7 4.2 1.2-2.4 2.6-4.2 4.7-4.2 2.4 0 4.3 2.5 4.3 5.4 0 2.4-1.5 4.1-3.8 4.1-2.2 0-3.7-2-5.2-4.8-1.5 2.8-3 4.8-5.2 4.8Z" />
        </svg>
      );

    case "ollama":
      // Ollama minimalist llama silhouette
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M8.5 3.2c.6 0 1.1.5 1.2 1.1l.2 2.1c.7-.2 1.4-.3 2.1-.3s1.4.1 2.1.3l.2-2.1c.1-.6.6-1.1 1.2-1.1s1.1.5 1.1 1.1l-.1 3c1.2 1.1 1.9 2.7 1.9 4.5v5.2c0 2.1-1.7 3.8-3.8 3.8H9.4c-2.1 0-3.8-1.7-3.8-3.8v-5.2c0-1.8.7-3.4 1.9-4.5l-.1-3c0-.6.5-1.1 1.1-1.1Zm1.3 8.1a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm4.4 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm-2.2 3c-.9 0-1.6.5-1.6 1.2 0 .6.7 1.1 1.6 1.1s1.6-.5 1.6-1.1c0-.7-.7-1.2-1.6-1.2Z" />
        </svg>
      );

    case "openrouter":
      // OpenRouter routing arrows mark
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M4 12h6l4-5h6" />
          <path d="M17 4l3 3-3 3" />
          <path d="M10 12l4 5h6" />
          <path d="M17 14l3 3-3 3" />
        </svg>
      );

    case "lmstudio":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">
          <rect x="3.5" y="4.5" width="17" height="15" rx="3.5" />
          <path d="M8 9.5v5h3M13.5 14.5v-5l2 2.6 2-2.6v5" />
        </svg>
      );

    case "agy":
      // Antigravity delta spark
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M12 2.8L20.5 20.5h-3.6l-1.9-4.1H9l-1.9 4.1H3.5L12 2.8Zm0 6.3-1.9 4.4h3.8L12 9.1Z" />
        </svg>
      );

    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="2.5" fill="currentColor" />
        </svg>
      );
  }
};

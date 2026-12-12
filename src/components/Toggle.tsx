import React from "react";

interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  size?: "sm" | "md";
  ariaLabel?: string;
}

export const Toggle: React.FC<ToggleProps> = ({
  checked,
  onChange,
  disabled = false,
  size = "md",
  ariaLabel,
}) => {
  const isSm = size === "sm";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 focus:outline-none disabled:cursor-not-allowed disabled:opacity-45 ${
        isSm ? "h-[18px] w-[32px]" : "h-[20px] w-[36px]"
      }`}
      style={{
        backgroundColor: checked ? "var(--accent)" : "var(--bg-elevated)",
        borderColor: checked ? "transparent" : "var(--border-strong)",
      }}
    >
      <span
        className={`pointer-events-none inline-block rounded-full shadow-xs transition-transform duration-150 ${
          isSm ? "h-[12px] w-[12px]" : "h-[14px] w-[14px]"
        }`}
        style={{
          backgroundColor: checked ? "var(--accent-fg)" : "var(--text-secondary)",
          transform: checked
            ? isSm
              ? "translateX(16px)"
              : "translateX(18px)"
            : "translateX(2px)",
        }}
      />
    </button>
  );
};

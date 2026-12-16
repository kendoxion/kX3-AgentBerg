import React from "react";

interface GlassSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  size?: "sm" | "md";
  label?: string;
}

/**
 * Tactile Liquid Glass toggle switch matching specular frosted bevel pill design.
 */
export const GlassSwitch: React.FC<GlassSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  size = "sm",
  label,
}) => {
  const isSm = size === "sm";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`kx-switch ${checked ? "is-on" : ""} ${isSm ? "h-[20px] w-[36px]" : "h-[24px] w-[44px]"}`}
    >
      <span
        className={`kx-switch-knob ${isSm ? "h-[14px] w-[14px]" : "h-[18px] w-[18px]"}`}
        style={{
          transform: checked
            ? `translateX(${isSm ? 16 : 20}px)`
            : "translateX(0px)",
        }}
      />
    </button>
  );
};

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
      className={`kx-glass-switch ${checked ? "is-on" : ""} ${isSm ? "h-[22px] w-[40px]" : "h-[26px] w-[48px]"}`}
    >
      <span
        className={`kx-glass-switch-knob ${isSm ? "h-[16px] w-[16px]" : "h-[20px] w-[20px]"}`}
        style={{
          transform: checked
            ? `translateX(${isSm ? 18 : 22}px)`
            : "translateX(0px)",
        }}
      />
    </button>
  );
};

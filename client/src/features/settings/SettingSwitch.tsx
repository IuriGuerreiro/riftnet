import { useId } from "react";

import { Switch } from "@/components/ui/switch";

export function SettingSwitch({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <label className="flex cursor-pointer items-center gap-4 py-3 text-sm">
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        <span id={id} className="mt-0.5 block text-[13px] text-muted-foreground">
          {hint}
        </span>
      </span>
      <Switch
        aria-label={label}
        aria-describedby={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </label>
  );
}

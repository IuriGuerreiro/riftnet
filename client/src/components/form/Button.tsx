import type { ComponentProps } from "react";

import { Button as UiButton } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const VARIANT = {
  primary: "default",
  secondary: "secondary",
  ghost: "ghost",
  danger: "destructive",
} as const;

const SIZE = { sm: "sm", md: "default", lg: "lg" } as const;

export type ButtonProps = Omit<ComponentProps<"button">, "type"> & {
  type?: "button" | "submit" | "reset";
  variant?: keyof typeof VARIANT;
  size?: keyof typeof SIZE;
  block?: boolean;
};

export function Button({
  variant = "primary",
  size = "md",
  block = false,
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <UiButton
      type={type}
      variant={VARIANT[variant]}
      size={SIZE[size]}
      className={cn(
        variant === "primary" && "bg-brand-fill hover:bg-brand-fill/85",
        block && "w-full",
        className,
      )}
      {...props}
    />
  );
}

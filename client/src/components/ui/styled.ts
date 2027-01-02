import { type ComponentProps, createElement, type ElementType } from "react";

import { cn } from "@/lib/utils";

export function styled<T extends ElementType>(Primitive: T, slot: string, ...classes: string[]) {
  return function Styled(props: ComponentProps<T>) {
    const { className, ...rest }: { className?: string } = props;
    return createElement(Primitive, {
      "data-slot": slot,
      className: classes.length ? cn(...classes, className) : className,
      ...rest,
    });
  };
}

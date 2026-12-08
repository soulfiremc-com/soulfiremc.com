"use client";

import { cva } from "class-variance-authority";

// Hover and pressed fills for every variant except chip-tinted, whose caller
// passes the pressed tint. Variant classes come later so they win in cn().
const mutedStates =
  "hover:bg-muted hover:text-foreground aria-pressed:bg-muted data-pressed:bg-muted";

const toggleVariants = cva(
  "group/toggle inline-flex items-center justify-center gap-1 rounded-lg text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: `${mutedStates} bg-transparent`,
        outline: `${mutedStates} border border-input bg-transparent hover:bg-muted`,
        // Round filter chip. Pressed chips switch to the primary color.
        chip: `${mutedStates} bg-muted text-muted-foreground hover:bg-muted/80 data-pressed:bg-primary data-pressed:text-primary-foreground data-pressed:ring-2 data-pressed:ring-primary data-pressed:ring-offset-2 data-pressed:ring-offset-background`,
        // Round filter chip. Callers pass the pressed tint as className, so this
        // variant sets no pressed fill of its own.
        "chip-tinted":
          "bg-muted text-muted-foreground not-data-pressed:hover:bg-muted/80 not-data-pressed:hover:text-foreground data-pressed:ring-2 data-pressed:ring-current data-pressed:ring-offset-2 data-pressed:ring-offset-background",
        // Round rating button. Pressed icons fill in.
        rating: `${mutedStates} rounded-full bg-transparent data-pressed:[&_svg]:fill-current`,
      },
      size: {
        default:
          "h-8 min-w-8 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        sm: "h-7 min-w-7 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 min-w-9 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
      },
    },
    compoundVariants: [
      {
        variant: ["chip", "chip-tinted"],
        className: "rounded-full px-3 py-1.5 text-xs",
      },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export { toggleVariants };

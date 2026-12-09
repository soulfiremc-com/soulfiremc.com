import { cva, type VariantProps } from "class-variance-authority";
"use client";

import { cn } from "cn";
import * as React from "react";

function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div
      data-slot="table-container"
      className="relative w-full overflow-x-auto"
    >
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  );
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  );
}



function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted",
        className,
      )}
      {...props}
    />
  );
}

// Numeric columns align right and use digits of equal width, so values
// line up down the column.
const tableColumnVariants = cva("", {
  variants: {
    variant: {
      default: "",
      numeric: "text-right tabular-nums",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

function TableHead({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"th"> & VariantProps<typeof tableColumnVariants>) {
  return (
    <th
      data-slot="table-head"
      data-variant={variant}
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        tableColumnVariants({ variant }),
        className,
      )}
      {...props}
    />
  );
}

function TableCell({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"td"> & VariantProps<typeof tableColumnVariants>) {
  return (
    <td
      data-slot="table-cell"
      data-variant={variant}
      className={cn(
        "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        tableColumnVariants({ variant }),
        className,
      )}
      {...props}
    />
  );
}



export { Table, TableBody, TableCell, TableHead, TableHeader, TableRow };

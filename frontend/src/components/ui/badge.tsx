import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide transition-colors",
  {
    variants: {
      variant: {
        emerald: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
        cyan: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:border-cyan-400/35 dark:bg-cyan-400/12 dark:text-cyan-300",
        amber: "border-amber-500/40 bg-amber-500/14 text-amber-800 dark:text-amber-300",
        indigo: "border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300",
        red: "border-red-500/40 bg-red-500/14 text-red-700 dark:text-red-300",
        secondary: "border-border bg-secondary text-secondary-foreground",
        outline: "border-border bg-transparent text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  }
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

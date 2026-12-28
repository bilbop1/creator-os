import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 active:scale-[0.97] cursor-pointer select-none min-h-11",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90",
        emerald: "bg-emerald-600 text-white shadow-xs hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400",
        "emerald-soft": "bg-emerald-600/12 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 border border-emerald-600/35 dark:border-emerald-500/35 hover:bg-emerald-600/20",
        cyan: "bg-sky-600 text-white shadow-xs hover:bg-sky-500 dark:bg-sky-400 dark:text-zinc-950 dark:hover:bg-sky-300",
        "cyan-soft": "bg-sky-600/12 text-sky-800 dark:bg-sky-400/15 dark:text-sky-300 border border-sky-600/35 dark:border-sky-400/35 hover:bg-sky-600/20",
        amber: "bg-amber-500 text-zinc-950 shadow-xs hover:bg-amber-400",
        "amber-soft": "bg-amber-500/14 text-amber-800 dark:text-amber-300 border border-amber-500/40 hover:bg-amber-500/22",
        indigo: "bg-indigo-600 text-white shadow-xs hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400",
        "indigo-soft": "bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/35 hover:bg-indigo-500/20",
        outline: "border border-border bg-card text-foreground hover:bg-accent hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground border border-border hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground text-muted-foreground",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
      },
      size: {
        default: "px-4 py-2.5",
        sm: "min-h-11 px-3.5 py-2 text-xs",
        lg: "min-h-12 px-5 py-3 text-sm",
        icon: "h-11 w-11 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = "Button";

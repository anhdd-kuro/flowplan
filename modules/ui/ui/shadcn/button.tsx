"use client";
// shadcn/ui's Button (style base-nova, on Base UI) for new fork UI
// (docs/research/tailwind-v4.md §8, unit U3); upstream code keeps its
// `button`/`icon-button` classes. Adapted to the fork's theme
// (modules/ui/ui/tailwind.css):
// - no class-variance-authority: the variants are two lookup tables, the
//   classes joined by cn;
// - the theme's colours instead of opacity modifiers (`bg-primary/80` mixes in
//   oklab, the app mixes in srgb): the hover of the primary button is
//   --primary-hover, of the quiet ones --hover, the focus ring ring-soft;
// - type and radius on the app's scale (text-md, rounded-control);
// - padding, gap, background and border always set: under the utilities the
//   old CSS's `button` reset still applies (padding 6px, gap 7px, a --hover
//   background under the pointer), and a utility only wins for what it sets.
// Restyling from outside is limited by shadcn/no-restyle (.oxlintrc.json):
// layout, mt-* and w-full; size and variant come from the props.
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cn } from "@/modules/ui/cn";

const BASE =
  "group/button inline-flex shrink-0 items-center justify-center rounded-control border border-transparent bg-clip-padding py-0 text-md font-medium whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring-soft disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:size-4";

const VARIANTS = {
  default: "bg-primary text-primary-foreground hover:bg-primary-hover",
  outline: "border-border bg-background hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent",
  secondary: "bg-secondary text-secondary-foreground hover:bg-accent aria-expanded:bg-accent",
  ghost: "bg-transparent hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent",
  destructive: "bg-destructive text-destructive-foreground",
  link: "bg-transparent text-primary underline-offset-4 hover:underline",
} as const;

const SIZES = {
  default: "h-8 gap-1.5 px-2.5",
  sm: "h-7 gap-1 px-2",
  lg: "h-9 gap-1.5 px-3",
  icon: "size-8 p-0",
  "icon-sm": "size-7 p-0",
} as const;

export type ButtonVariant = keyof typeof VARIANTS;
export type ButtonSize = keyof typeof SIZES;

export interface ButtonVariantProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

// The classes of a button of this variant and size, for an element that is
// not a <Button> (a link that looks like one).
export function buttonVariants({ variant = "default", size = "default", className }: ButtonVariantProps = {}): string {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}

export interface ButtonProps extends Omit<ButtonPrimitive.Props, "className"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

// Base UI writes type="button"; a native <button> without a type submits its
// form, and so does this one (an explicit type stays; not on a non-button element).
export function Button({ className, variant = "default", size = "default", type, ...props }: ButtonProps) {
  const own = type ?? (props.nativeButton === false ? undefined : "submit");
  return <ButtonPrimitive data-slot="button" type={own} className={buttonVariants({ variant, size, className })} {...props} />;
}

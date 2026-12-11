import { cn } from "@/modules/ui/cn";

// Keep percentage widths and fixed SVG geometry so rounded ends stay circular.
export function ShareBar({ share, className, alert }: { share: number; className?: string; alert?: boolean }) {
  return (
    <svg className={cn("col-span-full block", className)} width="100%" height="6" aria-hidden>
      <rect width="100%" height="6" rx="3" className="fill-chart-grid" />
      <rect width={`${Math.max(1.5, Math.min(100, share * 100))}%`} height="6" rx="3" className={alert ? "fill-figures-alert dark:fill-figures-alert-dark" : "fill-chart-accent"} />
    </svg>
  );
}

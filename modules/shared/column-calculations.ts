import { rollupAggregates } from "@/modules/shared/rollup-aggregates";

export const columnCalculations = rollupAggregates.filter(
  (value) => value !== "show_original" && value !== "show_unique",
);

export type ColumnCalculation = (typeof columnCalculations)[number];

export type CalculationChoice = ColumnCalculation | "none";

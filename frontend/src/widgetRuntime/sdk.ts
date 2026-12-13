import { useState } from "react";

export function useWidgetState<T>(initialValue: T | (() => T)) {
  return useState<T>(initialValue);
}

export {
  Button,
  Callout,
  Controls,
  MathText,
  Metric,
  MetricRow,
  NumberInput,
  Panel,
  Prediction,
  Select,
  Slider,
  Toggle,
} from "./controls";
export { Plot2D } from "./plot";
export type { Plot2DProps, PlotGuide, PlotMarker, PlotPoint, PlotSeries } from "./plot";
export {
  MAX_TICKS_PER_TURN,
  WidgetBudgetError,
  __tick,
  clamp,
  formatNumber,
  klDivergence,
  linspace,
  mean,
  range,
  resetTickBudget,
  softmax,
  sum,
} from "./math";

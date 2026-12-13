/**
 * Pathiel Widget SDK v1 (`@pathiel/widget`)
 * Authoritative TypeScript contract for agent- and web-authored sandboxed widgets.
 * Export names and component prop contracts are verified against `sdk.ts` and
 * enforced at compile time by `backend/src/widget_compiler.rs`.
 */

import type { Dispatch, ReactNode, SetStateAction } from "react";

/** Props injected into every widget's default-exported React component. */
export interface WidgetEntryProps<P extends Record<string, unknown> = Record<string, unknown>> {
  /** Merged default_props (from the widget definition) and per-embed props (from ```widget). */
  props: P;
  /** Increments whenever the learner clicks Reset. */
  resetKey: number;
}

/** Alias for React.useState for widget-local state. */
export declare function useWidgetState<T>(
  initialValue: T | (() => T)
): [T, Dispatch<SetStateAction<T>>];

// ---------- Layout & controls ----------

export interface PanelProps {
  title?: string;
  subtitle?: string;
  children: ReactNode;
}
export declare function Panel(props: PanelProps): ReactNode;

export interface ControlsProps {
  children: ReactNode;
}
export declare function Controls(props: ControlsProps): ReactNode;

export interface SliderProps {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (next: number) => void;
  unit?: string;
  formatValue?: (v: number) => string;
}
export declare function Slider(props: SliderProps): ReactNode;

export interface NumberInputProps {
  label: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
}
export declare function NumberInput(props: NumberInputProps): ReactNode;

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (next: string) => void;
}
export declare function Select(props: SelectProps): ReactNode;

export interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}
export declare function Toggle(props: ToggleProps): ReactNode;

export interface ButtonProps {
  variant?: "primary" | "secondary";
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}
export declare function Button(props: ButtonProps): ReactNode;

export interface MetricRowProps {
  children: ReactNode;
}
export declare function MetricRow(props: MetricRowProps): ReactNode;

export interface MetricProps {
  label: string;
  value: string | number;
  tone?: "default" | "ink" | "ok" | "alert";
  detail?: string;
}
export declare function Metric(props: MetricProps): ReactNode;

export interface CalloutProps {
  title?: string;
  tone?: "info" | "ok" | "warn";
  children: ReactNode;
}
export declare function Callout(props: CalloutProps): ReactNode;

export interface PredictionOption {
  id: string;
  label: string;
}

/** Interactive prediction-before-reveal prompt (activity/exposure only, never graded mastery). */
export interface PredictionProps {
  prompt: string;
  options: PredictionOption[];
  selected: string | null;
  onSelect: (id: string) => void;
  reveal?: boolean;
  feedback?: ReactNode;
}
export declare function Prediction(props: PredictionProps): ReactNode;

export interface MathTextProps {
  /** LaTeX expression rendered via KaTeX. */
  math: string;
  /** Render as centered display equation when true (default: false). */
  display?: boolean;
}
export declare function MathText(props: MathTextProps): ReactNode;

// ---------- 2D SVG plotting ----------

export interface PlotPoint {
  x: number;
  y: number;
}

export interface PlotSeries {
  id: string;
  /** Shown in the legend when provided. */
  label?: string;
  points: PlotPoint[];
  /** Default: "line". */
  kind?: "line" | "scatter";
  /** Dashed stroke for line series. */
  dashed?: boolean;
}

export interface PlotGuide {
  value: number;
  label?: string;
}

export interface PlotMarker {
  x: number;
  y: number;
  label?: string;
}

export interface Plot2DProps {
  series: PlotSeries[];
  xDomain?: [number, number];
  yDomain?: [number, number];
  xLabel?: string;
  yLabel?: string;
  xLines?: PlotGuide[];
  yLines?: PlotGuide[];
  markers?: PlotMarker[];
  /** SVG viewport height in px, clamped to 160..600 (default: 240). */
  height?: number;
}
export declare function Plot2D(props: Plot2DProps): ReactNode;

// ---------- Numerical & statistical helpers ----------

export declare function clamp(value: number, min: number, max: number): number;
export declare function linspace(start: number, end: number, count: number): number[];
export declare function range(start: number, end: number, step?: number): number[];
export declare function formatNumber(value: number, digits?: number): string;
export declare function sum(values: readonly number[]): number;
export declare function mean(values: readonly number[]): number;
export declare function softmax(logits: readonly number[]): number[];
/** Computes KL(p || q) = sum(p_i * ln(p_i / q_i)) in nats; returns Infinity if p_i > 0 and q_i <= 0. */
export declare function klDivergence(p: readonly number[], q: readonly number[]): number;

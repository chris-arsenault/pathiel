export const MAX_TICKS_PER_TURN = 500_000;

export class WidgetBudgetError extends Error {
  constructor(message = "Widget execution budget exceeded (possible infinite loop)") {
    super(message);
    this.name = "WidgetBudgetError";
  }
}

let tickCount = 0;
let resetScheduled = false;

export function resetTickBudget(): void {
  tickCount = 0;
  resetScheduled = false;
}

export function __tick(): void {
  if (!resetScheduled) {
    resetScheduled = true;
    queueMicrotask(resetTickBudget);
  }
  tickCount += 1;
  if (tickCount > MAX_TICKS_PER_TURN) {
    resetTickBudget();
    throw new WidgetBudgetError();
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function linspace(start: number, end: number, count: number): number[] {
  const n = Math.max(0, Math.floor(count));
  if (n === 0) {
    return [];
  }
  if (n === 1) {
    return [start];
  }
  const step = (end - start) / (n - 1);
  return Array.from({ length: n }, (_, i) => start + i * step);
}

export function range(start: number, end: number, step = 1): number[] {
  if (step === 0 || !Number.isFinite(step)) {
    return [];
  }
  const out: number[] = [];
  const cap = 10_000;
  if (step > 0) {
    for (let x = start; x < end && out.length < cap; x += step) {
      out.push(x);
    }
  } else {
    for (let x = start; x > end && out.length < cap; x += step) {
      out.push(x);
    }
  }
  return out;
}

export function formatNumber(value: number, digits = 3): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  const abs = Math.abs(value);
  if (abs !== 0 && (abs < 1e-4 || abs >= 1e6)) {
    return value.toExponential(digits);
  }
  return Number(value.toFixed(digits)).toString();
}

export function sum(values: readonly number[]): number {
  let total = 0;
  for (const v of values) {
    total += v;
  }
  return total;
}

export function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : sum(values) / values.length;
}

export function softmax(logits: readonly number[]): number[] {
  if (logits.length === 0) {
    return [];
  }
  const peak = Math.max(...logits);
  const exps = logits.map((x) => Math.exp(x - peak));
  const denom = sum(exps);
  return exps.map((e) => e / denom);
}

export function klDivergence(p: readonly number[], q: readonly number[]): number {
  const n = Math.min(p.length, q.length);
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const pi = p[i];
    const qi = q[i];
    if (pi <= 0) {
      continue;
    }
    if (qi <= 0) {
      return Number.POSITIVE_INFINITY;
    }
    total += pi * Math.log(pi / qi);
  }
  return total;
}

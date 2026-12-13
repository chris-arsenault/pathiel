import { useId, useMemo, type ChangeEvent, type ReactNode } from "react";
import katex from "katex";
import DOMPurify from "dompurify";
import { formatNumber } from "./math";

export function Panel({
  title,
  subtitle,
  children,
}: {
  title?: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section className="pw-panel">
      {(title || subtitle) && (
        <header className="pw-panel-head">
          {title && <h3 className="pw-panel-title">{title}</h3>}
          {subtitle && <p className="pw-panel-sub">{subtitle}</p>}
        </header>
      )}
      <div className="pw-panel-body">{children}</div>
    </section>
  );
}

export function Controls({ children }: { children: ReactNode }) {
  return <div className="pw-controls">{children}</div>;
}

export function Slider({
  label,
  min,
  max,
  step = 0.01,
  value,
  onChange,
  unit,
  formatValue,
}: {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (next: number) => void;
  unit?: string;
  formatValue?: (v: number) => string;
}) {
  const id = useId();
  const display = formatValue ? formatValue(value) : formatNumber(value, 3);
  const handle = (e: ChangeEvent<HTMLInputElement>) => onChange(Number(e.target.value));
  return (
    <div className="pw-field">
      <div className="pw-field-head">
        <label className="pw-label" htmlFor={id}>
          {label}
        </label>
        <span className="pw-value">
          {display}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>
      <input
        id={id}
        type="range"
        className="pw-range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={handle}
      />
    </div>
  );
}

export function NumberInput({
  label,
  value,
  onChange,
  min,
  max,
  step = 0.1,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const id = useId();
  const handle = (e: ChangeEvent<HTMLInputElement>) => {
    const parsed = Number(e.target.value);
    if (Number.isFinite(parsed)) {
      onChange(parsed);
    }
  };
  return (
    <label className="pw-field" htmlFor={id}>
      <span className="pw-label">{label}</span>
      <input
        id={id}
        type="number"
        className="pw-input"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={handle}
      />
    </label>
  );
}

export function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (next: string) => void;
}) {
  const id = useId();
  const handle = (e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value);
  return (
    <label className="pw-field" htmlFor={id}>
      <span className="pw-label">{label}</span>
      <select id={id} className="pw-select" value={value} onChange={handle}>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const id = useId();
  const handle = (e: ChangeEvent<HTMLInputElement>) => onChange(e.target.checked);
  return (
    <label className="pw-toggle" htmlFor={id}>
      <input id={id} type="checkbox" checked={checked} onChange={handle} />
      <span>{label}</span>
    </label>
  );
}

export function Button({
  variant = "secondary",
  disabled,
  onClick,
  children,
}: {
  variant?: "primary" | "secondary";
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`pw-btn pw-btn-${variant}`}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function MetricRow({ children }: { children: ReactNode }) {
  return <div className="pw-metrics">{children}</div>;
}

export function Metric({
  label,
  value,
  tone = "default",
  detail,
}: {
  label: string;
  value: string | number;
  tone?: "default" | "ink" | "ok" | "alert";
  detail?: string;
}) {
  return (
    <div className={`pw-metric pw-tone-${tone}`}>
      <span className="pw-metric-label">{label}</span>
      <span className="pw-metric-value">{String(value)}</span>
      {detail && <span className="pw-metric-detail">{detail}</span>}
    </div>
  );
}

export function Callout({
  title,
  tone = "info",
  children,
}: {
  title?: string;
  tone?: "info" | "ok" | "warn";
  children: ReactNode;
}) {
  return (
    <div className={`pw-callout pw-callout-${tone}`}>
      {title && <div className="pw-callout-title">{title}</div>}
      <div className="pw-callout-body">{children}</div>
    </div>
  );
}

export function Prediction({
  prompt,
  options,
  selected,
  onSelect,
  reveal,
  feedback,
}: {
  prompt: string;
  options: { id: string; label: string }[];
  selected: string | null;
  onSelect: (id: string) => void;
  reveal?: boolean;
  feedback?: ReactNode;
}) {
  return (
    <div className="pw-prediction">
      <p className="pw-prediction-prompt">{prompt}</p>
      <div className="pw-prediction-options" role="radiogroup" aria-label={prompt}>
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={selected === opt.id}
            className={`pw-choice${selected === opt.id ? " active" : ""}`}
            onClick={() => onSelect(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
      {reveal && feedback && <div className="pw-prediction-feedback">{feedback}</div>}
    </div>
  );
}

export function MathText({ math, display = false }: { math: string; display?: boolean }) {
  const html = useMemo(() => {
    const rendered = katex.renderToString(math, {
      displayMode: display,
      throwOnError: false,
      strict: "ignore",
    });
    return DOMPurify.sanitize(rendered);
  }, [display, math]);
  if (display) {
    return <div className="pw-math-display" dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return <span className="pw-math-inline" dangerouslySetInnerHTML={{ __html: html }} />;
}

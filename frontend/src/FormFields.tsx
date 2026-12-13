import { type ReactNode } from "react";
import { ErrorMessage } from "./components";
import type { StudioIndex } from "./authoringIndex";
import type { Identity } from "./formState";

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/** A labelled control group (segmented choices) that is not a single form control. */
export function FieldGroup({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  required = false,
  placeholder,
  hint,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  type?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <input
        type={type}
        required={required}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  rows = 4,
  required = false,
  hint,
  code = false,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  rows?: number;
  required?: boolean;
  hint?: string;
  code?: boolean;
}) {
  return (
    <Field label={label} hint={hint}>
      <textarea
        className={code ? "code" : ""}
        required={required}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function IdentityFields({ identity, index }: { identity: Identity; index: StudioIndex }) {
  if (!identity.isNew) {
    return null;
  }
  return (
    <div className="identity">
      {index.collections.length > 1 && (
        <SelectField
          label="Collection"
          value={identity.collection}
          options={index.collections.map((c) => ({ value: c.id, label: c.title }))}
          onChange={identity.setCollection}
        />
      )}
      <details className="disclosure">
        <summary>
          Identifier <code>{identity.id}</code>
        </summary>
        <TextField
          label="Custom identifier"
          value={identity.override}
          onChange={identity.setOverride}
          placeholder={identity.id}
          hint="Permanent once saved. Lowercase letters, digits and - _ . : / only."
        />
      </details>
    </div>
  );
}

export function EditorFooter({
  label,
  pending,
  error,
  rationale,
  onRationale,
}: {
  label: string;
  pending: boolean;
  error: string | null;
  rationale?: string;
  onRationale?: (next: string) => void;
}) {
  return (
    <footer className="editor-footer">
      <ErrorMessage error={error} />
      <div className="editor-footer-row">
        {onRationale && (
          <input
            className="grow"
            aria-label="Change note"
            placeholder="Change note (optional): why this revision?"
            value={rationale ?? ""}
            onChange={(e) => onRationale(e.target.value)}
          />
        )}
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {label}
        </button>
      </div>
    </footer>
  );
}

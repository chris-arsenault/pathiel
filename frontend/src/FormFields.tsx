import { Badge, ErrorMessage } from "./components";

export function TextField({
  label,
  value,
  onChange,
  required = false,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label>
      {label}
      <input
        type={type}
        required={required}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  rows = 4,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  rows?: number;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      <textarea
        required={required}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function FormFooter({
  label,
  pending,
  error,
  saved,
}: {
  label: string;
  pending: boolean;
  error: string | null;
  saved: string;
}) {
  return (
    <>
      <ErrorMessage error={error} />
      <button type="submit" className="button primary" disabled={pending}>
        {label}
      </button>
      {saved && (
        <div className="inline-result" role="status">
          <Badge tone="success">Saved</Badge> {saved}
        </div>
      )}
    </>
  );
}

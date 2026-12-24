interface FieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}

/** Label, control and message. Give the control `id` and `aria-describedby={`${id}-note`}`. */
export default function Field({ id, label, hint, error, className, children }: FieldProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium">
        {label}
      </label>
      {children}
      {(error ?? hint) && (
        <p id={`${id}-note`} className={error ? 'text-error mt-1 text-xs' : 'text-muted mt-1 text-xs'}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export const CONTROL =
  'border-base-300 bg-card text-base-content placeholder:text-muted w-full rounded-xl border px-3 aria-invalid:border-error';

/** For a box around a borderless input: shows the usual focus ring on the box. */
export const FOCUS_RING =
  'has-[input:focus-visible]:outline-primary has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-3';

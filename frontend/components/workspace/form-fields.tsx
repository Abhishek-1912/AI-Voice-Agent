import { cn } from '@/lib/utils'

const control =
  'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30'

export function Field({
  label,
  name,
  required,
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string }) {
  return (
    <label className={cn('flex flex-col gap-1.5 text-sm', className)}>
      <span className="text-muted-foreground">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </span>
      <input name={name} required={required} className={control} {...props} />
    </label>
  )
}

export function SelectField({
  label,
  name,
  options,
  defaultValue,
  className,
  onChange,
}: {
  label: string
  name: string
  options: readonly string[]
  defaultValue?: string
  className?: string
  onChange?: (value: string) => void
}) {
  return (
    <label className={cn('flex flex-col gap-1.5 text-sm', className)}>
      <span className="text-muted-foreground">{label}</span>
      <select name={name} defaultValue={defaultValue} className={control} onChange={onChange && ((e) => onChange(e.target.value))}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  )
}

export function FormStatus({ state }: { state: { ok: boolean; error?: string; message?: string } }) {
  if (state.error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error}
      </p>
    )
  if (state.message)
    return (
      <p role="status" className="text-sm text-primary">
        {state.message}
      </p>
    )
  return null
}

import { useId, useState } from 'react'

export const labelClass = 'text-[11px] font-semibold uppercase tracking-wide text-fg-subtle'

export function Toggle(props: { label: string; checked: boolean; disabled: boolean; onChange(checked: boolean): void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.checked)}
        className="size-4 accent-accent"
      />
      {props.label}
    </label>
  )
}

interface TextFieldProps {
  label: string
  value: string
  placeholder?: string
  disabled: boolean
  /** Shown under the field while the text is acceptable. */
  hint?: string
  /** Why the text cannot be sent, or null when it can. */
  check?(text: string): string | null
  className?: string
  onCommit(text: string): void
}

/**
 * While being edited the field shows what was typed; otherwise it shows the real value. Enter or
 * leaving the field applies the text, unless `check` objects to it.
 */
export function TextField({ label, value, placeholder, disabled, hint, check, className, onCommit }: TextFieldProps) {
  const id = useId()
  const [typed, setTyped] = useState<string | null>(null)
  const text = typed ?? value
  const problem = typed === null ? null : (check?.(typed) ?? null)
  const commit = () => {
    setTyped(null)
    if (typed !== null && typed !== value && problem === null) onCommit(typed)
  }
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={problem !== null}
        aria-describedby={`${id}-hint`}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        className={`h-8 rounded-md border border-border bg-surface-0 px-2 text-sm aria-invalid:border-danger disabled:opacity-60 ${className ?? 'w-56'}`}
      />
      <p id={`${id}-hint`} className={`text-[11px] ${problem ? 'text-danger' : 'text-fg-subtle'}`}>
        {problem ?? hint ?? ''}
      </p>
    </div>
  )
}

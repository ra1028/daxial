import { useMemo, useState } from 'react'
import {
  findKeycode,
  KEY_CATEGORIES,
  KEYCODES,
  type KeyCategory,
  MODIFIERS,
  splitModifiers,
  withModifiers,
} from '../keys/keycodes'

interface Props {
  value: number
  disabled?: boolean
  onChange(value: number): void
}

const matches = (query: string) => {
  const needle = query.trim().toLowerCase()
  return (names: string[], label: string) =>
    label.toLowerCase().includes(needle) || names.some((name) => name.toLowerCase().includes(needle))
}

/**
 * A key such as "!" already carries Shift. Its own modifiers stay with it;
 * the toggles add to them.
 */
export function KeycodePicker({ value, disabled, onChange }: Props) {
  const exact = findKeycode(value)
  const base = exact ?? findKeycode(splitModifiers(value).usage)
  const baseValue = base?.value ?? splitModifiers(value).usage
  const extraMods = splitModifiers(value).mods & ~splitModifiers(baseValue).mods

  const [category, setCategory] = useState<KeyCategory>(base?.category ?? 'Letters')
  const [query, setQuery] = useState('')
  const visible = useMemo(() => {
    if (query.trim() === '') return KEYCODES.filter((keycode) => keycode.category === category)
    const match = matches(query)
    return KEYCODES.filter((keycode) => match(keycode.names, keycode.label))
  }, [category, query])

  const emit = (nextBase: number, mods: number) =>
    onChange(withModifiers(nextBase, splitModifiers(nextBase).mods | mods))

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search keys"
          aria-label="Search keys"
          className="h-8 w-44 rounded-md border border-border bg-surface-0 px-2 text-sm"
        />
        <div className="flex flex-wrap gap-1" role="group" aria-label="Modifiers">
          {MODIFIERS.map((modifier) => {
            const implied = (splitModifiers(baseValue).mods & modifier.bit) !== 0
            const active = implied || (extraMods & modifier.bit) !== 0
            return (
              <button
                key={modifier.bit}
                type="button"
                title={modifier.name}
                aria-label={modifier.name}
                aria-pressed={active}
                disabled={disabled || implied}
                onClick={() => emit(baseValue, extraMods ^ modifier.bit)}
                className={`h-8 rounded-md border px-2 text-xs ${
                  active ? 'border-ink bg-ink text-white' : 'border-border bg-surface-0 text-fg-muted'
                } disabled:opacity-60`}
              >
                {modifier.short}
              </button>
            )
          })}
        </div>
      </div>

      {query.trim() === '' && (
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Key categories">
          {KEY_CATEGORIES.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={name === category}
              onClick={() => setCategory(name)}
              className={`rounded-full px-2.5 py-1 text-xs ${
                name === category ? 'bg-ink text-white' : 'bg-ink-soft text-fg-muted hover:text-fg'
              }`}
            >
              {name}
            </button>
          ))}
        </div>
      )}

      <div className="flex max-h-44 flex-wrap content-start gap-1 overflow-y-auto" role="group" aria-label="Key choices">
        {visible.map((keycode) => (
          <button
            key={keycode.value}
            type="button"
            title={keycode.names.join(', ')}
            aria-pressed={keycode.value === baseValue}
            disabled={disabled}
            onClick={() => emit(keycode.value, extraMods)}
            className={`h-9 min-w-9 rounded-md border px-2 font-mono text-xs shadow-key ${
              keycode.value === baseValue
                ? 'border-accent bg-accent text-white'
                : 'border-border bg-keycap-idle hover:border-border-strong'
            } disabled:opacity-60`}
          >
            {keycode.label}
          </button>
        ))}
        {visible.length === 0 && <p className="text-sm text-fg-subtle">No key matches “{query}”.</p>}
      </div>
    </div>
  )
}

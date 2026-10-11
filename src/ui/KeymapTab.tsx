import { useState } from 'react'
import type { ConnectedKeyboard, KeyboardStore } from '../app/keyboard-store'
import { BindingEditor } from './BindingEditor'
import { describeContext, layerLabels } from './context'
import { KeyboardView } from './KeyboardView'

interface Props {
  keyboard: ConnectedKeyboard
  store: KeyboardStore
  busy: boolean
}

export function KeymapTab({ keyboard, store, busy }: Props) {
  const layers = layerLabels(keyboard)
  const [layerId, setLayerId] = useState(layers[0]?.id ?? 0)
  const [selected, setSelected] = useState<number | null>(null)

  const layer = keyboard.keymap.layers.find((candidate) => candidate.id === layerId) ?? keyboard.keymap.layers[0]
  const keys = keyboard.layouts.layouts[keyboard.layouts.activeLayoutIndex]?.keys ?? []
  const binding = selected === null ? undefined : layer?.bindings[selected]
  if (!layer) return <p className="p-6 text-sm text-fg-muted">This keyboard reports no layers.</p>

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Layers" className="flex w-44 shrink-0 flex-col gap-1 overflow-y-auto border-r border-border-subtle bg-surface-1 p-3">
          <h2 className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Layers</h2>
          {layers.map((each) => (
            <button
              key={each.id}
              type="button"
              aria-current={each.id === layer.id}
              onClick={() => setLayerId(each.id)}
              className={`rounded-md px-2 py-1.5 text-left text-sm ${
                each.id === layer.id ? 'bg-ink text-white' : 'text-fg-muted hover:bg-ink-soft hover:text-fg'
              }`}
            >
              {each.label}
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 items-center overflow-auto p-6">
          <KeyboardView keys={keys} layer={layer} context={describeContext(keyboard)} selected={selected} onSelect={setSelected} />
        </div>
      </div>

      <section aria-label="Key binding" className="min-h-56 shrink-0 border-t border-border bg-surface-0 p-4 shadow-panel">
        {binding && selected !== null ? (
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold">
              {layers.find((each) => each.id === layer.id)?.label} · Key {selected}
            </h2>
            <BindingEditor
              key={`${layer.id}:${selected}`}
              value={binding}
              behaviors={keyboard.behaviors}
              layers={layers}
              disabled={busy}
              onChange={(next) => void store.setKeyBinding(layer.id, selected, next)}
            />
          </div>
        ) : (
          <p className="text-sm text-fg-muted">Select a key to change what it does. Changes apply to the keyboard at once.</p>
        )}
      </section>
    </div>
  )
}

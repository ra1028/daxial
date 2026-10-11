import { useState } from 'react'
import type { ConnectedKeyboard, KeyboardStore } from '../app/keyboard-store'
import type { Binding as RsrBindingMessage } from '../gen/cormoran/rsr/custom_pb.js'
import { describeBinding } from '../keymap/describe'
import { isTwoAxisBehavior } from '../keymap/two-axis'
import type { RotationDirection, RsrBinding } from '../subsystems/rsr'
import { BindingEditor } from './BindingEditor'
import { describeContext, layerLabels } from './context'

interface Props {
  keyboard: ConnectedKeyboard
  store: KeyboardStore
  busy: boolean
}

interface Selection {
  sensorIndex: number
  layer: number
  direction: RotationDirection
}

/** ZMK's pointer behaviors emit on a 16 ms tick, so a shorter tap produces no movement at all. */
const POINTER_MIN_TAP_MS = 16

const toDraft = (binding: RsrBindingMessage | undefined): RsrBinding => ({
  behaviorId: binding?.behaviorId ?? 0,
  param1: binding?.param1 ?? 0,
  param2: binding?.param2 ?? 0,
  tapMs: binding?.tapMs ?? 0,
})

const same = (a: RsrBinding, b: RsrBinding) =>
  a.behaviorId === b.behaviorId && a.param1 === b.param1 && a.param2 === b.param2 && a.tapMs === b.tapMs

const directionLabel = { cw: 'Clockwise', ccw: 'Counterclockwise' } as const

export function EncodersTab({ keyboard, store, busy }: Props) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const [draft, setDraft] = useState<RsrBinding | null>(null)

  if (!keyboard.encoders) {
    return (
      <p className="p-6 text-sm text-fg-muted">
        This firmware has no runtime encoder bindings. Build it with the runtime sensor rotate module to edit them here.
      </p>
    )
  }

  const layers = layerLabels(keyboard)
  const context = describeContext(keyboard)
  const stored = (target: Selection) => {
    const entry = keyboard.encoders
      ?.find((encoder) => encoder.sensor.index === target.sensorIndex)
      ?.layers.find((layer) => layer.layer === target.layer)
    return toDraft(target.direction === 'cw' ? entry?.cwBinding : entry?.ccwBinding)
  }
  const select = (target: Selection) => {
    setSelection(target)
    setDraft(stored(target))
  }
  const current = selection ? stored(selection) : null
  const behavior = draft ? context.behaviors.get(draft.behaviorId) : undefined
  const tapTooShort = !!draft && !!behavior && isTwoAxisBehavior(behavior.displayName) && draft.tapMs < POINTER_MIN_TAP_MS
  const sensorName = (index: number) => keyboard.encoders?.find((encoder) => encoder.sensor.index === index)?.sensor.name

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-wrap content-start gap-4 overflow-auto p-6">
        {keyboard.encoders.map((encoder) => (
          <section key={encoder.sensor.index} aria-label={encoder.sensor.name} className="rounded-xl border border-border bg-surface-0 p-4">
            <h2 className="pb-2 font-mono text-sm font-semibold">{encoder.sensor.name}</h2>
            <table className="border-separate border-spacing-x-2 border-spacing-y-1 text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-fg-subtle">
                  <th scope="col" className="font-semibold">Layer</th>
                  <th scope="col" className="font-semibold">↻ Clockwise</th>
                  <th scope="col" className="font-semibold">↺ Counterclockwise</th>
                </tr>
              </thead>
              <tbody>
                {layers.map((layer) => (
                  <tr key={layer.id}>
                    <th scope="row" className="pr-2 text-left font-normal text-fg-muted">{layer.label}</th>
                    {(['cw', 'ccw'] as const).map((direction) => {
                      const target = { sensorIndex: encoder.sensor.index, layer: layer.id, direction }
                      const binding = stored(target)
                      const description = describeBinding(binding, context)
                      const isSelected =
                        selection?.sensorIndex === target.sensorIndex &&
                        selection.layer === target.layer &&
                        selection.direction === direction
                      return (
                        <td key={direction}>
                          <button
                            type="button"
                            aria-pressed={isSelected}
                            aria-label={`${encoder.sensor.name}, ${layer.label}, ${directionLabel[direction]}: ${description.secondary ?? ''} ${description.primary}, tap ${binding.tapMs} ms`}
                            onClick={() => select(target)}
                            className={`flex h-9 w-40 items-center justify-between gap-2 rounded-md border px-2 font-mono text-xs ${
                              isSelected ? 'border-accent ring-2 ring-accent-ring' : 'border-border hover:border-border-strong'
                            }`}
                          >
                            <span className="truncate">
                              {description.secondary ? `${description.secondary} ` : ''}
                              {description.primary}
                            </span>
                            <span className="shrink-0 text-fg-subtle">{binding.tapMs} ms</span>
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>

      <section aria-label="Encoder binding" className="min-h-56 shrink-0 border-t border-border bg-surface-0 p-4 shadow-panel">
        {selection && draft && current ? (
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold">
              {sensorName(selection.sensorIndex)} · {layers.find((layer) => layer.id === selection.layer)?.label} ·{' '}
              {directionLabel[selection.direction]}
            </h2>
            <div className="flex flex-wrap items-start gap-6">
              <BindingEditor
                value={draft}
                behaviors={keyboard.behaviors}
                layers={layers}
                disabled={busy}
                onChange={(next) => setDraft({ ...next, tapMs: draft.tapMs })}
              />
              <div className="flex flex-col gap-1">
                <label htmlFor="encoder-tap-ms" className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                  Tap duration (ms)
                </label>
                <input
                  id="encoder-tap-ms"
                  type="number"
                  min={0}
                  max={1000}
                  value={draft.tapMs}
                  disabled={busy}
                  aria-invalid={tapTooShort}
                  aria-describedby={tapTooShort ? 'encoder-tap-warning' : undefined}
                  onChange={(event) => setDraft({ ...draft, tapMs: Math.max(0, event.target.valueAsNumber || 0) })}
                  className="h-8 w-28 rounded-md border border-border bg-surface-0 px-2 font-mono text-sm"
                />
                {tapTooShort && (
                  <p id="encoder-tap-warning" role="alert" className="max-w-60 rounded-md bg-warning-soft p-2 text-xs text-warning">
                    Below {POINTER_MIN_TAP_MS} ms this behavior produces no movement. Use {POINTER_MIN_TAP_MS} or more.
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={busy || same(draft, current)}
                onClick={() => void store.setEncoderBinding({ ...selection, binding: draft })}
                className="h-8 rounded-md bg-ink px-3 text-sm font-medium text-white disabled:opacity-40"
              >
                Write to keyboard
              </button>
              <button
                type="button"
                disabled={busy || same(draft, current)}
                onClick={() => setDraft(current)}
                className="h-8 rounded-md border border-border px-3 text-sm disabled:opacity-40"
              >
                Reset
              </button>
              <p className="text-xs text-fg-subtle">Encoder bindings are stored on the keyboard as soon as they are written.</p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-fg-muted">Select a rotation to change what it does on that layer.</p>
        )}
      </section>
    </div>
  )
}

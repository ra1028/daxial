import type { ConnectedKeyboard, KeyboardStore } from '../app/keyboard-store'
import type { DeviceSession } from '../device/session'
import { type Processor, type ProcessorSetting, type ProcessorSettings, RIP_IDENTIFIER, RipApi } from '../subsystems/rip'
import { NumberField } from './BindingEditor'
import { layerLabels } from './context'
import { useDeviceData } from './use-device-data'

interface Props {
  keyboard: ConnectedKeyboard
  store: KeyboardStore
  busy: boolean
  revision: number
}

const api = (session: DeviceSession) => {
  const channel = session.subsystem(RIP_IDENTIFIER)
  if (!channel) throw new Error('This keyboard has no runtime trackball settings.')
  return new RipApi(channel)
}

const loadProcessors = (session: DeviceSession) => api(session).listProcessors()

const labelClass = 'text-[11px] font-semibold uppercase tracking-wide text-fg-subtle'

function Toggle(props: { label: string; checked: boolean; disabled: boolean; onChange(checked: boolean): void }) {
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

const ratio = (processor: Processor) => {
  const value = processor.scaleMultiplier / processor.scaleDivisor
  return `×${Number.isInteger(value) ? value : value.toFixed(3).replace(/0+$/, '')}`
}

export function TrackballTab({ keyboard, store, busy, revision }: Props) {
  const { data: processors, reload } = useDeviceData(store, revision, loadProcessors)
  const layers = layerLabels(keyboard)

  if (!processors) return <p className="p-6 text-sm text-fg-muted">Reading trackball settings…</p>
  if (processors.length === 0) {
    return <p className="p-6 text-sm text-fg-muted">This firmware declares no runtime input processors.</p>
  }

  const change = async <K extends ProcessorSetting>(id: number, setting: K, value: ProcessorSettings[K]) => {
    await store.use(async (session) => {
      await api(session).set(id, setting, value)
      store.markPending(RIP_IDENTIFIER, {
        save: (current) => api(current).saveAll(),
        discard: (current) => api(current).discardAll(),
      })
    })
    await reload()
  }
  const reset = async (id: number) => {
    await store.use((session) => api(session).reset(id))
    await reload()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-wrap content-start gap-4 overflow-auto p-6">
      {processors.map((processor) => (
        <section key={processor.id} aria-label={processor.name} className="flex w-96 flex-col gap-4 rounded-xl border border-border bg-surface-0 p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-mono text-sm font-semibold">{processor.name}</h2>
            <button
              type="button"
              disabled={busy}
              onClick={() => void reset(processor.id)}
              className="rounded-md border border-border px-2 py-1 text-xs disabled:opacity-40"
            >
              Reset to firmware defaults
            </button>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className={labelClass}>Speed {ratio(processor)}</legend>
            <div className="flex items-end gap-2 pt-1">
              <NumberField label="Multiply by" value={processor.scaleMultiplier} min={1} max={65535} disabled={busy} onCommit={(value) => void change(processor.id, 'scaleMultiplier', value)} />
              <NumberField label="Divide by" value={processor.scaleDivisor} min={1} max={65535} disabled={busy} onCommit={(value) => void change(processor.id, 'scaleDivisor', value)} />
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className={labelClass}>Direction</legend>
            <div className="flex flex-col gap-1.5 pt-1">
              <Toggle label="Swap X and Y" checked={processor.xySwapEnabled} disabled={busy} onChange={(value) => void change(processor.id, 'xySwapEnabled', value)} />
              <Toggle label="Invert X" checked={processor.xInvert} disabled={busy} onChange={(value) => void change(processor.id, 'xInvert', value)} />
              <Toggle label="Invert Y" checked={processor.yInvert} disabled={busy} onChange={(value) => void change(processor.id, 'yInvert', value)} />
              <NumberField label="Rotation (degrees)" value={processor.rotationDegrees} min={-360} max={360} disabled={busy} onCommit={(value) => void change(processor.id, 'rotationDegrees', value)} />
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className={labelClass}>Scroll</legend>
            <div className="pt-1">
              <Toggle label="Turn movement into scrolling" checked={processor.xyToScrollEnabled} disabled={busy} onChange={(value) => void change(processor.id, 'xyToScrollEnabled', value)} />
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className={labelClass}>Layer while moving</legend>
            <div className="flex flex-col gap-2 pt-1">
              <Toggle label="Switch to a layer while the trackball moves" checked={processor.tempLayerEnabled} disabled={busy} onChange={(value) => void change(processor.id, 'tempLayerEnabled', value)} />
              <label className="flex flex-col gap-1">
                <span className={labelClass}>Layer</span>
                <select
                  value={processor.tempLayerLayer}
                  disabled={busy}
                  onChange={(event) => void change(processor.id, 'tempLayerLayer', Number(event.target.value))}
                  className="h-8 w-56 rounded-md border border-border bg-surface-0 px-2 text-sm disabled:opacity-60"
                >
                  {layers.map((layer) => (
                    <option key={layer.id} value={layer.id}>
                      {layer.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex gap-2">
                <NumberField label="On after (ms)" value={processor.tempLayerActivationDelayMs} min={0} max={60000} disabled={busy} onCommit={(value) => void change(processor.id, 'tempLayerActivationDelayMs', value)} />
                <NumberField label="Off after (ms)" value={processor.tempLayerDeactivationDelayMs} min={0} max={60000} disabled={busy} onCommit={(value) => void change(processor.id, 'tempLayerDeactivationDelayMs', value)} />
              </div>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className={labelClass}>Active on layers</legend>
            <p className="text-xs text-fg-subtle">With none checked, the processor runs on every layer.</p>
            <div className="grid grid-cols-2 gap-1">
              {layers.map((layer) => {
                const bit = 2 ** layer.id
                const checked = Math.floor(processor.activeLayers / bit) % 2 === 1
                return (
                  <Toggle
                    key={layer.id}
                    label={layer.label}
                    checked={checked}
                    disabled={busy}
                    onChange={(value) => void change(processor.id, 'activeLayers', processor.activeLayers + (value ? bit : -bit))}
                  />
                )
              })}
            </div>
          </fieldset>
        </section>
      ))}
    </div>
  )
}

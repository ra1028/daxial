import { useState } from 'react'
import type { ConnectedKeyboard, KeyboardStore } from '../app/keyboard-store'
import type { DeviceSession } from '../device/session'
import { describeBinding, type DescribeContext } from '../keymap/describe'
import { type BindingValue, normalizeBinding } from '../keymap/params'
import {
  type Combo,
  COMBO_LIMITS,
  type ComboConfig,
  comboConfigOf,
  type ComboGlobalSettings,
  ComboSource,
  isEmptyCombo,
  RUNTIME_COMBO_IDENTIFIER,
  RuntimeComboApi,
  SlowReleaseOverride,
} from '../subsystems/runtime-combo'
import { BindingEditor, NumberField } from './BindingEditor'
import { describeContext, type LayerLabel, layerLabels } from './context'
import { labelClass, TextField, Toggle } from './fields'
import { KeyboardView } from './KeyboardView'
import { tooLongFor } from './text'
import { useDeviceData } from './use-device-data'

interface Props {
  keyboard: ConnectedKeyboard
  store: KeyboardStore
  busy: boolean
  revision: number
}

const api = (session: DeviceSession) => {
  const channel = session.subsystem(RUNTIME_COMBO_IDENTIFIER)
  if (!channel) throw new Error('This keyboard has no runtime combos.')
  return new RuntimeComboApi(channel)
}

const loadSlots = (session: DeviceSession) => api(session).listSlots()

const SOURCE_LABELS: Record<ComboSource, string> = {
  [ComboSource.EMPTY]: 'empty',
  [ComboSource.DEFAULT]: 'default',
  [ComboSource.OVERRIDDEN]: 'overridden',
  [ComboSource.RUNTIME]: 'runtime',
}

const buttonClass = 'rounded-md border border-border px-2 py-1 text-xs disabled:opacity-40'

/** The combo's layer mask counts layers by their place in the keymap, not by layer id. */
const MASK_BITS = 32
const hasBit = (mask: number, bit: number) => Math.floor(mask / 2 ** bit) % 2 === 1

const layersText = (mask: number, layers: LayerLabel[]) =>
  mask === 0
    ? 'all layers'
    : layers
        .filter((_, place) => place < MASK_BITS && hasBit(mask, place))
        .map((layer) => layer.label)
        .join(', ') || 'no layer of this keymap'

const bindingText = (binding: BindingValue, context: DescribeContext) => {
  const { primary, secondary } = describeBinding(binding, context)
  return [primary, secondary].filter(Boolean).join(' ') || 'no action'
}

const msText = (ms: number) => (ms === 0 ? 'off' : `${ms} ms`)

function SlotList(props: {
  slots: (Combo | null)[]
  selected: number
  layers: LayerLabel[]
  context: DescribeContext
  onSelect(slot: number): void
}) {
  return (
    <nav aria-label="Combo slots" className="flex flex-col gap-1">
      <h2 className={`px-2 pb-1 ${labelClass}`}>Combos</h2>
      {props.slots.map((each, slot) => {
        const empty = isEmptyCombo(each)
        const current = slot === props.selected
        const source = SOURCE_LABELS[each?.source ?? ComboSource.EMPTY]
        const summary = each && !empty ? `${each.name || 'unnamed'}, ${source}${each.enabled ? '' : ', off'}` : 'empty'
        return (
          <button
            key={slot}
            type="button"
            aria-current={current}
            aria-label={`Combo slot ${slot}: ${summary}`}
            onClick={() => props.onSelect(slot)}
            className={`flex flex-col gap-0.5 rounded-md px-2 py-1.5 text-left text-sm ${
              current ? 'bg-ink text-white' : 'text-fg-muted hover:bg-ink-soft hover:text-fg'
            }`}
          >
            <span className="flex items-baseline gap-2">
              <span className="font-mono text-xs opacity-70">{slot}</span>
              <span className={`min-w-0 flex-1 truncate ${empty ? 'italic opacity-70' : 'font-medium'}`}>
                {empty ? 'Empty' : each?.name || 'Unnamed'}
              </span>
              {!empty && <span className="text-[10px] uppercase tracking-wide opacity-70">{each?.enabled ? source : `${source} · off`}</span>}
            </span>
            {each && !empty && (
              <span className="truncate pl-5 font-mono text-[11px] opacity-80">
                {each.keyPositions.join(' + ')} → {bindingText(comboConfigOf(each).binding, props.context)} · {layersText(each.layerMask, props.layers)}
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )
}

function GlobalSettings(props: {
  settings: ComboGlobalSettings
  busy: boolean
  onChange(change: (api: RuntimeComboApi) => Promise<void>): void
}) {
  const { settings, busy, onChange } = props
  return (
    <section aria-label="All combos" className="flex flex-col gap-2 border-t border-border-subtle px-2 pt-3">
      <h2 className={labelClass}>All combos</h2>
      <NumberField label="Timeout (ms)" value={settings.timeoutMs} min={1} max={COMBO_LIMITS.maxMs} disabled={busy} onCommit={(value) => onChange((combos) => combos.setTimeoutMs(value))} />
      <NumberField label="Idle before a combo (ms)" value={settings.requirePriorIdleMs} min={0} max={COMBO_LIMITS.maxMs} disabled={busy} onCommit={(value) => onChange((combos) => combos.setRequirePriorIdleMs(value))} />
      <p className="text-[11px] text-fg-subtle">Keys pressed sooner than this after typing do not start a combo. 0 turns the check off.</p>
      <Toggle label="Slow release" checked={settings.slowRelease} disabled={busy} onChange={(value) => onChange((combos) => combos.setSlowRelease(value))} />
      <p className="text-[11px] text-fg-subtle">Hold the combo's action until every one of its keys is released.</p>
    </section>
  )
}

/** A time that either follows the global setting (0 on the wire) or replaces it for this combo. */
function InheritedMs(props: {
  label: string
  value: number
  global: string
  /** What the field starts at when the combo stops following the global setting. */
  initial: number
  busy: boolean
  onChange(value: number): void
}) {
  const inherits = props.value === 0
  return (
    <div className="flex flex-col gap-1.5">
      <Toggle
        label={`${props.label}: use the setting for all combos (${props.global})`}
        checked={inherits}
        disabled={props.busy}
        onChange={(checked) => props.onChange(checked ? 0 : Math.max(1, props.initial))}
      />
      {!inherits && (
        <NumberField label={`${props.label} for this combo (ms)`} value={props.value} min={1} max={COMBO_LIMITS.maxMs} disabled={props.busy} onCommit={props.onChange} />
      )}
    </div>
  )
}

export function CombosTab({ keyboard, store, busy, revision }: Props) {
  const { data, refresh } = useDeviceData(store, revision, loadSlots)
  const [selected, setSelected] = useState(0)
  // A free slot has nothing on the keyboard to edit yet, so its keys and binding collect here until added.
  const [draft, setDraft] = useState<{ slot: number; keyPositions: number[]; binding: BindingValue | null }>({
    slot: 0,
    keyPositions: [],
    binding: null,
  })
  const layers = layerLabels(keyboard)
  const context = describeContext(keyboard)

  if (!data) return <p className="p-6 text-sm text-fg-muted">Reading combos…</p>
  const { settings, slots } = data
  if (slots.length === 0) return <p className="p-6 text-sm text-fg-muted">This firmware has no combo slots.</p>

  const slot = Math.min(selected, slots.length - 1)
  const combo = slots[slot]
  const empty = isEmptyCombo(combo)
  const keys = keyboard.layouts.layouts[keyboard.layouts.activeLayoutIndex]?.keys ?? []
  const legendLayer = keyboard.keymap.layers[0]

  const starter = keyboard.behaviors.find((behavior) => behavior.displayName === 'Key Press') ?? keyboard.behaviors[0]
  const starterBinding: BindingValue = starter
    ? normalizeBinding(starter, { behaviorId: starter.id, param1: 0, param2: 0 }, { layerIds: layers.map((layer) => layer.id) })
    : { behaviorId: 0, param1: 0, param2: 0 }
  const drafted = draft.slot === slot ? draft : { slot, keyPositions: [], binding: null }

  const config: ComboConfig =
    combo && !empty
      ? comboConfigOf(combo)
      : {
          keyPositions: drafted.keyPositions,
          binding: drafted.binding ?? starterBinding,
          layerMask: 0,
          enabled: true,
          timeoutMs: 0,
          requirePriorIdleMs: 0,
          slowReleaseOverride: SlowReleaseOverride.INHERIT,
        }

  const write = (change: (combos: RuntimeComboApi) => Promise<void>, pending = true) =>
    store.use(async (session) => {
      try {
        await change(api(session))
        if (!pending) return
        store.markPending(RUNTIME_COMBO_IDENTIFIER, {
          save: (current) => api(current).save(),
          discard: (current) => api(current).discard(),
        })
      } finally {
        await refresh(session)
      }
    })
  const apply = (patch: Partial<ComboConfig>) => {
    const next = { ...config, ...patch }
    if (empty) return setDraft({ slot, keyPositions: next.keyPositions, binding: next.binding })
    void write((combos) => combos.setCombo(slot, next))
  }
  const toggleKey = (position: number) => {
    const picked = config.keyPositions.includes(position)
    const keyPositions = picked ? config.keyPositions.filter((each) => each !== position) : [...config.keyPositions, position]
    if (keyPositions.length > COMBO_LIMITS.maxKeyPositions) return
    if (!empty && keyPositions.length < COMBO_LIMITS.minKeyPositions) return
    apply({ keyPositions })
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-80 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border-subtle bg-surface-1 p-3">
        <SlotList slots={slots} selected={slot} layers={layers} context={context} onSelect={setSelected} />
        <GlobalSettings settings={settings} busy={busy} onChange={(change) => void write(change)} />
      </div>

      <section aria-label={`Combo slot ${slot}`} className="flex min-w-0 flex-1 flex-col gap-4 overflow-auto p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold">
            Slot {slot} · {empty ? 'empty' : SOURCE_LABELS[combo?.source ?? ComboSource.EMPTY]}
          </h2>
          <div className="ml-auto flex gap-2">
            {empty ? (
              <button
                type="button"
                disabled={busy || config.keyPositions.length < COMBO_LIMITS.minKeyPositions}
                onClick={() => void write((combos) => combos.setCombo(slot, config)).then(() => setDraft({ slot, keyPositions: [], binding: null }))}
                className="rounded-md bg-ink px-3 py-1 text-xs font-medium text-white disabled:opacity-40"
              >
                Add combo
              </button>
            ) : (
              <>
                <button type="button" disabled={busy || !config.enabled} title="Turns the combo off and keeps the slot. Undone by Discard." onClick={() => void write((combos) => combos.deleteCombo(slot))} className={buttonClass}>
                  Delete
                </button>
                {combo?.source !== ComboSource.DEFAULT && (
                  <button
                    type="button"
                    disabled={busy}
                    title="Stored on the keyboard at once, together with every combo edit made so far. Not undone by Discard."
                    onClick={() => void write((combos) => combos.resetCombo(slot), false)}
                    className={buttonClass}
                  >
                    {combo?.source === ComboSource.OVERRIDDEN ? 'Reset to firmware default' : 'Erase slot'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-xs text-fg-subtle">
            {empty
              ? `Pick ${COMBO_LIMITS.minKeyPositions} to ${COMBO_LIMITS.maxKeyPositions} keys, choose what they do together, then add the combo.`
              : `Click a key to add it to the combo or take it out. A combo keeps ${COMBO_LIMITS.minKeyPositions} to ${COMBO_LIMITS.maxKeyPositions} keys.`}
          </p>
          {legendLayer && (
            <KeyboardView keys={keys} layer={legendLayer} context={context} selected={null} marked={config.keyPositions} disabled={busy} onSelect={toggleKey} />
          )}
          <p className="font-mono text-xs text-fg-muted">Keys: {config.keyPositions.length > 0 ? config.keyPositions.join(' + ') : 'none picked'}</p>
        </div>

        <div className="flex flex-wrap items-start gap-x-10 gap-y-4">
          <fieldset className="flex flex-col gap-2">
            <legend className={labelClass}>Action</legend>
            <div className="pt-1">
              <BindingEditor key={slot} value={config.binding} behaviors={keyboard.behaviors} layers={layers} disabled={busy} onChange={(binding) => apply({ binding })} />
            </div>
          </fieldset>

          {combo && !empty && (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className={labelClass}>Combo</legend>
                <div className="flex flex-col gap-2 pt-1">
                  <TextField
                    key={slot}
                    label="Name"
                    value={combo.name}
                    placeholder="Unnamed"
                    disabled={busy}
                    check={tooLongFor(COMBO_LIMITS.nameBytes)}
                    onCommit={(name) => void write((combos) => combos.setComboName(slot, name.trim()))}
                  />
                  <Toggle label="Enabled" checked={config.enabled} disabled={busy} onChange={(enabled) => apply({ enabled })} />
                </div>
              </fieldset>

              <fieldset className="flex flex-col gap-2">
                <legend className={labelClass}>Active on layers</legend>
                <p className="text-xs text-fg-subtle">With none checked, the combo works on every layer.</p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {layers.slice(0, MASK_BITS).map((layer, place) => {
                    const checked = hasBit(config.layerMask, place)
                    return (
                      <Toggle
                        key={layer.id}
                        label={layer.label}
                        checked={checked}
                        disabled={busy}
                        onChange={(value) => apply({ layerMask: config.layerMask + (value ? 1 : -1) * 2 ** place })}
                      />
                    )
                  })}
                </div>
              </fieldset>

              <fieldset className="flex max-w-sm flex-col gap-2">
                <legend className={labelClass}>Timing</legend>
                <div className="flex flex-col gap-3 pt-1">
                  <InheritedMs label="Timeout" value={config.timeoutMs} global={`${settings.timeoutMs} ms`} initial={settings.timeoutMs} busy={busy} onChange={(timeoutMs) => apply({ timeoutMs })} />
                  <InheritedMs
                    label="Idle before"
                    value={config.requirePriorIdleMs}
                    global={msText(settings.requirePriorIdleMs)}
                    initial={settings.requirePriorIdleMs}
                    busy={busy}
                    onChange={(requirePriorIdleMs) => apply({ requirePriorIdleMs })}
                  />
                  <label className="flex flex-col gap-1">
                    <span className={labelClass}>Slow release</span>
                    <select
                      value={config.slowReleaseOverride}
                      disabled={busy}
                      onChange={(event) => apply({ slowReleaseOverride: Number(event.target.value) })}
                      className="h-8 w-56 rounded-md border border-border bg-surface-0 px-2 text-sm disabled:opacity-60"
                    >
                      <option value={SlowReleaseOverride.INHERIT}>As for all combos ({settings.slowRelease ? 'on' : 'off'})</option>
                      <option value={SlowReleaseOverride.ON}>On</option>
                      <option value={SlowReleaseOverride.OFF}>Off</option>
                    </select>
                  </label>
                </div>
              </fieldset>
            </>
          )}
        </div>
      </section>
    </div>
  )
}

import { useEffect, useEffectEvent, useState } from 'react'
import type { ConnectedKeyboard, KeyboardStore } from '../app/keyboard-store'
import type { DeviceSession } from '../device/session'
import { describeBinding } from '../keymap/describe'
import type { BindingValue } from '../keymap/params'
import { CUSTOM_SETTINGS_IDENTIFIER, CustomSettingsApi } from '../subsystems/custom-settings'
import {
  DAX_GESTURE_IDENTIFIER,
  DaxGestureApi,
  GESTURE_DIRECTIONS,
  type Gesture,
  type GestureDirection,
  type GestureEvent,
  type GestureProfile,
  type GestureTuning,
  isValidPattern,
  MAX_STROKES,
} from '../subsystems/dax-gesture'
import { BindingEditor, NumberField } from './BindingEditor'
import { describeContext, layerLabels } from './context'
import { labelClass, Toggle } from './fields'
import { useDeviceData } from './use-device-data'

interface Props {
  keyboard: ConnectedKeyboard
  store: KeyboardStore
  busy: boolean
  revision: number
}

const connect = (session: DeviceSession) => {
  const settings = session.subsystem(CUSTOM_SETTINGS_IDENTIFIER)
  const gestures = session.subsystem(DAX_GESTURE_IDENTIFIER)
  const owner = session.subsystemIndex(DAX_GESTURE_IDENTIFIER)
  if (!settings || !gestures || owner === null) throw new Error('This keyboard has no runtime gesture settings.')
  return new DaxGestureApi(new CustomSettingsApi(settings), owner, gestures)
}

const loadGestures = (session: DeviceSession) => connect(session).load()

const ARROWS: Record<GestureDirection, string> = { up: '↑', down: '↓', left: '←', right: '→' }
const arrows = (pattern: GestureDirection[]) => pattern.map((direction) => ARROWS[direction]).join(' ')

const buttonClass = 'rounded-md border border-border px-2 py-1 text-xs disabled:opacity-40'

function LayerChecks(props: {
  legend: string
  hint: string
  mask: number
  layers: { id: number; label: string }[]
  disabled: boolean
  onChange(mask: number): void
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className={labelClass}>{props.legend}</legend>
      <p className="text-xs text-fg-subtle">{props.hint}</p>
      <div className="grid grid-cols-2 gap-1 pt-1">
        {props.layers.map((layer, position) => {
          // Bits are layer positions in keymap order, not layer ids.
          const bit = 2 ** position
          const checked = Math.floor(props.mask / bit) % 2 === 1
          return (
            <Toggle
              key={layer.id}
              label={layer.label}
              checked={checked}
              disabled={props.disabled}
              onChange={(value) => props.onChange(props.mask + (value ? bit : -bit))}
            />
          )
        })}
      </div>
    </fieldset>
  )
}

export function GesturesTab({ keyboard, store, busy, revision }: Props) {
  const { data: config, refresh } = useDeviceData(store, revision, loadGestures)
  const [profileIndex, setProfileIndex] = useState(0)
  const [slotIndex, setSlotIndex] = useState<number | null>(null)
  const [live, setLive] = useState(false)
  const [seen, setSeen] = useState<{ pattern: GestureDirection[]; firedSlot: number | null } | null>(null)
  /** The gesture being redrawn on the trackball, and what has been drawn so far. */
  const [capture, setCapture] = useState<{ index: number; gesture: Gesture; drawn: GestureDirection[] } | null>(null)
  const write = (operation: (api: DaxGestureApi) => Promise<void>) =>
    store.use(async (session) => {
      const api = connect(session)
      try {
        await operation(api)
        store.markPending(DAX_GESTURE_IDENTIFIER, {
          save: (current) => connect(current).save(),
          discard: (current) => connect(current).discard(),
        })
      } finally {
        await refresh(session)
      }
    })

  const onEvent = useEffectEvent((event: GestureEvent) => {
    switch (event.kind) {
      case 'stroke':
        setSeen({ pattern: event.pattern, firedSlot: null })
        break
      case 'fired':
        setSeen((previous) => ({ pattern: config?.slots[event.slot]?.pattern ?? previous?.pattern ?? [], firedSlot: event.slot }))
        break
      case 'captureStroke':
        setCapture((current) => current && { ...current, drawn: event.pattern })
        break
      case 'captureDone':
        if (capture && isValidPattern(event.pattern)) {
          void write((api) => api.setSlot(capture.index, { ...capture.gesture, pattern: event.pattern }))
        }
        setCapture(null)
        break
    }
  })

  useEffect(() => {
    let stale = false
    let unsubscribe: (() => void) | undefined
    void store
      .use(async (session) => connect(session).onEvent((event) => onEvent(event)))
      .then((stop) => {
        if (stale) stop?.()
        else unsubscribe = stop
      })
    return () => {
      stale = true
      unsubscribe?.()
    }
  }, [store])

  // Leaving the screen with live view on would keep the keyboard reporting to nobody.
  useEffect(() => {
    if (!live) return
    return () => void store.use((session) => connect(session).setEvents(false))
  }, [live, store])

  if (!config) return <p className="p-6 text-sm text-fg-muted">Reading gesture settings…</p>
  if (config.profiles.length === 0) {
    return <p className="p-6 text-sm text-fg-muted">This firmware declares no gesture profiles.</p>
  }

  const layers = layerLabels(keyboard)
  const context = describeContext(keyboard)
  const profile: GestureProfile = config.profiles[Math.min(profileIndex, config.profiles.length - 1)]
  const gestures = config.slots
    .map((gesture, index) => ({ gesture, index }))
    .filter((entry): entry is { gesture: Gesture; index: number } => entry.gesture?.profile === profile.index)
  const selected = slotIndex === null ? null : (gestures.find((entry) => entry.index === slotIndex) ?? null)
  const freeSlot = config.slots.findIndex((gesture) => gesture === null)

  const tune = <K extends keyof GestureTuning>(setting: K, value: GestureTuning[K]) =>
    void write((api) => api.setTuning(setting, value))

  const addGesture = () => {
    const taken = new Set(gestures.map(({ gesture }) => gesture.pattern.join()))
    const direction = GESTURE_DIRECTIONS.find((candidate) => !taken.has(candidate)) ?? 'up'
    const keyPress = keyboard.behaviors.find((behavior) => behavior.displayName === 'Key Press')
    const binding: BindingValue = { behaviorId: keyPress?.id ?? keyboard.behaviors[0]?.id ?? 0, param1: 0x070004, param2: 0 }
    setSlotIndex(freeSlot)
    void write((api) => api.setSlot(freeSlot, { profile: profile.index, pattern: [direction], binding }))
  }

  const changeGesture = (index: number, gesture: Gesture) => void write((api) => api.setSlot(index, gesture))

  const toggleLive = (on: boolean) => {
    setLive(on)
    setSeen(null)
    void store.use((session) => connect(session).setEvents(on))
  }
  const beginCapture = (index: number, gesture: Gesture) => {
    setCapture({ index, gesture, drawn: [] })
    void store.use((session) => connect(session).beginCapture())
  }
  const firedGesture = seen?.firedSlot === null || seen?.firedSlot === undefined ? null : config.slots[seen.firedSlot]

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border-subtle bg-surface-1 p-4">
        <nav aria-label="Gesture sets" className="flex flex-col gap-1">
          <h2 className={labelClass}>Gesture sets</h2>
          {config.profiles.map((each) => (
            <button
              key={each.index}
              type="button"
              aria-current={each.index === profile.index}
              onClick={() => {
                setProfileIndex(each.index)
                setSlotIndex(null)
              }}
              className={`rounded-md px-2 py-1.5 text-left font-mono text-sm ${
                each.index === profile.index ? 'bg-ink text-white' : 'text-fg-muted hover:bg-ink-soft hover:text-fg'
              }`}
            >
              {each.name}
            </button>
          ))}
        </nav>

        <section aria-label="Recognition" className="flex flex-col gap-3 border-t border-border-subtle pt-4">
          <h2 className={labelClass}>Recognition, all sets</h2>
          <NumberField label="Stroke length" value={config.tuning.strokeSize} min={10} max={10000} disabled={busy} onCommit={(value) => tune('strokeSize', value)} />
          <NumberField label="Fire after a pause of (ms)" value={config.tuning.idleMs} min={0} max={10000} disabled={busy} onCommit={(value) => tune('idleMs', value)} />
          <NumberField label="Ignore movement after firing (ms)" value={config.tuning.cooldownMs} min={0} max={10000} disabled={busy} onCommit={(value) => tune('cooldownMs', value)} />
          <NumberField label="Forget a half-drawn stroke after (ms)" value={config.tuning.partialMs} min={0} max={10000} disabled={busy} onCommit={(value) => tune('partialMs', value)} />
          <Toggle label="Fire without waiting when no longer gesture starts the same way" checked={config.tuning.eager} disabled={busy} onChange={(value) => tune('eager', value)} />
        </section>

        <section aria-label="Live view" className="flex flex-col gap-2 border-t border-border-subtle pt-4">
          <h2 className={labelClass}>Live view</h2>
          <Toggle label="Show what the keyboard recognizes" checked={live} disabled={busy} onChange={toggleLive} />
          {live && (
            <p role="status" className="min-h-12 rounded-md bg-ink-soft p-2 font-mono text-sm">
              {seen ? (
                <>
                  <span className="text-base">{arrows(seen.pattern) || '…'}</span>
                  <span className="block text-xs text-fg-muted">
                    {firedGesture ? `Fired: ${describeBinding(firedGesture.binding, context).primary}` : 'No gesture fired yet'}
                  </span>
                </>
              ) : (
                <span className="text-xs text-fg-muted">Draw a gesture with its key held.</span>
              )}
            </p>
          )}
        </section>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-6 overflow-auto p-6">
        <section aria-label={`Set ${profile.name}`} className="flex flex-wrap gap-8">
          <LayerChecks
            legend="Applies while one of these layers is active"
            hint="The set on the highest active layer wins."
            mask={profile.layers}
            layers={layers}
            disabled={busy}
            onChange={(mask) => void write((api) => api.setProfile(profile.index, 'layers', mask))}
          />
          <LayerChecks
            legend="Only while all of these are active too"
            hint="Lets two sets share a layer and differ by what else is on."
            mask={profile.requireLayers}
            layers={layers}
            disabled={busy}
            onChange={(mask) => void write((api) => api.setProfile(profile.index, 'requireLayers', mask))}
          />
          <div className="pt-5">
            <Toggle
              label="Hold the pointer still while this set applies"
              checked={profile.suppressMovement}
              disabled={busy}
              onChange={(value) => void write((api) => api.setProfile(profile.index, 'suppressMovement', value))}
            />
          </div>
        </section>

        <section aria-label="Gestures" className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <h2 className={labelClass}>Gestures</h2>
            <button type="button" disabled={busy || freeSlot < 0} onClick={addGesture} className={buttonClass}>
              Add gesture
            </button>
            {freeSlot < 0 && <span className="text-xs text-fg-subtle">All {config.slots.length} slots are in use.</span>}
          </div>
          <ul className="flex flex-wrap gap-2">
            {gestures.map(({ gesture, index }) => {
              const description = describeBinding(gesture.binding, context)
              const legend = [description.secondary, description.primary].filter(Boolean).join(' ')
              return (
                <li key={index}>
                  <button
                    type="button"
                    aria-pressed={index === selected?.index}
                    aria-label={`Gesture ${arrows(gesture.pattern)}: ${legend}`}
                    onClick={() => setSlotIndex(index)}
                    className={`flex h-12 min-w-40 items-center justify-between gap-3 rounded-lg border bg-surface-0 px-3 font-mono text-sm ${
                      index === selected?.index ? 'border-accent ring-2 ring-accent-ring' : 'border-border hover:border-border-strong'
                    }`}
                  >
                    <span className="text-base">{arrows(gesture.pattern)}</span>
                    <span className="truncate text-xs text-fg-muted">{legend}</span>
                  </button>
                </li>
              )
            })}
            {gestures.length === 0 && <li className="text-sm text-fg-muted">This set has no gestures.</li>}
          </ul>
        </section>

        {selected && (
          <section aria-label="Gesture" className="flex flex-col gap-4 rounded-xl border border-border bg-surface-0 p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-mono text-sm font-semibold">{arrows(selected.gesture.pattern)}</h2>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSlotIndex(null)
                  void write((api) => api.setSlot(selected.index, null))
                }}
                className={buttonClass}
              >
                Remove
              </button>
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className={labelClass}>
                Strokes, {selected.gesture.pattern.length} of {MAX_STROKES}
              </legend>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {GESTURE_DIRECTIONS.map((direction) => {
                  const next = [...selected.gesture.pattern, direction]
                  return (
                    <button
                      key={direction}
                      type="button"
                      aria-label={`Add a stroke ${direction}`}
                      disabled={busy || !isValidPattern(next)}
                      onClick={() => changeGesture(selected.index, { ...selected.gesture, pattern: next })}
                      className="size-9 rounded-md border border-border text-base disabled:opacity-40"
                    >
                      {ARROWS[direction]}
                    </button>
                  )
                })}
                <button
                  type="button"
                  disabled={busy || selected.gesture.pattern.length <= 1}
                  onClick={() => changeGesture(selected.index, { ...selected.gesture, pattern: selected.gesture.pattern.slice(0, -1) })}
                  className={buttonClass}
                >
                  Remove last stroke
                </button>
              </div>
              <div className="flex items-center gap-2">
                {capture?.index === selected.index ? (
                  <>
                    <span role="status" className="font-mono text-sm">
                      Draw now, then pause: {arrows(capture.drawn) || '…'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void store.use((session) => connect(session).cancelCapture())}
                      className={buttonClass}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy || capture !== null}
                    onClick={() => beginCapture(selected.index, selected.gesture)}
                    className={buttonClass}
                  >
                    Draw it on the trackball
                  </button>
                )}
              </div>
              <p className="text-xs text-fg-subtle">A stroke cannot repeat the one before it: a long stroke is still one stroke.</p>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className={labelClass}>Action</legend>
              <BindingEditor
                key={selected.index}
                value={selected.gesture.binding}
                behaviors={keyboard.behaviors}
                layers={layers}
                disabled={busy}
                onChange={(binding) => changeGesture(selected.index, { ...selected.gesture, binding })}
              />
            </fieldset>
          </section>
        )}
      </div>
    </div>
  )
}

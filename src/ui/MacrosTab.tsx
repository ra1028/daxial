import { useState } from 'react'
import type { ConnectedKeyboard, KeyboardStore } from '../app/keyboard-store'
import type { DeviceSession } from '../device/session'
import { describeBinding, type DescribeContext } from '../keymap/describe'
import { type BindingValue, normalizeBinding } from '../keymap/params'
import {
  MACRO_LIMITS,
  type MacroDetail,
  type MacroStep,
  type MacroStepInit,
  packKeyTaps,
  RUNTIME_MACRO_IDENTIFIER,
  RuntimeMacroApi,
  unpackKeyTaps,
} from '../subsystems/runtime-macro'
import { BindingEditor, NumberField } from './BindingEditor'
import { describeContext, type LayerLabel, layerLabels } from './context'
import { labelClass, TextField } from './fields'
import { tooLongFor } from './text'
import { useDeviceData } from './use-device-data'

interface Props {
  keyboard: ConnectedKeyboard
  store: KeyboardStore
  busy: boolean
  revision: number
}

const api = (session: DeviceSession) => {
  const channel = session.subsystem(RUNTIME_MACRO_IDENTIFIER)
  if (!channel) throw new Error('This keyboard has no runtime macros.')
  return new RuntimeMacroApi(channel)
}

async function loadMacros(session: DeviceSession) {
  const macros = api(session)
  const list = await macros.listMacros()
  const settings = await macros.getGlobalSettings()
  const details = new Map<number, MacroDetail>()
  for (const { slot } of list.macros) details.set(slot, await macros.getMacro(slot))
  return { list, settings, details }
}

const buttonClass = 'rounded-md border border-border px-2 py-1 text-xs disabled:opacity-40'
const fieldClass = 'h-8 rounded-md border border-border bg-surface-0 px-2 text-sm disabled:opacity-60'

const BINDING_KINDS = [
  { kind: 'tap', label: 'Tap' },
  { kind: 'down', label: 'Press' },
  { kind: 'up', label: 'Release' },
] as const
type BindingKind = (typeof BINDING_KINDS)[number]['kind']

const bindingStep = (kind: BindingKind, binding: BindingValue): MacroStepInit => ({ step: { case: kind, value: binding } })
const delayStep = (delayMs: number): MacroStepInit => ({ step: { case: 'delay', value: { delayMs } } })
const textStep = (packedKeys: Uint8Array): MacroStepInit => ({ step: { case: 'keyTapSequence', value: { packedKeys } } })

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(' ')

function stepSummary({ step }: MacroStep, context: DescribeContext): string {
  switch (step.case) {
    case 'tap':
    case 'down':
    case 'up': {
      const { primary, secondary } = describeBinding(step.value, context)
      const legend = [primary, secondary].filter(Boolean).join(' ') || 'no action'
      return `${BINDING_KINDS.find((each) => each.kind === step.case)?.label} ${legend}`
    }
    case 'delay':
      return `Wait ${step.value.delayMs} ms`
    case 'keyTapSequence': {
      const text = unpackKeyTaps(step.value.packedKeys)
      return text === null ? `Tap keys ${hex(step.value.packedKeys)}` : `Type “${text}”`
    }
    default:
      return 'Unknown step'
  }
}

function StepEditor(props: {
  step: MacroStep
  keyboard: ConnectedKeyboard
  layers: LayerLabel[]
  busy: boolean
  onChange(step: MacroStepInit): void
}) {
  const { step } = props.step
  switch (step.case) {
    case 'tap':
    case 'down':
    case 'up': {
      const kind = step.case
      const { behaviorId, param1, param2 } = step.value
      const binding = { behaviorId, param1, param2 }
      return (
        <div className="flex flex-wrap items-start gap-6">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Do</span>
            <select
              value={kind}
              disabled={props.busy}
              onChange={(event) => props.onChange(bindingStep(event.target.value as BindingKind, binding))}
              className={`${fieldClass} w-28`}
            >
              {BINDING_KINDS.map((each) => (
                <option key={each.kind} value={each.kind}>
                  {each.label}
                </option>
              ))}
            </select>
          </label>
          <BindingEditor value={binding} behaviors={props.keyboard.behaviors} layers={props.layers} disabled={props.busy} onChange={(next) => props.onChange(bindingStep(kind, next))} />
        </div>
      )
    }
    case 'delay':
      return <NumberField label="Wait (ms)" value={step.value.delayMs} min={0} max={0xffffffff} disabled={props.busy} onCommit={(delayMs) => props.onChange(delayStep(delayMs))} />
    case 'keyTapSequence': {
      const text = unpackKeyTaps(step.value.packedKeys)
      if (text === null) {
        return (
          <p className="text-xs text-fg-muted">
            This sequence taps keys that type no character, so it is shown as stored: <span className="font-mono">{hex(step.value.packedKeys)}</span>. Remove it and add steps to change it.
          </p>
        )
      }
      return (
        <TextField
          label="Text to type"
          value={text}
          disabled={props.busy}
          className="w-96 font-mono"
          hint={`Typed as US-layout key taps, at most ${MACRO_LIMITS.packedKeys} per step.`}
          check={(typed) => (packKeyTaps(typed) ? null : `Only US-keyboard letters, digits, punctuation and spaces, at most ${MACRO_LIMITS.packedKeys}.`)}
          onCommit={(typed) => props.onChange(textStep(packKeyTaps(typed) ?? new Uint8Array()))}
        />
      )
    }
    default:
      return null
  }
}

function NewMacroForm(props: { maxBytes: number; full: boolean; busy: boolean; onCreate(name: string): void }) {
  const [name, setName] = useState('')
  const problem = name.trim() === '' ? null : tooLongFor(props.maxBytes)(name)
  return (
    <form
      className="flex flex-col gap-1 border-t border-border-subtle px-2 pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim() === '' || problem) return
        props.onCreate(name.trim())
        setName('')
      }}
    >
      <label htmlFor="new-macro-name" className={labelClass}>
        New macro
      </label>
      <div className="flex gap-2">
        <input
          id="new-macro-name"
          value={name}
          placeholder="Name"
          disabled={props.busy || props.full}
          aria-invalid={problem !== null}
          onChange={(event) => setName(event.target.value)}
          className={`${fieldClass} min-w-0 flex-1 aria-invalid:border-danger`}
        />
        <button type="submit" disabled={props.busy || props.full || name.trim() === '' || problem !== null} className="rounded-md bg-ink px-3 text-xs font-medium text-white disabled:opacity-40">
          Create
        </button>
      </div>
      <p className={`text-[11px] ${problem ? 'text-danger' : 'text-fg-subtle'}`}>
        {problem ?? (props.full ? 'Every macro slot is in use.' : 'Stored on the keyboard as soon as it is created.')}
      </p>
    </form>
  )
}

export function MacrosTab({ keyboard, store, busy, revision }: Props) {
  const { data, refresh } = useDeviceData(store, revision, loadMacros)
  const [selected, setSelected] = useState<number | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const layers = layerLabels(keyboard)
  const context = describeContext(keyboard)

  if (!data) return <p className="p-6 text-sm text-fg-muted">Reading macros…</p>
  const { list, settings, details } = data
  const slot = selected !== null && details.has(selected) ? selected : (list.macros[0]?.slot ?? null)
  const summary = list.macros.find((each) => each.slot === slot)
  const detail = slot === null ? undefined : details.get(slot)
  const nameBytes = Math.min(list.maxNameLength, MACRO_LIMITS.nameBytes)

  const select = (next: number | null) => {
    setSelected(next)
    setEditing(null)
    setConfirmingDelete(false)
  }

  const run = <T,>(change: (macros: RuntimeMacroApi) => Promise<T>, pending: boolean) =>
    store.use(async (session) => {
      try {
        const value = await change(api(session))
        if (pending) {
          store.markPending(RUNTIME_MACRO_IDENTIFIER, {
            save: (current) => api(current).save(),
            discard: (current) => api(current).discard(),
          })
        }
        return value
      } finally {
        await refresh(session)
      }
    })
  /** Steps and the tap time stay in RAM until the shared Save. */
  const edit = (change: (macros: RuntimeMacroApi) => Promise<void>) => void run(change, true)
  /** Creating, renaming and deleting are stored by the keyboard at once. */
  const storeAtOnce = async (change: (macros: RuntimeMacroApi) => Promise<number | null>) => {
    const next = await run(change, false)
    if (next !== undefined) select(next)
  }

  const starter = keyboard.behaviors.find((behavior) => behavior.displayName === 'Key Press') ?? keyboard.behaviors[0]
  const starterBinding: BindingValue = starter
    ? normalizeBinding(starter, { behaviorId: starter.id, param1: 0, param2: 0 }, { layerIds: layers.map((layer) => layer.id) })
    : { behaviorId: 0, param1: 0, param2: 0 }

  const steps = detail?.steps ?? []
  // The firmware can only overwrite, append and truncate steps, so removing or moving one rewrites everything after it.
  const rewrite = (next: MacroStep[], unchanged: number) => {
    setEditing(null)
    if (slot !== null) edit((macros) => macros.rewriteSteps(slot, next, unchanged))
  }
  const move = (from: number, to: number) => {
    const next = [...steps]
    next.splice(to, 0, ...next.splice(from, 1))
    rewrite(next, Math.min(from, to))
  }
  const append = (step: MacroStepInit) => {
    if (slot === null) return
    setEditing(steps.length)
    edit((macros) => macros.appendStep(slot, step))
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border-subtle bg-surface-1 p-3">
        <nav aria-label="Macros" className="flex flex-col gap-1">
          <h2 className={`px-2 pb-1 ${labelClass}`}>
            Macros · {list.macros.length} of {settings.maxEntries}
          </h2>
          {list.macros.length === 0 && <p className="px-2 text-sm text-fg-muted">No macros yet.</p>}
          {list.macros.map((each) => {
            const current = each.slot === slot
            return (
              <button
                key={each.slot}
                type="button"
                aria-current={current}
                aria-label={`Macro ${each.name}, slot ${each.slot}, ${each.encodedSize} bytes${each.hasUnsavedChanges ? ', unsaved' : ''}`}
                onClick={() => select(each.slot)}
                className={`flex items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-sm ${
                  current ? 'bg-ink text-white' : 'text-fg-muted hover:bg-ink-soft hover:text-fg'
                }`}
              >
                <span className="font-mono text-xs opacity-70">{each.slot}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{each.name}</span>
                {each.hasUnsavedChanges && (
                  <span className={`text-[10px] uppercase tracking-wide ${current ? '' : 'text-warning'}`}>unsaved</span>
                )}
                <span className="font-mono text-[11px] opacity-70">{each.encodedSize} B</span>
              </button>
            )
          })}
        </nav>

        <NewMacroForm
          maxBytes={nameBytes}
          full={list.macros.length >= settings.maxEntries}
          busy={busy}
          onCreate={(name) => void storeAtOnce((macros) => macros.createMacro(name))}
        />

        <section aria-label="All macros" className="flex flex-col gap-2 border-t border-border-subtle px-2 pt-3">
          <h2 className={labelClass}>All macros</h2>
          <NumberField label="Tap time (ms)" value={settings.tapMs} min={0} max={MACRO_LIMITS.maxTapMs} disabled={busy} onCommit={(tapMs) => edit((macros) => macros.setTapMs(tapMs))} />
          <p className="text-[11px] text-fg-subtle">How long a tap step holds its key.</p>
          <p className="font-mono text-xs text-fg-muted" aria-label="Macro storage used">
            Storage {settings.poolBytesUsed} / {settings.poolBytesTotal} B
          </p>
        </section>
      </div>

      {slot === null || !summary || !detail ? (
        <p className="p-6 text-sm text-fg-muted">Create a macro to give it steps. A key then runs it through the Runtime Macro behavior.</p>
      ) : (
        <section aria-label={`Macro ${summary.name}`} className="flex min-w-0 flex-1 flex-col gap-5 overflow-auto p-6">
          <div className="flex flex-wrap items-start gap-6">
            <div className="flex flex-col items-center rounded-xl border border-border bg-surface-0 px-5 py-2">
              <span className={labelClass}>Slot</span>
              <span className="font-mono text-3xl font-semibold" aria-label={`Slot ${slot}`}>
                {slot}
              </span>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h2 className="text-base font-semibold">{summary.name}</h2>
              <p className="text-sm text-fg-muted">
                A key runs this macro through the <span className="font-medium text-fg">Runtime Macro</span> behavior with {slot} as its parameter.
              </p>
              <p className="font-mono text-xs text-fg-subtle">
                {detail.encodedSize} / {list.maxMacroBytes} B · {steps.length} {steps.length === 1 ? 'step' : 'steps'}
                {summary.hasUnsavedChanges ? ' · unsaved' : ''}
              </p>
            </div>
            <div className="flex items-start gap-2">
              {confirmingDelete ? (
                <>
                  <button type="button" disabled={busy} onClick={() => void storeAtOnce((macros) => macros.deleteMacro(summary.name).then(() => null))} className={`${buttonClass} border-danger text-danger`}>
                    Delete for good
                  </button>
                  <button type="button" onClick={() => setConfirmingDelete(false)} className={buttonClass}>
                    Keep
                  </button>
                </>
              ) : (
                <button type="button" disabled={busy} title="Erased from the keyboard at once. Not undone by Discard." onClick={() => setConfirmingDelete(true)} className={buttonClass}>
                  Delete
                </button>
              )}
            </div>
          </div>

          <TextField
            key={summary.name}
            label="Name"
            value={summary.name}
            disabled={busy}
            hint="Renaming is stored at once and moves the macro to another slot; update the keys that run it."
            check={(typed) => (typed.trim() === '' ? 'A macro needs a name.' : tooLongFor(nameBytes)(typed))}
            onCommit={(typed) => void storeAtOnce((macros) => macros.renameMacro(summary.name, typed.trim()))}
          />

          <div className="flex flex-col gap-2">
            <h3 className={labelClass}>Steps</h3>
            {steps.length === 0 && <p className="text-sm text-fg-muted">No steps yet. The macro does nothing until it has one.</p>}
            <ol aria-label="Steps" className="flex flex-col gap-1">
              {steps.map((step, index) => (
                <li key={index} className="rounded-md border border-border bg-surface-0">
                  <div className="flex items-center gap-2 px-2 py-1.5">
                    <span className="w-5 text-right font-mono text-xs text-fg-subtle">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-sm">{stepSummary(step, context)}</span>
                    <button type="button" aria-expanded={editing === index} aria-label={`Edit step ${index + 1}`} disabled={busy} onClick={() => setEditing(editing === index ? null : index)} className={buttonClass}>
                      {editing === index ? 'Done' : 'Edit'}
                    </button>
                    <button type="button" aria-label={`Move step ${index + 1} up`} disabled={busy || index === 0} onClick={() => move(index, index - 1)} className={buttonClass}>
                      ↑
                    </button>
                    <button type="button" aria-label={`Move step ${index + 1} down`} disabled={busy || index === steps.length - 1} onClick={() => move(index, index + 1)} className={buttonClass}>
                      ↓
                    </button>
                    <button type="button" aria-label={`Remove step ${index + 1}`} disabled={busy} onClick={() => rewrite(steps.filter((_, each) => each !== index), index)} className={buttonClass}>
                      Remove
                    </button>
                  </div>
                  {editing === index && (
                    <div className="border-t border-border-subtle p-3">
                      <StepEditor step={step} keyboard={keyboard} layers={layers} busy={busy} onChange={(next) => edit((macros) => macros.setStep(slot, index, next))} />
                    </div>
                  )}
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" disabled={busy} onClick={() => append(bindingStep('tap', starterBinding))} className={buttonClass}>
                Add key step
              </button>
              <button type="button" disabled={busy} onClick={() => append(delayStep(100))} className={buttonClass}>
                Add wait
              </button>
              <button type="button" disabled={busy} onClick={() => append(textStep(new Uint8Array()))} className={buttonClass}>
                Add text
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}

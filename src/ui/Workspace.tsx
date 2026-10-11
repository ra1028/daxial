import { useState } from 'react'
import type { ConnectedKeyboard, KeyboardStore } from '../app/keyboard-store'
import { DAX_GESTURE_IDENTIFIER } from '../subsystems/dax-gesture'
import { RIP_IDENTIFIER } from '../subsystems/rip'
import { RUNTIME_COMBO_IDENTIFIER } from '../subsystems/runtime-combo'
import { RUNTIME_MACRO_IDENTIFIER } from '../subsystems/runtime-macro'
import { CombosTab } from './CombosTab'
import { EncodersTab } from './EncodersTab'
import { GesturesTab } from './GesturesTab'
import { KeymapTab } from './KeymapTab'
import { MacrosTab } from './MacrosTab'
import { TrackballTab } from './TrackballTab'

interface Props {
  keyboard: ConnectedKeyboard
  store: KeyboardStore
  busy: boolean
  error: string | null
  pendingFeatures: boolean
  revision: number
}

/** A screen per feature; one that needs a custom subsystem is offered only when the firmware has it. */
const SCREENS = [
  { name: 'Keymap', subsystem: null },
  { name: 'Encoders', subsystem: null },
  { name: 'Trackball', subsystem: RIP_IDENTIFIER },
  { name: 'Gestures', subsystem: DAX_GESTURE_IDENTIFIER },
  { name: 'Combos', subsystem: RUNTIME_COMBO_IDENTIFIER },
  { name: 'Macros', subsystem: RUNTIME_MACRO_IDENTIFIER },
] as const
type Tab = (typeof SCREENS)[number]['name']

export function Workspace({ keyboard, store, busy, error, pendingFeatures, revision }: Props) {
  const [tab, setTab] = useState<Tab>('Keymap')
  const tabs = SCREENS.filter((screen) => screen.subsystem === null || keyboard.subsystems.includes(screen.subsystem)).map(
    (screen) => screen.name,
  )
  const unsaved = keyboard.unsaved || pendingFeatures

  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-center gap-4 border-b border-border bg-surface-0 px-4 py-2">
        <div className="flex items-baseline gap-2">
          <h1 className="text-base font-semibold">{keyboard.identity.name}</h1>
          <span className="font-mono text-xs text-fg-subtle" title="Serial number">
            {keyboard.identity.serialNumber}
          </span>
        </div>
        <div role="tablist" aria-label="Sections" className="flex gap-1">
          {tabs.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={name === tab}
              onClick={() => setTab(name)}
              className={`rounded-full px-3 py-1 text-sm ${name === tab ? 'bg-ink text-white' : 'text-fg-muted hover:bg-ink-soft'}`}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span role="status" className={`text-xs ${unsaved ? 'font-medium text-warning' : 'text-fg-subtle'}`}>
            {unsaved ? 'Unsaved changes' : 'All changes saved'}
          </span>
          <button
            type="button"
            disabled={busy || !unsaved}
            onClick={() => void store.discardChanges()}
            className="h-8 rounded-md border border-border px-3 text-sm disabled:opacity-40"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={busy || !unsaved}
            onClick={() => void store.saveChanges()}
            className="h-8 rounded-md bg-ink px-3 text-sm font-medium text-white disabled:opacity-40"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => void store.disconnect()}
            className="h-8 rounded-md px-3 text-sm text-fg-muted hover:bg-ink-soft"
          >
            Disconnect
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="flex shrink-0 items-center gap-3 bg-danger-soft px-4 py-2 text-sm text-danger">
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => store.dismissError()} className="rounded-md px-2 py-0.5 hover:bg-danger-soft">
            Dismiss
          </button>
        </div>
      )}

      <main className="flex min-h-0 flex-1 flex-col">
        {tab === 'Keymap' && <KeymapTab keyboard={keyboard} store={store} busy={busy} />}
        {tab === 'Encoders' && <EncodersTab keyboard={keyboard} store={store} busy={busy} />}
        {tab === 'Trackball' && <TrackballTab keyboard={keyboard} store={store} busy={busy} revision={revision} />}
        {tab === 'Gestures' && <GesturesTab keyboard={keyboard} store={store} busy={busy} revision={revision} />}
        {tab === 'Combos' && <CombosTab keyboard={keyboard} store={store} busy={busy} revision={revision} />}
        {tab === 'Macros' && <MacrosTab keyboard={keyboard} store={store} busy={busy} revision={revision} />}
      </main>
    </div>
  )
}

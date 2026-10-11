import type { KeyboardStore } from '../app/keyboard-store'
import type { DeviceSession } from '../device/session'
import { CUSTOM_SETTINGS_IDENTIFIER, CustomSettingsApi } from '../subsystems/custom-settings'
import { DAX_TRACKBALL_CPI_KEY, DAX_TRACKBALL_IDENTIFIER } from '../subsystems/dax-trackball'
import { NumberField } from './BindingEditor'
import { useDeviceData } from './use-device-data'

interface Props {
  store: KeyboardStore
  busy: boolean
  revision: number
}

const connect = (session: DeviceSession) => {
  const channel = session.subsystem(CUSTOM_SETTINGS_IDENTIFIER)
  const owner = session.subsystemIndex(DAX_TRACKBALL_IDENTIFIER)
  if (!channel || owner === null) throw new Error('This keyboard has no runtime sensor settings.')
  return { api: new CustomSettingsApi(channel), owner }
}

const loadCpi = (session: DeviceSession) => {
  const { api, owner } = connect(session)
  return api.getNumber(owner, DAX_TRACKBALL_CPI_KEY)
}

/** The trackball sensor's own resolution, as opposed to the scaling applied to its reports. */
export function SensorSettings({ store, busy, revision }: Props) {
  const { data: cpi, refresh } = useDeviceData(store, revision, loadCpi)
  if (!cpi) return null

  const change = (value: number) =>
    store.use(async (session) => {
      const { api, owner } = connect(session)
      try {
        await api.writeNumber(owner, DAX_TRACKBALL_CPI_KEY, value)
        store.markPending(DAX_TRACKBALL_IDENTIFIER, {
          save: (current) => connect(current).api.save(owner),
          discard: (current) => connect(current).api.discard(owner),
        })
      } finally {
        await refresh(session)
      }
    })
  const reset = () =>
    store.use(async (session) => {
      const { api, owner } = connect(session)
      try {
        await api.reset(owner, DAX_TRACKBALL_CPI_KEY)
      } finally {
        await refresh(session)
      }
    })

  const range = cpi.min !== null && cpi.max !== null ? ` (${cpi.min}–${cpi.max})` : ''
  return (
    <section aria-label="Sensor" className="flex w-96 flex-col gap-3 self-start rounded-xl border border-border bg-surface-0 p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-mono text-sm font-semibold">sensor</h2>
        <button
          type="button"
          disabled={busy}
          onClick={() => void reset()}
          className="rounded-md border border-border px-2 py-1 text-xs disabled:opacity-40"
        >
          Reset to firmware default
        </button>
      </div>
      <NumberField
        label={`Resolution, CPI${range}`}
        value={cpi.value}
        min={cpi.min ?? undefined}
        max={cpi.max ?? undefined}
        disabled={busy}
        onCommit={(value) => void change(value)}
      />
      <p className="text-xs text-fg-subtle">
        How finely the sensor reports movement. Higher moves the pointer further for the same roll
        {cpi.defaultValue !== null ? `; the firmware default is ${cpi.defaultValue}.` : '.'}
      </p>
    </section>
  )
}

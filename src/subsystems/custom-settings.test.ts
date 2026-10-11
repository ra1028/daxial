import { describe, expect, it } from 'vitest'
import type { SubsystemChannel } from '../device/session'
import { CustomSettingsApi } from './custom-settings'
import { createFakeCustomSettings } from './custom-settings-fake'

const OWNER = 3

function connect() {
  const fake = createFakeCustomSettings([{ owner: 'sensor', key: 'cpi', defaultValue: 1400, min: 608, max: 4826 }], () => OWNER)
  const channel: SubsystemChannel = {
    call: async (payload) => fake.handle(payload, () => undefined),
    onNotification: () => () => undefined,
  }
  return new CustomSettingsApi(channel)
}

describe('CustomSettingsApi against the fake', () => {
  it('reads a number with its default and range', async () => {
    expect(await connect().getNumber(OWNER, 'cpi')).toEqual({
      key: 'cpi',
      value: 1400,
      defaultValue: 1400,
      min: 608,
      max: 4826,
      unsaved: false,
    })
  })

  it('writes to RAM, reports it unsaved, and reverts on discard', async () => {
    const api = connect()
    await api.writeNumber(OWNER, 'cpi', 800)
    expect(await api.getNumber(OWNER, 'cpi')).toMatchObject({ value: 800, unsaved: true })
    await api.discard(OWNER)
    expect(await api.getNumber(OWNER, 'cpi')).toMatchObject({ value: 1400, unsaved: false })
  })

  it('keeps a saved value across a discard and drops it on reset', async () => {
    const api = connect()
    await api.writeNumber(OWNER, 'cpi', 800)
    await api.save(OWNER)
    await api.writeNumber(OWNER, 'cpi', 2000)
    await api.discard(OWNER)
    expect(await api.getNumber(OWNER, 'cpi')).toMatchObject({ value: 800, unsaved: false })
    await api.reset(OWNER, 'cpi')
    expect(await api.getNumber(OWNER, 'cpi')).toMatchObject({ value: 1400 })
  })

  it('reports an out-of-range value and an unknown setting', async () => {
    const api = connect()
    await expect(api.writeNumber(OWNER, 'cpi', 100)).rejects.toThrow('Invalid setting value')
    await expect(api.getNumber(OWNER, 'nope')).rejects.toThrow('Setting not found')
    await expect(api.getNumber(OWNER + 1, 'cpi')).rejects.toThrow('Setting not found')
  })
})

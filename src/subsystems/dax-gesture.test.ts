import { describe, expect, it } from 'vitest'
import snapshot from '../../fixtures/dax6.snapshot.json' with { type: 'json' }
import type { SubsystemChannel } from '../device/session'
import { type DeviceSnapshot, fromSnapshot } from '../device/snapshot'
import { CustomSettingsApi } from './custom-settings'
import { createFakeCustomSettings } from './custom-settings-fake'
import { DaxGestureApi, decodeGesture, encodeGesture, type Gesture, isValidPattern } from './dax-gesture'
import { dax6GestureSettings } from './dax-gesture-fake'

const OWNER = 5

function connect() {
  const { behaviors } = fromSnapshot(snapshot as DeviceSnapshot)
  const fake = createFakeCustomSettings(dax6GestureSettings(behaviors), () => OWNER)
  const channel: SubsystemChannel = {
    call: async (payload) => fake.handle(payload, () => undefined),
    onNotification: () => () => undefined,
  }
  return new DaxGestureApi(new CustomSettingsApi(channel), OWNER)
}

const sample: Gesture = { profile: 2, pattern: ['down', 'right', 'up'], binding: { behaviorId: 7, param1: 0x8007002c, param2: 3 } }

describe('gesture slot encoding', () => {
  it('lays a slot out the way the firmware reads it', () => {
    expect([...encodeGesture(sample)]).toEqual([2, 0x42, 0x01, 0, 0, 7, 0, 0x2c, 0x00, 0x07, 0x80, 3, 0, 0, 0])
  })

  it('round-trips a gesture, including a parameter with the top bit set', () => {
    expect(decodeGesture(encodeGesture(sample))).toEqual(sample)
  })

  it('reads a free or removed slot and a malformed value as no gesture', () => {
    expect(decodeGesture(Uint8Array.of(0xff))).toBeNull()
    expect(decodeGesture(Uint8Array.of(0xfe))).toBeNull()
    const badStroke = encodeGesture(sample)
    badStroke[1] = 0x07
    expect(decodeGesture(badStroke)).toBeNull()
  })

  it('accepts one to eight strokes that never repeat in a row', () => {
    expect(isValidPattern(['up'])).toBe(true)
    expect(isValidPattern(['up', 'down', 'up', 'down', 'up', 'down', 'up', 'down'])).toBe(true)
    expect(isValidPattern([])).toBe(false)
    expect(isValidPattern(['up', 'up'])).toBe(false)
    expect(isValidPattern(['up', 'down', 'up', 'down', 'up', 'down', 'up', 'down', 'up'])).toBe(false)
  })
})

describe('DaxGestureApi against the fake', () => {
  it('loads the tuning, the profiles in order, and the default gestures', async () => {
    const config = await connect().load()
    expect(config.tuning).toEqual({ strokeSize: 300, idleMs: 150, cooldownMs: 200, partialMs: 400, eager: true })
    expect(config.profiles.map(({ name, layers, requireLayers }) => [name, layers, requireLayers])).toEqual([
      ['android', 1 << 9, 1 << 1],
      ['browse', 1 << 9, 0],
      ['mac', 1 << 8, 0],
    ])
    expect(config.slots).toHaveLength(16)
    expect(config.slots.filter(Boolean)).toHaveLength(9)
    expect(config.slots[0]).toMatchObject({ profile: 0, pattern: ['left'] })
    expect(config.slots[9]).toBeNull()
  })

  it('applies edits at once and reverts them, defaults included, on discard', async () => {
    const api = connect()
    await api.setTuning('strokeSize', 500)
    await api.setProfile(1, 'suppressMovement', false)
    await api.setSlot(9, sample)
    await api.setSlot(0, null)
    const edited = await api.load()
    expect(edited.tuning.strokeSize).toBe(500)
    expect(edited.profiles[1].suppressMovement).toBe(false)
    expect(edited.slots[9]).toEqual(sample)
    expect(edited.slots[0]).toBeNull()

    await api.discard()
    const reverted = await api.load()
    expect(reverted.tuning.strokeSize).toBe(300)
    expect(reverted.profiles[1].suppressMovement).toBe(true)
    expect(reverted.slots[9]).toBeNull()
    expect(reverted.slots[0]).toMatchObject({ profile: 0, pattern: ['left'] })
  })

  it('keeps saved edits across a discard, a removed default included', async () => {
    const api = connect()
    await api.setSlot(0, null)
    await api.setSlot(9, sample)
    await api.save()
    await api.setTuning('idleMs', 0)
    await api.discard()
    const config = await api.load()
    expect(config.slots[0]).toBeNull()
    expect(config.slots[9]).toEqual(sample)
    expect(config.tuning.idleMs).toBe(150)
  })

  it('refuses a pattern the firmware would ignore, and a value outside its range', async () => {
    const api = connect()
    expect(() => api.setSlot(9, { ...sample, pattern: ['up', 'up'] })).toThrow('never repeats')
    await expect(api.setTuning('strokeSize', 5)).rejects.toThrow('Invalid setting value')
  })
})

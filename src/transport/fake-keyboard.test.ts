import { describe, expect, it } from 'vitest'
import snapshot from '../../fixtures/dax6.snapshot.json' with { type: 'json' }
import { describeKeyboard } from '../../test/keyboard-scenarios'
import { loadKeyboard } from '../device/model'
import { DeviceSession } from '../device/session'
import { type DeviceSnapshot, fromSnapshot, toSnapshot } from '../device/snapshot'
import { createFakeKeyboard } from './fake-keyboard'

const seed = () => fromSnapshot(snapshot as DeviceSnapshot)

describeKeyboard('fake keyboard seeded from the dax6 snapshot', {
  open: async () => createFakeKeyboard(seed()),
  flashWrites: true,
})

describe('fake keyboard', () => {
  it('reads back exactly the snapshot it was seeded with', async () => {
    const session = await DeviceSession.open(createFakeKeyboard(seed()))
    expect(toSnapshot(await loadKeyboard(session))).toEqual(snapshot)
    await session.close()
  })

  it('reports no encoder support when the snapshot has none', async () => {
    const session = await DeviceSession.open(createFakeKeyboard({ ...seed(), encoders: null }))
    expect(session.rsr).toBeNull()
    expect((await loadKeyboard(session)).encoders).toBeNull()
    await session.close()
  })
})

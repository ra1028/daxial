import type { DeviceSnapshot } from '../device/snapshot'
import { fromSnapshot } from '../device/snapshot'
import type { Transport } from '../rpc/transport'
import { createFakeKeyboard } from './fake-keyboard'

/** An in-browser keyboard for trying the app without hardware. Nothing persists past a reload. */
export async function openDemoKeyboard(): Promise<Transport> {
  const { default: snapshot } = await import('../../fixtures/dax6.snapshot.json')
  return createFakeKeyboard(fromSnapshot(snapshot as DeviceSnapshot))
}

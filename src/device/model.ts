import type { GetBehaviorDetailsResponse } from '../gen/behaviors_pb.js'
import type { LayerBindings, SensorInfo } from '../gen/cormoran/rsr/custom_pb.js'
import type { Keymap, PhysicalLayouts } from '../gen/keymap_pb.js'
import type { DeviceIdentity, DeviceSession } from './session'

export interface EncoderModel {
  sensor: SensorInfo
  /** Keyed by layer id in the firmware's own order. */
  layers: LayerBindings[]
}

/** Everything the screens need, read once after connecting. Numbers stay as the firmware reports them. */
export interface KeyboardModel {
  identity: DeviceIdentity
  layouts: PhysicalLayouts
  keymap: Keymap
  behaviors: GetBehaviorDetailsResponse[]
  /** Null when the firmware has no runtime encoder bindings. */
  encoders: EncoderModel[] | null
}

export async function loadEncoders(session: DeviceSession): Promise<EncoderModel[] | null> {
  const { rsr } = session
  if (!rsr) return null
  const encoders: EncoderModel[] = []
  for (const sensor of await rsr.getSensors()) {
    encoders.push({ sensor, layers: await rsr.getAllLayerBindings(sensor.index) })
  }
  return encoders
}

export async function loadKeyboard(session: DeviceSession): Promise<KeyboardModel> {
  const { studio } = session
  const layouts = await studio.getPhysicalLayouts()
  const keymap = await studio.getKeymap()
  const behaviors: GetBehaviorDetailsResponse[] = []
  for (const id of await studio.listBehaviors()) behaviors.push(await studio.getBehaviorDetails(id))
  return { identity: session.identity, layouts, keymap, behaviors, encoders: await loadEncoders(session) }
}

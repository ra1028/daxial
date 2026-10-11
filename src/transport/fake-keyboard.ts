import { clone, create, equals, fromBinary, toBinary } from '@bufbuild/protobuf'
import * as behaviors from '../gen/behaviors_pb.js'
import * as core from '../gen/core_pb.js'
import * as rsr from '../gen/cormoran/rsr/custom_pb.js'
import * as custom from '../gen/custom_pb.js'
import * as keymap from '../gen/keymap_pb.js'
import { ErrorConditions, ResponseSchema as MetaResponseSchema } from '../gen/meta_pb.js'
import * as studio from '../gen/studio_pb.js'
import type { KeyboardModel } from '../device/model'
import { encodeFrame, FrameDecoder } from '../rpc/framing'
import type { Transport } from '../rpc/transport'
import { RSR_IDENTIFIER } from '../subsystems/rsr'

const RSR_INDEX = 0

const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16))

type ResponseBody = studio.RequestResponse['subsystem']

/**
 * An in-memory keyboard that speaks framed Studio RPC, seeded from a snapshot.
 * It mirrors the firmware's storage rules: keymap edits stay in RAM until
 * saved, encoder bindings persist on write.
 */
export function createFakeKeyboard(seed: KeyboardModel): Transport {
  const saved = clone(keymap.KeymapSchema, seed.keymap)
  let working = clone(keymap.KeymapSchema, seed.keymap)
  // Layer names follow the firmware's separate bookkeeping: they never count as unsaved, and a discard
  // restores only names that were saved at some point, leaving a never-saved rename in place.
  const savedNames = new Map<number, string>()
  const renamed = new Set<number>()
  const encoders = (seed.encoders ?? []).map((encoder) => ({
    sensor: encoder.sensor,
    layers: encoder.layers.map((layer) => clone(rsr.LayerBindingsSchema, layer)),
  }))
  const behaviorIds = new Set(seed.behaviors.map((behavior) => behavior.id))

  let output!: ReadableStreamDefaultController<Uint8Array>
  const readable = new ReadableStream<Uint8Array>({ start: (controller) => void (output = controller) })
  const send = (type: studio.Response['type']) =>
    output.enqueue(encodeFrame(toBinary(studio.ResponseSchema, create(studio.ResponseSchema, { type }))))

  const bindingsOf = (map: keymap.Keymap) =>
    create(keymap.KeymapSchema, { layers: map.layers.map(({ id, bindings }) => ({ id, bindings })) })
  const isUnsaved = () => !equals(keymap.KeymapSchema, bindingsOf(saved), bindingsOf(working))

  const mutateKeymap = (mutate: () => void) => {
    const before = isUnsaved()
    mutate()
    const after = isUnsaved()
    if (before === after) return
    const notification = create(keymap.NotificationSchema, {
      notificationType: { case: 'unsavedChangesStatusChanged', value: after },
    })
    queueMicrotask(() =>
      send({ case: 'notification', value: create(studio.NotificationSchema, { subsystem: { case: 'keymap', value: notification } }) }),
    )
  }

  const simpleError = (condition: ErrorConditions): ResponseBody => ({
    case: 'meta',
    value: create(MetaResponseSchema, { responseType: { case: 'simpleError', value: condition } }),
  })

  const handleCore = (request: core.Request): core.Response['responseType'] | null => {
    switch (request.requestType.case) {
      case 'getDeviceInfo': {
        const info = { name: seed.identity.name, serialNumber: fromHex(seed.identity.serialNumber) }
        return { case: 'getDeviceInfo', value: create(core.GetDeviceInfoResponseSchema, info) }
      }
      case 'getLockState':
        return { case: 'getLockState', value: core.LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED }
      default:
        return null
    }
  }

  const handleBehaviors = (request: behaviors.Request): behaviors.Response['responseType'] | null => {
    switch (request.requestType.case) {
      case 'listAllBehaviors': {
        const list = { behaviors: seed.behaviors.map((behavior) => behavior.id) }
        return { case: 'listAllBehaviors', value: create(behaviors.ListAllBehaviorsResponseSchema, list) }
      }
      case 'getBehaviorDetails': {
        const { behaviorId } = request.requestType.value
        const details = seed.behaviors.find((behavior) => behavior.id === behaviorId)
        return details ? { case: 'getBehaviorDetails', value: details } : null
      }
      default:
        return null
    }
  }

  const setLayerBinding = (request: keymap.SetLayerBindingRequest): keymap.SetLayerBindingResponse => {
    const layer = working.layers.find((candidate) => candidate.id === request.layerId)
    if (!layer || request.keyPosition < 0 || request.keyPosition >= layer.bindings.length) {
      return keymap.SetLayerBindingResponse.SET_LAYER_BINDING_RESP_INVALID_LOCATION
    }
    const binding = request.binding ?? create(keymap.BehaviorBindingSchema)
    if (!behaviorIds.has(binding.behaviorId)) return keymap.SetLayerBindingResponse.SET_LAYER_BINDING_RESP_INVALID_BEHAVIOR
    mutateKeymap(() => void (layer.bindings[request.keyPosition] = clone(keymap.BehaviorBindingSchema, binding)))
    return keymap.SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK
  }

  const notifyUnsaved = () => {
    const notification = create(keymap.NotificationSchema, {
      notificationType: { case: 'unsavedChangesStatusChanged', value: true },
    })
    queueMicrotask(() =>
      send({ case: 'notification', value: create(studio.NotificationSchema, { subsystem: { case: 'keymap', value: notification } }) }),
    )
  }

  const setLayerProps = (request: keymap.SetLayerPropsRequest): keymap.SetLayerPropsResponse => {
    if (request.name === '') return keymap.SetLayerPropsResponse.SET_LAYER_PROPS_RESP_OK
    const layer = working.layers.find((candidate) => candidate.id === request.layerId)
    if (!layer) return keymap.SetLayerPropsResponse.SET_LAYER_PROPS_RESP_ERR_INVALID_ID
    if (new TextEncoder().encode(request.name).length >= working.maxLayerNameLength) {
      return keymap.SetLayerPropsResponse.SET_LAYER_PROPS_RESP_ERR_GENERIC
    }
    layer.name = request.name
    renamed.add(layer.id)
    notifyUnsaved()
    return keymap.SetLayerPropsResponse.SET_LAYER_PROPS_RESP_OK
  }

  const saveNames = () => {
    for (const id of renamed) savedNames.set(id, working.layers.find((layer) => layer.id === id)?.name ?? '')
    renamed.clear()
  }

  const discardKeymap = () => {
    const names = new Map(working.layers.map((layer) => [layer.id, layer.name]))
    working = clone(keymap.KeymapSchema, saved)
    for (const layer of working.layers) layer.name = savedNames.get(layer.id) ?? names.get(layer.id) ?? layer.name
    renamed.clear()
  }

  const handleKeymap = (request: keymap.Request): keymap.Response['responseType'] | null => {
    switch (request.requestType.case) {
      case 'getKeymap':
        return { case: 'getKeymap', value: clone(keymap.KeymapSchema, working) }
      case 'getPhysicalLayouts':
        return { case: 'getPhysicalLayouts', value: seed.layouts }
      case 'setLayerBinding':
        return { case: 'setLayerBinding', value: setLayerBinding(request.requestType.value) }
      case 'checkUnsavedChanges':
        return { case: 'checkUnsavedChanges', value: isUnsaved() }
      case 'setLayerProps':
        return { case: 'setLayerProps', value: setLayerProps(request.requestType.value) }
      case 'saveChanges':
        mutateKeymap(() => void (saved.layers = clone(keymap.KeymapSchema, working).layers))
        saveNames()
        return {
          case: 'saveChanges',
          value: create(keymap.SaveChangesResponseSchema, { result: { case: 'ok', value: true } }),
        }
      case 'discardChanges':
        mutateKeymap(discardKeymap)
        return { case: 'discardChanges', value: true }
      default:
        return null
    }
  }

  const rsrError = (message: string): rsr.Response['responseType'] => ({
    case: 'error',
    value: create(rsr.ErrorResponseSchema, { message }),
  })

  const setRsrBinding = (
    request: rsr.SetLayerCwBindingRequest | rsr.SetLayerCcwBindingRequest,
    field: 'cwBinding' | 'ccwBinding',
  ): boolean => {
    const layer = encoders
      .find((encoder) => encoder.sensor.index === request.sensorIndex)
      ?.layers.find((candidate) => candidate.layer === request.layer)
    if (!layer || !request.binding) return false
    layer[field] = clone(rsr.BindingSchema, request.binding)
    return true
  }

  const handleRsr = (request: rsr.Request): rsr.Response['responseType'] => {
    switch (request.requestType.case) {
      case 'getSensors': {
        const sensors = { sensors: encoders.map((encoder) => encoder.sensor) }
        return { case: 'getSensors', value: create(rsr.GetSensorsResponseSchema, sensors) }
      }
      case 'getAllLayerBindings': {
        const { sensorIndex } = request.requestType.value
        const encoder = encoders.find((candidate) => candidate.sensor.index === sensorIndex)
        if (!encoder) return rsrError('Invalid sensor index')
        const bindings = { bindings: encoder.layers.map((layer) => clone(rsr.LayerBindingsSchema, layer)) }
        return { case: 'getAllLayerBindings', value: create(rsr.GetAllLayerBindingsResponseSchema, bindings) }
      }
      case 'setLayerCwBinding': {
        const success = setRsrBinding(request.requestType.value, 'cwBinding')
        return { case: 'setLayerCwBinding', value: create(rsr.SetLayerCwBindingResponseSchema, { success }) }
      }
      case 'setLayerCcwBinding': {
        const success = setRsrBinding(request.requestType.value, 'ccwBinding')
        return { case: 'setLayerCcwBinding', value: create(rsr.SetLayerCcwBindingResponseSchema, { success }) }
      }
      default:
        return rsrError('Unknown request')
    }
  }

  const handleCustom = (request: custom.Request): custom.Response['responseType'] | null => {
    const hasRsr = seed.encoders !== null
    switch (request.requestType.case) {
      case 'listCustomSubsystems': {
        const subsystems = hasRsr ? [{ index: RSR_INDEX, identifier: RSR_IDENTIFIER }] : []
        return {
          case: 'listCustomSubsystems',
          value: create(custom.ListCustomSubsystemResponseSchema, { subsystems }),
        }
      }
      case 'call': {
        const { subsystemIndex, payload } = request.requestType.value
        if (!hasRsr || subsystemIndex !== RSR_INDEX) return null
        const responseType = handleRsr(fromBinary(rsr.RequestSchema, payload))
        const reply = toBinary(rsr.ResponseSchema, create(rsr.ResponseSchema, { responseType }))
        return { case: 'call', value: create(custom.CallResponseSchema, { subsystemIndex, payload: reply }) }
      }
      default:
        return null
    }
  }

  const handle = (request: studio.Request): ResponseBody => {
    const { subsystem } = request
    switch (subsystem.case) {
      case 'core': {
        const responseType = handleCore(subsystem.value)
        return responseType
          ? { case: 'core', value: create(core.ResponseSchema, { responseType }) }
          : simpleError(ErrorConditions.RPC_NOT_FOUND)
      }
      case 'behaviors': {
        const responseType = handleBehaviors(subsystem.value)
        return responseType
          ? { case: 'behaviors', value: create(behaviors.ResponseSchema, { responseType }) }
          : simpleError(ErrorConditions.RPC_NOT_FOUND)
      }
      case 'keymap': {
        const responseType = handleKeymap(subsystem.value)
        return responseType
          ? { case: 'keymap', value: create(keymap.ResponseSchema, { responseType }) }
          : simpleError(ErrorConditions.RPC_NOT_FOUND)
      }
      case 'custom': {
        const responseType = handleCustom(subsystem.value)
        return responseType
          ? { case: 'custom', value: create(custom.ResponseSchema, { responseType }) }
          : simpleError(ErrorConditions.RPC_NOT_FOUND)
      }
      default:
        return simpleError(ErrorConditions.RPC_NOT_FOUND)
    }
  }

  const decoder = new FrameDecoder()
  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      for (const frame of decoder.push(chunk)) {
        const request = fromBinary(studio.RequestSchema, frame)
        const response = create(studio.RequestResponseSchema, { requestId: request.requestId, subsystem: handle(request) })
        send({ case: 'requestResponse', value: response })
      }
    },
  })

  let closed = false
  return {
    label: `fake:${seed.identity.name}`,
    readable,
    writable,
    close: async () => {
      if (closed) return
      closed = true
      output.close()
    },
  }
}

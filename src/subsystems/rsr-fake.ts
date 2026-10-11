import { clone, create, fromBinary, toBinary } from '@bufbuild/protobuf'
import type { EncoderModel } from '../device/model'
import * as rsr from '../gen/cormoran/rsr/custom_pb.js'
import type { FakeSubsystem } from './fake'
import { RSR_IDENTIFIER } from './rsr'

/** Encoder bindings persist on write, as on the firmware: there is no save or discard. */
export function createFakeRsr(seed: EncoderModel[]): FakeSubsystem {
  const encoders = seed.map((encoder) => ({
    sensor: encoder.sensor,
    layers: encoder.layers.map((layer) => clone(rsr.LayerBindingsSchema, layer)),
  }))

  const error = (message: string): rsr.Response['responseType'] => ({
    case: 'error',
    value: create(rsr.ErrorResponseSchema, { message }),
  })

  const setBinding = (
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

  const respond = (request: rsr.Request): rsr.Response['responseType'] => {
    switch (request.requestType.case) {
      case 'getSensors': {
        const sensors = { sensors: encoders.map((encoder) => encoder.sensor) }
        return { case: 'getSensors', value: create(rsr.GetSensorsResponseSchema, sensors) }
      }
      case 'getAllLayerBindings': {
        const { sensorIndex } = request.requestType.value
        const encoder = encoders.find((candidate) => candidate.sensor.index === sensorIndex)
        if (!encoder) return error('Invalid sensor index')
        const bindings = { bindings: encoder.layers.map((layer) => clone(rsr.LayerBindingsSchema, layer)) }
        return { case: 'getAllLayerBindings', value: create(rsr.GetAllLayerBindingsResponseSchema, bindings) }
      }
      case 'setLayerCwBinding': {
        const success = setBinding(request.requestType.value, 'cwBinding')
        return { case: 'setLayerCwBinding', value: create(rsr.SetLayerCwBindingResponseSchema, { success }) }
      }
      case 'setLayerCcwBinding': {
        const success = setBinding(request.requestType.value, 'ccwBinding')
        return { case: 'setLayerCcwBinding', value: create(rsr.SetLayerCcwBindingResponseSchema, { success }) }
      }
      default:
        return error('Unknown request')
    }
  }

  return {
    identifier: RSR_IDENTIFIER,
    handle: (payload) => {
      const responseType = respond(fromBinary(rsr.RequestSchema, payload))
      return toBinary(rsr.ResponseSchema, create(rsr.ResponseSchema, { responseType }))
    },
  }
}

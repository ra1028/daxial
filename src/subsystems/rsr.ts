import { create, fromBinary, toBinary } from '@bufbuild/protobuf'
import * as rsr from '../gen/cormoran/rsr/custom_pb.js'

export const RSR_IDENTIFIER = 'cormoran_rsr'

export type RsrBinding = Pick<rsr.Binding, 'behaviorId' | 'param1' | 'param2' | 'tapMs'>
export type RotationDirection = 'cw' | 'ccw'

export interface RsrBindingTarget {
  sensorIndex: number
  /** Layer id, not display order. */
  layer: number
  direction: RotationDirection
  binding: RsrBinding
}

/** The subsystem handler ran and reported a failure of its own. */
export class RsrError extends Error {
  constructor(message: string) {
    super(`Encoder binding request failed: ${message}`)
    this.name = 'RsrError'
  }
}

export type CallPayload = (payload: Uint8Array) => Promise<Uint8Array>

/** Every write is persisted to flash by the firmware at once; there is no discard. */
export class RsrApi {
  private readonly callPayload: CallPayload
  constructor(callPayload: CallPayload) {
    this.callPayload = callPayload
  }

  async getSensors(): Promise<rsr.SensorInfo[]> {
    const response = await this.call({ case: 'getSensors', value: create(rsr.GetSensorsRequestSchema) })
    if (response.case !== 'getSensors') throw new RsrError(`unexpected response ${response.case}`)
    return response.value.sensors
  }

  async getAllLayerBindings(sensorIndex: number): Promise<rsr.LayerBindings[]> {
    const request = create(rsr.GetAllLayerBindingsRequestSchema, { sensorIndex })
    const response = await this.call({ case: 'getAllLayerBindings', value: request })
    if (response.case !== 'getAllLayerBindings') throw new RsrError(`unexpected response ${response.case}`)
    return response.value.bindings
  }

  async setBinding({ sensorIndex, layer, direction, binding }: RsrBindingTarget): Promise<void> {
    const fields = { sensorIndex, layer, binding }
    const response =
      direction === 'cw'
        ? await this.call({ case: 'setLayerCwBinding', value: create(rsr.SetLayerCwBindingRequestSchema, fields) })
        : await this.call({ case: 'setLayerCcwBinding', value: create(rsr.SetLayerCcwBindingRequestSchema, fields) })
    if (response.case !== 'setLayerCwBinding' && response.case !== 'setLayerCcwBinding') {
      throw new RsrError(`unexpected response ${response.case}`)
    }
    if (!response.value.success) throw new RsrError('the keyboard rejected the binding')
  }

  private async call(requestType: rsr.Request['requestType']): Promise<rsr.Response['responseType']> {
    const request = create(rsr.RequestSchema, { requestType })
    const payload = await this.callPayload(toBinary(rsr.RequestSchema, request))
    const { responseType } = fromBinary(rsr.ResponseSchema, payload)
    if (responseType.case === 'error') throw new RsrError(responseType.value.message)
    return responseType
  }
}

import { create, fromBinary, type MessageInitShape, toBinary } from '@bufbuild/protobuf'
import type { SubsystemChannel } from '../device/session'
import * as rip from '../gen/cormoran/rip/custom_pb.js'

export const RIP_IDENTIFIER = 'cormoran_rip'

export type Processor = rip.InputProcessorInfo

/** The settings this app edits. Each maps to one setter request on the firmware. */
export interface ProcessorSettings {
  scaleMultiplier: number
  scaleDivisor: number
  rotationDegrees: number
  xInvert: boolean
  yInvert: boolean
  xySwapEnabled: boolean
  xyToScrollEnabled: boolean
  tempLayerEnabled: boolean
  tempLayerLayer: number
  tempLayerActivationDelayMs: number
  tempLayerDeactivationDelayMs: number
  activeLayers: number
}

export type ProcessorSetting = keyof ProcessorSettings

export class RipError extends Error {
  constructor(message: string) {
    super(`Trackball settings request failed: ${message}`)
    this.name = 'RipError'
  }
}

type RequestType = NonNullable<MessageInitShape<typeof rip.RequestSchema>['requestType']>
const { MEMORY } = rip.WriteMode

/** Every setter writes RAM only; `saveAll` persists and `discardAll` reverts, like the keymap. */
const SETTERS: { [K in ProcessorSetting]: (id: number, value: ProcessorSettings[K]) => RequestType } = {
  scaleMultiplier: (id, value) => ({ case: 'setScaleMultiplier', value: { id, value, writeMode: MEMORY } }),
  scaleDivisor: (id, value) => ({ case: 'setScaleDivisor', value: { id, value, writeMode: MEMORY } }),
  rotationDegrees: (id, value) => ({ case: 'setRotation', value: { id, value, writeMode: MEMORY } }),
  xInvert: (id, invert) => ({ case: 'setXInvert', value: { id, invert, writeMode: MEMORY } }),
  yInvert: (id, invert) => ({ case: 'setYInvert', value: { id, invert, writeMode: MEMORY } }),
  xySwapEnabled: (id, enabled) => ({ case: 'setXySwapEnabled', value: { id, enabled, writeMode: MEMORY } }),
  xyToScrollEnabled: (id, enabled) => ({ case: 'setXyToScrollEnabled', value: { id, enabled, writeMode: MEMORY } }),
  tempLayerEnabled: (id, enabled) => ({ case: 'setTempLayerEnabled', value: { id, enabled, writeMode: MEMORY } }),
  tempLayerLayer: (id, layer) => ({ case: 'setTempLayerLayer', value: { id, layer, writeMode: MEMORY } }),
  tempLayerActivationDelayMs: (id, activationDelayMs) => ({
    case: 'setTempLayerActivationDelay',
    value: { id, activationDelayMs, writeMode: MEMORY },
  }),
  tempLayerDeactivationDelayMs: (id, deactivationDelayMs) => ({
    case: 'setTempLayerDeactivationDelay',
    value: { id, deactivationDelayMs, writeMode: MEMORY },
  }),
  activeLayers: (id, layers) => ({ case: 'setActiveLayers', value: { id, layers, writeMode: MEMORY } }),
}

/** No keyboard has this many; the bound only stops a firmware that never reports "not found". */
const MAX_PROCESSORS = 32

export class RipApi {
  private readonly channel: SubsystemChannel
  constructor(channel: SubsystemChannel) {
    this.channel = channel
  }

  /**
   * The firmware's own list request answers with nothing and trickles the processors out as
   * notifications. Asking for each id until one is missing gives the same set in one pass.
   */
  async listProcessors(): Promise<Processor[]> {
    const processors: Processor[] = []
    for (let id = 0; id < MAX_PROCESSORS; id++) {
      const processor = await this.getProcessor(id)
      if (!processor) break
      processors.push(processor)
    }
    return processors
  }

  async getProcessor(id: number): Promise<Processor | null> {
    const response = await this.call({ case: 'getInputProcessor', value: { id } }, { missingOk: true })
    return response?.case === 'getInputProcessor' ? (response.value.processor ?? null) : null
  }

  async set<K extends ProcessorSetting>(id: number, setting: K, value: ProcessorSettings[K]): Promise<void> {
    await this.call(SETTERS[setting](id, value))
  }

  /** Back to the values the firmware was built with, discarding what was saved. */
  async reset(id: number): Promise<void> {
    await this.call({ case: 'resetInputProcessor', value: { id } })
  }

  async saveAll(): Promise<void> {
    await this.call({ case: 'saveAllSettings', value: {} })
  }

  async discardAll(): Promise<void> {
    await this.call({ case: 'discardAllSettings', value: {} })
  }

  private async call(requestType: RequestType, options: { missingOk?: boolean } = {}) {
    const request = create(rip.RequestSchema, { requestType })
    const payload = await this.channel.call(toBinary(rip.RequestSchema, request))
    const { responseType } = fromBinary(rip.ResponseSchema, payload)
    if (responseType.case === 'error') {
      if (options.missingOk) return null
      throw new RipError(responseType.value.message)
    }
    return responseType
  }
}

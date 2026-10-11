import { clone, create, fromBinary, type MessageInitShape, toBinary } from '@bufbuild/protobuf'
import * as rip from '../gen/cormoran/rip/custom_pb.js'
import type { FakeSubsystem } from './fake'
import { RIP_IDENTIFIER } from './rip'

type ProcessorInit = MessageInitShape<typeof rip.InputProcessorInfoSchema>

/** The module's devicetree defaults for everything a keyboard does not set. */
const MODULE_DEFAULTS: ProcessorInit = {
  scaleMultiplier: 1,
  scaleDivisor: 1,
  tempLayerActivationDelayMs: 100,
  tempLayerDeactivationDelayMs: 500,
  axisSnapThreshold: 100,
  axisSnapTimeoutMs: 1000,
  inertiaIntervalMs: 20,
  inertiaThreshold: 12,
  inertiaWindowMs: 200,
  inertiaDecayPercent: 8,
  inertiaFastThreshold: 20,
  inertiaFastOutputPercent: 200,
}

/** The two processors dax6 declares, with its compile-time values. */
export const DAX6_PROCESSORS: ProcessorInit[] = [
  { name: 'pointer', xySwapEnabled: true, xInvert: true },
  { name: 'scroll', yInvert: true, scaleDivisor: 64 },
]

/**
 * Three copies per processor, as on the firmware: the built-in defaults, what is saved, and what is
 * live. A memory-mode write touches only the live copy.
 */
export function createFakeRip(seed: ProcessorInit[] = DAX6_PROCESSORS): FakeSubsystem {
  const make = (init: ProcessorInit, id: number) => create(rip.InputProcessorInfoSchema, { ...MODULE_DEFAULTS, ...init, id })
  const defaults = seed.map(make)
  const saved = defaults.map((processor) => clone(rip.InputProcessorInfoSchema, processor))
  const live = defaults.map((processor) => clone(rip.InputProcessorInfoSchema, processor))

  const error = (message: string): rip.Response['responseType'] => ({
    case: 'error',
    value: create(rip.ErrorResponseSchema, { message }),
  })

  const respond = (request: rip.Request, notify: (payload: Uint8Array) => void): rip.Response['responseType'] => {
    const changed = (id: number) => {
      const notification = create(rip.NotificationSchema, {
        notificationType: { case: 'inputProcessorChanged', value: { processor: clone(rip.InputProcessorInfoSchema, live[id]) } },
      })
      notify(toBinary(rip.NotificationSchema, notification))
    }
    const write = (id: number, mode: rip.WriteMode, patch: Partial<rip.InputProcessorInfo>): boolean => {
      if (!live[id]) return false
      Object.assign(live[id], patch)
      if (mode === rip.WriteMode.PERSIST) Object.assign(saved[id], patch)
      changed(id)
      return true
    }
    const done = <C extends NonNullable<rip.Response['responseType']['case']>>(kind: C, ok: boolean) =>
      (ok ? { case: kind, value: {} } : error('Input processor not found')) as rip.Response['responseType']

    const type = request.requestType
    switch (type.case) {
      case 'listInputProcessors':
        for (const processor of live) changed(processor.id)
        return { case: 'listInputProcessors', value: create(rip.ListInputProcessorsResponseSchema) }
      case 'getInputProcessor': {
        const processor = live[type.value.id]
        if (!processor) return error('Input processor not found')
        // As on the firmware, get leaves these two out; only the change notification carries them.
        const partial = { ...clone(rip.InputProcessorInfoSchema, processor), xySwapEnabled: false, xyToScrollEnabled: false }
        return { case: 'getInputProcessor', value: create(rip.GetInputProcessorResponseSchema, { processor: partial }) }
      }
      case 'setScaleMultiplier':
        if (type.value.value === 0) return error('Invalid scale multiplier')
        return done('setScaleMultiplier', write(type.value.id, type.value.writeMode, { scaleMultiplier: type.value.value }))
      case 'setScaleDivisor':
        if (type.value.value === 0) return error('Invalid scale divisor')
        return done('setScaleDivisor', write(type.value.id, type.value.writeMode, { scaleDivisor: type.value.value }))
      case 'setRotation':
        return done('setRotation', write(type.value.id, type.value.writeMode, { rotationDegrees: type.value.value }))
      case 'setXInvert':
        return done('setXInvert', write(type.value.id, type.value.writeMode, { xInvert: type.value.invert }))
      case 'setYInvert':
        return done('setYInvert', write(type.value.id, type.value.writeMode, { yInvert: type.value.invert }))
      case 'setXySwapEnabled':
        return done('setXySwapEnabled', write(type.value.id, type.value.writeMode, { xySwapEnabled: type.value.enabled }))
      case 'setXyToScrollEnabled':
        return done('setXyToScrollEnabled', write(type.value.id, type.value.writeMode, { xyToScrollEnabled: type.value.enabled }))
      case 'setTempLayerEnabled':
        return done('setTempLayerEnabled', write(type.value.id, type.value.writeMode, { tempLayerEnabled: type.value.enabled }))
      case 'setTempLayerLayer':
        return done('setTempLayerLayer', write(type.value.id, type.value.writeMode, { tempLayerLayer: type.value.layer }))
      case 'setTempLayerActivationDelay':
        return done(
          'setTempLayerActivationDelay',
          write(type.value.id, type.value.writeMode, { tempLayerActivationDelayMs: type.value.activationDelayMs }),
        )
      case 'setTempLayerDeactivationDelay':
        return done(
          'setTempLayerDeactivationDelay',
          write(type.value.id, type.value.writeMode, { tempLayerDeactivationDelayMs: type.value.deactivationDelayMs }),
        )
      case 'setActiveLayers':
        return done('setActiveLayers', write(type.value.id, type.value.writeMode, { activeLayers: type.value.layers }))
      case 'resetInputProcessor': {
        const { id } = type.value
        if (!live[id]) return error('Input processor not found')
        live[id] = clone(rip.InputProcessorInfoSchema, defaults[id])
        saved[id] = clone(rip.InputProcessorInfoSchema, defaults[id])
        changed(id)
        return { case: 'resetInputProcessor', value: create(rip.ResetInputProcessorResponseSchema) }
      }
      case 'saveAllSettings':
        live.forEach((processor, id) => void (saved[id] = clone(rip.InputProcessorInfoSchema, processor)))
        return { case: 'saveAllSettings', value: create(rip.SaveAllSettingsResponseSchema) }
      case 'discardAllSettings':
        saved.forEach((processor, id) => {
          live[id] = clone(rip.InputProcessorInfoSchema, processor)
          changed(id)
        })
        return { case: 'discardAllSettings', value: create(rip.DiscardAllSettingsResponseSchema) }
      default:
        return error('Unknown request')
    }
  }

  return {
    identifier: RIP_IDENTIFIER,
    handle: (payload, notify) => {
      const responseType = respond(fromBinary(rip.RequestSchema, payload), notify)
      return toBinary(rip.ResponseSchema, create(rip.ResponseSchema, { responseType }))
    },
  }
}

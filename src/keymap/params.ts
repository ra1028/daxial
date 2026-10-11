import type { BehaviorParameterValueDescription, GetBehaviorDetailsResponse } from '../gen/behaviors_pb.js'
import { HID_PAGE_CONSUMER, HID_PAGE_KEYBOARD, splitModifiers } from '../keys/keycodes'

export interface BindingValue {
  behaviorId: number
  param1: number
  param2: number
}

export type ParamDescriptor = BehaviorParameterValueDescription
export type ParamSlot = 'param1' | 'param2'

/**
 * How one parameter is edited. `raw` is a behavior that publishes no metadata
 * (pointer movement, custom behaviors): the firmware accepts any number, so
 * the app can only offer a number field.
 */
export type ParamEditor =
  | { kind: 'none' }
  | { kind: 'raw' }
  | { kind: 'described'; descriptors: ParamDescriptor[] }

export interface ParamContext {
  layerIds: number[]
}

const KEY_A = 0x070004

// ZMK publishes no metadata for these either, which makes them indistinguishable from a behavior whose
// parameters are merely undescribed. Their names are fixed by ZMK, so they are listed.
const PARAMETERLESS = new Set([
  'Transparent',
  'None',
  'Caps Word',
  'Grave/Escape',
  'Key Repeat',
  'Studio Unlock',
  'Reset',
  'Bootloader',
])

export function accepts(descriptor: ParamDescriptor, value: number, context: ParamContext): boolean {
  const type = descriptor.valueType
  switch (type.case) {
    case 'nil':
      return value === 0
    case 'constant':
      return value === type.value
    case 'range':
      // Parameters travel as uint32 while a range is declared in int32.
      return (value | 0) >= type.value.min && (value | 0) <= type.value.max
    case 'layerId':
      return context.layerIds.includes(value)
    case 'hidUsage': {
      const { usage } = splitModifiers(value)
      const page = usage >>> 16
      const id = usage & 0xffff
      if (page === HID_PAGE_KEYBOARD) return id <= type.value.keyboardMax
      if (page === HID_PAGE_CONSUMER) return id <= type.value.consumerMax
      return false
    }
    default:
      return false
  }
}

function defaultFor(descriptor: ParamDescriptor, context: ParamContext): number {
  const type = descriptor.valueType
  switch (type.case) {
    case 'constant':
      return type.value
    case 'range':
      return type.value.min >>> 0
    case 'layerId':
      return context.layerIds[0] ?? 0
    case 'hidUsage':
      return KEY_A
    default:
      return 0
  }
}

const isReal = (descriptor: ParamDescriptor) => descriptor.valueType.case !== undefined && descriptor.valueType.case !== 'nil'

/**
 * A behavior publishes one or more parameter sets; the second parameter's
 * choices depend on which sets the first parameter's value falls in
 * (Bluetooth: "Select Profile" takes an index, "Next Profile" takes nothing).
 */
export function paramEditors(
  behavior: GetBehaviorDetailsResponse,
  binding: BindingValue,
  context: ParamContext,
): Record<ParamSlot, ParamEditor> {
  if (PARAMETERLESS.has(behavior.displayName)) return { param1: { kind: 'none' }, param2: { kind: 'none' } }
  if (behavior.metadata.length === 0) return { param1: { kind: 'raw' }, param2: { kind: 'raw' } }

  const first = behavior.metadata.flatMap((set) => set.param1).filter(isReal)
  if (first.length === 0) return { param1: { kind: 'none' }, param2: { kind: 'none' } }

  const matching = behavior.metadata.filter((set) =>
    set.param1.some((descriptor) => accepts(descriptor, binding.param1, context)),
  )
  const second = matching.flatMap((set) => set.param2).filter(isReal)
  return {
    param1: { kind: 'described', descriptors: first },
    param2: second.length === 0 ? { kind: 'none' } : { kind: 'described', descriptors: second },
  }
}

function settle(editor: ParamEditor, value: number, context: ParamContext): number {
  if (editor.kind === 'raw') return value
  if (editor.kind === 'none') return 0
  if (editor.descriptors.some((descriptor) => accepts(descriptor, value, context))) return value
  return defaultFor(editor.descriptors[0], context)
}

/** Keeps every parameter the behavior still accepts and replaces the rest with a valid default. */
export function normalizeBinding(
  behavior: GetBehaviorDetailsResponse,
  binding: BindingValue,
  context: ParamContext,
): BindingValue {
  const param1 = settle(paramEditors(behavior, binding, context).param1, binding.param1, context)
  const withFirst = { behaviorId: behavior.id, param1, param2: binding.param2 }
  const param2 = settle(paramEditors(behavior, withFirst, context).param2, binding.param2, context)
  return { behaviorId: behavior.id, param1, param2 }
}

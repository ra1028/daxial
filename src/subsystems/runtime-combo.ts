import { create, fromBinary, type MessageInitShape, toBinary } from '@bufbuild/protobuf'
import type { SubsystemChannel } from '../device/session'
import * as combo from '../gen/cormoran/runtime_combo/runtime_combo_pb.js'
import type { BindingValue } from '../keymap/params'

export const RUNTIME_COMBO_IDENTIFIER = 'cormoran__runtime_combo'

export type Combo = combo.Combo
export type ComboGlobalSettings = combo.GlobalSettings
export const { ComboSource, SlowReleaseOverride } = combo
export type ComboSource = combo.ComboSource
export type SlowReleaseOverride = combo.SlowReleaseOverride

/**
 * Sizes the firmware's decoder is built with. A request past any of them is not refused with an
 * error but fails to decode, so each is checked before sending.
 */
export const COMBO_LIMITS = {
  /** `max_size:64` counts the terminator. */
  nameBytes: 63,
  minKeyPositions: 2,
  maxKeyPositions: 16,
  /** A list response holds this many; the firmware does not check before filling it. */
  combosPerList: 16,
  maxMs: 65535,
} as const

/** Everything a slot holds except its name, which is written separately. */
export interface ComboConfig {
  keyPositions: number[]
  binding: BindingValue
  /** Bit n is the nth layer in keymap order; 0 means every layer. */
  layerMask: number
  enabled: boolean
  /** 0 follows the global timeout. */
  timeoutMs: number
  /** 0 follows the global setting. */
  requirePriorIdleMs: number
  slowReleaseOverride: SlowReleaseOverride
}

export interface ComboSlots {
  settings: ComboGlobalSettings
  /** One entry per slot the firmware has; null where nothing was ever stored and no default exists. */
  slots: (Combo | null)[]
}

export class RuntimeComboError extends Error {
  constructor(message: string) {
    super(`Combo request failed: ${message}`)
    this.name = 'RuntimeComboError'
  }
}

export const comboConfigOf = (source: Combo): ComboConfig => ({
  keyPositions: [...source.keyPositions],
  binding: {
    behaviorId: source.behavior?.behaviorId ?? 0,
    param1: source.behavior?.param1 ?? 0,
    param2: source.behavior?.param2 ?? 0,
  },
  layerMask: source.layerMask,
  enabled: source.enabled,
  timeoutMs: source.timeoutMs,
  requirePriorIdleMs: source.requirePriorIdleMs,
  slowReleaseOverride: source.slowReleaseOverride,
})

/** A slot the firmware lists but that holds no combo: an erased record with no default behind it. */
export const isEmptyCombo = (source: Combo | null): boolean => !source || source.keyPositions.length === 0

const byteLength = (text: string) => new TextEncoder().encode(text).length

const isUint = (value: number, max: number) => Number.isInteger(value) && value >= 0 && value <= max

type RequestType = NonNullable<MessageInitShape<typeof combo.RequestSchema>['requestType']>

/** Every setter writes RAM only; `save` persists and `discard` reverts, like the keymap. */
export class RuntimeComboApi {
  private readonly channel: SubsystemChannel
  constructor(channel: SubsystemChannel) {
    this.channel = channel
  }

  async getGlobalSettings(): Promise<ComboGlobalSettings> {
    const response = await this.call({ case: 'getGlobalSettings', value: {} })
    if (response?.case !== 'getGlobalSettings' || !response.value.settings) {
      throw new RuntimeComboError('the keyboard sent no global settings')
    }
    return response.value.settings
  }

  async listSlots(): Promise<ComboSlots> {
    const settings = await this.getGlobalSettings()
    const slots: (Combo | null)[] = Array.from({ length: settings.maxCombo }, () => null)
    for (const each of await this.listCombos(settings.maxCombo)) {
      if (each.index < slots.length) slots[each.index] = each
    }
    return { settings, slots }
  }

  async getCombo(index: number): Promise<Combo | null> {
    const response = await this.call({ case: 'getCombo', value: { index } }, { missingOk: true })
    return response?.case === 'getCombo' ? (response.value.combo ?? null) : null
  }

  async setCombo(index: number, config: ComboConfig): Promise<void> {
    const { keyPositions, binding, timeoutMs, requirePriorIdleMs } = config
    if (keyPositions.length < COMBO_LIMITS.minKeyPositions || keyPositions.length > COMBO_LIMITS.maxKeyPositions) {
      throw new RuntimeComboError(
        `a combo takes ${COMBO_LIMITS.minKeyPositions} to ${COMBO_LIMITS.maxKeyPositions} keys, not ${keyPositions.length}`,
      )
    }
    if (new Set(keyPositions).size !== keyPositions.length) throw new RuntimeComboError('a key is listed twice')
    if (!keyPositions.every((position) => isUint(position, 0xffff))) throw new RuntimeComboError('a key position is out of range')
    if (!isUint(timeoutMs, COMBO_LIMITS.maxMs) || !isUint(requirePriorIdleMs, COMBO_LIMITS.maxMs)) {
      throw new RuntimeComboError(`a time must be 0 to ${COMBO_LIMITS.maxMs} ms`)
    }
    await this.call({
      case: 'setCombo',
      value: {
        index,
        keyPositions,
        behavior: binding,
        layerMask: config.layerMask,
        enabled: config.enabled,
        persist: false,
        timeoutMs,
        requirePriorIdleMs,
        slowReleaseOverride: config.slowReleaseOverride,
      },
    })
  }

  /** An empty name shows the firmware default's name again, where the slot has one. */
  async setComboName(index: number, name: string): Promise<void> {
    if (byteLength(name) > COMBO_LIMITS.nameBytes) {
      throw new RuntimeComboError(`a name can be at most ${COMBO_LIMITS.nameBytes} bytes`)
    }
    await this.call({ case: 'setComboName', value: { index, name, persist: false } })
  }

  /** The firmware keeps the slot and turns the combo off, so a default underneath stays hidden. */
  async deleteCombo(index: number): Promise<void> {
    await this.call({ case: 'deleteCombo', value: { index, persist: false } })
  }

  /**
   * Erases what is stored for the slot, leaving its firmware default or nothing. The firmware writes
   * this to flash at once, and with it every combo's keys and name as they are in RAM, but not the
   * bindings. A discard after that would leave edited combos without a binding and unreadable, so
   * the rest is saved too: a reset stores every combo edit made so far.
   */
  async resetCombo(index: number): Promise<void> {
    await this.call({ case: 'resetCombo', value: { index } })
    await this.save()
  }

  async setTimeoutMs(timeoutMs: number): Promise<void> {
    if (!isUint(timeoutMs, COMBO_LIMITS.maxMs) || timeoutMs === 0) throw new RuntimeComboError(`the timeout must be 1 to ${COMBO_LIMITS.maxMs} ms`)
    await this.call({ case: 'setTimeoutMs', value: { timeoutMs, persist: false } })
  }

  async setSlowRelease(slowRelease: boolean): Promise<void> {
    await this.call({ case: 'setSlowRelease', value: { slowRelease, persist: false } })
  }

  async setRequirePriorIdleMs(requirePriorIdleMs: number): Promise<void> {
    if (!isUint(requirePriorIdleMs, COMBO_LIMITS.maxMs)) throw new RuntimeComboError(`the idle time must be 0 to ${COMBO_LIMITS.maxMs} ms`)
    await this.call({ case: 'setRequirePriorIdleMs', value: { requirePriorIdleMs, persist: false } })
  }

  async save(): Promise<void> {
    await this.call({ case: 'save', value: {} })
  }

  async discard(): Promise<void> {
    await this.call({ case: 'discard', value: {} })
  }

  private async listCombos(maxCombo: number): Promise<Combo[]> {
    if (maxCombo <= COMBO_LIMITS.combosPerList) {
      const response = await this.call({ case: 'listCombos', value: {} })
      return response?.case === 'listCombos' ? response.value.combos : []
    }
    const combos: Combo[] = []
    for (let index = 0; index < maxCombo; index++) {
      const each = await this.getCombo(index)
      if (each) combos.push(each)
    }
    return combos
  }

  private async call(requestType: RequestType, options: { missingOk?: boolean } = {}) {
    const request = create(combo.RequestSchema, { requestType })
    const payload = await this.channel.call(toBinary(combo.RequestSchema, request))
    const { responseType } = fromBinary(combo.ResponseSchema, payload)
    if (responseType.case === 'error') {
      if (options.missingOk) return null
      throw new RuntimeComboError(responseType.value.message)
    }
    return responseType
  }
}

import { create, fromBinary, toBinary } from '@bufbuild/protobuf'
import * as settings from '../gen/cormoran/zmk/custom_settings/custom_settings_pb.js'
import { CUSTOM_SETTINGS_IDENTIFIER } from './custom-settings'
import type { FakeSubsystem } from './fake'

export interface FakeNumberSetting {
  /** Identifier of the subsystem that owns the setting. */
  owner: string
  key: string
  defaultValue: number
  min: number
  max: number
}

/** A subsystem that exists only to own settings: it answers no request of its own. */
export const createFakeSettingsOwner = (identifier: string): FakeSubsystem => ({
  identifier,
  handle: () => new Uint8Array(),
})

/**
 * Number settings with a range, kept as default / saved / live like the firmware registry.
 * `indexOf` resolves an owner's identifier to its subsystem index on the fake keyboard.
 */
export function createFakeCustomSettings(seed: FakeNumberSetting[], indexOf: (owner: string) => number): FakeSubsystem {
  const entries = seed.map((setting) => ({ ...setting, saved: null as number | null, live: setting.defaultValue }))
  const scalar = (value: number) => create(settings.SettingScalarValueSchema, { valueType: { case: 'int32Value', value } })
  const full = (value: number) => create(settings.SettingValueSchema, { valueType: { case: 'int32Value', value } })

  const error = (message: string): settings.Response['responseType'] => ({
    case: 'error',
    value: create(settings.ErrorResponseSchema, { message }),
  })
  const status = (affectedCount: number): settings.Response['responseType'] => ({
    case: 'status',
    value: create(settings.StatusResponseSchema, { affectedCount }),
  })
  const find = (ref: settings.SettingRef | undefined) =>
    entries.find((entry) => indexOf(entry.owner) === ref?.customSubsystemIndex && entry.key === ref.key)
  const inScope = (scope: settings.SettingScope | undefined) =>
    entries.filter(
      (entry) =>
        (scope?.customSubsystemIndex === undefined || indexOf(entry.owner) === scope.customSubsystemIndex) &&
        (scope?.key === undefined || entry.key === scope.key),
    )

  const respond = (request: settings.Request): settings.Response['responseType'] => {
    const type = request.requestType
    switch (type.case) {
      case 'getSetting': {
        const entry = find(type.value.setting)
        if (!entry) return error('Setting not found')
        const setting = create(settings.SettingSchema, {
          customSubsystemIndex: indexOf(entry.owner),
          key: entry.key,
          value: full(entry.live),
          hasUnsavedValue: entry.live !== (entry.saved ?? entry.defaultValue),
          defaultValue: type.value.requireDefault ? full(entry.defaultValue) : undefined,
          meta: type.value.requireMeta
            ? {
                confidentiality: settings.SettingConfidentiality.RPC_PUBLIC,
                constraints: [{ constraintType: { case: 'range', value: { min: scalar(entry.min), max: scalar(entry.max) } } }],
              }
            : undefined,
        })
        return { case: 'getSetting', value: create(settings.GetSettingResponseSchema, { setting }) }
      }
      case 'writeSetting': {
        const entry = find(type.value.setting)
        const value = type.value.value?.valueType
        if (!entry) return error('Setting not found')
        if (value?.case !== 'int32Value' || value.value < entry.min || value.value > entry.max) {
          return error('Invalid setting value')
        }
        entry.live = value.value
        if (type.value.mode === settings.SettingWriteMode.PERSIST) entry.saved = value.value
        return status(1)
      }
      case 'saveSettings': {
        const matched = inScope(type.value.scope)
        for (const entry of matched) entry.saved = entry.live
        return status(matched.length)
      }
      case 'discardSettings': {
        const matched = inScope(type.value.scope)
        for (const entry of matched) entry.live = entry.saved ?? entry.defaultValue
        return status(matched.length)
      }
      case 'resetSettings': {
        const matched = inScope(type.value.scope)
        for (const entry of matched) {
          entry.saved = null
          entry.live = entry.defaultValue
        }
        return status(matched.length)
      }
      default:
        return error('Unsupported request')
    }
  }

  return {
    identifier: CUSTOM_SETTINGS_IDENTIFIER,
    handle: (payload) => {
      const responseType = respond(fromBinary(settings.RequestSchema, payload))
      return toBinary(settings.ResponseSchema, create(settings.ResponseSchema, { responseType }))
    },
  }
}

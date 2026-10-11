import { create, fromBinary, type MessageInitShape, toBinary } from '@bufbuild/protobuf'
import type { SubsystemChannel } from '../device/session'
import * as settings from '../gen/cormoran/zmk/custom_settings/custom_settings_pb.js'

/** The registry other firmware modules store their plain values in. */
export const CUSTOM_SETTINGS_IDENTIFIER = 'cormoran_custom_settings'

export class CustomSettingsError extends Error {
  constructor(message: string) {
    super(`Settings request failed: ${message}`)
    this.name = 'CustomSettingsError'
  }
}

/** A whole-number setting with the range its owner registered, if any. */
export interface NumberSetting {
  key: string
  value: number
  defaultValue: number | null
  min: number | null
  max: number | null
  /** Written to RAM but not yet saved. */
  unsaved: boolean
}

type RequestType = NonNullable<MessageInitShape<typeof settings.RequestSchema>['requestType']>

const int32 = (value: settings.SettingValue | settings.SettingScalarValue | undefined) =>
  value?.valueType.case === 'int32Value' ? value.valueType.value : null

/**
 * Settings are addressed by the owning subsystem's index plus a key. Writes go to RAM;
 * `save` and `discard` cover every setting of one owner.
 */
export class CustomSettingsApi {
  private readonly channel: SubsystemChannel
  constructor(channel: SubsystemChannel) {
    this.channel = channel
  }

  async getNumber(ownerIndex: number, key: string): Promise<NumberSetting> {
    const setting = { customSubsystemIndex: ownerIndex, key }
    const response = await this.call({ case: 'getSetting', value: { setting, requireMeta: true, requireDefault: true } })
    const found = response.case === 'getSetting' ? response.value.setting : undefined
    const value = int32(found?.value)
    if (!found || value === null) throw new CustomSettingsError(`${key} is not a number setting`)
    const range = found.meta?.constraints.find((constraint) => constraint.constraintType.case === 'range')
    const bounds = range?.constraintType.case === 'range' ? range.constraintType.value : undefined
    return {
      key,
      value,
      defaultValue: int32(found.defaultValue),
      min: int32(bounds?.min),
      max: int32(bounds?.max),
      unsaved: found.hasUnsavedValue,
    }
  }

  async writeNumber(ownerIndex: number, key: string, value: number): Promise<void> {
    await this.call({
      case: 'writeSetting',
      value: {
        setting: { customSubsystemIndex: ownerIndex, key },
        value: { valueType: { case: 'int32Value', value } },
        mode: settings.SettingWriteMode.MEMORY,
      },
    })
  }

  async save(ownerIndex: number): Promise<void> {
    await this.call({ case: 'saveSettings', value: { scope: { customSubsystemIndex: ownerIndex } } })
  }

  async discard(ownerIndex: number): Promise<void> {
    await this.call({ case: 'discardSettings', value: { scope: { customSubsystemIndex: ownerIndex } } })
  }

  /** Erases the saved value, so the firmware's built-in default applies again. */
  async reset(ownerIndex: number, key: string): Promise<void> {
    await this.call({ case: 'resetSettings', value: { scope: { customSubsystemIndex: ownerIndex, key } } })
  }

  private async call(requestType: RequestType): Promise<settings.Response['responseType']> {
    const request = create(settings.RequestSchema, { requestType })
    const payload = await this.channel.call(toBinary(settings.RequestSchema, request))
    const { responseType } = fromBinary(settings.ResponseSchema, payload)
    if (responseType.case === 'error') throw new CustomSettingsError(responseType.value.message)
    return responseType
  }
}

import type { BindingValue } from '../keymap/params'
import { CustomSettingsError, type CustomSettingsApi } from './custom-settings'

/**
 * Owner of the trackball gesture settings in the dax firmware module. It serves no request
 * itself; everything lives in the custom-settings registry under the keys below.
 */
export const DAX_GESTURE_IDENTIFIER = 'dax_gesture'

export const GESTURE_DIRECTIONS = ['up', 'down', 'left', 'right'] as const
export type GestureDirection = (typeof GESTURE_DIRECTIONS)[number]
export const MAX_STROKES = 8

export interface GestureTuning {
  /** Movement, |x| + |y|, that makes one stroke. */
  strokeSize: number
  /** Pause after which a recognized pattern fires; 0 turns the pause off. */
  idleMs: number
  /** Movement is ignored for this long after a gesture fired. */
  cooldownMs: number
  /** Pause after which unfinished movement is forgotten; 0 turns it off. */
  partialMs: number
  /** Fire as soon as the strokes match a pattern no longer pattern starts with. */
  eager: boolean
}

export interface GestureProfile {
  index: number
  name: string
  /** Bit n is the nth layer in keymap order. The profile applies while one of them is active. */
  layers: number
  /** Layers that must all be active as well. */
  requireLayers: number
  /** The pointer stands still while the profile applies. */
  suppressMovement: boolean
}

export interface Gesture {
  profile: number
  pattern: GestureDirection[]
  binding: BindingValue
}

export interface GestureConfig {
  tuning: GestureTuning
  profiles: GestureProfile[]
  /** One entry per slot the firmware has; null where the slot is free. */
  slots: (Gesture | null)[]
}

export class GestureError extends Error {
  constructor(message: string) {
    super(`Gesture settings: ${message}`)
    this.name = 'GestureError'
  }
}

const TUNING_KEYS = {
  strokeSize: 'stroke_size',
  idleMs: 'idle_ms',
  cooldownMs: 'cooldown_ms',
  partialMs: 'partial_ms',
  eager: 'eager',
} as const satisfies Record<keyof GestureTuning, string>

const PROFILE_KEYS = {
  layers: 'layers',
  requireLayers: 'require',
  suppressMovement: 'suppress',
} as const satisfies Partial<Record<keyof GestureProfile, string>>

/** The firmware never has more than these; the bounds only stop a registry that answers forever. */
const MAX_PROFILES = 16
const MAX_SLOTS = 64

const SLOT_SIZE = 15
/** A one-byte slot: removed, the firmware default included. */
const SLOT_DELETED = 0xfe

export function isValidPattern(pattern: GestureDirection[]): boolean {
  return (
    pattern.length >= 1 &&
    pattern.length <= MAX_STROKES &&
    pattern.every((direction, index) => direction !== pattern[index - 1])
  )
}

/** A slot on the wire: profile, then pattern (four bits a stroke), behavior id and two parameters, little-endian. */
export function encodeGesture(gesture: Gesture): Uint8Array {
  const bytes = new Uint8Array(SLOT_SIZE)
  const view = new DataView(bytes.buffer)
  const packed = gesture.pattern.reduce(
    (pattern, direction, index) => pattern + (GESTURE_DIRECTIONS.indexOf(direction) + 1) * 16 ** index,
    0,
  )
  view.setUint8(0, gesture.profile)
  view.setUint32(1, packed, true)
  view.setUint16(5, gesture.binding.behaviorId, true)
  view.setUint32(7, gesture.binding.param1, true)
  view.setUint32(11, gesture.binding.param2, true)
  return bytes
}

/** Null for anything that is not a whole gesture: a free slot, a removed one, or a malformed value. */
export function decodeGesture(bytes: Uint8Array): Gesture | null {
  if (bytes.length !== SLOT_SIZE) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const pattern: GestureDirection[] = []
  for (let packed = view.getUint32(1, true); packed > 0; packed = Math.floor(packed / 16)) {
    const direction = GESTURE_DIRECTIONS[(packed % 16) - 1]
    if (!direction) return null
    pattern.push(direction)
  }
  return {
    profile: view.getUint8(0),
    pattern,
    binding: { behaviorId: view.getUint16(5, true), param1: view.getUint32(7, true), param2: view.getUint32(11, true) },
  }
}

/** Writes go to RAM; `save` and `discard` cover all gesture settings at once. */
export class DaxGestureApi {
  private readonly settings: CustomSettingsApi
  private readonly owner: number
  constructor(settings: CustomSettingsApi, ownerIndex: number) {
    this.settings = settings
    this.owner = ownerIndex
  }

  async load(): Promise<GestureConfig> {
    const tuning: GestureTuning = {
      strokeSize: await this.number(TUNING_KEYS.strokeSize),
      idleMs: await this.number(TUNING_KEYS.idleMs),
      cooldownMs: await this.number(TUNING_KEYS.cooldownMs),
      partialMs: await this.number(TUNING_KEYS.partialMs),
      eager: (await this.settings.read(this.owner, TUNING_KEYS.eager)) === true,
    }

    const profiles: GestureProfile[] = []
    for (let index = 0; index < MAX_PROFILES; index++) {
      const name = await this.settings.read(this.owner, `p${index}/name`)
      if (typeof name !== 'string') break
      profiles.push({
        index,
        name,
        layers: await this.number(`p${index}/${PROFILE_KEYS.layers}`),
        requireLayers: await this.number(`p${index}/${PROFILE_KEYS.requireLayers}`),
        suppressMovement: (await this.settings.read(this.owner, `p${index}/${PROFILE_KEYS.suppressMovement}`)) === true,
      })
    }

    const slots: (Gesture | null)[] = []
    for (let index = 0; index < MAX_SLOTS; index++) {
      const bytes = await this.settings.read(this.owner, `g${index}`)
      if (!(bytes instanceof Uint8Array)) break
      const gesture = decodeGesture(bytes)
      slots.push(gesture && gesture.profile < profiles.length ? gesture : null)
    }
    return { tuning, profiles, slots }
  }

  setTuning<K extends keyof GestureTuning>(setting: K, value: GestureTuning[K]): Promise<void> {
    return this.settings.write(this.owner, TUNING_KEYS[setting], value)
  }

  setProfile<K extends keyof typeof PROFILE_KEYS>(index: number, setting: K, value: GestureProfile[K]): Promise<void> {
    return this.settings.write(this.owner, `p${index}/${PROFILE_KEYS[setting]}`, value)
  }

  /** Null frees the slot. A firmware default removed this way stays removed once saved. */
  setSlot(index: number, gesture: Gesture | null): Promise<void> {
    if (gesture && !isValidPattern(gesture.pattern)) {
      throw new GestureError(`a pattern has 1 to ${MAX_STROKES} strokes and never repeats one in a row`)
    }
    return this.settings.write(this.owner, `g${index}`, gesture ? encodeGesture(gesture) : Uint8Array.of(SLOT_DELETED))
  }

  save(): Promise<void> {
    return this.settings.save(this.owner)
  }

  discard(): Promise<void> {
    return this.settings.discard(this.owner)
  }

  private async number(key: string): Promise<number> {
    const value = await this.settings.read(this.owner, key)
    if (typeof value !== 'number') throw new CustomSettingsError(`${key} is missing`)
    return value
  }
}

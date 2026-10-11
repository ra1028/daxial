import type { GetBehaviorDetailsResponse } from '../gen/behaviors_pb.js'
import { KEYCODES, withModifiers } from '../keys/keycodes'
import type { FakeSetting } from './custom-settings-fake'
import { DAX_GESTURE_IDENTIFIER, encodeGesture, type Gesture, type GestureDirection } from './dax-gesture'

const SLOT_COUNT = 16
const SLOT_UNSET = Uint8Array.of(0xff)
const LEFT_GUI = 0x08
const RIGHT_CONTROL = 0x10

const key = (name: string, mods = 0) => {
  const keycode = KEYCODES.find((candidate) => candidate.names.includes(name))
  if (!keycode) throw new Error(`no keycode named ${name}`)
  return withModifiers(keycode.value, mods)
}

/**
 * The gesture settings as the dax6 firmware registers them: its devicetree tuning, three
 * profiles (Android on layers 9 + 1, browsing on 9, macOS on 8), and their gestures seeded into
 * the first slots.
 */
export function dax6GestureSettings(behaviors: GetBehaviorDetailsResponse[]): FakeSetting[] {
  const keyPress = behaviors.find((behavior) => behavior.displayName === 'Key Press')?.id ?? 0
  const gesture = (profile: number, direction: GestureDirection, param1: number): Gesture => ({
    profile,
    pattern: [direction],
    binding: { behaviorId: keyPress, param1, param2: 0 },
  })
  const defaults: Gesture[] = [
    gesture(0, 'left', key('C_AC_BACK')),
    gesture(1, 'left', key('LBKT', LEFT_GUI)),
    gesture(1, 'right', key('RBKT', LEFT_GUI)),
    gesture(1, 'up', key('UP', LEFT_GUI)),
    gesture(1, 'down', key('DOWN', LEFT_GUI)),
    gesture(2, 'up', key('F11')),
    gesture(2, 'right', key('UP', RIGHT_CONTROL)),
    gesture(2, 'down', key('DOWN', RIGHT_CONTROL)),
    gesture(2, 'left', key('SPACE', LEFT_GUI)),
  ]
  const own = (setting: Omit<FakeSetting, 'owner'>): FakeSetting => ({ owner: DAX_GESTURE_IDENTIFIER, ...setting })
  const profile = (index: number, name: string, layers: number, require: number) => [
    own({ key: `p${index}/name`, defaultValue: name }),
    own({ key: `p${index}/layers`, defaultValue: layers, min: 0, max: 0x7fffffff }),
    own({ key: `p${index}/require`, defaultValue: require, min: 0, max: 0x7fffffff }),
    own({ key: `p${index}/suppress`, defaultValue: true }),
  ]
  return [
    own({ key: 'stroke_size', defaultValue: 300, min: 10, max: 10000 }),
    own({ key: 'idle_ms', defaultValue: 150, min: 0, max: 10000 }),
    own({ key: 'cooldown_ms', defaultValue: 200, min: 0, max: 10000 }),
    own({ key: 'partial_ms', defaultValue: 400, min: 0, max: 10000 }),
    own({ key: 'eager', defaultValue: true }),
    ...profile(0, 'android', 1 << 9, 1 << 1),
    ...profile(1, 'browse', 1 << 9, 0),
    ...profile(2, 'mac', 1 << 8, 0),
    ...Array.from({ length: SLOT_COUNT }, (_, index) =>
      own({ key: `g${index}`, defaultValue: SLOT_UNSET, seeded: defaults[index] ? encodeGesture(defaults[index]) : undefined }),
    ),
  ]
}

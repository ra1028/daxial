/**
 * ZMK's pointer behaviors (`&mmv`, `&msc`) pack a signed 16-bit X and Y into
 * one parameter. They publish no metadata, so they are recognized by the
 * node names ZMK gives them.
 */
const TWO_AXIS = {
  // Screen coordinates: positive Y moves the pointer down, while positive Y scrolls up.
  mouse_move: { label: 'Move', positiveY: 'down' },
  mouse_scroll: { label: 'Scroll', positiveY: 'up' },
} as const

export type TwoAxisKind = (typeof TWO_AXIS)[keyof typeof TWO_AXIS]

export const twoAxisKind = (displayName: string): TwoAxisKind | undefined =>
  Object.hasOwn(TWO_AXIS, displayName) ? TWO_AXIS[displayName as keyof typeof TWO_AXIS] : undefined

export const isTwoAxisBehavior = (displayName: string) => twoAxisKind(displayName) !== undefined

const toSigned = (value: number) => (value & 0x8000 ? value - 0x10000 : value)

export const decodeTwoAxis = (param: number) => ({ x: toSigned((param >>> 16) & 0xffff), y: toSigned(param & 0xffff) })

export const encodeTwoAxis = ({ x, y }: { x: number; y: number }) => (((x & 0xffff) << 16) | (y & 0xffff)) >>> 0

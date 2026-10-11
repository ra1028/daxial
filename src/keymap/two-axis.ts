/**
 * ZMK's pointer behaviors (`&mmv`, `&msc`) pack a signed 16-bit X and Y into
 * one parameter. They publish no metadata, so they are recognized by the
 * node names ZMK gives them.
 */
const TWO_AXIS_NAMES = new Set(['mouse_move', 'mouse_scroll'])

export const isTwoAxisBehavior = (displayName: string) => TWO_AXIS_NAMES.has(displayName)

const toSigned = (value: number) => (value & 0x8000 ? value - 0x10000 : value)

export const decodeTwoAxis = (param: number) => ({ x: toSigned((param >>> 16) & 0xffff), y: toSigned(param & 0xffff) })

export const encodeTwoAxis = ({ x, y }: { x: number; y: number }) => (((x & 0xffff) << 16) | (y & 0xffff)) >>> 0

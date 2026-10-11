import { describe, expect, it } from 'vitest'
import { encodeFrame, FrameDecoder } from './framing'

const bytes = (...values: number[]) => Uint8Array.from(values)

describe('encodeFrame', () => {
  it('wraps the payload and escapes the three reserved bytes', () => {
    expect(encodeFrame(bytes(0x01, 0xab, 0xac, 0xad, 0x02))).toEqual(
      bytes(0xab, 0x01, 0xac, 0xab, 0xac, 0xac, 0xac, 0xad, 0x02, 0xad),
    )
  })
})

describe('FrameDecoder', () => {
  it('round-trips every byte value', () => {
    const payload = Uint8Array.from({ length: 256 }, (_, index) => index)
    expect(new FrameDecoder().push(encodeFrame(payload))).toEqual([payload])
  })

  it('reassembles a frame split across chunks, including a split escape', () => {
    const decoder = new FrameDecoder()
    expect(decoder.push(bytes(0xab, 0x01, 0xac))).toEqual([])
    expect(decoder.push(bytes(0xad, 0x02))).toEqual([])
    expect(decoder.push(bytes(0xad))).toEqual([bytes(0x01, 0xad, 0x02)])
  })

  it('returns several frames from one chunk', () => {
    expect(new FrameDecoder().push(bytes(0xab, 0x01, 0xad, 0xab, 0xad))).toEqual([bytes(0x01), bytes()])
  })

  it('skips bytes outside a frame and restarts on a start marker inside one', () => {
    expect(new FrameDecoder().push(bytes(0x99, 0xab, 0x01, 0xab, 0x02, 0xad))).toEqual([bytes(0x02)])
  })
})

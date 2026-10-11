const SOF = 0xab
const ESC = 0xac
const EOF = 0xad

/** Far above any Studio message; a frame that never ends is dropped instead of growing without bound. */
const MAX_FRAME_BYTES = 64 * 1024

const isReserved = (byte: number) => byte === SOF || byte === ESC || byte === EOF

export function encodeFrame(payload: Uint8Array): Uint8Array {
  const out: number[] = [SOF]
  for (const byte of payload) {
    if (isReserved(byte)) out.push(ESC)
    out.push(byte)
  }
  out.push(EOF)
  return Uint8Array.from(out)
}

/**
 * Bytes outside a frame are skipped and a start-of-frame inside a frame
 * restarts it, so one corrupted frame costs one response rather than the
 * whole connection.
 */
export class FrameDecoder {
  private frame: number[] | null = null
  private escaped = false

  push(chunk: Uint8Array): Uint8Array[] {
    const frames: Uint8Array[] = []
    for (const byte of chunk) {
      if (this.frame === null) {
        if (byte === SOF) this.frame = []
        continue
      }
      if (this.frame.length >= MAX_FRAME_BYTES) {
        this.frame = byte === SOF ? [] : null
        this.escaped = false
        continue
      }
      if (this.escaped) {
        this.frame.push(byte)
        this.escaped = false
      } else if (byte === ESC) {
        this.escaped = true
      } else if (byte === SOF) {
        this.frame = []
      } else if (byte === EOF) {
        frames.push(Uint8Array.from(this.frame))
        this.frame = null
      } else {
        this.frame.push(byte)
      }
    }
    return frames
  }
}

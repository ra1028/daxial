import { create, fromBinary, toBinary } from '@bufbuild/protobuf'
import { ErrorConditions } from '../gen/meta_pb'
import {
  type Notification,
  type Request,
  type RequestResponse,
  RequestSchema,
  ResponseSchema,
} from '../gen/studio_pb'
import { encodeFrame, FrameDecoder } from './framing'
import type { Transport } from './transport'

export type RequestBody = Exclude<Request['subsystem'], { case: undefined }>
export type ResponseBody = Exclude<RequestResponse['subsystem'], { case: undefined }>

/** The firmware rejected the request before it reached a subsystem handler. */
export class MetaError extends Error {
  readonly condition: ErrorConditions
  constructor(condition: ErrorConditions) {
    super(
      condition === ErrorConditions.UNLOCK_REQUIRED
        ? 'The keyboard is locked. Press its Studio Unlock key, then try again.'
        : `The keyboard refused the request: ${ErrorConditions[condition] ?? condition}`,
    )
    this.name = 'MetaError'
    this.condition = condition
  }
}

export class NoResponseError extends Error {
  constructor() {
    super('The keyboard handled the request but returned no response')
    this.name = 'NoResponseError'
  }
}

export class TimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`No response from the keyboard within ${timeoutMs} ms`)
    this.name = 'TimeoutError'
  }
}

export class ClosedError extends Error {
  constructor(cause?: unknown) {
    super('The connection to the keyboard is closed', { cause })
    this.name = 'ClosedError'
  }
}

interface Pending {
  id: number
  resolve(response: RequestResponse): void
  reject(error: Error): void
}

export interface RpcClientOptions {
  timeoutMs?: number
}

/**
 * One request is in flight at a time: the firmware answers serially over a
 * single pipe. Responses are matched by request id, so an answer that arrives
 * after its request timed out is dropped instead of being handed to the next
 * caller.
 */
export class RpcClient {
  readonly label: string
  private readonly transport: Transport
  private readonly writer: WritableStreamDefaultWriter<Uint8Array>
  private readonly timeoutMs: number
  private readonly notificationListeners = new Set<(n: Notification) => void>()
  private readonly closeListeners = new Set<(cause?: unknown) => void>()
  private queue: Promise<unknown> = Promise.resolve()
  private pending: Pending | null = null
  private nextId = 1
  private closedWith: { cause?: unknown } | null = null

  constructor(transport: Transport, options: RpcClientOptions = {}) {
    this.transport = transport
    this.label = transport.label
    this.timeoutMs = options.timeoutMs ?? 5000
    this.writer = transport.writable.getWriter()
    void this.readLoop()
  }

  get closed(): boolean {
    return this.closedWith !== null
  }

  call(body: RequestBody): Promise<ResponseBody> {
    const run = this.queue.then(() => this.exchange(body))
    this.queue = run.catch(() => undefined)
    return run
  }

  onNotification(listener: (notification: Notification) => void): () => void {
    this.notificationListeners.add(listener)
    return () => this.notificationListeners.delete(listener)
  }

  onClose(listener: (cause?: unknown) => void): () => void {
    this.closeListeners.add(listener)
    return () => this.closeListeners.delete(listener)
  }

  async close(): Promise<void> {
    this.finish()
    // Teardown belongs to the transport: closing the writer first can wait forever on a pipe that never drains.
    await this.transport.close().catch(() => undefined)
  }

  private async exchange(body: RequestBody): Promise<ResponseBody> {
    if (this.closedWith) throw new ClosedError(this.closedWith.cause)
    const id = this.nextId++
    const request = create(RequestSchema, { requestId: id, subsystem: body })

    const response = await new Promise<RequestResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = null
        reject(new TimeoutError(this.timeoutMs))
      }, this.timeoutMs)
      const settle = () => {
        clearTimeout(timer)
        this.pending = null
      }
      this.pending = {
        id,
        resolve: (value) => {
          settle()
          resolve(value)
        },
        reject: (error) => {
          settle()
          reject(error)
        },
      }
      this.writer.write(encodeFrame(toBinary(RequestSchema, request))).catch((error) => {
        this.pending?.reject(new ClosedError(error))
      })
    })

    const { subsystem } = response
    if (subsystem.case === undefined) throw new NoResponseError()
    if (subsystem.case === 'meta') {
      const meta = subsystem.value.responseType
      if (meta.case === 'simpleError') throw new MetaError(meta.value)
      throw new NoResponseError()
    }
    return subsystem
  }

  private async readLoop(): Promise<void> {
    const decoder = new FrameDecoder()
    const reader = this.transport.readable.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        for (const frame of decoder.push(value)) this.dispatch(frame)
      }
      this.finish()
    } catch (error) {
      this.finish(error)
    } finally {
      reader.releaseLock()
    }
  }

  private dispatch(frame: Uint8Array): void {
    let type
    try {
      type = fromBinary(ResponseSchema, frame).type
    } catch {
      return
    }
    if (type.case === 'notification') {
      for (const listener of this.notificationListeners) listener(type.value)
    } else if (type.case === 'requestResponse' && this.pending?.id === type.value.requestId) {
      this.pending.resolve(type.value)
    }
  }

  private finish(cause?: unknown): void {
    if (this.closedWith) return
    this.closedWith = { cause }
    this.pending?.reject(new ClosedError(cause))
    for (const listener of this.closeListeners) listener(cause)
  }
}

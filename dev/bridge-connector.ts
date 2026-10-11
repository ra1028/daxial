import type { Connector } from '../src/app/connectors'
import type { Transport } from '../src/rpc/transport'

const URL = 'ws://127.0.0.1:8787'

function openBridge(): Promise<Transport> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(URL)
    socket.binaryType = 'arraybuffer'
    socket.onerror = () => reject(new Error(`No bridge at ${URL}. Start it with "pnpm bridge".`))
    socket.onopen = () => {
      const readable = new ReadableStream<Uint8Array>({
        start(controller) {
          socket.onmessage = (event) => controller.enqueue(new Uint8Array(event.data as ArrayBuffer))
          socket.onclose = (event) =>
            event.code === 1000 || event.code === 1005
              ? controller.close()
              : controller.error(new Error(event.reason || `The bridge closed the connection (${event.code})`))
        },
      })
      const writable = new WritableStream<Uint8Array>({ write: (chunk) => socket.send(new Uint8Array(chunk)) })
      resolve({ label: URL, readable, writable, close: async () => socket.close() })
    }
  })
}

export const bridgeConnector: Connector = {
  id: 'bridge',
  label: 'Connect through the dev bridge',
  description: `Real hardware via ${URL}, for automated checks.`,
  open: openBridge,
}

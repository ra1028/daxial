import { Duplex } from 'node:stream'
import { SerialPort } from 'serialport'
import type { Transport } from '../src/rpc/transport.ts'

/** The baud rate is ignored by USB CDC-ACM; ZMK Studio uses this value by convention. */
const BAUD_RATE = 12500

export async function findStudioPort(): Promise<string> {
  const fromEnv = process.env.DAXIAL_PORT
  if (fromEnv) return fromEnv
  const ports = (await SerialPort.list()).filter((port) => port.path.includes('usbmodem'))
  if (ports.length !== 1) {
    const found = ports.map((port) => port.path).join(', ') || 'none'
    throw new Error(`Expected exactly one usbmodem port, found: ${found}. Set DAXIAL_PORT.`)
  }
  // macOS lists the dial-in node (tty.*), whose open() blocks until carrier detect; cu.* does not.
  return ports[0].path.replace('/dev/tty.', '/dev/cu.')
}

export async function openSerialTransport(path: string): Promise<Transport> {
  const port = new SerialPort({ path, baudRate: BAUD_RATE, autoOpen: false })
  await new Promise<void>((resolve, reject) => port.open((error) => (error ? reject(error) : resolve())))
  const { readable, writable } = Duplex.toWeb(port)
  return {
    label: path,
    readable: readable as ReadableStream<Uint8Array>,
    writable: writable as WritableStream<Uint8Array>,
    close: () => new Promise<void>((resolve) => (port.isOpen ? port.close(() => resolve()) : resolve())),
  }
}

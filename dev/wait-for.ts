import { SerialPort } from 'serialport'
import { DeviceSession } from '../src/device/session.ts'
import { openSerialTransport } from './serial-transport.ts'

// Polls every usbmodem port until a keyboard carrying the given custom subsystem answers, then
// prints that port. Used to pick up a freshly flashed firmware without knowing its port name.
const [identifier] = process.argv.slice(2)
if (!identifier) throw new Error('usage: tsx dev/wait-for.ts <subsystem identifier>')

for (;;) {
  const ports = (await SerialPort.list()).filter((port) => port.path.includes('usbmodem'))
  for (const port of ports) {
    const path = port.path.replace('/dev/tty.', '/dev/cu.')
    try {
      const session = await DeviceSession.open(await openSerialTransport(path), { timeoutMs: 1500 })
      const found = session.subsystemIdentifiers.includes(identifier)
      await session.close()
      if (found) {
        console.log(path)
        process.exit(0)
      }
    } catch {
      // Not a Studio port, or the keyboard is mid-reboot.
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 10_000))
}

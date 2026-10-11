import { SerialPort } from 'serialport'
import { DeviceSession } from '../src/device/session.ts'
import { DAX_GESTURE_IDENTIFIER } from '../src/subsystems/dax-gesture.ts'
import { openSerialTransport } from './serial-transport.ts'

// Polls every usbmodem port until a keyboard answers the gesture subsystem's own requests (older
// firmware registers the subsystem but answers nothing), then prints that port.
for (;;) {
  const ports = (await SerialPort.list()).filter((port) => port.path.includes('usbmodem'))
  for (const port of ports) {
    const path = port.path.replace('/dev/tty.', '/dev/cu.')
    try {
      const session = await DeviceSession.open(await openSerialTransport(path), { timeoutMs: 1500 })
      const response = await session.subsystem(DAX_GESTURE_IDENTIFIER)?.call(Uint8Array.of(0x01, 0x00)).catch(() => null)
      await session.close()
      if (response?.length === 1 && response[0] === 0) {
        console.log(path)
        process.exit(0)
      }
    } catch {
      // Not a Studio port, or the keyboard is mid-reboot.
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 10_000))
}

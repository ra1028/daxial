import { DeviceSession } from '../src/device/session.ts'
import { findStudioPort, openSerialTransport } from './serial-transport.ts'

// Prints who is on the serial port and which custom subsystems it carries.
const session = await DeviceSession.open(await openSerialTransport(await findStudioPort()), { timeoutMs: 2000 })
console.log(JSON.stringify({ ...session.identity, subsystems: session.subsystemIdentifiers }))
await session.close()

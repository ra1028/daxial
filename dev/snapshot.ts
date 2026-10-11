import { writeFile } from 'node:fs/promises'
import { loadKeyboard } from '../src/device/model.ts'
import { DeviceSession } from '../src/device/session.ts'
import { toSnapshot } from '../src/device/snapshot.ts'
import { findStudioPort, openSerialTransport } from './serial-transport.ts'

const out = process.argv[2]
if (!out) throw new Error('usage: tsx dev/snapshot.ts <out.json>')

const session = await DeviceSession.open(await openSerialTransport(await findStudioPort()))
try {
  await writeFile(out, `${JSON.stringify(toSnapshot(await loadKeyboard(session)), null, 1)}\n`)
  console.log(`wrote ${out} from ${session.identity.name} (${session.identity.serialNumber})`)
} finally {
  await session.close()
}

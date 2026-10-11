import { MetaError, RpcClient, type RpcClientOptions } from '../rpc/client'
import { StudioApi } from '../rpc/studio'
import type { Transport } from '../rpc/transport'
import { RSR_IDENTIFIER, RsrApi } from '../subsystems/rsr'

export interface DeviceIdentity {
  name: string
  /** Hex of the hardware id. Stable per unit, so it keys anything stored per keyboard. */
  serialNumber: string
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

/**
 * One connected keyboard. Custom subsystem indexes differ per build, so they
 * are resolved here once and callers only ever name a subsystem by identifier.
 */
export class DeviceSession {
  readonly client: RpcClient
  readonly studio: StudioApi
  readonly identity: DeviceIdentity
  private readonly subsystemIndexes: Map<string, number>

  private constructor(client: RpcClient, identity: DeviceIdentity, subsystemIndexes: Map<string, number>) {
    this.client = client
    this.studio = new StudioApi(client)
    this.identity = identity
    this.subsystemIndexes = subsystemIndexes
  }

  static async open(transport: Transport, options?: RpcClientOptions): Promise<DeviceSession> {
    const client = new RpcClient(transport, options)
    try {
      const studio = new StudioApi(client)
      const info = await studio.getDeviceInfo()
      // Stock ZMK has no custom subsystems and refuses the request; any other failure is a real one.
      const subsystems = await studio.listCustomSubsystems().catch((error) => {
        if (error instanceof MetaError) return []
        throw error
      })
      const indexes = new Map(subsystems.map((subsystem) => [subsystem.identifier, subsystem.index]))
      return new DeviceSession(client, { name: info.name, serialNumber: toHex(info.serialNumber) }, indexes)
    } catch (error) {
      await client.close()
      throw error
    }
  }

  get subsystemIdentifiers(): string[] {
    return [...this.subsystemIndexes.keys()]
  }

  /** Null when the firmware was built without the runtime sensor rotate module. */
  get rsr(): RsrApi | null {
    const index = this.subsystemIndexes.get(RSR_IDENTIFIER)
    return index === undefined ? null : new RsrApi((payload) => this.studio.callCustom(index, payload))
  }

  close(): Promise<void> {
    return this.client.close()
  }
}

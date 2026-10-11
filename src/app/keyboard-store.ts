import { clone, create } from '@bufbuild/protobuf'
import { type EncoderModel, type KeyboardModel, loadKeyboard } from '../device/model'
import { DeviceSession } from '../device/session'
import { BehaviorBindingSchema, KeymapSchema } from '../gen/keymap_pb.js'
import type { BindingValue } from '../keymap/params'
import type { Transport } from '../rpc/transport'
import type { RsrBindingTarget } from '../subsystems/rsr'

export interface ConnectedKeyboard extends KeyboardModel {
  /** The firmware's own answer: keymap edits held in RAM that a power cycle would lose. */
  unsaved: boolean
}

export interface StoreState {
  phase: 'disconnected' | 'connecting' | 'connected'
  keyboard: ConnectedKeyboard | null
  /** A request to the keyboard is in flight. */
  busy: boolean
  error: string | null
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The single owner of the connection and of what the screens show. Every
 * change goes to the keyboard first; the state only ever reflects what the
 * keyboard confirmed.
 */
export class KeyboardStore {
  private state: StoreState = { phase: 'disconnected', keyboard: null, busy: false, error: null }
  private session: DeviceSession | null = null
  /** Bumped by every connect and disconnect, so a connect that was overtaken can tell and back out. */
  private generation = 0
  private queue: Promise<void> = Promise.resolve()
  private readonly listeners = new Set<() => void>()

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getState = (): StoreState => this.state

  async connect(open: () => Promise<Transport>): Promise<void> {
    if (this.state.phase !== 'disconnected') return
    const generation = ++this.generation
    this.update({ phase: 'connecting', error: null })
    let session: DeviceSession | null = null
    try {
      session = await DeviceSession.open(await open())
      const opened = session
      opened.client.onNotification(({ subsystem }) => {
        if (subsystem.case !== 'keymap' || this.session !== opened) return
        const { notificationType } = subsystem.value
        if (notificationType.case === 'unsavedChangesStatusChanged') this.patchKeyboard({ unsaved: notificationType.value })
      })
      opened.client.onClose(() => {
        if (this.session !== opened) return
        this.session = null
        this.update({ phase: 'disconnected', keyboard: null, busy: false, error: 'The keyboard disconnected.' })
      })
      const model = await loadKeyboard(opened)
      const unsaved = await opened.studio.checkUnsavedChanges()
      if (generation !== this.generation) return void (await opened.close())
      this.session = opened
      this.update({ phase: 'connected', keyboard: { ...model, unsaved } })
    } catch (error) {
      await session?.close()
      if (generation === this.generation) this.update({ phase: 'disconnected', keyboard: null, error: message(error) })
    }
  }

  async disconnect(): Promise<void> {
    this.generation++
    const { session } = this
    this.session = null
    this.update({ phase: 'disconnected', keyboard: null, busy: false, error: null })
    await session?.close()
  }

  dismissError(): void {
    this.update({ error: null })
  }

  /** Takes effect on the keyboard at once, in RAM; `saveChanges` makes it survive a power cycle. */
  setKeyBinding(layerId: number, keyPosition: number, binding: BindingValue): Promise<void> {
    return this.run(async (session, keyboard) => {
      try {
        await session.studio.setLayerBinding({ layerId, keyPosition, binding })
      } catch (error) {
        const keymap = await session.studio.getKeymap().catch(() => null)
        if (keymap) this.patchKeyboard({ keymap })
        throw error
      }
      const keymap = clone(KeymapSchema, keyboard.keymap)
      const layer = keymap.layers.find((candidate) => candidate.id === layerId)
      if (layer) layer.bindings[keyPosition] = create(BehaviorBindingSchema, binding)
      this.patchKeyboard({ keymap, unsaved: await session.studio.checkUnsavedChanges() })
    })
  }

  saveChanges(): Promise<void> {
    return this.run(async (session) => {
      await session.studio.saveChanges()
      this.patchKeyboard({ unsaved: await session.studio.checkUnsavedChanges() })
    })
  }

  discardChanges(): Promise<void> {
    return this.run(async (session) => {
      await session.studio.discardChanges()
      const keymap = await session.studio.getKeymap()
      this.patchKeyboard({ keymap, unsaved: await session.studio.checkUnsavedChanges() })
    })
  }

  /** Written to flash by the firmware at once; there is nothing to save or discard afterwards. */
  setEncoderBinding(target: RsrBindingTarget): Promise<void> {
    return this.run(async (session, keyboard) => {
      const { rsr } = session
      if (!rsr || !keyboard.encoders) throw new Error('This keyboard has no runtime encoder bindings.')
      const reread = async () => {
        const layers = await rsr.getAllLayerBindings(target.sensorIndex)
        const encoders: EncoderModel[] = keyboard.encoders!.map((encoder) =>
          encoder.sensor.index === target.sensorIndex ? { ...encoder, layers } : encoder,
        )
        this.patchKeyboard({ encoders })
      }
      try {
        await rsr.setBinding(target)
      } catch (error) {
        await reread().catch(() => undefined)
        throw error
      }
      await reread()
    })
  }

  /** Operations run one at a time, each against the state the previous one left. */
  private run(operation: (session: DeviceSession, keyboard: ConnectedKeyboard) => Promise<void>): Promise<void> {
    const next = this.queue.then(async () => {
      const { session } = this
      const { keyboard } = this.state
      if (!session || !keyboard) return
      this.update({ busy: true, error: null })
      try {
        await operation(session, keyboard)
      } catch (error) {
        if (this.session === session) this.update({ error: message(error) })
      } finally {
        if (this.session === session) this.update({ busy: false })
      }
    })
    this.queue = next
    return next
  }

  private patchKeyboard(patch: Partial<ConnectedKeyboard>): void {
    if (this.state.keyboard) this.update({ keyboard: { ...this.state.keyboard, ...patch } })
  }

  private update(patch: Partial<StoreState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }
}

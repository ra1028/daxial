import { DeviceSession } from '../src/device/session.ts'
import { CUSTOM_SETTINGS_IDENTIFIER, CustomSettingsApi } from '../src/subsystems/custom-settings.ts'
import { DAX_GESTURE_IDENTIFIER, DaxGestureApi } from '../src/subsystems/dax-gesture.ts'
import { DAX_TRACKBALL_CPI_KEY, DAX_TRACKBALL_IDENTIFIER } from '../src/subsystems/dax-trackball.ts'
import { RIP_IDENTIFIER, RipApi } from '../src/subsystems/rip.ts'
import { RUNTIME_COMBO_IDENTIFIER, RuntimeComboApi } from '../src/subsystems/runtime-combo.ts'
import { RUNTIME_MACRO_IDENTIFIER, RuntimeMacroApi } from '../src/subsystems/runtime-macro.ts'
import { findStudioPort, openSerialTransport } from './serial-transport.ts'

// Walks every feature subsystem on the connected keyboard: reads its state, makes one RAM-only
// change, reads it back, and discards it. Nothing is written to flash.
const session = await DeviceSession.open(await openSerialTransport(await findStudioPort()))
const show = (value: unknown) =>
  JSON.stringify(value, (key, each) => (key === '$typeName' ? undefined : each instanceof Uint8Array ? Buffer.from(each).toString('hex') : each))
let failures = 0
const section = async (name: string, run: () => Promise<void>) => {
  try {
    await run()
    console.log(`ok   ${name}`)
  } catch (error) {
    failures++
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}
const expect = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message)
}
const channel = (identifier: string) => {
  const found = session.subsystem(identifier)
  if (!found) throw new Error(`no ${identifier} subsystem`)
  return found
}

console.log('identity', show(session.identity), 'subsystems', show(session.subsystemIdentifiers))

await section('keymap', async () => {
  const keymap = await session.studio.getKeymap()
  const layouts = await session.studio.getPhysicalLayouts()
  console.log('     layers', keymap.layers.length, 'keys', layouts.layouts[layouts.activeLayoutIndex].keys.length, 'unsaved at connect', await session.studio.checkUnsavedChanges())
  expect(keymap.layers.every((layer) => layer.bindings.length === layouts.layouts[layouts.activeLayoutIndex].keys.length), 'binding count differs from key count')
})

await section('encoders', async () => {
  const { rsr } = session
  if (!rsr) throw new Error('no cormoran_rsr subsystem')
  for (const sensor of await rsr.getSensors()) {
    const bindings = await rsr.getAllLayerBindings(sensor.index)
    console.log(`     ${sensor.name}: ${bindings.length} layers, layer0 cw`, show(bindings[0]?.cwBinding))
  }
})

await section('trackball processors', async () => {
  const api = new RipApi(channel(RIP_IDENTIFIER))
  const processors = await api.listProcessors()
  for (const p of processors) {
    console.log(`     ${p.id} ${p.name}: ×${p.scaleMultiplier}/${p.scaleDivisor} swap=${p.xySwapEnabled} xInv=${p.xInvert} yInv=${p.yInvert} rot=${p.rotationDegrees} toScroll=${p.xyToScrollEnabled}`)
  }
  expect(processors.length > 0, 'no processors')
  const [first] = processors
  await api.set(first.id, 'scaleMultiplier', first.scaleMultiplier + 1)
  expect((await api.getProcessor(first.id))?.scaleMultiplier === first.scaleMultiplier + 1, 'RAM write not read back')
  await api.discardAll()
  expect((await api.getProcessor(first.id))?.scaleMultiplier === first.scaleMultiplier, 'discard did not revert')
})

await section('sensor CPI', async () => {
  const api = new CustomSettingsApi(channel(CUSTOM_SETTINGS_IDENTIFIER))
  const owner = session.subsystemIndex(DAX_TRACKBALL_IDENTIFIER)
  if (owner === null) throw new Error('no dax_trackball subsystem')
  const cpi = await api.getNumber(owner, DAX_TRACKBALL_CPI_KEY)
  console.log('    ', show(cpi))
  const next = cpi.value === 1000 ? 1200 : 1000
  await api.writeNumber(owner, DAX_TRACKBALL_CPI_KEY, next)
  const written = await api.getNumber(owner, DAX_TRACKBALL_CPI_KEY)
  expect(written.value === next && written.unsaved, `RAM write not read back: ${show(written)}`)
  await api.discard(owner)
  const reverted = await api.getNumber(owner, DAX_TRACKBALL_CPI_KEY)
  expect(reverted.value === cpi.value, `discard did not revert: ${show(reverted)}`)
})

await section('gestures', async () => {
  const owner = session.subsystemIndex(DAX_GESTURE_IDENTIFIER)
  if (owner === null) throw new Error('no dax_gesture subsystem')
  const api = new DaxGestureApi(new CustomSettingsApi(channel(CUSTOM_SETTINGS_IDENTIFIER)), owner, channel(DAX_GESTURE_IDENTIFIER))
  const config = await api.load()
  console.log('     tuning', show(config.tuning))
  for (const profile of config.profiles) console.log('     profile', show(profile))
  config.slots.forEach((gesture, index) => gesture && console.log(`     slot ${index}`, show(gesture)))
  expect(config.profiles.length > 0, 'no profiles')
  expect(config.slots.some((gesture) => gesture !== null), 'no gestures: the devicetree defaults were not seeded')

  const free = config.slots.findIndex((gesture) => gesture === null)
  const [first] = config.slots.filter((gesture) => gesture !== null)
  await api.setTuning('strokeSize', config.tuning.strokeSize + 10)
  await api.setSlot(free, { ...first, pattern: ['up', 'down', 'up'] })
  const edited = await api.load()
  expect(edited.tuning.strokeSize === config.tuning.strokeSize + 10, 'tuning write not read back')
  expect(edited.slots[free]?.pattern.join() === 'up,down,up', `slot write not read back: ${show(edited.slots[free])}`)
  await api.discard()
  // The firmware puts its defaults back into memory from a work item after a discard.
  await new Promise((resolve) => setTimeout(resolve, 300))
  const reverted = await api.load()
  expect(reverted.tuning.strokeSize === config.tuning.strokeSize, 'discard did not revert the tuning')
  expect(reverted.slots[free] === null, 'discard did not free the slot')
  expect(show(reverted.slots) === show(config.slots), 'the default gestures did not come back after a discard')

  // Nobody is drawing, so a capture that is cancelled must report an empty pattern.
  const events: unknown[] = []
  const stop = api.onEvent((event) => events.push(event))
  await api.setEvents(true)
  await api.beginCapture()
  await api.cancelCapture()
  await new Promise((resolve) => setTimeout(resolve, 500))
  await api.setEvents(false)
  stop()
  console.log('     events', show(events))
  expect(show(events) === show([{ kind: 'captureDone', pattern: [] }]), 'a cancelled capture did not report an empty pattern')
})

await section('combos', async () => {
  const api = new RuntimeComboApi(channel(RUNTIME_COMBO_IDENTIFIER))
  const settings = await api.getGlobalSettings()
  const slots = await api.listSlots()
  console.log('     global', show(settings))
  console.log('     slots', show(slots))
  await api.setTimeoutMs(settings.timeoutMs + 5)
  expect((await api.getGlobalSettings()).timeoutMs === settings.timeoutMs + 5, 'RAM write not read back')
  await api.discard()
  expect((await api.getGlobalSettings()).timeoutMs === settings.timeoutMs, 'discard did not revert')
})

await section('macros', async () => {
  const api = new RuntimeMacroApi(channel(RUNTIME_MACRO_IDENTIFIER))
  const list = await api.listMacros()
  console.log('     global', show(await api.getGlobalSettings()))
  console.log('     list', show(list))
  for (const summary of list.macros) console.log(`     slot ${summary.slot} ${summary.name}:`, show((await api.getMacro(summary.slot)).steps))
})

await session.close()
console.log(failures === 0 ? 'all sections ok' : `${failures} section(s) failed`)
process.exitCode = failures === 0 ? 0 : 1

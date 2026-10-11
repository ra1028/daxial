// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import snapshot from '../../fixtures/dax6.snapshot.json' with { type: 'json' }
import type { Connector } from '../app/connectors'
import { KeyboardStore } from '../app/keyboard-store'
import { type DeviceSnapshot, fromSnapshot } from '../device/snapshot'
import { createFakeKeyboard } from '../transport/fake-keyboard'
import { App } from './App'

const fake = (overrides: Partial<ReturnType<typeof fromSnapshot>> = {}): Connector => ({
  id: 'fake',
  label: 'Fake keyboard',
  description: 'In memory',
  open: async () => createFakeKeyboard({ ...fromSnapshot(snapshot as DeviceSnapshot), ...overrides }),
})

const bare: Connector = {
  id: 'bare',
  label: 'Fake keyboard',
  description: 'No custom subsystems',
  open: async () => createFakeKeyboard(fromSnapshot(snapshot as DeviceSnapshot), []),
}

async function connect(connector: Connector = fake()) {
  const user = userEvent.setup()
  render(<App store={new KeyboardStore()} connectors={[connector]} />)
  await user.click(screen.getByRole('button', { name: /Fake keyboard/ }))
  await screen.findByRole('heading', { name: 'dax6' })
  return user
}

afterEach(cleanup)

describe('App', () => {
  it('shows why a connection failed and stays on the connect screen', async () => {
    const user = userEvent.setup()
    const failing: Connector = { ...fake(), open: async () => Promise.reject(new Error('No port selected')) }
    render(<App store={new KeyboardStore()} connectors={[failing]} />)
    await user.click(screen.getByRole('button', { name: /Fake keyboard/ }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'No port selected')
  })

  it('does not offer a connector that cannot work in this browser', () => {
    render(<App store={new KeyboardStore()} connectors={[{ ...fake(), unavailable: 'No Web Serial here.' }]} />)
    expect(screen.getByRole('button', { name: /No Web Serial here/ })).toHaveProperty('disabled', true)
  })

  it('draws every key of the selected layer and follows the layer list', async () => {
    const user = await connect()
    const keys = screen.getByRole('group', { name: 'Keys' })
    expect(within(keys).getAllByRole('button')).toHaveLength(44)
    expect(within(keys).getByRole('button', { name: 'Key 1: Q' })).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Layer 3' }))
    expect(within(keys).queryByRole('button', { name: 'Key 1: Q' })).toBeNull()
  })

  it('applies a picked key at once, marks the keymap unsaved, and reverts on discard', async () => {
    const user = await connect()
    await user.click(screen.getByRole('button', { name: 'Key 1: Q' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search keys' }), 'esc')
    await user.click(screen.getByRole('button', { name: 'Esc' }))

    expect(await screen.findByRole('button', { name: 'Key 1: Esc' })).toBeDefined()
    expect(await screen.findByText('Unsaved changes')).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(await screen.findByRole('button', { name: 'Key 1: Q' })).toBeDefined()
    expect(await screen.findByText('All changes saved')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true)
  })

  it('adds a modifier to the selected key and keeps the edit after saving', async () => {
    const user = await connect()
    await user.click(screen.getByRole('button', { name: 'Key 1: Q' }))
    await user.click(screen.getByRole('button', { name: 'Left GUI' }))
    expect(await screen.findByRole('button', { name: 'Key 1: ⌘Q' })).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('All changes saved')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Key 1: ⌘Q' })).toBeDefined()
  })

  it('switches a key to another behavior with valid default parameters', async () => {
    const user = await connect()
    await user.click(screen.getByRole('button', { name: 'Key 1: Q' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Behavior' }), 'Momentary Layer')
    expect(await screen.findByRole('button', { name: 'Key 1: Layer 0, MO' })).toBeDefined()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Layer' }), 'Layer 4')
    expect(await screen.findByRole('button', { name: 'Key 1: Layer 4, MO' })).toBeDefined()
  })

  it('writes an encoder binding only when asked, and warns about a tap too short to scroll', async () => {
    const user = await connect()
    await user.click(screen.getByRole('tab', { name: 'Encoders' }))
    const cell = () => screen.getByRole('button', { name: /^encoder_left, Layer 2, Clockwise/ })
    await user.click(cell())

    const tap = screen.getByRole('spinbutton', { name: 'Tap duration (ms)' })
    await user.clear(tap)
    await user.type(tap, '10')
    expect(screen.getByText(/Below 16 ms/)).toBeDefined()
    expect(cell().getAttribute('aria-label')).toContain('tap 20 ms')

    await user.clear(tap)
    await user.type(tap, '30')
    expect(screen.queryByText(/Below 16 ms/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Write to keyboard' }))
    await screen.findByRole('button', { name: /^encoder_left, Layer 2, Clockwise.*tap 30 ms/ })
    expect(screen.getByText('All changes saved')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Write to keyboard' })).toHaveProperty('disabled', true)
  })

  it('shows the picker for the newly selected key, not the previous one', async () => {
    const user = await connect()
    await user.click(screen.getByRole('button', { name: 'Key 1: Q' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search keys' }), 'esc')
    await user.click(screen.getByRole('button', { name: 'Key 0: Tab' }))
    expect(screen.getByRole('searchbox', { name: 'Search keys' })).toHaveProperty('value', '')
    const choices = screen.getByRole('group', { name: 'Key choices' })
    expect(within(choices).getByRole('button', { name: 'Tab' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('shows the real value again after a number the keyboard would not accept', async () => {
    const user = await connect()
    await user.click(screen.getByRole('tab', { name: 'Encoders' }))
    await user.click(screen.getByRole('button', { name: /^encoder_left, Layer 2, Clockwise/ }))
    const tap = screen.getByRole('spinbutton', { name: 'Tap duration (ms)' })
    await user.clear(tap)
    expect(tap.getAttribute('aria-invalid')).toBe('true')
    await user.tab()
    expect(tap).toHaveProperty('value', '20')
  })

  it('renames the selected layer and offers to save it', async () => {
    const user = await connect()
    await user.click(screen.getByRole('button', { name: 'Layer 2' }))
    const field = screen.getByRole('textbox', { name: 'Layer name' })
    await user.type(field, 'Symbols{Enter}')
    expect(await screen.findByRole('button', { name: 'Symbols' })).toBeDefined()
    expect(await screen.findByText('Unsaved changes')).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('All changes saved')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Symbols' })).toBeDefined()
  })

  it('applies a trackball setting at once and lets the shared Discard undo it', async () => {
    const user = await connect()
    await user.click(screen.getByRole('tab', { name: 'Trackball' }))
    const pointer = await screen.findByRole('region', { name: 'pointer' })
    const invertY = within(pointer).getByRole('checkbox', { name: 'Invert Y' })
    expect(invertY).toHaveProperty('checked', false)
    expect(within(pointer).getByRole('checkbox', { name: 'Swap X and Y' })).toHaveProperty('checked', true)

    await user.click(invertY)
    await screen.findByText('Unsaved changes')
    expect(within(screen.getByRole('region', { name: 'pointer' })).getByRole('checkbox', { name: 'Invert Y' })).toHaveProperty('checked', true)

    await user.click(screen.getByRole('button', { name: 'Discard' }))
    await screen.findByText('All changes saved')
    await vi.waitFor(() =>
      expect(within(screen.getByRole('region', { name: 'pointer' })).getByRole('checkbox', { name: 'Invert Y' })).toHaveProperty('checked', false),
    )
  })

  it('keeps a saved trackball speed and shows it as a ratio', async () => {
    const user = await connect()
    await user.click(screen.getByRole('tab', { name: 'Trackball' }))
    const scroll = await screen.findByRole('region', { name: 'scroll' })
    expect(within(scroll).getByText(/×0\.016/)).toBeDefined()
    const divisor = within(scroll).getByRole('spinbutton', { name: 'Divide by' })
    await user.clear(divisor)
    await user.type(divisor, '32{Enter}')
    await screen.findByText('Unsaved changes')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('All changes saved')
    expect(within(screen.getByRole('region', { name: 'scroll' })).getByText(/×0\.031/)).toBeDefined()
  })

  it('hides a feature screen the firmware has no subsystem for', async () => {
    await connect(fake({ encoders: null }))
    expect(screen.getByRole('tab', { name: 'Trackball' })).toBeDefined()
    cleanup()
    render(<App store={new KeyboardStore()} connectors={[bare]} />)
    await userEvent.setup().click(screen.getByRole('button', { name: /Fake keyboard/ }))
    await screen.findByRole('heading', { name: 'dax6' })
    expect(screen.queryByRole('tab', { name: 'Trackball' })).toBeNull()
  })

  it('explains the missing encoder screen when the firmware has no runtime encoder bindings', async () => {
    const user = await connect(fake({ encoders: null }))
    await user.click(screen.getByRole('tab', { name: 'Encoders' }))
    expect(screen.getByText(/no runtime encoder bindings/)).toBeDefined()
  })

  it('returns to the connect screen on disconnect', async () => {
    const user = await connect()
    await user.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(await screen.findByRole('button', { name: /Fake keyboard/ })).toBeDefined()
  })
})

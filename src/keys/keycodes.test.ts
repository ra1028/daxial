import { describe, expect, it } from 'vitest'
import { findKeycode, KEYCODES, keycodeLabel, splitModifiers, withModifiers } from './keycodes'

const value = (name: string) => {
  const keycode = KEYCODES.find((candidate) => candidate.names.includes(name))
  if (!keycode) throw new Error(`no keycode named ${name}`)
  return keycode.value
}

describe('keycodes', () => {
  it('carries the values ZMK compiles for plain, shifted, and consumer keys', () => {
    expect(value('A')).toBe(0x070004)
    expect(value('EXCL')).toBe(0x0207001e)
    expect(value('C_VOL_UP')).toBe(0x0c00e9)
  })

  it('labels a key by its glyph, falling back to its shortest name', () => {
    expect(keycodeLabel(value('N1'))).toBe('1')
    expect(keycodeLabel(value('EXCL'))).toBe('!')
    expect(keycodeLabel(value('C_VOL_DN'))).toBe('Vol −')
    expect(keycodeLabel(value('F13'))).toBe('F13')
    expect(keycodeLabel(value('KP_N7'))).toBe('KP 7')
  })

  it('prefixes modifier glyphs when the combination has no name of its own', () => {
    expect(keycodeLabel(withModifiers(value('C'), 0x08))).toBe('⌘C')
    expect(keycodeLabel(withModifiers(value('TAB'), 0x01 | 0x02))).toBe('⌃⇧Tab')
  })

  it('shows the raw usage for a value outside the table', () => {
    expect(keycodeLabel(0x07ffff)).toBe('0x7ffff')
  })

  it('round-trips modifiers through the top byte, including the sign bit', () => {
    const packed = withModifiers(value('A'), 0x80)
    expect(packed).toBe(0x80070004)
    expect(splitModifiers(packed)).toEqual({ mods: 0x80, usage: 0x070004 })
  })

  it('files keys under the category a picker would show them in', () => {
    const category = (name: string) => findKeycode(value(name))?.category
    expect(category('Q')).toBe('Letters')
    expect(category('N5')).toBe('Numbers')
    expect(category('PIPE')).toBe('Symbols')
    expect(category('LEFT')).toBe('Navigation')
    expect(category('RSHFT')).toBe('Modifiers')
    expect(category('F5')).toBe('Function')
    expect(category('C_BRI_UP')).toBe('Media')
    expect(category('LANG1')).toBe('Language')
  })
})

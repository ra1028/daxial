import type { KeyPhysicalAttrs, Layer } from '../gen/keymap_pb.js'
import { describeBinding, type DescribeContext } from '../keymap/describe'

interface Props {
  keys: KeyPhysicalAttrs[]
  layer: Layer
  context: DescribeContext
  selected: number | null
  /** Keys shown pressed together, for a screen that picks a set of keys rather than one. */
  marked?: readonly number[]
  disabled?: boolean
  onSelect(keyPosition: number): void
}

/** Physical layouts are in hundredths of a key; rotation is in hundredths of a degree. */
const UNIT = 0.56
const GAP = 4

const toneClass = {
  key: 'bg-keycap-idle text-fg border-border',
  layer: 'bg-accent-soft text-fg border-border',
  action: 'bg-keycap-mod text-fg border-border',
  transparent: 'bg-keycap-trans text-keycap-trans-fg border-dashed border-border',
  none: 'bg-surface-3 text-fg-subtler border-border-subtle',
  unknown: 'bg-danger-soft text-danger border-danger',
} as const

const sizeClass = (text: string) => (text.length <= 2 ? 'text-base' : text.length <= 5 ? 'text-xs' : 'text-[10px]')

export function KeyboardView({ keys, layer, context, selected, marked, disabled, onSelect }: Props) {
  const width = Math.max(0, ...keys.map((key) => key.x + key.width)) * UNIT
  const height = Math.max(0, ...keys.map((key) => key.y + key.height)) * UNIT

  return (
    <div className="relative mx-auto" style={{ width, height }} role="group" aria-label="Keys">
      {keys.map((key, position) => {
        const binding = layer.bindings[position]
        const description = binding ? describeBinding(binding, context) : { primary: '?', tone: 'unknown' as const }
        const isMarked = marked?.includes(position) ?? false
        const isSelected = position === selected || isMarked
        const legend = [description.primary, description.secondary].filter(Boolean).join(', ') || 'no action'
        return (
          <button
            key={position}
            type="button"
            aria-pressed={isSelected}
            aria-label={`Key ${position}: ${legend}`}
            disabled={disabled}
            onClick={() => onSelect(position)}
            className={`absolute flex flex-col items-center justify-center overflow-hidden rounded-lg border font-mono leading-tight shadow-key transition-colors hover:border-border-strong ${
              toneClass[description.tone]
            } ${isSelected ? 'z-10 !border-accent ring-2 ring-accent-ring' : ''} ${isMarked ? '!bg-ink !text-white' : ''}`}
            style={{
              left: key.x * UNIT + GAP / 2,
              top: key.y * UNIT + GAP / 2,
              width: key.width * UNIT - GAP,
              height: key.height * UNIT - GAP,
              transform: key.r ? `rotate(${key.r / 100}deg)` : undefined,
              transformOrigin: key.r ? `${(key.rx - key.x) * UNIT}px ${(key.ry - key.y) * UNIT}px` : undefined,
            }}
          >
            <span className={`max-w-full truncate px-0.5 font-medium ${sizeClass(description.primary)}`}>
              {description.primary}
            </span>
            {description.secondary && (
              <span className="max-w-full truncate px-0.5 text-[9px] text-fg-subtle">{description.secondary}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

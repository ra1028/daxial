import { useId, useState } from 'react'
import type { GetBehaviorDetailsResponse } from '../gen/behaviors_pb.js'
import {
  type BindingValue,
  normalizeBinding,
  type ParamDescriptor,
  type ParamEditor,
  paramEditors,
  type ParamSlot,
} from '../keymap/params'
import { decodeTwoAxis, encodeTwoAxis, type TwoAxisKind, twoAxisKind } from '../keymap/two-axis'
import type { LayerLabel } from './context'
import { KeycodePicker } from './KeycodePicker'

interface Props {
  value: BindingValue
  behaviors: GetBehaviorDetailsResponse[]
  layers: LayerLabel[]
  disabled?: boolean
  /** Number fields update on every keystroke; for callers that hold a draft rather than writing through. */
  liveNumbers?: boolean
  onChange(binding: BindingValue): void
}

const fieldClass = 'h-8 rounded-md border border-border bg-surface-0 px-2 text-sm disabled:opacity-60'
const labelClass = 'text-[11px] font-semibold uppercase tracking-wide text-fg-subtle'

const of = (descriptors: ParamDescriptor[], kind: ParamDescriptor['valueType']['case']) =>
  descriptors.filter((descriptor) => descriptor.valueType.case === kind)

interface NumberFieldProps {
  label: string
  value: number
  min?: number
  max?: number
  disabled?: boolean
  /** Commit every valid keystroke instead of waiting for blur or Enter. */
  live?: boolean
  onCommit(value: number): void
}

/**
 * While focused the field shows what was typed; otherwise it shows the real
 * value, so a rejected or normalized entry never lingers on screen.
 */
export function NumberField({ label, value, min, max, disabled, live, onCommit }: NumberFieldProps) {
  const id = useId()
  const [typed, setTyped] = useState<string | null>(null)
  const parse = (text: string) => {
    const next = Number(text)
    const valid = text.trim() !== '' && Number.isInteger(next) && (min === undefined || next >= min) && (max === undefined || next <= max)
    return valid ? next : null
  }
  const commit = (text: string) => {
    const next = parse(text)
    if (next !== null && next !== value) onCommit(next)
  }
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        type="number"
        value={typed ?? String(value)}
        min={min}
        max={max}
        disabled={disabled}
        aria-invalid={typed !== null && parse(typed) === null}
        onFocus={() => setTyped(String(value))}
        onChange={(event) => {
          setTyped(event.target.value)
          if (live) commit(event.target.value)
        }}
        onBlur={(event) => {
          setTyped(null)
          if (!live) commit(event.target.value)
        }}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        className={`${fieldClass} w-28 font-mono aria-invalid:border-danger`}
      />
    </div>
  )
}

function DescribedParam(props: {
  live?: boolean
  title: string
  descriptors: ParamDescriptor[]
  value: number
  layers: LayerLabel[]
  disabled?: boolean
  onChange(value: number): void
}) {
  const id = useId()
  const constants = of(props.descriptors, 'constant')
  const ranges = of(props.descriptors, 'range')
  const takesLayer = of(props.descriptors, 'layerId').length > 0
  const takesKey = of(props.descriptors, 'hidUsage').length > 0

  return (
    <div className="flex flex-col gap-2">
      {constants.length > 0 && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-constant`} className={labelClass}>
            {props.title}
          </label>
          <select
            id={`${id}-constant`}
            value={props.value}
            disabled={props.disabled}
            onChange={(event) => props.onChange(Number(event.target.value))}
            className={`${fieldClass} w-56`}
          >
            {constants.map((descriptor) => (
              <option key={descriptor.name} value={descriptor.valueType.value as number}>
                {descriptor.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {takesLayer && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-layer`} className={labelClass}>
            {props.descriptors[0].name || props.title}
          </label>
          <select
            id={`${id}-layer`}
            value={props.value}
            disabled={props.disabled}
            onChange={(event) => props.onChange(Number(event.target.value))}
            className={`${fieldClass} w-56`}
          >
            {props.layers.map((layer) => (
              <option key={layer.id} value={layer.id}>
                {layer.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {ranges.map((descriptor) => {
        const range = descriptor.valueType.value as { min: number; max: number }
        return (
          <NumberField
            key={descriptor.name}
            label={`${descriptor.name || props.title} (${range.min}–${range.max})`}
            value={props.value}
            min={range.min}
            max={range.max}
            disabled={props.disabled}
            live={props.live}
            onCommit={props.onChange}
          />
        )
      })}
      {takesKey && (
        <div className="flex flex-col gap-1">
          <span className={labelClass}>{props.descriptors[0].name || props.title}</span>
          <KeycodePicker value={props.value} disabled={props.disabled} onChange={props.onChange} />
        </div>
      )}
    </div>
  )
}

function TwoAxisParam(props: { kind: TwoAxisKind; value: number; disabled?: boolean; live?: boolean; onChange(value: number): void }) {
  const { x, y } = decodeTwoAxis(props.value)
  return (
    <div className="flex gap-3">
      <NumberField label="X (right +)" value={x} min={-32768} max={32767} disabled={props.disabled} live={props.live} onCommit={(next) => props.onChange(encodeTwoAxis({ x: next, y }))} />
      <NumberField label={`Y (${props.kind.positiveY} +)`} value={y} min={-32768} max={32767} disabled={props.disabled} live={props.live} onCommit={(next) => props.onChange(encodeTwoAxis({ x, y: next }))} />
    </div>
  )
}

export function BindingEditor({ value, behaviors, layers, disabled, liveNumbers, onChange }: Props) {
  const behaviorFieldId = useId()
  const context = { layerIds: layers.map((layer) => layer.id) }
  const behavior = behaviors.find((candidate) => candidate.id === value.behaviorId)
  const sorted = [...behaviors].sort((a, b) => a.displayName.localeCompare(b.displayName))

  const change = (next: BindingValue) => {
    const target = behaviors.find((candidate) => candidate.id === next.behaviorId)
    onChange(target ? normalizeBinding(target, next, context) : next)
  }
  const editors = behavior ? paramEditors(behavior, value, context) : null
  const twoAxis = behavior ? twoAxisKind(behavior.displayName) : undefined

  const renderParam = (slot: ParamSlot, title: string, editor: ParamEditor) => {
    if (editor.kind === 'none') return null
    if (editor.kind === 'raw') {
      return (
        <NumberField
          key={slot}
          label={`${title} (raw)`}
          value={value[slot]}
          min={0}
          max={0xffffffff}
          disabled={disabled}
          live={liveNumbers}
          onCommit={(next) => change({ ...value, [slot]: next >>> 0 })}
        />
      )
    }
    return (
      <DescribedParam
        key={slot}
        title={title}
        descriptors={editor.descriptors}
        value={value[slot]}
        layers={layers}
        disabled={disabled}
        live={liveNumbers}
        onChange={(next) => change({ ...value, [slot]: next })}
      />
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={behaviorFieldId} className={labelClass}>
          Behavior
        </label>
        <select
          id={behaviorFieldId}
          value={value.behaviorId}
          disabled={disabled}
          onChange={(event) => change({ ...value, behaviorId: Number(event.target.value) })}
          className={`${fieldClass} w-56`}
        >
          {!behavior && <option value={value.behaviorId}>Unknown (#{value.behaviorId})</option>}
          {sorted.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.displayName}
            </option>
          ))}
        </select>
      </div>
      {twoAxis ? (
        <TwoAxisParam kind={twoAxis} value={value.param1} disabled={disabled} live={liveNumbers} onChange={(param1) => change({ ...value, param1 })} />
      ) : (
        editors && (
          <>
            {renderParam('param1', 'Parameter 1', editors.param1)}
            {renderParam('param2', 'Parameter 2', editors.param2)}
          </>
        )
      )}
    </div>
  )
}

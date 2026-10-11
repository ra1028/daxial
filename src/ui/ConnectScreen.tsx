import type { Connector } from '../app/connectors'

interface Props {
  connectors: Connector[]
  connecting: boolean
  error: string | null
  onConnect(connector: Connector): void
}

export function ConnectScreen({ connectors, connecting, error, onConnect }: Props) {
  return (
    <main className="flex h-full items-center justify-center p-6">
      <div className="flex w-full max-w-md flex-col gap-4 rounded-xl border border-border bg-surface-0 p-6 shadow-panel">
        <div>
          <h1 className="text-xl font-semibold">daxial</h1>
          <p className="text-sm text-fg-muted">Change what a dax keyboard does, live.</p>
        </div>
        {error && (
          <p role="alert" className="rounded-md bg-danger-soft p-2 text-sm text-danger">
            {error}
          </p>
        )}
        <ul className="flex flex-col gap-2">
          {connectors.map((connector) => (
            <li key={connector.id}>
              <button
                type="button"
                disabled={connecting || connector.unavailable !== undefined}
                onClick={() => onConnect(connector)}
                className="flex w-full flex-col items-start gap-0.5 rounded-lg border border-border px-3 py-2 text-left hover:border-border-strong disabled:opacity-50"
              >
                <span className="text-sm font-medium">{connector.label}</span>
                <span className="text-xs text-fg-subtle">{connector.unavailable ?? connector.description}</span>
              </button>
            </li>
          ))}
        </ul>
        <p role="status" className="h-4 text-xs text-fg-subtle">
          {connecting ? 'Connecting…' : ''}
        </p>
      </div>
    </main>
  )
}

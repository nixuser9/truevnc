import { useState } from 'react'
import { ConnectForm, type ConnectTarget } from '../features/connections/ConnectForm'
import { Viewer } from '../features/viewer/Viewer'

export function App(): React.JSX.Element {
  const [target, setTarget] = useState<ConnectTarget | null>(null)
  const [lastError, setLastError] = useState<string | null>(null)

  if (target) {
    return (
      <Viewer
        target={target}
        onExit={(error) => {
          setLastError(error)
          setTarget(null)
        }}
      />
    )
  }

  return (
    <main className="flex h-full items-center justify-center p-6">
      <div className="w-full max-w-md">
        <header className="mb-8 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-lg font-bold text-white">
            T
          </div>
          <div>
            <h1 className="text-xl font-semibold">TrueVNC</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">Connect to a VNC server</p>
          </div>
        </header>
        {lastError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          >
            {lastError}
          </div>
        )}
        <ConnectForm
          initial={null}
          onConnect={(t) => {
            setLastError(null)
            setTarget(t)
          }}
        />
      </div>
    </main>
  )
}

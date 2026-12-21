import { useState } from 'react'

const btn =
  'rounded-md px-3 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/40'

function Shell(props: { label: string; children: React.ReactNode; onCancel: () => void }): React.JSX.Element {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => e.key === 'Escape' && props.onCancel()}
      onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
        className="w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
      >
        {props.children}
      </div>
    </div>
  )
}

export function ConfirmDialog(props: {
  title: string
  message: string
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}): React.JSX.Element {
  return (
    <Shell label={props.title} onCancel={props.onCancel}>
      <h2 className="text-sm font-semibold">{props.title}</h2>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{props.message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className={`${btn} hover:bg-zinc-100 dark:hover:bg-zinc-800`} onClick={props.onCancel}>
          Cancel
        </button>
        <button
          type="button"
          autoFocus
          className={`${btn} text-white ${props.danger ? 'bg-red-600 hover:bg-red-500' : 'bg-indigo-600 hover:bg-indigo-500'}`}
          onClick={props.onConfirm}
        >
          {props.confirmLabel}
        </button>
      </div>
    </Shell>
  )
}

export function PromptDialog(props: {
  title: string
  label: string
  initial: string
  confirmLabel: string
  onConfirm: (value: string) => void
  onCancel: () => void
}): React.JSX.Element {
  const [value, setValue] = useState(props.initial)
  return (
    <Shell label={props.title} onCancel={props.onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          props.onConfirm(value)
        }}
      >
        <h2 className="text-sm font-semibold">{props.title}</h2>
        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">{props.label}</span>
          <input
            autoFocus
            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-zinc-700 dark:bg-zinc-950"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={`${btn} hover:bg-zinc-100 dark:hover:bg-zinc-800`} onClick={props.onCancel}>
            Cancel
          </button>
          <button type="submit" className={`${btn} bg-indigo-600 text-white hover:bg-indigo-500`}>
            {props.confirmLabel}
          </button>
        </div>
      </form>
    </Shell>
  )
}

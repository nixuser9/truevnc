import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface MenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
}
export type MenuEntry = MenuItem | 'separator'

/** A right-click menu at a screen position. Closes on outside click, Escape, blur or scroll. */
export function ContextMenu(props: {
  x: number
  y: number
  items: MenuEntry[]
  label: string
  onClose: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: props.x, top: props.y })
  const onClose = useRef(props.onClose)
  onClose.current = props.onClose

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPos({
      left: Math.max(4, Math.min(props.x, window.innerWidth - r.width - 4)),
      top: Math.max(4, Math.min(props.y, window.innerHeight - r.height - 4))
    })
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [props.x, props.y])

  useEffect(() => {
    const close = (): void => onClose.current()
    const onDown = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const next = buttons[(i + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]
        next?.focus()
      }
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [])

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={props.label}
      style={{ left: pos.left, top: pos.top }}
      className="fixed z-50 min-w-48 rounded-lg border border-zinc-200 bg-white py-1 text-sm shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
    >
      {props.items.map((item, i) =>
        item === 'separator' ? (
          <div key={i} className="my-1 border-t border-zinc-200 dark:border-zinc-700" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              props.onClose()
              item.onSelect()
            }}
            className={`block w-full px-3 py-1.5 text-left outline-none hover:bg-zinc-100 focus:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800 ${
              item.danger ? 'text-red-600 dark:text-red-400' : ''
            }`}
          >
            {item.label}
          </button>
        )
      )}
    </div>
  )
}

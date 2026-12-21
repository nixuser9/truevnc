import type { SessionColor } from '@shared/schemas/saved-connection'

export const COLOR_DOT: Record<SessionColor, string> = {
  none: 'bg-transparent',
  red: 'bg-red-500',
  orange: 'bg-orange-500',
  yellow: 'bg-yellow-400',
  green: 'bg-emerald-500',
  blue: 'bg-sky-500',
  purple: 'bg-violet-500',
  gray: 'bg-zinc-400'
}

export const COLOR_LABEL: Record<SessionColor, string> = {
  none: 'No color',
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  purple: 'Purple',
  gray: 'Gray'
}

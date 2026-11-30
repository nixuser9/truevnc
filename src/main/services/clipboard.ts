import { clipboard } from 'electron'
import { MAX_CLIPBOARD_CHARS } from '../../shared/constants/limits'

/** Text-only clipboard access with a size cap. Other formats are ignored. */
export async function readClipboardText(): Promise<string> {
  const text = await clipboard.readText()
  return text.length > MAX_CLIPBOARD_CHARS ? '' : text
}

export async function writeClipboardText(text: string): Promise<void> {
  if (text.length > MAX_CLIPBOARD_CHARS) return
  await clipboard.writeText(text)
}

import type { TrueVncApi } from '@shared/types/api'

declare global {
  interface Window {
    truevnc: TrueVncApi
  }
}

export {}

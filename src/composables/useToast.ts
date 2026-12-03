import { shallowRef } from 'vue'

export interface ToastItem {
  id: number
  message: string
  tone?: 'info' | 'success' | 'danger'
  actionLabel?: string
  onAction?: () => void
  onDismiss?: () => void
}

const toasts = shallowRef<ToastItem[]>([])
const timers = new Map<number, number>()
let nextId = 1

export function dismissToast(id: number, runDismiss = true): void {
  const timer = timers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    timers.delete(id)
  }
  const existing = toasts.value.find((t) => t.id === id)
  if (!existing) return
  toasts.value = toasts.value.filter((t) => t.id !== id)
  if (runDismiss) {
    existing.onDismiss?.()
  }
}

export function triggerToastAction(id: number): void {
  const existing = toasts.value.find((t) => t.id === id)
  if (!existing) return
  dismissToast(id, false)
  existing.onAction?.()
}

export function showToast(options: {
  message: string
  tone?: 'info' | 'success' | 'danger'
  durationMs?: number
  actionLabel?: string
  onAction?: () => void
  onDismiss?: () => void
}): number {
  const id = nextId++
  const item: ToastItem = {
    id,
    message: options.message,
    tone: options.tone ?? 'info',
    actionLabel: options.actionLabel,
    onAction: options.onAction,
    onDismiss: options.onDismiss,
  }
  toasts.value = [...toasts.value, item]
  const duration = options.durationMs ?? 4000
  if (duration > 0 && typeof window !== 'undefined') {
    const timer = window.setTimeout(() => {
      dismissToast(id, true)
    }, duration)
    timers.set(id, timer)
  }
  return id
}

export function useToast() {
  return {
    toasts,
    showToast,
    dismissToast,
    triggerToastAction,
  }
}

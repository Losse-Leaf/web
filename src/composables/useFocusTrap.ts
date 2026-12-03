/**
 * 模态框焦点陷阱 (MOB-OPT-P1 · a11y)
 *
 * 弹窗打开时将 Tab 键导航限制在最顶层激活的弹窗内部（LIFO 栈），
 * 放行 Teleport 到 body 的子浮层（[data-focus-trap-allow="true"]），
 * 支持 [autofocus] 优先聚焦并在关闭后安全恢复先前焦点。
 */
import { onBeforeUnmount, type Ref, watch, nextTick } from 'vue'
import { useEscapeClose } from './useEscapeClose'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

const trapStack: symbol[] = []

export function useFocusTrap(
  containerRef: Ref<HTMLElement | null>,
  isOpen: () => boolean,
  options?: { onEscape?: () => void },
) {
  const id = Symbol('focus-trap')
  let previouslyFocused: HTMLElement | null = null
  let listenerAttached = false

  if (options?.onEscape) {
    useEscapeClose(isOpen, () => options.onEscape?.())
  }

  const isTopTrap = () => trapStack[trapStack.length - 1] === id

  const getFocusableElements = (): HTMLElement[] => {
    if (!containerRef.value) return []
    return Array.from(containerRef.value.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => el.offsetParent !== null,
    )
  }

  const handleKeydown = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !isTopTrap()) return

    const activeEl = document.activeElement as HTMLElement | null
    if (activeEl?.closest('[data-focus-trap-allow="true"]')) {
      return
    }

    const focusable = getFocusableElements()
    if (focusable.length === 0) return

    const first = focusable[0]
    const last = focusable[focusable.length - 1]

    if (e.shiftKey) {
      if (activeEl === first || !containerRef.value?.contains(activeEl)) {
        e.preventDefault()
        last.focus()
      }
    } else {
      if (activeEl === last || !containerRef.value?.contains(activeEl)) {
        e.preventDefault()
        first.focus()
      }
    }
  }

  const activate = () => {
    const existingIdx = trapStack.indexOf(id)
    if (existingIdx !== -1) trapStack.splice(existingIdx, 1)
    trapStack.push(id)

    previouslyFocused = document.activeElement as HTMLElement | null
    if (!listenerAttached) {
      document.addEventListener('keydown', handleKeydown)
      listenerAttached = true
    }
    nextTick(() => {
      if (!isTopTrap() || !containerRef.value) return
      const autoEl = containerRef.value.querySelector<HTMLElement>('[autofocus]')
      if (autoEl && !autoEl.hasAttribute('disabled') && autoEl.offsetParent !== null) {
        autoEl.focus()
        return
      }
      const focusable = getFocusableElements()
      if (focusable.length > 0) {
        focusable[0].focus()
      }
    })
  }

  const deactivate = () => {
    const idx = trapStack.indexOf(id)
    if (idx !== -1) trapStack.splice(idx, 1)

    if (listenerAttached) {
      document.removeEventListener('keydown', handleKeydown)
      listenerAttached = false
    }
    if (
      previouslyFocused &&
      document.contains(previouslyFocused) &&
      typeof previouslyFocused.focus === 'function'
    ) {
      previouslyFocused.focus()
    }
    previouslyFocused = null
  }

  watch(
    isOpen,
    (open) => {
      if (open) activate()
      else deactivate()
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    deactivate()
  })
}

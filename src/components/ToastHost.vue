<script setup lang="ts">
import { X, RotateCcw } from 'lucide-vue-next'
import { useToast } from '../composables/useToast'

const { toasts, dismissToast, triggerToastAction } = useToast()
</script>

<template>
  <Teleport to="body">
    <div
      aria-live="polite"
      aria-atomic="true"
      class="fixed z-[220] bottom-20 md:bottom-6 right-4 sm:right-6 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
    >
      <div
        v-for="item in toasts"
        :key="item.id"
        role="status"
        class="pointer-events-auto flex items-center justify-between gap-3 px-4 py-2.5 rounded-xs border shadow-[0_12px_32px_rgba(0,0,0,0.16)] bg-[var(--bg-archive)] text-xs font-mono-archive animate-in fade-in slide-in-from-top-2"
        :class="
          item.tone === 'danger'
            ? 'border-[var(--accent-vermilion)]/60 text-[var(--accent-vermilion)]'
            : item.tone === 'success'
              ? 'border-[var(--accent-moss)]/60 text-[var(--ink-primary)]'
              : 'border-[var(--border-subtle)] text-[var(--ink-primary)]'
        "
      >
        <span class="truncate">{{ item.message }}</span>
        <div class="flex items-center gap-2 shrink-0">
          <button
            v-if="item.actionLabel"
            type="button"
            @click="triggerToastAction(item.id)"
            class="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[var(--ink-primary)] text-[var(--bg-archive)] hover:opacity-90 cursor-pointer"
          >
            <RotateCcw class="w-3 h-3" />
            <span>{{ item.actionLabel }}</span>
          </button>
          <button
            type="button"
            @click="dismissToast(item.id, true)"
            aria-label="关闭通知"
            class="p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <X class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

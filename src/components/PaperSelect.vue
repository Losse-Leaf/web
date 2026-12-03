<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { ChevronDown, Check } from 'lucide-vue-next'
import { useFloatingDropdown } from '../composables/useFloatingDropdown'

export interface PaperSelectOption {
  value: string | number | null
  label: string
  sublabel?: string
  badge?: string
}

const props = withDefaults(
  defineProps<{
    modelValue: string | number | null | undefined
    options: PaperSelectOption[]
    placeholder?: string
    size?: 'xs' | 'sm' | 'md'
    font?: 'mono' | 'serif'
    disabled?: boolean
  }>(),
  {
    placeholder: '请选择...',
    size: 'md',
    font: 'mono',
    disabled: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', val: any): void
  (e: 'change', val: any): void
}>()

const isOpen = ref(false)
const triggerRef = ref<HTMLElement | null>(null)
const menuRef = ref<HTMLElement | null>(null)
const focusedIdx = ref(-1)

watch(isOpen, (open) => {
  if (open) {
    const idx = props.options.findIndex((o) => o.value == props.modelValue)
    focusedIdx.value = idx >= 0 ? idx : 0
  } else {
    focusedIdx.value = -1
  }
})

const { floatingStyle: dropdownStyle } = useFloatingDropdown({
  triggerRef,
  panelRef: menuRef,
  isOpen,
  estimatedHeight: () => Math.min(props.options.length * 36 + 12, 240),
  minWidth: 140,
  offset: 4,
})

const selectedOption = computed(() => {
  return props.options.find((o) => o.value == props.modelValue) || null
})

const displayLabel = computed(() => {
  if (selectedOption.value) {
    return selectedOption.value.label
  }
  return props.placeholder
})

const sizeClasses = computed(() => {
  switch (props.size) {
    case 'xs':
      return 'px-2 py-1 text-xs'
    case 'sm':
      return 'px-2.5 py-1.5 text-xs'
    default:
      return 'px-3 py-2 text-xs'
  }
})

const fontClass = computed(() => {
  return props.font === 'serif' ? 'font-serif-editorial' : 'font-mono-archive'
})

const toggleDropdown = () => {
  if (props.disabled) return
  isOpen.value = !isOpen.value
}

const selectOption = (opt: PaperSelectOption) => {
  emit('update:modelValue', opt.value)
  emit('change', opt.value)
  isOpen.value = false
  nextTick(() => triggerRef.value?.focus())
}

const handleKeydown = (e: KeyboardEvent) => {
  if (props.disabled) return
  if (e.key === 'Escape') {
    if (isOpen.value) {
      e.preventDefault()
      e.stopPropagation()
      isOpen.value = false
      triggerRef.value?.focus()
    }
    return
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!isOpen.value) {
      isOpen.value = true
      return
    }
    const len = props.options.length
    if (len === 0) return
    const delta = e.key === 'ArrowDown' ? 1 : -1
    focusedIdx.value = ((focusedIdx.value < 0 ? 0 : focusedIdx.value) + delta + len) % len
    return
  }
  if (e.key === 'Enter' || e.key === ' ') {
    if (isOpen.value && focusedIdx.value >= 0 && props.options[focusedIdx.value]) {
      e.preventDefault()
      selectOption(props.options[focusedIdx.value])
    }
  }
}
</script>

<template>
  <div class="relative inline-block w-full text-left" :class="fontClass">
    <!-- 纸本触发器按钮 (彻底替代系统原生 select) -->
    <button
      ref="triggerRef"
      type="button"
      :disabled="disabled"
      :aria-expanded="isOpen"
      aria-haspopup="listbox"
      @click="toggleDropdown"
      @keydown="handleKeydown"
      class="w-full bg-[var(--bg-archive)] border rounded-xs flex items-center justify-between gap-2 transition-colors outline-none cursor-pointer select-none"
      :class="[
        sizeClasses,
        isOpen
          ? 'border-[var(--ink-primary)] text-[var(--ink-primary)]'
          : 'border-[var(--border-subtle)] hover:border-[var(--ink-primary)]/70 text-[var(--ink-primary)]',
        disabled ? 'opacity-50 cursor-not-allowed' : '',
      ]"
    >
      <span
        class="truncate"
        :class="selectedOption ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-muted)]'"
      >
        {{ displayLabel }}
      </span>
      <ChevronDown
        class="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0 transition-transform duration-200"
        :class="isOpen ? 'rotate-180 text-[var(--ink-primary)]' : ''"
      />
    </button>

    <!-- 纸本浮层菜单 (Teleport 至 body 避免被弹窗 overflow 裁剪) -->
    <Teleport to="body">
      <div
        v-if="isOpen"
        ref="menuRef"
        data-focus-trap-allow="true"
        role="listbox"
        :style="dropdownStyle"
        @keydown="handleKeydown"
        class="bg-[var(--bg-archive)] border border-[var(--border-subtle)] rounded-xs shadow-[0_10px_30px_rgba(0,0,0,0.14)] max-h-60 overflow-y-auto divide-y divide-[var(--border-subtle)]/40 text-xs animate-in fade-in anim-duration-150"
        :class="fontClass"
      >
        <div
          v-if="options.length === 0"
          class="px-3 py-2.5 text-[var(--ink-muted)] text-center italic font-serif-editorial"
        >
          暂无可选项
        </div>
        <button
          v-for="(opt, idx) in options"
          :key="opt.value !== null ? String(opt.value) : `null-${idx}`"
          type="button"
          role="option"
          :aria-selected="opt.value == modelValue"
          @click="selectOption(opt)"
          @mouseenter="focusedIdx = idx"
          class="w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
          :class="
            opt.value == modelValue
              ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] font-medium'
              : focusedIdx === idx
                ? 'bg-[var(--bg-subtle)]/70 text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]/60 hover:text-[var(--ink-primary)]'
          "
        >
          <div class="truncate flex items-center gap-1.5">
            <span class="truncate">{{ opt.label }}</span>
            <span v-if="opt.sublabel" class="text-[11px] text-[var(--ink-muted)] truncate">
              {{ opt.sublabel }}
            </span>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span
              v-if="opt.badge"
              class="text-[11px] px-1.5 py-0.2 rounded-xs border border-[var(--border-subtle)] text-[var(--ink-muted)]"
            >
              {{ opt.badge }}
            </span>
            <Check
              v-if="opt.value == modelValue"
              class="w-3.5 h-3.5 text-[var(--accent-warm)] shrink-0"
            />
          </div>
        </button>
      </div>
    </Teleport>
  </div>
</template>

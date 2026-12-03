<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { X, Camera, MapPin, Calendar, ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { useBodyScrollLock } from '../composables/useBodyScrollLock'
import { useFocusTrap } from '../composables/useFocusTrap'

export interface LightboxImage {
  url: string
  title?: string
  meta?: string
  location?: string
  date?: string
}

const props = defineProps<{
  isOpen: boolean
  imageUrl?: string
  images?: LightboxImage[]
  initialIndex?: number
  title?: string
  meta?: string
  location?: string
  date?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const slides = computed<LightboxImage[]>(() => {
  if (props.images && props.images.length > 0) {
    return props.images.filter((img) => Boolean(img?.url))
  }
  if (props.imageUrl) {
    return [
      {
        url: props.imageUrl,
        title: props.title,
        meta: props.meta,
        location: props.location,
        date: props.date,
      },
    ]
  }
  return []
})

const currentIndex = ref(0)

const activeSlide = computed<LightboxImage | null>(() => {
  if (slides.value.length === 0) return null
  const idx = Math.min(slides.value.length - 1, Math.max(0, currentIndex.value))
  return slides.value[idx] ?? null
})

const activeUrl = computed(() => activeSlide.value?.url || props.imageUrl || '')
const activeTitle = computed(() => activeSlide.value?.title ?? props.title ?? '')
const activeMeta = computed(() => activeSlide.value?.meta ?? props.meta ?? '')
const activeLocation = computed(() => activeSlide.value?.location ?? props.location ?? '')
const activeDate = computed(() => activeSlide.value?.date ?? props.date ?? '')

const scale = ref(1)
const imageStageRef = ref<HTMLElement | null>(null)
const offsetX = ref(0)
const offsetY = ref(0)
const dragging = ref(false)
const swipeX = ref(0)
const swipeY = ref(0)
const pinchStartDistance = ref(0)
const pinchStartScale = ref(1)
const panStart = ref({ x: 0, y: 0 })

const reset = () => {
  scale.value = 1
  offsetX.value = 0
  offsetY.value = 0
  swipeX.value = 0
  swipeY.value = 0
  dragging.value = false
}

const goPrev = () => {
  if (slides.value.length <= 1) return
  currentIndex.value = (currentIndex.value - 1 + slides.value.length) % slides.value.length
  reset()
}

const goNext = () => {
  if (slides.value.length <= 1) return
  currentIndex.value = (currentIndex.value + 1) % slides.value.length
  reset()
}

const distance = (t1: Touch, t2: Touch) =>
  Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY)

const onTouchStart = (e: TouchEvent) => {
  if (e.touches.length === 2) {
    pinchStartDistance.value = distance(e.touches[0], e.touches[1])
    pinchStartScale.value = scale.value
  } else if (e.touches.length === 1) {
    dragging.value = true
    panStart.value = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
}

const onTouchMove = (e: TouchEvent) => {
  if (e.touches.length === 2 && pinchStartDistance.value > 0) {
    e.preventDefault()
    const d = distance(e.touches[0], e.touches[1])
    const next = Math.min(4, Math.max(1, pinchStartScale.value * (d / pinchStartDistance.value)))
    scale.value = next
  } else if (e.touches.length === 1 && dragging.value) {
    const dy = e.touches[0].clientY - panStart.value.y
    const dx = e.touches[0].clientX - panStart.value.x
    if (scale.value > 1.02) {
      e.preventDefault()
      offsetX.value = dx
      offsetY.value = dy
    } else if (slides.value.length > 1 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      swipeX.value = dx
      swipeY.value = 0
    } else if (dy > 0) {
      swipeY.value = dy
      swipeX.value = 0
    }
  }
}

const onTouchEnd = () => {
  pinchStartDistance.value = 0
  if (!dragging.value) return
  dragging.value = false
  if (scale.value <= 1.02) {
    if (slides.value.length > 1 && Math.abs(swipeX.value) > 56) {
      if (swipeX.value < 0) goNext()
      else goPrev()
      return
    }
    if (swipeY.value > 90) {
      emit('close')
    }
  }
  swipeX.value = 0
  swipeY.value = 0
}

const onStageKeydown = (e: KeyboardEvent) => {
  if (!props.isOpen || slides.value.length <= 1) return
  if (e.key === 'ArrowLeft') {
    e.preventDefault()
    goPrev()
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    goNext()
  }
}

const dialogRef = ref<HTMLElement | null>(null)
useBodyScrollLock(() => props.isOpen)
useFocusTrap(dialogRef, () => props.isOpen, { onEscape: () => emit('close') })

watch(
  () => [props.isOpen, props.initialIndex, slides.value.length] as const,
  ([open, initIdx, len]) => {
    if (open) {
      const idx = typeof initIdx === 'number' && len > 0 ? Math.min(len - 1, Math.max(0, initIdx)) : 0
      currentIndex.value = idx
      reset()
    }
  },
  { immediate: true },
)

watch(
  () => [props.isOpen, imageStageRef.value] as const,
  ([open, el], _old, onCleanup) => {
    if (open) {
      window.addEventListener('keydown', onStageKeydown)
      onCleanup(() => {
        window.removeEventListener('keydown', onStageKeydown)
      })
    }
    if (open && el) {
      el.addEventListener('touchmove', onTouchMove, { passive: false })
      onCleanup(() => {
        el.removeEventListener('touchmove', onTouchMove)
      })
    }
  },
  { immediate: true, flush: 'post' },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onStageKeydown)
  imageStageRef.value?.removeEventListener('touchmove', onTouchMove)
})
</script>

<template>
  <div
    v-if="isOpen"
    ref="dialogRef"
    role="dialog"
    aria-modal="true"
    aria-label="暗房底片灯箱"
    class="fixed inset-0 z-[100] flex flex-col justify-between p-3 sm:p-8 bg-[#121110]/95 backdrop-blur-md text-[#ece9e1] animate-in fade-in duration-200 select-none cursor-default"
    style="padding-top: max(0.75rem, env(safe-area-inset-top, 0px)); padding-bottom: max(0.75rem, env(safe-area-inset-bottom, 0px));"
    @click.self="emit('close')"
  >
    <!-- 顶部暗房灯箱控制栏 -->
    <header class="w-full max-w-6xl mx-auto flex items-center justify-between py-2 border-b border-white/10 text-xs font-mono-archive text-[#98958c]">
      <div class="flex items-center gap-3">
        <span class="text-[#d8764b] font-medium tracking-widest">暗房底片灯箱</span>
        <span class="hidden sm:inline opacity-60">· 胶片原图查看</span>
        <span
          v-if="slides.length > 1"
          class="px-2 py-0.5 rounded-xs bg-white/10 text-[#ece9e1] tabular-nums"
        >
          {{ currentIndex + 1 }} / {{ slides.length }}
        </span>
      </div>

      <button
        @click="emit('close')"
        class="inline-flex items-center gap-1.5 px-3 py-1 text-xs text-[#ece9e1] hover:text-[#d8764b] border border-white/10 hover:border-white/30 rounded-xs transition-colors cursor-pointer"
      >
        <span class="hidden sm:inline">ESC 关闭</span>
        <span class="sm:hidden">关闭</span>
        <X class="w-3.5 h-3.5" />
      </button>
    </header>

    <!-- 中央装裱大图视口 -->
    <main
      class="relative flex-grow flex items-center justify-center p-2 sm:p-6 overflow-hidden"
      @click.self="emit('close')"
    >
      <button
        v-if="slides.length > 1"
        type="button"
        @click.stop="goPrev"
        aria-label="上一张"
        class="hidden sm:flex items-center justify-center absolute left-2 sm:left-4 z-10 w-10 h-10 rounded-full bg-black/55 hover:bg-black/80 text-[#ece9e1] border border-white/15 cursor-pointer transition-colors"
      >
        <ChevronLeft class="w-5 h-5" />
      </button>

      <div
        ref="imageStageRef"
        class="relative max-w-5xl max-h-[76dvh] sm:max-h-[76vh] flex flex-col items-center"
        :style="{
          transform: `translate(${offsetX + swipeX}px, ${offsetY + swipeY}px) scale(${scale})`,
          transition: dragging ? 'none' : 'transform 180ms cubic-bezier(0.16,1,0.3,1)',
          opacity: swipeY > 0 ? Math.max(0.3, 1 - swipeY / 400) : 1
        }"
        @touchstart.passive="onTouchStart"
        @touchend="onTouchEnd"
        @touchcancel="onTouchEnd"
      >
        <img
          :key="activeUrl"
          :src="activeUrl"
          :alt="activeTitle || '底片装裱'"
          class="max-w-full max-h-[76dvh] sm:max-h-[76vh] object-contain rounded-xs shadow-[0_25px_60px_rgba(0,0,0,0.6)] ring-1 ring-white/10 select-none"
          loading="lazy"
          decoding="async"
        >
      </div>

      <button
        v-if="slides.length > 1"
        type="button"
        @click.stop="goNext"
        aria-label="下一张"
        class="hidden sm:flex items-center justify-center absolute right-2 sm:right-4 z-10 w-10 h-10 rounded-full bg-black/55 hover:bg-black/80 text-[#ece9e1] border border-white/15 cursor-pointer transition-colors"
      >
        <ChevronRight class="w-5 h-5" />
      </button>
    </main>

    <!-- 底部出版元信息装裱条 -->
    <footer class="w-full max-w-6xl mx-auto py-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-4 text-xs font-mono-archive">
      <div class="space-y-1">
        <h4 v-if="activeTitle" class="font-serif-editorial text-base sm:text-lg text-[#ece9e1] font-normal">
          {{ activeTitle }}
        </h4>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#98958c]">
          <span v-if="activeDate" class="inline-flex items-center gap-1">
            <Calendar class="w-3 h-3 text-[#d8764b]" />
            <span>{{ activeDate }}</span>
          </span>
          <span v-if="activeLocation" class="inline-flex items-center gap-1">
            <MapPin class="w-3 h-3 text-[#d8764b]" />
            <span>{{ activeLocation }}</span>
          </span>
          <span v-if="activeMeta" class="inline-flex items-center gap-1 text-[#ece9e1]/80">
            <Camera class="w-3 h-3 text-[#d8764b]" />
            <span>{{ activeMeta }}</span>
          </span>
        </div>
      </div>

      <div class="flex items-center gap-3">
        <div v-if="slides.length > 1" class="flex sm:hidden items-center gap-2">
          <button
            type="button"
            @click="goPrev"
            aria-label="上一张"
            class="px-2.5 py-1 border border-white/15 rounded-xs text-[#ece9e1]"
          >
            上一张
          </button>
          <button
            type="button"
            @click="goNext"
            aria-label="下一张"
            class="px-2.5 py-1 border border-white/15 rounded-xs text-[#ece9e1]"
          >
            下一张
          </button>
        </div>
        <div class="text-[#78756d] text-[11px] hidden sm:block">
          {{ slides.length > 1 ? '← → 切换底片 · ' : '' }}35mm ARCHIVE · LIFE &gt; PROJECTS
        </div>
      </div>
    </footer>
  </div>
</template>

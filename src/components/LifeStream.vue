<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { LifeEntry, ArchiveCategory } from '../types'
import {
  entryMatchesCategory,
  getEntryCategory,
  getEntryCategoryAccent,
  getEntryDisplayCategoryLabel,
  hasDistinctEntryTitle,
  isGalleryCategory,
  isTransactionEntry,
  isWishEntry,
} from '../types'
import { getEntryBadgeClass, getEntryTimelineNodeClass } from '../utils/entryCategoryStyle'
import { Maximize2 } from 'lucide-vue-next'
import EditorialLightbox, { type LightboxImage } from './EditorialLightbox.vue'
import { formatMoney, parseOccurredDate, renderEditorialContent, getAttachmentThumbUrl } from '../utils/format'
import { getAdminToken } from '../utils/api'

const props = defineProps<{
  entries: LifeEntry[]
  currentCategory?: ArchiveCategory
}>()

const emit = defineEmits<{
  (e: 'changeCategory', category: ArchiveCategory): void
  (e: 'selectEntry', entry: LifeEntry): void
  (e: 'openAdd'): void
}>()

const isAdmin = computed(() => Boolean(getAdminToken()))
const activeCategory = computed<ArchiveCategory>(() => props.currentCategory || 'all')

// 暗房灯箱状态（支持同条目多图切换）
const isLightboxOpen = ref(false)
const lightboxPayload = ref<{
  images: LightboxImage[]
  initialIndex: number
}>({
  images: [],
  initialIndex: 0,
})
const brokenImages = ref<Record<string, boolean>>({})
const markImageBroken = (url: string) => {
  if (!url || brokenImages.value[url]) return
  brokenImages.value = { ...brokenImages.value, [url]: true }
}

type EntryImage = {
  id: number
  url: string
  originalUrl: string
  width?: number
  height?: number
}
const imagesMemo = new WeakMap<LifeEntry, EntryImage[]>()

const getEntryImages = (entry: LifeEntry): EntryImage[] => {
  const cached = imagesMemo.get(entry)
  if (cached) return cached
  const list: EntryImage[] =
    entry.attachments && entry.attachments.length > 0
      ? entry.attachments
          .filter((a) => Boolean(a.url))
          .map((a) => ({
            id: a.id,
            url: getAttachmentThumbUrl(a),
            originalUrl: a.url,
            width: a.width,
            height: a.height,
          }))
      : []
  imagesMemo.set(entry, list)
  return list
}

// MOB-P1-67：跨月封签判定同样每次都要解析日期 —— 解析结果按 occurred_at 缓存。
const dateKeyMemo = new Map<string, string>()

const getEntryMonthKey = (entry: LifeEntry): string => {
  const raw = entry.occurred_at || ''
  const cached = dateKeyMemo.get(raw)
  if (cached) return cached
  const { year, month } = parseOccurredDate(raw)
  const key = `${year}.${month}`
  if (dateKeyMemo.size >= 500) {
    const oldestKey = dateKeyMemo.keys().next().value
    if (oldestKey !== undefined) dateKeyMemo.delete(oldestKey)
  }
  dateKeyMemo.set(raw, key)
  return key
}

// MOB-P1-67：窗口化渲染 ——
// 原先一次性渲染全部条目（每条还带图片网格与 v-html 富文本），
// 几百条记录就会产生数千个 DOM 节点，移动端滚动持续掉帧。
// 现在只渲染「已展开」的窗口，滚动到底再展开下一批。
const INITIAL_WINDOW = 40
const WINDOW_STEP = 40
const visibleCount = ref(INITIAL_WINDOW)

const visibleEntries = computed(() =>
  filteredEntries.value.slice(0, visibleCount.value)
)

const hasMoreEntries = computed(() => visibleCount.value < filteredEntries.value.length)

const loadMoreEntries = () => {
  if (!hasMoreEntries.value) return
  visibleCount.value += WINDOW_STEP
}

// 仅在切换分类视角时重置分页窗口；增量同步或增删改 entries 时保留用户当前已翻阅的展开深度
watch(
  () => props.currentCategory,
  () => {
    visibleCount.value = INITIAL_WINDOW
  },
)

const openLightbox = (entry: LifeEntry, initialIndex = 0) => {
  const imgs = getEntryImages(entry)
  if (imgs.length === 0) return
  const title = hasDistinctEntryTitle(entry) ? entry.title : ''
  const meta = entry.location || ''
  const location = entry.location || ''
  const date = formatEntryDate(entry)
  lightboxPayload.value = {
    images: imgs.map((img) => ({
      url: img.originalUrl || img.url,
      title,
      meta,
      location,
      date,
    })),
    initialIndex,
  }
  isLightboxOpen.value = true
}

const visibleRows = computed(() => {
  const list = visibleEntries.value
  return list.map((entry, index) => {
    const parsed = parseOccurredDate(entry.occurred_at)
    const monthKey = `${parsed.year}.${parsed.month}`
    const prevEntry = index > 0 ? list[index - 1] : null
    const prevMonthKey = prevEntry ? getEntryMonthKey(prevEntry) : ''
    const isFirstOfMonth = index === 0 || monthKey !== prevMonthKey
    const gapDays =
      prevEntry && parsed.timestamp && parseOccurredDate(prevEntry.occurred_at).timestamp
        ? Math.round(
            Math.abs(parseOccurredDate(prevEntry.occurred_at).timestamp - parsed.timestamp) /
              (1000 * 60 * 60 * 24),
          )
        : 0
    const images = getEntryImages(entry)
    const distinctTitle = hasDistinctEntryTitle(entry)
    const categoryLabel = getEntryDisplayCategoryLabel(entry)
    return {
      entry,
      index,
      dateStr: `${Number(parsed.month)}月${Number(parsed.day)}日`,
      timeStr: parsed.time,
      monthHeader: `${parsed.year} 年 ${Number(parsed.month)} 月`,
      isFirstOfMonth,
      gapDays,
      images,
      firstImageUrl: images[0]?.url || '',
      hasDistinctTitle: distinctTitle,
      imageAlt: distinctTitle ? entry.title : categoryLabel,
      categoryLabel,
      categoryAccent: getEntryCategoryAccent(entry),
      hasGalleryDot: isGalleryCategory(getEntryCategory(entry)),
      badgeClass: getEntryBadgeClass(entry),
      timelineNodeClass: getEntryTimelineNodeClass(entry),
      isTransaction: isTransactionEntry(entry),
      isWish: isWishEntry(entry),
      isShortPlain: !distinctTitle && images.length === 0 && isShortPlainNote(entry),
      renderedHtml: entry.content ? renderEditorialContent(entry.content) : '',
    }
  })
})

// 视图过滤分类 (全部 / 日常 / 四大画廊分类 / 心愿 / 主理人可见账目投影)
const categoryFilters = computed<{ key: ArchiveCategory; label: string; accent?: string }[]>(() => {
  const base: { key: ArchiveCategory; label: string; accent?: string }[] = [
    { key: 'all', label: '全部记录' },
    { key: 'daily', label: '日常' },
    { key: 'Photography', label: '摄影', accent: 'var(--tag-photography)' },
    { key: 'Travel', label: '旅途', accent: 'var(--tag-travel)' },
    { key: 'Still Life', label: '静物', accent: 'var(--tag-still-life)' },
    { key: 'Motion', label: '影像', accent: 'var(--tag-motion)' },
    { key: 'wish', label: '心愿' },
  ]
  if (isAdmin.value) {
    base.push({ key: 'transaction', label: '账目' })
  }
  return base
})

const filteredEntries = computed(() => {
  if (activeCategory.value === 'all') {
    return props.entries
  }
  return props.entries.filter((e) => entryMatchesCategory(e, activeCategory.value))
})

const handleCategoryClick = (cat: ArchiveCategory) => {
  emit('changeCategory', cat)
}

const isShortPlainNote = (entry: LifeEntry): boolean => {
  const text = (entry.content || '').trim()
  if (!text || text.length > 120) return false
  if (/\r?\n/.test(text)) return false
  if (/^(?:>\s?|[-*]\s+\[[ xX]\]\s+)/.test(text)) return false
  if (/\*\*[^*]+\*\*|`[^`]+`/.test(text)) return false
  return true
}

const emptyStateCopy = computed<{ title: string; desc: string }>(() => {
  switch (activeCategory.value) {
    case 'Photography':
      return {
        title: '还没有摄影散页',
        desc: '按下快门的光影与街角瞬间，\n将在此安静显影。',
      }
    case 'Travel':
      return {
        title: '还没有旅途散页',
        desc: '山川风物与远行见闻，\n静候下一程启程落笔。',
      }
    case 'Still Life':
      return {
        title: '还没有静物散页',
        desc: '案头好物与日常器皿的温度，\n值得留下一帧特写。',
      }
    case 'Motion':
      return {
        title: '还没有影像散页',
        desc: '流动的片段与动态画面，\n等待收录进时间轴里。',
      }
    case 'wish':
      return {
        title: '还没有心愿印记',
        desc: '写下向往之物或未竟之约，\n让期待有迹可循。',
      }
    case 'transaction':
      return {
        title: '还没有账目流水',
        desc: '柴米油盐与日常收支，\n也会成为生活的真实注脚。',
      }
    case 'daily':
      return {
        title: '还没有日常散页',
        desc: '从今天开始，\n记录一些你不想忘记的事情。',
      }
    default:
      return {
        title: '尚待落笔的空白散页',
        desc: '从今天开始，\n记录一些你不想忘记的事情。',
      }
  }
})

const formatEntryDate = (entry: LifeEntry) => {
  const { month, day } = parseOccurredDate(entry.occurred_at)
  return `${Number(month)}月${Number(day)}日`
}
</script>

<template>
  <div class="w-full text-left">
    <!-- 单行视角分类筛选与条目计数栏 -->
    <div
      class="flex flex-wrap items-center justify-between gap-4 mb-10 text-xs font-mono-archive text-[var(--ink-muted)] border-b border-[var(--border-subtle)] pb-4"
    >
      <div
        role="group"
        aria-label="散页视角筛选"
        class="flex flex-wrap items-center gap-x-4 sm:gap-x-6 gap-y-2"
      >
        <span class="text-[var(--ink-secondary)] mr-0.5 shrink-0">视角：</span>
        <button
          v-for="f in categoryFilters"
          :key="f.key"
          type="button"
          :aria-pressed="activeCategory === f.key"
          @click="handleCategoryClick(f.key)"
          class="inline-flex items-center gap-1.5 transition-colors cursor-pointer py-1 hover:text-[var(--ink-primary)] shrink-0"
          :class="{
            'text-[var(--ink-primary)] font-semibold border-b border-[var(--ink-primary)]':
              activeCategory === f.key,
          }"
        >
          <span
            v-if="f.accent"
            aria-hidden="true"
            class="w-1.5 h-1.5 rounded-full shrink-0"
            :style="{ backgroundColor: f.accent }"
          ></span>
          <span>{{ f.label }}</span>
        </button>
      </div>

      <span class="text-[11px] text-[var(--ink-muted)] shrink-0">
        共 {{ filteredEntries.length }} 条记录
      </span>
    </div>

    <!-- 空状态：散页藏书票 (Ex-Libris Bookplate) -->
    <div v-if="filteredEntries.length === 0" class="py-16 flex justify-center">
      <div class="relative max-w-md w-full px-8 py-10 text-center space-y-4 border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 rounded-xs">
        <span class="pointer-events-none select-none absolute top-2 left-2.5 text-xs text-[var(--ink-muted)]/60 font-mono-archive">⌜</span>
        <span class="pointer-events-none select-none absolute top-2 right-2.5 text-xs text-[var(--ink-muted)]/60 font-mono-archive">⌝</span>
        <span class="pointer-events-none select-none absolute bottom-2 left-2.5 text-xs text-[var(--ink-muted)]/60 font-mono-archive">⌞</span>
        <span class="pointer-events-none select-none absolute bottom-2 right-2.5 text-xs text-[var(--ink-muted)]/60 font-mono-archive">⌟</span>

        <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-mono-archive tracking-widest uppercase vermilion-seal">
          <span>EX LIBRIS · 散页藏书票</span>
        </div>

        <div class="space-y-1.5 font-serif-editorial pt-1">
          <h3 class="text-lg text-[var(--ink-primary)]">
            {{ emptyStateCopy.title }}
          </h3>
          <p class="text-xs text-[var(--ink-muted)] leading-relaxed whitespace-pre-line">
            {{ emptyStateCopy.desc }}
          </p>
        </div>
        <button
          v-if="isAdmin"
          @click="emit('openAdd')"
          class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-mono-archive border border-[var(--border-subtle)] hover:border-[var(--ink-primary)] rounded-xs cursor-pointer transition-colors"
        >
          <span>＋ 添加第一条记录</span>
        </button>
      </div>
    </div>

    <!-- 核心：纵向时间线 (Vertical Spine Timeline) -->
    <div
      v-else
      class="relative pl-6 sm:pl-10 border-l border-[var(--border-subtle)] ml-3 sm:ml-5 space-y-12 sm:space-y-16 py-2"
    >
      <template v-for="row in visibleRows" :key="row.entry.id">
        <!-- 跨月自然物候封签 (Month Tab) -->
        <div
          v-if="row.isFirstOfMonth"
          class="relative -ml-6 sm:-ml-10 pt-4 pb-2 flex items-center gap-3 select-none"
        >
          <div class="px-3 py-1 bg-[var(--bg-subtle)] text-[var(--ink-primary)] border border-[var(--border-subtle)] rounded-xs font-serif-editorial text-xs font-medium tracking-wider shadow-2xs flex items-center gap-2">
            <span class="w-1.5 h-1.5 rounded-full bg-[var(--accent-warm)]"></span>
            <span>{{ row.monthHeader }}</span>
          </div>
          <div class="flex-grow h-px bg-[var(--border-subtle)]/60 max-w-sm"></div>
        </div>

        <!-- 岁月留白刻度 (跨越 >= 14 天的静默时段，实体装订缝线效果) -->
        <div
          v-if="row.gapDays >= 14"
          class="relative py-2 flex items-center gap-3 sm:gap-4 text-xs font-mono-archive text-[var(--ink-muted)] select-none -my-3 sm:-my-4"
        >
          <!-- 标尺切线点 -->
          <div class="absolute -left-[30px] sm:-left-[46px] w-2.5 h-px bg-[var(--ink-muted)]/60"></div>
          <span class="tracking-widest text-[11px] text-[var(--ink-muted)]/80 flex items-center gap-1.5">
            <span>· · · 跨越 {{ row.gapDays }} 天的时光留白 · · ·</span>
          </span>
          <span class="flex-grow border-b border-dashed border-[var(--border-divider)] max-w-xs"></span>
        </div>

        <article
          tabindex="0"
          @click="emit('selectEntry', row.entry)"
          @keydown.enter.self="emit('selectEntry', row.entry)"
          @keydown.space.self.prevent="emit('selectEntry', row.entry)"
          class="relative group cursor-pointer transition-all timeline-card-lazy rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-warm)]/60"
        >
          <!-- 纵向主轨锚点圆点 (Timeline Node) -->
          <div
            class="absolute -left-[31px] sm:-left-[47px] top-1.5 flex items-center justify-center"
          >
            <div
              class="w-2.5 h-2.5 rounded-full bg-[var(--bg-archive)] border-2 group-hover:border-[var(--accent-warm)] group-hover:scale-125 transition-all"
              :class="row.timelineNodeClass"
            ></div>
          </div>

          <!-- 顶部元信息行：日期 · 时间 · 类型纸签 · 地点 -->
          <div class="flex flex-wrap items-center gap-2 text-xs font-mono-archive text-[var(--ink-muted)] mb-3">
            <span class="font-semibold text-[var(--ink-primary)] tracking-wide">
              {{ row.dateStr }}
            </span>
            <span v-if="row.timeStr" class="text-[var(--ink-muted)]">{{ row.timeStr }}</span>
            <span class="text-[var(--border-divider)] select-none">/</span>
            <span
              class="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-xs border text-[11px] font-medium transition-colors"
              :class="row.badgeClass"
            >
              <span
                v-if="row.hasGalleryDot"
                aria-hidden="true"
                class="w-1.5 h-1.5 rounded-full shrink-0"
                :style="{ backgroundColor: row.categoryAccent }"
              ></span>
              <span>{{ row.categoryLabel }}</span>
            </span>
            <span v-if="row.entry.location" class="text-[var(--ink-secondary)]">
              · {{ row.entry.location }}
            </span>
            <span
              v-if="row.entry.is_private"
              class="px-1.5 py-0.2 rounded-xs border border-[var(--border-subtle)] text-[10px] font-mono-archive text-[var(--ink-muted)]"
            >
              私密
            </span>
          </div>

          <!-- 多态内容排版 (Polymorphic Layouts) -->

          <!-- 1. 账目形态 (Transaction)：单行账本微卡片，柴米油盐融入时间流 -->
          <div
            v-if="row.isTransaction"
            class="inline-flex flex-wrap items-center gap-3 py-2.5 px-4 bg-[var(--bg-subtle)]/60 rounded-xs border border-[var(--border-subtle)] group-hover:border-[var(--border-divider)] transition-colors"
          >
            <span
              class="text-[11px] font-mono-archive text-[var(--ink-muted)] px-1.5 py-0.2 rounded-xs border border-[var(--border-subtle)]"
            >
              {{ row.entry.category || '日常' }}
            </span>
            <span class="font-serif-editorial text-base text-[var(--ink-primary)] font-medium">
              {{ row.entry.title }}
            </span>
            <span
              class="font-mono-archive text-base font-semibold"
              :class="row.entry.tx_type === 'income' ? 'text-[var(--accent-moss)]' : 'text-[var(--ink-primary)]'"
            >
              {{ row.entry.tx_type === 'income' ? '+' : '-' }}¥{{ formatMoney(row.entry.amount || 0) }}
            </span>
            <span v-if="row.entry.content" class="text-xs font-serif-editorial text-[var(--ink-muted)]">
              — {{ row.entry.content }}
            </span>
            <span
              v-if="row.entry.payment_method"
              class="text-[11px] font-mono-archive text-[var(--ink-muted)] hidden sm:inline"
            >
              ({{ row.entry.payment_method }})
            </span>
          </div>

          <!-- 2. 心愿形态 (Wish)：许愿、归册与拔草印记 -->
          <div
            v-else-if="row.isWish"
            class="space-y-3 p-4 sm:p-5 rounded-xs border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/25 group-hover:border-[var(--accent-warm)]/60 transition-colors max-w-2xl"
          >
            <div class="flex items-center justify-between text-[11px] font-mono-archive tracking-widest text-[var(--accent-warm)]">
              <span>心愿印记 · {{ row.entry.wish?.kind === 'travel' ? '远方旅程' : row.entry.wish?.kind === 'milestone' ? '阶段目标' : '心仪好物' }}</span>
              <span v-if="row.entry.wish?.status" class="text-[var(--ink-muted)]">
                {{ row.entry.wish.status === 'fulfilled' ? '已圆满归册' : row.entry.wish.status === 'relinquished' ? '已理性拔草' : '期许中' }}
              </span>
            </div>
            <h3
              v-if="row.hasDistinctTitle"
              class="text-xl font-serif-editorial font-medium text-[var(--ink-primary)] group-hover:text-[var(--accent-warm)] transition-colors"
            >
              {{ row.entry.title }}
            </h3>
            <div
              v-if="row.firstImageUrl"
              class="overflow-hidden rounded-xs border border-[var(--border-subtle)] bg-[var(--bg-archive)] max-w-xl cursor-zoom-in"
              @click.stop="openLightbox(row.entry, 0)"
            >
              <div
                v-if="brokenImages[row.firstImageUrl]"
                class="py-10 text-center text-xs font-mono-archive text-[var(--ink-muted)]"
              >
                底片加载失败
              </div>
              <img
                v-else
                :src="row.firstImageUrl"
                :alt="row.imageAlt"
                @error="markImageBroken(row.firstImageUrl)"
                class="w-full max-h-[420px] object-cover editorial-image"
                loading="lazy"
                decoding="async"
              >
            </div>
            <div
              class="text-sm sm:text-base text-[var(--ink-secondary)] leading-relaxed font-serif-editorial"
              v-html="row.renderedHtml"
            ></div>
          </div>

          <!-- 4. 无独立标题短随笔形态 (兼容轻量想法引言展示) -->
          <div v-else-if="row.isShortPlain" class="space-y-2">
            <blockquote
              class="font-serif-editorial text-lg sm:text-xl text-[var(--ink-primary)] leading-relaxed italic border-l-2 border-[var(--ink-muted)]/30 pl-4 py-1 group-hover:border-[var(--accent-warm)] transition-colors"
            >
              “{{ row.entry.content }}”
            </blockquote>
          </div>

          <!-- 5. 日常与画廊分类形态 (Daily / Gallery)：图文散页与胶片装裱 -->
          <div v-else class="space-y-3.5">
            <h3
              v-if="row.hasDistinctTitle"
              class="text-xl sm:text-2xl font-serif-editorial font-medium tracking-tight text-[var(--ink-primary)] leading-snug group-hover:text-[var(--accent-warm)] transition-colors"
            >
              {{ row.entry.title }}
            </h3>

            <!-- 胶片装裱暗房底片框 (支持单图宽幅 / 双图并列 / 多图画廊拼版) -->
            <div
              v-if="row.images.length > 0"
              class="film-frame bg-[var(--bg-subtle)]/70 p-2 sm:p-3 rounded-xs border border-[var(--border-subtle)] max-w-2xl group/img space-y-2.5 img-skeleton"
            >
              <!-- 单图宽幅：带哑光内框留白与画幅自适应 -->
              <div
                v-if="row.images.length === 1"
                class="relative w-full overflow-hidden rounded-xs bg-[var(--bg-archive)] cursor-zoom-in border border-[var(--border-subtle)]/70 p-1.5 sm:p-2"
                @click.stop="openLightbox(row.entry, 0)"
              >
                <div
                  v-if="brokenImages[row.images[0].url]"
                  class="py-12 text-center text-xs font-mono-archive text-[var(--ink-muted)]"
                >
                  底片加载失败
                </div>
                <img
                  v-else
                  :src="row.images[0].url"
                  :alt="row.imageAlt"
                  :width="row.images[0].width"
                  :height="row.images[0].height"
                  @error="markImageBroken(row.images[0].url)"
                  class="w-full h-auto max-h-[580px] object-contain sm:object-cover rounded-xs editorial-image group-hover/img:scale-[1.008] transition-transform duration-500 mx-auto"
                  :loading="row.index === 0 ? 'eager' : 'lazy'"
                  :fetchpriority="row.index === 0 ? 'high' : undefined"
                  decoding="async"
                >
                <div class="absolute bottom-3 right-3 px-2 py-0.5 bg-black/60 backdrop-blur-xs text-white text-[11px] font-mono-archive rounded-xs opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center gap-1 shadow-xs">
                  <Maximize2 class="w-3 h-3" />
                  <span>暗房灯箱</span>
                </div>
              </div>

              <!-- 双图对称拼版：画幅自适应与独立边框 -->
              <div
                v-else-if="row.images.length === 2"
                class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-1 bg-[var(--bg-archive)]/60 rounded-xs border border-[var(--border-subtle)]/70"
              >
                <div
                  v-for="(img, imgIdx) in row.images"
                  :key="img.id || imgIdx"
                  class="relative overflow-hidden rounded-xs bg-[var(--bg-archive)] cursor-zoom-in aspect-[4/3] group/single border border-[var(--border-subtle)]/50"
                  @click.stop="openLightbox(row.entry, imgIdx)"
                >
                  <div
                    v-if="brokenImages[img.url]"
                    class="w-full h-full flex items-center justify-center text-[11px] font-mono-archive text-[var(--ink-muted)]"
                  >
                    加载失败
                  </div>
                  <img
                    v-else
                    :src="img.url"
                    :alt="row.imageAlt"
                    :width="img.width"
                    :height="img.height"
                    @error="markImageBroken(img.url)"
                    class="w-full h-full object-cover editorial-image group-hover/single:scale-105 transition-transform duration-300"
                    loading="lazy"
                    decoding="async"
                  >
                  <div class="absolute bottom-2 right-2 px-1.5 py-0.5 bg-black/60 backdrop-blur-xs text-white text-[11px] font-mono-archive rounded-xs opacity-0 group-hover/single:opacity-100 transition-opacity">
                    EXP. {{ String(imgIdx + 1).padStart(2, '0') }}
                  </div>
                </div>
              </div>

              <!-- 3+ 多图画廊拼版：自然网格比例与帧号标示 -->
              <div
                v-else
                class="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-1 bg-[var(--bg-archive)]/60 rounded-xs border border-[var(--border-subtle)]/70"
              >
                <div
                  v-for="(img, imgIdx) in row.images"
                  :key="img.id || imgIdx"
                  class="relative overflow-hidden rounded-xs bg-[var(--bg-archive)] cursor-zoom-in aspect-[4/3] group/single border border-[var(--border-subtle)]/50"
                  @click.stop="openLightbox(row.entry, imgIdx)"
                >
                  <div
                    v-if="brokenImages[img.url]"
                    class="w-full h-full flex items-center justify-center text-[11px] font-mono-archive text-[var(--ink-muted)]"
                  >
                    加载失败
                  </div>
                  <img
                    v-else
                    :src="img.url"
                    :alt="row.imageAlt"
                    :width="img.width"
                    :height="img.height"
                    @error="markImageBroken(img.url)"
                    class="w-full h-full object-cover editorial-image group-hover/single:scale-105 transition-transform duration-300"
                    loading="lazy"
                    decoding="async"
                  >
                  <div class="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 bg-black/60 backdrop-blur-xs text-white text-[11px] font-mono-archive rounded-xs opacity-0 group-hover/single:opacity-100 transition-opacity">
                    EXP. {{ String(imgIdx + 1).padStart(2, '0') }}
                  </div>
                </div>
              </div>

              <!-- 暗房相纸底款：EXP 编号、相纸张数与地点坐标 -->
              <div class="px-1.5 pt-1 flex items-center justify-between text-[11px] font-mono-archive text-[var(--ink-muted)]">
                <span class="tracking-wider flex items-center gap-1.5">
                  <span class="inline-block w-1.5 h-1.5 rounded-full bg-[var(--accent-warm)]/70"></span>
                  <span>EXP. {{ String(row.index + 1).padStart(2, '0') }} · {{ row.images.length }} 张相纸装裱</span>
                </span>
                <span v-if="row.entry.location" class="tracking-wide text-[var(--ink-secondary)]">
                  {{ row.entry.location }}
                </span>
              </div>
            </div>

            <div
              class="text-base sm:text-lg text-[var(--ink-secondary)] leading-[1.8] font-normal max-w-2xl font-serif-editorial prose-editorial"
              v-html="row.renderedHtml"
            ></div>
          </div>

          <!-- 悬浮显露轻量操作提示 -->
          <div
            class="pt-1 text-[11px] font-mono-archive text-[var(--ink-muted)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex items-center gap-1"
          >
            <span>查看详情 / 编辑 →</span>
          </div>
        </article>
      </template>
    </div>

    <!-- MOB-P1-67：窗口化加载更多 -->
    <div v-if="hasMoreEntries" class="flex flex-col items-center gap-3 py-8">
      <button
        type="button"
        @click="loadMoreEntries"
        class="px-5 py-2.5 border border-[var(--border-subtle)] hover:border-[var(--ink-primary)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] rounded-xs transition-colors cursor-pointer font-mono-archive text-xs"
      >
        继续翻阅更早的记录（已展开 {{ visibleCount }} / {{ filteredEntries.length }}）
      </button>
      <span class="text-[11px] text-[var(--ink-muted)] font-mono-archive">
        更早的记录会按需展开，避免一次性铺满整页
      </span>
    </div>

    <!-- 暗房底片灯箱 -->
    <EditorialLightbox
      :isOpen="isLightboxOpen"
      :images="lightboxPayload.images"
      :initialIndex="lightboxPayload.initialIndex"
      @close="isLightboxOpen = false"
    />
  </div>
</template>

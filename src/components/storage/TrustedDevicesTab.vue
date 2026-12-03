<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { Edit2, Check, X, Trash2, MonitorSmartphone, Loader2, RefreshCw } from 'lucide-vue-next'
import type { TrustedDevice } from '../../types'
import {
  fetchTrustedDevices,
  renameTrustedDevice,
  revokeTrustedDevice,
} from '../../utils/api'
import { askConfirm } from '../../composables/useConfirm'
import { parseOccurredDate } from '../../utils/format'

const emit = defineEmits<{
  (e: 'alert', payload: { type: 'success' | 'error'; text: string }): void
}>()

const devices = ref<TrustedDevice[]>([])
const isLoading = ref(false)
const editingId = ref<number | string | null>(null)
const editingName = ref('')
const busyId = ref<number | string | null>(null)

const loadDevices = async () => {
  isLoading.value = true
  try {
    const list = await fetchTrustedDevices()
    devices.value = Array.isArray(list) ? list : []
  } catch (err: any) {
    emit('alert', { type: 'error', text: err?.message || '读取信任设备列表失败' })
  } finally {
    isLoading.value = false
  }
}

onMounted(() => {
  void loadDevices()
})

const startRename = (dev: TrustedDevice) => {
  editingId.value = dev.id
  editingName.value = dev.name || ''
}

const cancelRename = () => {
  editingId.value = null
  editingName.value = ''
}

const submitRename = async (dev: TrustedDevice) => {
  const next = editingName.value.trim()
  if (!next || busyId.value !== null) return
  busyId.value = dev.id
  try {
    const updated = await renameTrustedDevice(dev.id, next)
    devices.value = devices.value.map((d) => (d.id === dev.id ? updated : d))
    editingId.value = null
    emit('alert', { type: 'success', text: `已将设备重命名为「${updated.name}」` })
  } catch (err: any) {
    emit('alert', { type: 'error', text: err?.message || '重命名设备失败' })
  } finally {
    busyId.value = null
  }
}

const handleRevoke = async (dev: TrustedDevice) => {
  if (dev.is_current || busyId.value !== null) return
  const ok = await askConfirm({
    title: '吊销设备会话？',
    message: `确定吊销设备「${dev.name}」的访问凭据？该设备下次请求时将立即失效。`,
    confirmText: '吊销',
    danger: true,
  })
  if (!ok) return
  busyId.value = dev.id
  try {
    await revokeTrustedDevice(dev.id)
    devices.value = devices.value.filter((d) => d.id !== dev.id)
    emit('alert', { type: 'success', text: `已吊销「${dev.name}」` })
  } catch (err: any) {
    emit('alert', { type: 'error', text: err?.message || '吊销设备失败' })
  } finally {
    busyId.value = null
  }
}

const formatTime = (iso?: string) => {
  if (!iso) return '未知'
  const p = parseOccurredDate(iso)
  return `${p.dotDate} ${p.time}`
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-3">
      <p class="font-serif-editorial text-xs text-[var(--ink-secondary)]">
        已通过 Vesper Auth 或配对认领的设备凭证。可重命名设备或立即吊销其他异常会话。
      </p>
      <button
        type="button"
        @click="loadDevices"
        :disabled="isLoading"
        class="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-subtle)] hover:border-[var(--ink-primary)] rounded-xs text-xs font-mono-archive text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer shrink-0 disabled:opacity-50"
      >
        <RefreshCw class="w-3 h-3" :class="isLoading ? 'animate-spin' : ''" />
        <span>刷新</span>
      </button>
    </div>

    <div
      v-if="isLoading && devices.length === 0"
      class="py-12 text-center text-xs font-mono-archive text-[var(--ink-muted)] border border-dashed border-[var(--border-subtle)] rounded-xs space-y-2"
    >
      <Loader2 class="w-4 h-4 mx-auto animate-spin" />
      <p>正在读取已配对设备...</p>
    </div>

    <div
      v-else-if="devices.length === 0"
      class="py-12 text-center text-xs font-mono-archive text-[var(--ink-muted)] border border-dashed border-[var(--border-subtle)] rounded-xs"
    >
      暂无可管理的信任设备记录
    </div>

    <div v-else class="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xs bg-[var(--bg-archive)]">
      <div
        v-for="dev in devices"
        :key="dev.id"
        class="p-3.5 flex flex-wrap items-center justify-between gap-3"
      >
        <div class="flex items-start gap-3 min-w-0 flex-1">
          <MonitorSmartphone class="w-4 h-4 mt-1 text-[var(--ink-muted)] shrink-0" />
          <div class="min-w-0 flex-1 space-y-1">
            <div v-if="editingId === dev.id" class="flex items-center gap-1.5">
              <input
                v-model="editingName"
                type="text"
                class="px-2 py-1 text-xs border border-[var(--ink-primary)] rounded-xs bg-transparent outline-none font-serif-editorial"
                @keyup.enter="submitRename(dev)"
                @keyup.esc="cancelRename"
              />
              <button
                type="button"
                @click="submitRename(dev)"
                :disabled="busyId === dev.id"
                class="p-1 text-emerald-700 hover:opacity-80 cursor-pointer"
                title="保存名称"
              >
                <Check class="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                @click="cancelRename"
                class="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                title="取消"
              >
                <X class="w-3.5 h-3.5" />
              </button>
            </div>

            <div v-else class="flex flex-wrap items-center gap-2">
              <span class="font-serif-editorial text-sm font-medium text-[var(--ink-primary)] truncate">
                {{ dev.name || dev.device_id }}
              </span>
              <span class="px-1.5 py-0.2 text-[10px] font-mono-archive border border-[var(--border-subtle)] rounded-xs text-[var(--ink-muted)] uppercase">
                {{ dev.platform }}
              </span>
              <span
                v-if="dev.is_current"
                class="px-1.5 py-0.2 text-[10px] font-mono-archive rounded-xs bg-[var(--accent-moss)]/12 text-[var(--accent-moss)] border border-[var(--accent-moss)]/30"
              >
                当前会话
              </span>
            </div>

            <div class="text-[11px] font-mono-archive text-[var(--ink-muted)] flex flex-wrap gap-x-3 gap-y-0.5">
              <span v-if="dev.device_model">{{ dev.device_model }}</span>
              <span>认领：{{ formatTime(dev.paired_at) }}</span>
              <span>活跃：{{ formatTime(dev.last_active_at) }}</span>
            </div>
          </div>
        </div>

        <div class="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            @click="startRename(dev)"
            :disabled="busyId === dev.id"
            class="p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer rounded-xs hover:bg-[var(--bg-subtle)]"
            title="重命名设备"
          >
            <Edit2 class="w-3.5 h-3.5" />
          </button>
          <button
            v-if="!dev.is_current"
            type="button"
            @click="handleRevoke(dev)"
            :disabled="busyId === dev.id"
            class="p-1.5 text-[var(--ink-muted)] hover:text-red-700 cursor-pointer rounded-xs hover:bg-red-500/10"
            title="吊销设备凭据"
          >
            <Trash2 class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

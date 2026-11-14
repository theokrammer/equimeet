<script setup lang="ts">
import { ref, computed, watch, nextTick, onBeforeUpdate } from 'vue'
import { TargetPoint, StartPoint, OptimizationMode, TRAVEL_MODE_LABELS, TravelMode } from '../types'
import TriShieldIcon from './TriShieldIcon.vue'
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Share2,
  RefreshCw,
  MapPin,
  Check,
  Car,
  Bike,
  TrainFront,
} from 'lucide-vue-next'

const props = defineProps<{
  targetPoints: TargetPoint[]
  startPoints: StartPoint[]
  selectedTargetId: string | null
  hoveredTargetId: string | null
  activeMode: OptimizationMode
  resultsStale?: boolean
  isSearching?: boolean
  hasSearched?: boolean
}>()

const travelModeIcon = (mode?: TravelMode) => {
  if (mode === 'bike') return Bike
  if (mode === 'transit') return TrainFront
  return Car
}

const emit = defineEmits<{
  (e: 'select-target', target: TargetPoint): void
  (e: 'hover-target', id: string | null): void
  (e: 'clear-targets'): void
  (e: 'refresh-search'): void
  (e: 'share-shortlist'): void
}>()

const filterMode = ref<'all' | 'multi' | 'air' | 'road' | 'time'>('all')
const expandedTargetIds = ref<Set<string>>(new Set())
const itemRefs = ref<Record<string, HTMLElement>>({})
const copiedNotice = ref(false)

onBeforeUpdate(() => {
  itemRefs.value = {}
})

watch(
  () => props.targetPoints,
  (newPoints) => {
    const validIds = new Set(newPoints.map((t) => t.id))
    const nextExpanded = new Set<string>()
    expandedTargetIds.value.forEach((id) => {
      if (validIds.has(id)) nextExpanded.add(id)
    })
    expandedTargetIds.value = nextExpanded
  }
)

const toggleExpand = (id: string, e: Event) => {
  e.stopPropagation()
  const next = new Set(expandedTargetIds.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  expandedTargetIds.value = next
}

const rankMap = computed(() => {
  const map = new Map<string, number>()
  props.targetPoints.forEach((t, idx) => map.set(t.id, idx + 1))
  return map
})

const filteredPoints = computed(() => {
  if (filterMode.value === 'all') return props.targetPoints
  if (filterMode.value === 'multi') {
    return props.targetPoints.filter((t) => {
      let count = 0
      if (t.metrics.air.qualifies) count++
      if (t.metrics.road.qualifies) count++
      if (t.metrics.time.qualifies) count++
      return count >= 2
    })
  }
  const modeKey = filterMode.value as 'air' | 'road' | 'time'
  return props.targetPoints.filter((t) => t.metrics[modeKey].qualifies)
})

const scrollToSelected = (id: string | null) => {
  if (!id) return
  if (!filteredPoints.value.some((t) => t.id === id)) {
    filterMode.value = 'all'
  }
  nextTick(() => {
    const el = itemRefs.value[id]
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  })
}

watch(
  () => props.selectedTargetId,
  (newId) => {
    scrollToSelected(newId)
  }
)

const formatDistance = (meters: number) => {
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

const formatDuration = (seconds: number) => {
  const mins = Math.round(seconds / 60)
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  const remMins = mins % 60
  return `${hrs}h ${remMins}m`
}

const safeWebsiteUrl = (url?: string): string | null => {
  if (!url) return null
  const trimmed = url.trim()
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) return `https://${trimmed}`
  return null
}

const getOsmUrl = (t: TargetPoint) =>
  `https://www.openstreetmap.org/?mlat=${t.lat}&mlon=${t.lon}#map=17/${t.lat}/${t.lon}`

const getGoogleMapsUrl = (t: TargetPoint) =>
  `https://www.google.com/maps/search/?api=1&query=${t.lat},${t.lon}`

const onShareClick = () => {
  emit('share-shortlist')
  copiedNotice.value = true
  setTimeout(() => {
    copiedNotice.value = false
  }, 2000)
}
</script>

<template>
  <section class="flex flex-col flex-1 min-h-0">
    <!-- Results Header + Filter Bar -->
    <div class="px-4 py-2.5 border-b border-white/[0.07] space-y-2 shrink-0 bg-zinc-950/80">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <h3 class="text-xs font-semibold text-zinc-200 whitespace-nowrap">
            Ranked venues
          </h3>
          <span class="text-xs font-mono tabular-nums text-zinc-500">
            {{ filteredPoints.length }}
          </span>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button
            v-if="targetPoints.length > 0 && resultsStale"
            type="button"
            @click="emit('refresh-search')"
            :disabled="isSearching"
            class="inline-flex items-center gap-1 text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors"
          >
            <RefreshCw class="w-3 h-3" :class="{ 'animate-spin': isSearching }" />
            <span>Refresh</span>
          </button>

          <button
            v-if="targetPoints.length > 0"
            type="button"
            @click="onShareClick"
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/10 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap"
            title="Copy top 3 meetup spots to clipboard"
          >
            <Check v-if="copiedNotice" class="w-3 h-3 text-emerald-400" />
            <Share2 v-else class="w-3 h-3 text-zinc-400" />
            <span>{{ copiedNotice ? 'Copied' : 'Share shortlist' }}</span>
          </button>
        </div>
      </div>

      <!-- Segmented Filter Control -->
      <div v-if="targetPoints.length > 0" class="flex items-center gap-1 p-0.5 rounded-lg bg-zinc-900 border border-white/[0.06] overflow-x-auto text-[11px]">
        <button
          type="button"
          @click="filterMode = 'all'"
          class="px-2 py-1 rounded-md transition-colors whitespace-nowrap font-medium"
          :class="filterMode === 'all' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'"
        >
          All
        </button>
        <button
          type="button"
          @click="filterMode = 'multi'"
          class="px-2 py-1 rounded-md transition-colors whitespace-nowrap font-medium"
          :class="filterMode === 'multi' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'"
        >
          Best overall
        </button>
        <button
          type="button"
          @click="filterMode = 'air'"
          class="px-2 py-1 rounded-md transition-colors whitespace-nowrap font-medium"
          :class="filterMode === 'air' ? 'bg-zinc-800 text-sky-300' : 'text-zinc-400 hover:text-zinc-200'"
        >
          Air
        </button>
        <button
          type="button"
          @click="filterMode = 'road'"
          class="px-2 py-1 rounded-md transition-colors whitespace-nowrap font-medium"
          :class="filterMode === 'road' ? 'bg-zinc-800 text-emerald-300' : 'text-zinc-400 hover:text-zinc-200'"
        >
          Route
        </button>
        <button
          type="button"
          @click="filterMode = 'time'"
          class="px-2 py-1 rounded-md transition-colors whitespace-nowrap font-medium"
          :class="filterMode === 'time' ? 'bg-zinc-800 text-amber-300' : 'text-zinc-400 hover:text-zinc-200'"
        >
          Travel time
        </button>
      </div>
    </div>

    <!-- Loading Skeleton State -->
    <div v-if="isSearching" class="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
      <div v-for="n in 4" :key="n" class="px-4 py-3.5 space-y-2 animate-pulse">
        <div class="h-4 w-2/3 bg-zinc-800 rounded"></div>
        <div class="h-3 w-1/2 bg-zinc-900 rounded"></div>
        <div class="h-3 w-3/4 bg-zinc-900 rounded"></div>
      </div>
    </div>

    <!-- Empty State -->
    <div
      v-else-if="filteredPoints.length === 0"
      class="flex-1 flex flex-col items-center justify-center p-6 text-center text-zinc-400 space-y-2"
    >
      <MapPin class="w-5 h-5 text-zinc-600" />
      <p class="text-xs font-medium text-zinc-300">
        {{ hasSearched ? 'No matching venues inside this radius' : 'Finding balanced venues...' }}
      </p>
      <p class="text-xs text-zinc-500 max-w-xs">
        {{ hasSearched ? 'Try increasing the search radius, changing the category, or resetting filters.' : 'Select a category and click Find spots to compare commute fairness.' }}
      </p>
    </div>

    <!-- Zero-Pill Venue List -->
    <div v-else class="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
      <div
        v-for="target in filteredPoints"
        :key="target.id"
        :ref="(el) => { if (el) itemRefs[target.id] = el as HTMLElement }"
        @click="emit('select-target', target)"
        @mouseenter="emit('hover-target', target.id)"
        @mouseleave="emit('hover-target', null)"
        class="px-4 py-3.5 cursor-pointer transition-colors"
        :class="[
          selectedTargetId === target.id
            ? 'bg-zinc-900'
            : hoveredTargetId === target.id
              ? 'bg-zinc-900/60'
              : 'hover:bg-zinc-900/40'
        ]"
      >
        <!-- Row 1: Rank + Title + TriShield -->
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0 flex-1">
            <h4
              class="text-sm font-semibold truncate transition-colors"
              :class="selectedTargetId === target.id ? 'text-white' : 'text-zinc-100'"
            >
              <span class="font-mono tabular-nums text-zinc-500 font-normal mr-1.5">#{{ rankMap.get(target.id) }}</span>
              <span>{{ target.name }}</span>
            </h4>

            <!-- Clean Unboxed Metadata Line -->
            <div class="mt-0.5 flex items-center flex-wrap gap-x-1.5 text-xs text-zinc-400">
              <span>{{ target.category }}</span>
              <span v-if="target.address" aria-hidden="true">·</span>
              <span v-if="target.address" class="truncate max-w-[230px]">{{ target.address }}</span>
            </div>
          </div>

          <div class="shrink-0 flex items-center gap-2">
            <span
              class="font-mono tabular-nums text-xs font-medium text-zinc-300"
              title="Fairness index (0–100)"
            >
              {{ target.compositeScore }}
            </span>
            <TriShieldIcon
              :air="target.metrics.air.qualifies"
              :road="target.metrics.road.qualifies"
              :time="target.metrics.time.qualifies"
              :size="24"
              :highlighted="selectedTargetId === target.id || hoveredTargetId === target.id"
            />
          </div>
        </div>

        <!-- Row 2: Tabular Travel Summary -->
        <div class="mt-2 flex items-center flex-wrap gap-x-2 gap-y-1 text-xs font-mono tabular-nums">
          <span :class="target.metrics.time.qualifies ? 'text-amber-300' : 'text-zinc-400'">
            {{ formatDuration(target.metrics.time.mean) }} avg
          </span>
          <span class="text-zinc-600" aria-hidden="true">·</span>
          <span :class="target.metrics.road.qualifies ? 'text-emerald-300' : 'text-zinc-400'">
            {{ formatDistance(target.metrics.road.mean) }} route
          </span>
          <span class="text-zinc-600" aria-hidden="true">·</span>
          <span :class="target.metrics.air.qualifies ? 'text-sky-300' : 'text-zinc-500'">
            {{ formatDistance(target.metrics.air.mean) }} air
          </span>
          <span v-if="startPoints.length >= 2" class="text-zinc-600" aria-hidden="true">·</span>
          <span v-if="startPoints.length >= 2" class="text-zinc-500">
            ±{{ formatDuration(target.metrics.time.stdDev) }} spread
          </span>
        </div>

        <!-- Row 3: Actions & Expandable Attendee Breakdown -->
        <div class="mt-2 flex items-center justify-between gap-2 text-xs">
          <button
            v-if="startPoints.length > 0"
            type="button"
            @click="toggleExpand(target.id, $event)"
            class="text-zinc-400 hover:text-white inline-flex items-center gap-1 transition-colors"
          >
            <span>{{ expandedTargetIds.has(target.id) ? 'Hide commute split' : 'Commute per person' }}</span>
            <component :is="expandedTargetIds.has(target.id) ? ChevronUp : ChevronDown" class="w-3 h-3" />
          </button>
          <span v-else class="text-zinc-500">From custom center</span>

          <div class="flex items-center gap-3 text-zinc-400">
            <a
              v-if="safeWebsiteUrl(target.website)"
              :href="safeWebsiteUrl(target.website)!"
              target="_blank"
              rel="noopener noreferrer"
              @click.stop
              class="hover:text-white inline-flex items-center gap-0.5 transition-colors"
            >
              <span>Website</span>
              <ExternalLink class="w-2.5 h-2.5" />
            </a>
            <a
              :href="getGoogleMapsUrl(target)"
              target="_blank"
              rel="noopener noreferrer"
              @click.stop
              class="hover:text-white inline-flex items-center gap-0.5 transition-colors"
            >
              <span>Directions</span>
              <ExternalLink class="w-2.5 h-2.5" />
            </a>
            <a
              :href="getOsmUrl(target)"
              target="_blank"
              rel="noopener noreferrer"
              @click.stop
              class="hover:text-white transition-colors"
            >
              OSM
            </a>
          </div>
        </div>

        <!-- Expanded Per-Attendee Commute Rows -->
        <div
          v-if="expandedTargetIds.has(target.id) && startPoints.length > 0"
          class="mt-2.5 pt-2 border-t border-white/[0.06] space-y-1.5"
        >
          <div
            v-for="(sp, spIdx) in startPoints"
            :key="sp.id"
            class="flex items-center justify-between text-xs gap-2"
          >
            <div class="flex items-center gap-2 min-w-0">
              <span
                class="w-2 h-2 rounded-full shrink-0"
                :style="{ backgroundColor: sp.color }"
              ></span>
              <span class="truncate text-zinc-300">{{ sp.name.split(',')[0] }}</span>
              <span class="inline-flex items-center gap-1 text-[11px] text-zinc-500 shrink-0">
                <component :is="travelModeIcon(sp.travelMode)" class="w-3 h-3" />
                <span>{{ TRAVEL_MODE_LABELS[sp.travelMode || 'drive'] }}</span>
              </span>
            </div>

            <div class="flex items-center gap-2 font-mono tabular-nums text-[11px] shrink-0">
              <span class="text-zinc-400">{{ formatDistance(target.metrics.road.individual[spIdx] || 0) }}</span>
              <span class="text-zinc-600">·</span>
              <span class="text-zinc-200">{{ formatDuration(target.metrics.time.individual[spIdx] || 0) }}</span>
            </div>
          </div>

          <div v-if="target.openingHours?.raw || target.phone" class="pt-1 text-[11px] text-zinc-500 flex flex-wrap gap-x-3 gap-y-1">
            <span v-if="target.openingHours?.raw" class="font-mono">{{ target.openingHours.raw }}</span>
            <a v-if="target.phone" :href="`tel:${target.phone}`" @click.stop class="hover:text-zinc-300">{{ target.phone }}</a>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

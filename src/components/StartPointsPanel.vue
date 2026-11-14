<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { StartPoint, START_POINT_COLORS, TravelMode, TRAVEL_MODE_LABELS } from '../types'
import { GeocodingProvider } from '../services/interfaces'
import {
  Search,
  MapPin,
  X,
  Navigation,
  Trash2,
  MousePointerClick,
  Bookmark,
  ChevronDown,
  Car,
  Bike,
  TrainFront,
} from 'lucide-vue-next'

const props = defineProps<{
  startPoints: StartPoint[]
  geocodingProvider: GeocodingProvider
  isAddingOnMap?: boolean
  savedToast?: string
}>()

const emit = defineEmits<{
  (e: 'add-point', point: Omit<StartPoint, 'id' | 'color'>): void
  (e: 'remove-point', id: string): void
  (e: 'update-point-mode', payload: { id: string; travelMode: TravelMode }): void
  (e: 'center-point', point: StartPoint): void
  (e: 'load-sample', preset?: 'berlin' | 'team'): void
  (e: 'clear-all'): void
  (e: 'toggle-add-on-map'): void
  (e: 'save-group'): void
}>()

const travelModeOptions: { id: TravelMode; label: string; icon: typeof Car }[] = [
  { id: 'drive', label: 'Drive', icon: Car },
  { id: 'bike', label: 'Bike', icon: Bike },
  { id: 'transit', label: 'Transit', icon: TrainFront },
]

const panelRef = ref<HTMLElement | null>(null)
const showLocationsDropdown = ref(false)
const searchQuery = ref('')
const suggestions = ref<Omit<StartPoint, 'color'>[]>([])
const isSearching = ref(false)
const showDropdown = ref(false)
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let activeSearchController: AbortController | null = null
let searchSeq = 0

const handleOutsideClick = (e: MouseEvent) => {
  if (showLocationsDropdown.value && panelRef.value && !panelRef.value.contains(e.target as Node)) {
    showLocationsDropdown.value = false
  }
}

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && showLocationsDropdown.value) {
    showLocationsDropdown.value = false
  }
}

onMounted(() => {
  document.addEventListener('mousedown', handleOutsideClick)
  document.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  document.removeEventListener('mousedown', handleOutsideClick)
  document.removeEventListener('keydown', handleKeyDown)
  if (debounceTimer) clearTimeout(debounceTimer)
  if (activeSearchController) activeSearchController.abort()
})

const onInput = () => {
  if (debounceTimer) clearTimeout(debounceTimer)
  if (activeSearchController) {
    activeSearchController.abort()
    activeSearchController = null
  }

  const trimmed = searchQuery.value.trim()
  if (!trimmed || trimmed.length < 2) {
    suggestions.value = []
    showDropdown.value = false
    isSearching.value = false
    return
  }

  const seq = ++searchSeq
  debounceTimer = setTimeout(async () => {
    activeSearchController = new AbortController()
    isSearching.value = true
    try {
      const results = await props.geocodingProvider.search(
        trimmed,
        activeSearchController.signal
      )
      if (seq !== searchSeq) return
      suggestions.value = results
      showDropdown.value = results.length > 0
    } catch (err: any) {
      if (err?.name === 'AbortError') return
      console.error('Search failed:', err)
      if (seq === searchSeq) suggestions.value = []
    } finally {
      if (seq === searchSeq) isSearching.value = false
    }
  }, 250)
}

const onBlur = () => {
  showDropdown.value = false
}

const selectSuggestion = (s: Omit<StartPoint, 'color'>) => {
  emit('add-point', s)
  searchQuery.value = ''
  suggestions.value = []
  showDropdown.value = false
}

const removePoint = (id: string) => {
  emit('remove-point', id)
}

const centerPoint = (point: StartPoint) => {
  showLocationsDropdown.value = false
  emit('center-point', point)
}
</script>

<template>
  <section ref="panelRef" class="relative space-y-2.5">
    <!-- Section Header: Locations Dropdown Button & Scenario Actions -->
    <div class="flex items-center justify-between gap-2">
      <button
        type="button"
        @click="showLocationsDropdown = !showLocationsDropdown"
        class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors shrink-0"
        :class="
          showLocationsDropdown
            ? 'bg-zinc-800 border-white/20 text-white'
            : 'bg-zinc-900 hover:bg-zinc-800 border-white/[0.08] text-zinc-100'
        "
        :aria-expanded="showLocationsDropdown"
        title="Show or manage starting locations"
      >
        <span v-if="startPoints.length > 0" class="flex items-center -space-x-1">
          <span
            v-for="(pt, idx) in startPoints.slice(0, 4)"
            :key="pt.id"
            class="w-2.5 h-2.5 rounded-full ring-1 ring-zinc-950"
            :style="{ backgroundColor: pt.color || START_POINT_COLORS[idx % START_POINT_COLORS.length] }"
          ></span>
        </span>
        <MapPin v-else class="w-3.5 h-3.5 text-zinc-400" />
        <span>Locations</span>
        <span class="font-mono tabular-nums text-zinc-400">({{ startPoints.length }})</span>
        <ChevronDown
          class="w-3.5 h-3.5 text-zinc-400 transition-transform"
          :class="{ 'rotate-180': showLocationsDropdown }"
        />
      </button>

      <div class="flex items-center gap-2.5 text-xs shrink-0">
        <button
          type="button"
          @click="emit('load-sample', 'berlin')"
          class="text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
          title="Load 3 Berlin locations"
        >
          Berlin (3)
        </button>
        <button
          type="button"
          @click="emit('load-sample', 'team')"
          class="text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
          title="Load 4 distributed team locations"
        >
          Team (4)
        </button>
        <button
          v-if="startPoints.length >= 2"
          type="button"
          @click="emit('save-group')"
          class="inline-flex items-center gap-1 text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
          title="Save current locations locally"
        >
          <Bookmark class="w-3 h-3" />
          <span>{{ savedToast || 'Save' }}</span>
        </button>
      </div>
    </div>

    <!-- Floating Starting Locations Dropdown (hidden by default) -->
    <div
      v-if="showLocationsDropdown"
      class="absolute left-0 right-0 top-9 z-50 bg-zinc-900 border border-white/15 rounded-lg shadow-2xl overflow-hidden animate-fadeIn"
    >
      <div class="px-3 py-2 border-b border-white/[0.08] bg-zinc-950/60 flex items-center justify-between text-xs">
        <span class="font-medium text-zinc-300">
          Starting locations
          <span class="font-mono tabular-nums text-zinc-500 ml-1">({{ startPoints.length }})</span>
        </span>
        <div class="flex items-center gap-3">
          <button
            v-if="startPoints.length > 0"
            type="button"
            @click="emit('clear-all'); showLocationsDropdown = false"
            class="inline-flex items-center gap-1 text-zinc-400 hover:text-rose-400 transition-colors"
            title="Clear all starting locations"
          >
            <Trash2 class="w-3 h-3" />
            <span>Clear all</span>
          </button>
          <button
            type="button"
            @click="showLocationsDropdown = false"
            class="p-0.5 rounded text-zinc-400 hover:text-white transition-colors"
            aria-label="Close locations list"
          >
            <X class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div v-if="startPoints.length === 0" class="px-3 py-4 text-xs text-zinc-400 text-center">
        No starting locations yet. Search an address below, pick on map, or load a preset.
      </div>

      <div v-else class="max-h-64 overflow-y-auto divide-y divide-white/[0.06]">
        <div
          v-for="(point, idx) in startPoints"
          :key="point.id"
          class="flex items-center justify-between gap-2 px-3 py-2 hover:bg-zinc-800/70 transition-colors"
        >
          <div class="flex items-center gap-2 min-w-0 flex-1">
            <span
              class="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-mono font-semibold text-white shrink-0"
              :style="{ backgroundColor: point.color || START_POINT_COLORS[idx % START_POINT_COLORS.length] }"
            >
              {{ idx + 1 }}
            </span>
            <span class="text-xs text-zinc-200 truncate" :title="point.name">
              {{ point.name }}
            </span>
          </div>

          <div class="flex items-center gap-1 shrink-0">
            <!-- Per-Location Travel Mode Selector -->
            <div
              class="flex items-center p-0.5 rounded-md bg-zinc-950 border border-white/[0.08]"
              :title="`Travel mode: ${TRAVEL_MODE_LABELS[point.travelMode || 'drive']}`"
            >
              <button
                v-for="tm in travelModeOptions"
                :key="tm.id"
                type="button"
                @click="emit('update-point-mode', { id: point.id, travelMode: tm.id })"
                class="p-1 rounded transition-colors"
                :class="
                  (point.travelMode || 'drive') === tm.id
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-500 hover:text-zinc-300'
                "
                :title="`Set ${point.name.split(',')[0]} to ${tm.label}`"
              >
                <component :is="tm.icon" class="w-3 h-3" />
              </button>
            </div>

            <button
              type="button"
              @click="centerPoint(point)"
              class="p-1 rounded text-zinc-400 hover:text-zinc-100 transition-colors"
              title="Center map on location"
            >
              <Navigation class="w-3 h-3" />
            </button>
            <button
              type="button"
              @click="removePoint(point.id)"
              class="p-1 rounded text-zinc-400 hover:text-rose-400 transition-colors"
              title="Remove location"
            >
              <X class="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Address Search + Pick on Map -->
    <div class="flex gap-2">
      <div class="relative flex-1">
        <input
          v-model="searchQuery"
          @input="onInput"
          @focus="showDropdown = suggestions.length > 0"
          @blur="onBlur"
          type="text"
          placeholder="Add address, station, or city..."
          class="w-full bg-zinc-900 border border-white/[0.08] focus:border-white/30 rounded-lg pl-8 pr-8 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition-colors"
        />
        <Search class="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2 pointer-events-none" />

        <div v-if="isSearching" class="absolute right-2.5 top-2">
          <div class="w-3.5 h-3.5 border-2 border-zinc-400 border-t-transparent rounded-full animate-spin"></div>
        </div>

        <!-- Autocomplete Dropdown -->
        <div
          v-if="showDropdown && suggestions.length > 0"
          class="absolute z-50 left-0 right-0 mt-1 bg-zinc-900 border border-white/10 rounded-lg shadow-2xl max-h-56 overflow-y-auto divide-y divide-white/[0.06]"
        >
          <button
            v-for="s in suggestions"
            :key="s.id"
            type="button"
            @mousedown.prevent="selectSuggestion(s)"
            class="w-full text-left px-3 py-2 hover:bg-zinc-800 text-xs flex items-start gap-2 transition-colors"
          >
            <MapPin class="w-3.5 h-3.5 text-zinc-400 mt-0.5 shrink-0" />
            <div class="flex-1 min-w-0">
              <div class="font-medium text-zinc-200 truncate">{{ s.name }}</div>
              <div class="text-[11px] font-mono tabular-nums text-zinc-500">{{ s.lat.toFixed(4) }}, {{ s.lon.toFixed(4) }}</div>
            </div>
          </button>
        </div>
      </div>

      <button
        type="button"
        @click="emit('toggle-add-on-map')"
        class="px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        :class="
          isAddingOnMap
            ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
            : 'bg-zinc-900 border-white/[0.08] text-zinc-300 hover:bg-zinc-800 hover:text-white'
        "
        title="Click anywhere on the map to add a location (or right-click map)"
      >
        <MousePointerClick class="w-3.5 h-3.5" />
        <span>{{ isAddingOnMap ? 'Cancel' : 'Pick map' }}</span>
      </button>
    </div>

    <p v-if="startPoints.length < 2" class="text-xs text-amber-400/90">
      Add {{ 2 - startPoints.length }} more starting location{{ 2 - startPoints.length > 1 ? 's' : '' }} to compute equidistant centers, or switch Center to Custom.
    </p>
  </section>
</template>

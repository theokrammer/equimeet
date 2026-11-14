<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from 'vue'
import {
  OptimizationMode,
  TravelMode,
  CenterPoint,
  CATEGORY_PRESETS,
} from '../types'
import { GeocodingProvider } from '../services/interfaces'
import {
  Crosshair,
  MapPin,
  RotateCcw,
  Search,
  Loader2,
  Layers,
  Eye,
  EyeOff,
  Car,
  Bike,
  TrainFront,
} from 'lucide-vue-next'

const props = defineProps<{
  mode: OptimizationMode
  travelMode: TravelMode | 'mixed'
  visibleCenters: { air: boolean; road: boolean; time: boolean; manual: boolean }
  radiusKm: number
  selectedCategory: string
  customQuery: string
  canSearch: boolean
  isSearching: boolean
  hasTargetPoints?: boolean
  resultsStale?: boolean
  manualCenter?: CenterPoint | null
  isSettingManualCenter?: boolean
  geocodingProvider?: GeocodingProvider
}>()

const emit = defineEmits<{
  (e: 'update:mode', mode: OptimizationMode): void
  (e: 'update:travelMode', mode: TravelMode): void
  (e: 'toggle-ring', mode: OptimizationMode): void
  (e: 'update:radiusKm', radius: number): void
  (e: 'update:selectedCategory', cat: string): void
  (e: 'update:customQuery', query: string): void
  (e: 'search'): void
  (e: 'toggle-map-placement'): void
  (e: 'set-manual-center', coords: { lat: number; lon: number }, name?: string): void
  (e: 'reset-manual-center'): void
}>()

const ringsMenuRef = ref<HTMLElement | null>(null)
const localCustomQuery = ref(props.customQuery)
const lastPresetCategory = ref(
  props.selectedCategory !== 'custom' ? props.selectedCategory : 'playground'
)
const manualAddressQuery = ref('')
const isSearchingAddress = ref(false)
const manualSearchResults = ref<{ name: string; lat: number; lon: number }[]>([])
const showRingsMenu = ref(false)
let manualSearchController: AbortController | null = null

const handleOutsideClick = (e: MouseEvent) => {
  if (showRingsMenu.value && ringsMenuRef.value && !ringsMenuRef.value.contains(e.target as Node)) {
    showRingsMenu.value = false
  }
}

onMounted(() => {
  document.addEventListener('mousedown', handleOutsideClick)
})

watch(
  () => props.customQuery,
  (val) => {
    localCustomQuery.value = val
  }
)

watch(
  () => props.selectedCategory,
  (val) => {
    if (val && val !== 'custom') {
      lastPresetCategory.value = val
    }
  }
)

onUnmounted(() => {
  document.removeEventListener('mousedown', handleOutsideClick)
  if (manualSearchController) manualSearchController.abort()
})

const searchManualAddress = async () => {
  if (!manualAddressQuery.value.trim() || !props.geocodingProvider) return
  if (manualSearchController) manualSearchController.abort()
  manualSearchController = new AbortController()
  isSearchingAddress.value = true
  try {
    const results = await props.geocodingProvider.search(
      manualAddressQuery.value.trim(),
      manualSearchController.signal
    )
    manualSearchResults.value = results.slice(0, 5)
    if (results.length === 1) {
      selectManualLocation(results[0])
    }
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      console.error('Manual address lookup error:', err)
    }
  } finally {
    isSearchingAddress.value = false
  }
}

const selectManualLocation = (item: { name: string; lat: number; lon: number }) => {
  emit('set-manual-center', { lat: item.lat, lon: item.lon }, item.name)
  manualSearchResults.value = []
  manualAddressQuery.value = ''
}

const onManualAddressBlur = () => {
  manualSearchResults.value = []
}

const handleCategoryClick = (id: string) => {
  lastPresetCategory.value = id
  emit('update:selectedCategory', id)
  emit('update:customQuery', '')
  localCustomQuery.value = ''
}

const handleCustomQueryInput = (e: Event) => {
  const val = (e.target as HTMLInputElement).value
  localCustomQuery.value = val
  emit('update:customQuery', val)
  if (val.trim()) {
    emit('update:selectedCategory', 'custom')
  } else {
    emit('update:selectedCategory', lastPresetCategory.value || 'playground')
  }
}

const modeItems: { id: OptimizationMode; label: string; dotClass: string }[] = [
  { id: 'air', label: 'Air', dotClass: 'bg-sky-400' },
  { id: 'road', label: 'Route', dotClass: 'bg-emerald-400' },
  { id: 'time', label: 'Travel time', dotClass: 'bg-amber-400' },
  { id: 'manual', label: 'Custom', dotClass: 'bg-violet-400' },
]

const ringItems: { id: OptimizationMode; label: string; dotClass: string }[] = [
  { id: 'air', label: 'Air distance ring', dotClass: 'bg-sky-400' },
  { id: 'road', label: 'Route distance ring', dotClass: 'bg-emerald-400' },
  { id: 'time', label: 'Travel time ring', dotClass: 'bg-amber-400' },
  { id: 'manual', label: 'Custom center ring', dotClass: 'bg-violet-400' },
]

const travelModeItems: { id: TravelMode; label: string; title: string; icon: typeof Car }[] = [
  { id: 'drive', label: 'Drive', title: 'Set all locations to Car (OSRM)', icon: Car },
  { id: 'bike', label: 'Bike', title: 'Set all locations to Bicycle (OSM)', icon: Bike },
  { id: 'transit', label: 'Transit', title: 'Set all locations to Public Transit (OSM + GTFS)', icon: TrainFront },
]
</script>

<template>
  <section class="space-y-3">
    <!-- Center Mode Segmented Control + Map Rings Popover -->
    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-medium text-zinc-400">Center calculation</span>

        <div ref="ringsMenuRef" class="relative">
          <button
            type="button"
            @click="showRingsMenu = !showRingsMenu"
            class="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
            title="Show or hide the 4 search radius rings on the map"
          >
            <Layers class="w-3.5 h-3.5" />
            <span>Map rings</span>
          </button>

          <div
            v-if="showRingsMenu"
            class="absolute right-0 top-full mt-1.5 w-52 bg-zinc-900 border border-white/10 rounded-lg shadow-2xl z-40 p-1.5 space-y-0.5 animate-fadeIn"
          >
            <div class="px-2 py-1 text-[11px] font-medium text-zinc-500">
              Visible map rings
            </div>
            <button
              v-for="ring in ringItems"
              :key="ring.id"
              type="button"
              @click="emit('toggle-ring', ring.id)"
              class="w-full flex items-center justify-between px-2 py-1.5 rounded-md text-xs hover:bg-zinc-800 transition-colors"
              :class="visibleCenters[ring.id] ? 'text-zinc-100' : 'text-zinc-500'"
            >
              <span class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full" :class="ring.dotClass"></span>
                <span>{{ ring.label }}</span>
              </span>
              <Eye v-if="visibleCenters[ring.id]" class="w-3.5 h-3.5 text-zinc-300" />
              <EyeOff v-else class="w-3.5 h-3.5 text-zinc-600" />
            </button>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-4 gap-1 p-1 rounded-lg bg-zinc-900 border border-white/[0.07]">
        <button
          v-for="item in modeItems"
          :key="item.id"
          type="button"
          @click="emit('update:mode', item.id)"
          class="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap"
          :class="
            mode === item.id
              ? 'bg-zinc-800 text-white shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          "
        >
          <span class="w-1.5 h-1.5 rounded-full shrink-0" :class="item.dotClass"></span>
          <span class="truncate">{{ item.label }}</span>
        </button>
      </div>
    </div>

    <!-- Custom Center Configuration (only when mode === 'manual') -->
    <div
      v-if="mode === 'manual'"
      class="p-3 rounded-lg border border-white/[0.08] bg-zinc-900/60 space-y-2.5 animate-fadeIn"
    >
      <div class="flex items-center justify-between text-xs">
        <span class="font-medium text-zinc-200 flex items-center gap-1.5">
          <MapPin class="w-3.5 h-3.5 text-violet-400" />
          <span class="truncate max-w-[200px]">{{ manualCenter?.label || 'Set custom center' }}</span>
        </span>
        <span v-if="manualCenter" class="font-mono tabular-nums text-[11px] text-zinc-500">
          {{ manualCenter.lat.toFixed(3) }}, {{ manualCenter.lon.toFixed(3) }}
        </span>
      </div>

      <div class="relative">
        <input
          type="text"
          v-model="manualAddressQuery"
          @keydown.enter.prevent="searchManualAddress"
          @blur="onManualAddressBlur"
          placeholder="Search city or address for center..."
          class="w-full bg-zinc-950 border border-white/[0.08] focus:border-white/30 rounded-lg pl-8 pr-14 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none"
        />
        <Search class="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2 pointer-events-none" />
        <button
          type="button"
          @click="searchManualAddress"
          :disabled="isSearchingAddress || !manualAddressQuery.trim()"
          class="absolute right-1 top-1 px-2 py-0.5 rounded text-[11px] font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 disabled:opacity-40"
        >
          <Loader2 v-if="isSearchingAddress" class="w-3 h-3 animate-spin" />
          <span v-else>Find</span>
        </button>

        <div
          v-if="manualSearchResults.length > 0"
          class="absolute left-0 right-0 top-full mt-1 bg-zinc-900 border border-white/10 rounded-lg shadow-xl z-30 max-h-44 overflow-y-auto divide-y divide-white/[0.06]"
        >
          <button
            v-for="(item, idx) in manualSearchResults"
            :key="idx"
            type="button"
            @mousedown.prevent="selectManualLocation(item)"
            class="w-full text-left px-2.5 py-2 text-xs text-zinc-200 hover:bg-zinc-800 flex items-center gap-2"
          >
            <MapPin class="w-3 h-3 text-violet-400 shrink-0" />
            <span class="truncate">{{ item.name }}</span>
          </button>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <button
          type="button"
          @click="emit('toggle-map-placement')"
          class="flex-1 py-1.5 px-2.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
          :class="
            isSettingManualCenter
              ? 'bg-violet-500/20 border-violet-400/60 text-violet-200'
              : 'bg-zinc-950 border-white/[0.08] text-zinc-300 hover:bg-zinc-800'
          "
        >
          <Crosshair class="w-3.5 h-3.5" />
          <span>{{ isSettingManualCenter ? 'Click map now' : 'Click map to set' }}</span>
        </button>

        <button
          type="button"
          @click="emit('reset-manual-center')"
          class="py-1.5 px-2.5 rounded-lg border border-white/[0.08] bg-zinc-950 hover:bg-zinc-800 text-zinc-300 text-xs font-medium flex items-center gap-1 transition-colors"
          title="Reset to group midpoint"
        >
          <RotateCcw class="w-3.5 h-3.5" />
          <span>Reset</span>
        </button>
      </div>
    </div>

    <!-- Travel Mode + Search Radius Row (side-by-side on mobile & desktop) -->
    <div class="grid grid-cols-12 gap-2.5 items-start">
      <!-- Real Multi-Modal Travel Mode Selector -->
      <div class="col-span-7 space-y-1">
        <div class="flex items-center justify-between text-xs">
          <span class="font-medium text-zinc-400">Travel mode</span>
          <span v-if="travelMode === 'mixed'" class="text-[11px] text-sky-400 font-medium">Mixed</span>
        </div>
        <div class="grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-zinc-900 border border-white/[0.07] text-[11px]">
          <button
            v-for="tm in travelModeItems"
            :key="tm.id"
            type="button"
            @click="emit('update:travelMode', tm.id)"
            :title="tm.title"
            class="py-1 px-1 rounded-md flex items-center justify-center gap-1 whitespace-nowrap font-medium transition-colors"
            :class="
              travelMode === tm.id
                ? 'bg-zinc-800 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            "
          >
            <component :is="tm.icon" class="w-3 h-3 shrink-0" />
            <span>{{ tm.label }}</span>
          </button>
        </div>
      </div>

      <!-- Radius Slider -->
      <div class="col-span-5 space-y-1">
        <div class="flex items-center justify-between text-xs">
          <span class="font-medium text-zinc-400">Radius</span>
          <span class="font-mono tabular-nums font-medium text-zinc-200">{{ radiusKm }} km</span>
        </div>
        <div class="pt-1">
          <input
            type="range"
            min="1"
            max="20"
            step="1"
            :value="radiusKm"
            @input="emit('update:radiusKm', parseInt(($event.target as HTMLInputElement).value))"
            class="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-white"
          />
          <div class="flex justify-between text-[10px] font-mono tabular-nums text-zinc-500 mt-0.5">
            <span>1</span>
            <span>10</span>
            <span>20 km</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Venue Category & Search Input -->
    <div class="space-y-2">
      <div class="flex flex-wrap gap-1 p-1 rounded-lg bg-zinc-900 border border-white/[0.07]">
        <button
          v-for="cat in CATEGORY_PRESETS"
          :key="cat.id"
          type="button"
          @click="handleCategoryClick(cat.id)"
          class="flex-1 min-w-fit px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap"
          :class="
            selectedCategory === cat.id && !localCustomQuery
              ? 'bg-zinc-800 text-white shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          "
        >
          {{ cat.label }}
        </button>
      </div>

      <div class="flex gap-2">
        <div class="relative flex-1">
          <input
            type="text"
            :value="localCustomQuery"
            @input="handleCustomQueryInput"
            @keydown.enter.prevent="canSearch && !isSearching && emit('search')"
            placeholder="Or type any venue (e.g., sushi, coworking, beer garden)..."
            class="w-full bg-zinc-900 border border-white/[0.08] focus:border-white/30 rounded-lg pl-8 pr-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition-colors"
          />
          <Search class="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2.5 pointer-events-none" />
        </div>

        <button
          type="button"
          @click="emit('search')"
          :disabled="!canSearch || isSearching"
          class="px-4 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          :class="
            !canSearch || isSearching
              ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
              : 'bg-white text-zinc-950 hover:bg-zinc-200'
          "
        >
          <Loader2 v-if="isSearching" class="w-3.5 h-3.5 animate-spin" />
          <span>{{ isSearching ? 'Searching...' : (resultsStale && hasTargetPoints ? 'Refresh spots' : 'Find spots') }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

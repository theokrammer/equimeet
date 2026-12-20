<script setup lang="ts">
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import {
  StartPoint,
  CenterPoint,
  TargetPoint,
  OptimizationMode,
  TravelMode,
  START_POINT_COLORS,
  TRAVEL_MODE_LABELS,
  FullDebugData,
} from './types'
import { OsmGeocodingProvider } from './services/providers/osm-geocoding'
import { OsrmRoutingProvider } from './services/providers/osrm-routing'
import { OverpassPoiProvider } from './services/providers/overpass-poi'
import {
  computeAirDistanceCenter,
  computeRoadAndDrivingCenters,
  evaluateTargetPoints,
  reweightTargetPoints,
  computeFullDebugMetrics,
} from './services/algorithms'

import MapView from './components/MapView.vue'
import StartPointsPanel from './components/StartPointsPanel.vue'
import SearchControls from './components/SearchControls.vue'
import TargetPointsList from './components/TargetPointsList.vue'
import TriShieldIcon from './components/TriShieldIcon.vue'
import DebugPanel from './components/DebugPanel.vue'
import {
  Map as MapIcon,
  PanelLeft,
  AlertTriangle,
  X,
  Activity,
} from 'lucide-vue-next'

const SAVED_GROUP_KEY = 'equimeet_saved_group'

// Active Provider Instances (Pluggable via Adapter Pattern)
const geocodingProvider = new OsmGeocodingProvider()
const routingProvider = new OsrmRoutingProvider()
const targetPointProvider = new OverpassPoiProvider()

// Reactive State
const startPoints = ref<StartPoint[]>([])
const activeMode = ref<OptimizationMode>('air')
const defaultTravelMode = ref<TravelMode>('drive')
const radiusKm = ref<number>(5)
const selectedCategory = ref<string>('playground')
const customQuery = ref<string>('')

const airCenter = ref<CenterPoint | null>(null)
const roadCenter = ref<CenterPoint | null>(null)
const timeCenter = ref<CenterPoint | null>(null)
const manualCenter = ref<CenterPoint | null>(null)

// Interactive Map Placement Flags
const isSettingManualCenter = ref<boolean>(false)
const isAddingStartPoint = ref<boolean>(false)

// Simultaneous Center Ring Visibility Flags (all 4 preserved)
const visibleCenters = ref<{ air: boolean; road: boolean; time: boolean; manual: boolean }>({
  air: true,
  road: true,
  time: true,
  manual: true,
})

// Loading states for center calculation
const isCalculatingCenters = ref<{ air: boolean; road: boolean; time: boolean }>({
  air: false,
  road: false,
  time: false,
})

const targetPoints = ref<TargetPoint[]>([])
const selectedTargetId = ref<string | null>(null)
const hoveredTargetId = ref<string | null>(null)
const isSearching = ref(false)
const hasSearched = ref(false)
const mobileView = ref<'panel' | 'map'>('panel')

// Debug & Metrics Panel State (computed lazily on open)
const showDebugPanel = ref(false)
const isDebugLoading = ref(false)
const debugData = ref<FullDebugData | null>(null)
const debugDirty = ref(true)
const routingSource = ref<'osrm' | 'fallback'>('osrm')
const fallbackNoticeDismissed = ref(false)
const savedToast = ref('')

// Computed group travel mode summary ('drive' | 'bike' | 'transit' | 'mixed')
const groupTravelMode = computed<TravelMode | 'mixed'>(() => {
  if (startPoints.value.length === 0) return defaultTravelMode.value
  const modes = new Set(startPoints.value.map((p) => p.travelMode || 'drive'))
  if (modes.size === 1) return Array.from(modes)[0]
  return 'mixed'
})

// Set all starting locations to a single travel mode and remember as default
const setAllTravelModes = (mode: TravelMode) => {
  defaultTravelMode.value = mode
  startPoints.value = startPoints.value.map((pt) => ({
    ...pt,
    travelMode: mode,
  }))
}

// Update travel mode for an individual startPoint
const updateStartPointMode = ({ id, travelMode }: { id: string; travelMode: TravelMode }) => {
  startPoints.value = startPoints.value.map((pt) =>
    pt.id === id ? { ...pt, travelMode } : pt
  )
}

const handleSaveGroup = () => {
  try {
    localStorage.setItem(SAVED_GROUP_KEY, JSON.stringify(startPoints.value))
  } catch {
    // Ignore storage write errors
  }
  savedToast.value = 'Saved'
  setTimeout(() => {
    savedToast.value = ''
  }, 2000)
}

const handleShareShortlist = async () => {
  const top3 = targetPoints.value.slice(0, 3)
  const lines = top3.map((t, idx) => {
    const avgMins = Math.round(t.metrics.time.mean / 60)
    const avgKm = (t.metrics.road.mean / 1000).toFixed(1)
    const gmaps = `https://www.google.com/maps/search/?api=1&query=${t.lat},${t.lon}`
    const modesSummary = startPoints.value
      .map((sp, spIdx) => {
        const mins = Math.round((t.metrics.time.individual[spIdx] || 0) / 60)
        const modeName = TRAVEL_MODE_LABELS[sp.travelMode || 'drive']
        return `${sp.name.split(',')[0]} (${modeName}): ${mins}m`
      })
      .join(' · ')
    return `${idx + 1}. ${t.name} (${t.category}) — ${avgMins}m avg · ${avgKm} km route\n   ${modesSummary}\n   ${gmaps}`
  })
  const summary = `EquiMeet Top Spots (${startPoints.value.length} attendees):\n\n${lines.join('\n\n')}`
  try {
    await navigator.clipboard?.writeText(summary)
  } catch {
    // Clipboard unavailable in insecure contexts
  }
}

const updateRoutingSource = (source?: 'osrm' | 'fallback') => {
  const next = source || routingProvider.lastSource || 'osrm'
  if (next === 'fallback' && routingSource.value !== 'fallback') {
    fallbackNoticeDismissed.value = false
  }
  routingSource.value = next
}

const mapViewRef = ref<InstanceType<typeof MapView> | null>(null)

// Stale-search detection (tracks coordinates, travel modes, radius, category, and custom query)
const lastSearchSignature = ref<string>('')
const currentSearchSignature = computed(() => {
  const pts = startPoints.value
    .map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)},${p.travelMode || 'drive'}`)
    .join(';')
  const manualSig =
    activeMode.value === 'manual' && manualCenter.value
      ? `${manualCenter.value.lat.toFixed(4)},${manualCenter.value.lon.toFixed(4)}`
      : ''
  return `${radiusKm.value}|${selectedCategory.value}|${customQuery.value.trim()}|${pts}|${manualSig}`
})
const resultsStale = computed(
  () => targetPoints.value.length > 0 && lastSearchSignature.value !== '' && lastSearchSignature.value !== currentSearchSignature.value
)

// Current active center based on selected mode
const activeCenter = computed(() => {
  if (activeMode.value === 'air') return airCenter.value
  if (activeMode.value === 'road') return roadCenter.value
  if (activeMode.value === 'time') return timeCenter.value
  if (activeMode.value === 'manual') return manualCenter.value
  return airCenter.value
})

const allCenters = computed(() => ({
  air: airCenter.value,
  road: roadCenter.value,
  time: timeCenter.value,
  manual: manualCenter.value,
}))

// Select active mode (and ensure its ring is visible)
const selectMode = (mode: OptimizationMode) => {
  activeMode.value = mode
  visibleCenters.value[mode] = true
}

// Toggle ring visibility independently without mutating activeMode
const toggleRingVisibility = (mode: OptimizationMode) => {
  visibleCenters.value[mode] = !visibleCenters.value[mode]
}

// Open Algorithm & Matrix Modal and compute metrics lazily if dirty
const openDebugPanel = async () => {
  showDebugPanel.value = true
  if (startPoints.value.length >= 2 && (debugDirty.value || !debugData.value)) {
    isDebugLoading.value = true
    try {
      debugData.value = await computeFullDebugMetrics(
        startPoints.value,
        allCenters.value,
        routingProvider
      )
      debugDirty.value = false
      updateRoutingSource(
        debugData.value.centers.road?.engineSource || debugData.value.centers.time?.engineSource
      )
    } catch (err) {
      console.warn('Error computing debug metrics:', err)
    } finally {
      isDebugLoading.value = false
    }
  }
}

let calculationSeq = 0
let searchSeq = 0
let searchController: AbortController | null = null
let mapAddSeq = 0

// Clear all Start-Points
const clearAllStartPoints = () => {
  calculationSeq++
  startPoints.value = []
  airCenter.value = null
  roadCenter.value = null
  timeCenter.value = null
  manualCenter.value = null
  isSettingManualCenter.value = false
  isAddingStartPoint.value = false
  targetPoints.value = []
  selectedTargetId.value = null
  hoveredTargetId.value = null
  debugData.value = null
  debugDirty.value = true
  isCalculatingCenters.value = { air: false, road: false, time: false }
}

// Clear all Target-Points
const clearAllTargetPoints = () => {
  targetPoints.value = []
  selectedTargetId.value = null
  hoveredTargetId.value = null
  lastSearchSignature.value = ''
}

// Recompute centers whenever start points or their travel modes change
watch(
  startPoints,
  async (newPoints) => {
    const currentSeq = ++calculationSeq
    debugDirty.value = true

    if (newPoints.length < 2) {
      airCenter.value = null
      roadCenter.value = null
      timeCenter.value = null
      debugData.value = null
      isCalculatingCenters.value = { air: false, road: false, time: false }
      return
    }

    // 1. Air Distance Center (Instant Weiszfeld)
    isCalculatingCenters.value.air = true
    airCenter.value = computeAirDistanceCenter(newPoints)
    isCalculatingCenters.value.air = false

    // 2. Route Distance and Travel Time Centers (Multi-modal OSRM / OSM Bike / Transitous GTFS)
    isCalculatingCenters.value.road = true
    isCalculatingCenters.value.time = true
    try {
      const { roadCenter: rc, timeCenter: tc, engineSource } = await computeRoadAndDrivingCenters(
        newPoints,
        routingProvider
      )
      if (currentSeq !== calculationSeq) return
      roadCenter.value = rc
      timeCenter.value = tc
      updateRoutingSource(engineSource)
    } catch (err) {
      if (currentSeq !== calculationSeq) return
      console.warn('Failed computing route/time centers, falling back to air center:', err)
      roadCenter.value = { ...airCenter.value, mode: 'road', label: 'Route Center (Air approx)' }
      timeCenter.value = { ...airCenter.value, mode: 'time', label: 'Travel Time Center (Air approx)' }
      updateRoutingSource('fallback')
    } finally {
      if (currentSeq === calculationSeq) {
        isCalculatingCenters.value.road = false
        isCalculatingCenters.value.time = false
      }
    }
  },
  { deep: true }
)

// Set manual center by coordinates & optional name
const setManualCenter = async (coords: { lat: number; lon: number }, name?: string) => {
  let label = name
  if (!label) {
    try {
      label = await geocodingProvider.reverse(coords.lat, coords.lon)
    } catch {
      label = 'Custom Center'
    }
  }
  manualCenter.value = {
    lat: coords.lat,
    lon: coords.lon,
    mode: 'manual',
    label: label || 'Custom Center',
  }
  activeMode.value = 'manual'
  visibleCenters.value.manual = true
  isSettingManualCenter.value = false
  debugDirty.value = true
}

// Reset manual center to the group center (air center or centroid)
const resetManualCenterToGroupCenter = () => {
  if (airCenter.value) {
    setManualCenter({ lat: airCenter.value.lat, lon: airCenter.value.lon }, 'Group Air Center')
  } else if (startPoints.value.length > 0) {
    const cLat = startPoints.value.reduce((acc, p) => acc + p.lat, 0) / startPoints.value.length
    const cLon = startPoints.value.reduce((acc, p) => acc + p.lon, 0) / startPoints.value.length
    setManualCenter({ lat: cLat, lon: cLon }, 'Group Centroid')
  }
}

// Toggle interactive map placement for Manual Center
const toggleMapPlacement = () => {
  isSettingManualCenter.value = !isSettingManualCenter.value
  if (isSettingManualCenter.value) {
    isAddingStartPoint.value = false
    activeMode.value = 'manual'
    visibleCenters.value.manual = true
    if (window.innerWidth < 640) {
      setMobileView('map')
    }
  }
}

// Toggle interactive map placement for Start-Point
const toggleAddStartPoint = () => {
  isAddingStartPoint.value = !isAddingStartPoint.value
  if (isAddingStartPoint.value) {
    isSettingManualCenter.value = false
    if (window.innerWidth < 640) {
      setMobileView('map')
    }
  }
}

// Re-weight existing target points immediately when activeMode changes
watch(activeMode, (newMode) => {
  if (newMode === 'manual' && !manualCenter.value) {
    resetManualCenterToGroupCenter()
  }
  if (targetPoints.value.length > 0 && !isSearching.value) {
    targetPoints.value = reweightTargetPoints(targetPoints.value, newMode)
  }
})

// Add a Start-Point using the current defaultTravelMode
const addStartPoint = (pointData: Omit<StartPoint, 'id' | 'color'>) => {
  const nextColor = START_POINT_COLORS[startPoints.value.length % START_POINT_COLORS.length]
  const fallbackMode: TravelMode =
    groupTravelMode.value === 'mixed' ? defaultTravelMode.value : groupTravelMode.value
  const newPt: StartPoint = {
    id: `pt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    name: pointData.name,
    lat: pointData.lat,
    lon: pointData.lon,
    color: nextColor,
    travelMode: pointData.travelMode || fallbackMode,
  }
  startPoints.value.push(newPt)
}

// Remove a Start-Point
const removeStartPoint = (id: string) => {
  startPoints.value = startPoints.value.filter((p) => p.id !== id)
  if (startPoints.value.length < 2 && activeMode.value !== 'manual') {
    targetPoints.value = []
    selectedTargetId.value = null
  }
}

// Add Start-Point from explicit map pick or right-click
const handleAddStartPointAt = async (coords: { lat: number; lon: number }) => {
  const seq = ++mapAddSeq
  const addressName = await geocodingProvider.reverse(coords.lat, coords.lon)
  if (seq !== mapAddSeq) return
  addStartPoint({
    name: addressName,
    lat: coords.lat,
    lon: coords.lon,
  })
}

// Center map on specific Start-Point
const centerOnPoint = (point: StartPoint) => {
  if (window.innerWidth < 640) {
    setMobileView('map')
  }
  nextTick(() => {
    mapViewRef.value?.panTo(point.lat, point.lon, 14)
  })
}

// Select a Target Point
const selectTarget = (target: TargetPoint) => {
  selectedTargetId.value = target.id
  if (window.innerWidth < 640) {
    setMobileView('map')
  }
  nextTick(() => {
    mapViewRef.value?.panTo(target.lat, target.lon, 15)
  })
}

const setMobileView = (view: 'panel' | 'map') => {
  mobileView.value = view
  if (view === 'map') {
    nextTick(() => {
      mapViewRef.value?.invalidateSize()
    })
  }
}

// Search Target Points
const executeSearch = async () => {
  if (activeMode.value === 'manual' && !manualCenter.value) {
    resetManualCenterToGroupCenter()
  }
  if (!activeCenter.value) return
  if (startPoints.value.length < 2 && activeMode.value !== 'manual') return

  if (searchController) searchController.abort()
  searchController = new AbortController()
  const seq = ++searchSeq

  hasSearched.value = true
  isSearching.value = true
  selectedTargetId.value = null
  hoveredTargetId.value = null

  try {
    const query = customQuery.value.trim() || selectedCategory.value
    const center = { lat: activeCenter.value.lat, lon: activeCenter.value.lon }
    const radiusMeters = radiusKm.value * 1000

    // 1. Fetch raw POIs around center
    const rawPOIs = await targetPointProvider.searchPOIs(
      center,
      radiusMeters,
      query,
      searchController.signal
    )
    if (seq !== searchSeq) return

    // 2. Multi-Mode Evaluation & Fairness scoring
    const evaluated = await evaluateTargetPoints(
      startPoints.value,
      rawPOIs,
      routingProvider,
      activeMode.value,
      center
    )
    if (seq !== searchSeq) return

    targetPoints.value = evaluated
    updateRoutingSource(routingProvider.lastSource)
    lastSearchSignature.value = currentSearchSignature.value
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      console.error('Target search failed:', err)
    }
  } finally {
    if (seq === searchSeq) {
      isSearching.value = false
    }
  }
}

// Load Sample Group presets
const loadSampleGroup = (preset: 'berlin' | 'team' = 'berlin') => {
  if (preset === 'team') {
    startPoints.value = [
      {
        id: 'team-1',
        name: 'Alexanderplatz, Berlin Mitte',
        lat: 52.5219,
        lon: 13.4132,
        color: START_POINT_COLORS[0],
        travelMode: 'transit',
      },
      {
        id: 'team-2',
        name: 'Charlottenburg Palace, Berlin',
        lat: 52.5206,
        lon: 13.2956,
        color: START_POINT_COLORS[1],
        travelMode: 'drive',
      },
      {
        id: 'team-3',
        name: 'Tempelhofer Feld, Neukölln',
        lat: 52.4735,
        lon: 13.4022,
        color: START_POINT_COLORS[2],
        travelMode: 'bike',
      },
      {
        id: 'team-4',
        name: 'Prenzlauer Allee, Pankow',
        lat: 52.5486,
        lon: 13.4285,
        color: START_POINT_COLORS[3],
        travelMode: 'transit',
      },
    ]
    return
  }

  startPoints.value = [
    {
      id: 'sample-1',
      name: 'Alexanderplatz, Berlin Mitte',
      lat: 52.5219,
      lon: 13.4132,
      color: START_POINT_COLORS[0],
      travelMode: 'drive',
    },
    {
      id: 'sample-2',
      name: 'Charlottenburg Palace, Berlin',
      lat: 52.5206,
      lon: 13.2956,
      color: START_POINT_COLORS[1],
      travelMode: 'drive',
    },
    {
      id: 'sample-3',
      name: 'Tempelhofer Feld / Neukölln',
      lat: 52.4735,
      lon: 13.4022,
      color: START_POINT_COLORS[2],
      travelMode: 'drive',
    },
  ]
}

onMounted(async () => {
  // Restore saved group if present, otherwise load Berlin sample
  let restored = false
  try {
    const raw = localStorage.getItem(SAVED_GROUP_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length >= 2) {
        startPoints.value = parsed
        restored = true
      }
    }
  } catch {
    // Ignore storage read errors
  }

  if (!restored) {
    loadSampleGroup('berlin')
  }

  await nextTick()
  if (activeCenter.value && !hasSearched.value) {
    executeSearch()
  }
})
</script>

<template>
  <div class="h-screen w-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden font-sans">
    <!-- Clean 3-Zone Top Bar -->
    <header class="h-14 bg-zinc-950 border-b border-white/[0.08] px-4 flex items-center justify-between gap-4 shrink-0 z-30">
      <!-- Zone 1: Brand -->
      <div class="flex items-center gap-2.5 shrink-0">
        <TriShieldIcon :air="true" :road="true" :time="true" :size="26" />
        <span class="text-base font-display font-semibold tracking-tight text-white">
          EquiMeet
        </span>
      </div>

      <!-- Zone 2: Minimal Navigation -->
      <nav class="hidden sm:flex items-center gap-6 text-xs font-medium">
        <button
          type="button"
          @click="showDebugPanel = false"
          class="transition-colors"
          :class="!showDebugPanel ? 'text-white' : 'text-zinc-400 hover:text-white'"
        >
          Workspace
        </button>
        <button
          type="button"
          @click="openDebugPanel"
          class="transition-colors"
          :class="showDebugPanel ? 'text-white' : 'text-zinc-400 hover:text-white'"
        >
          Algorithm &amp; Matrix
        </button>
      </nav>

      <!-- Zone 3: Mobile View Switcher + Diagnostics Action -->
      <div class="flex items-center gap-2 shrink-0">
        <div class="flex sm:hidden rounded-lg border border-white/[0.08] bg-zinc-900 p-0.5 text-xs">
          <button
            type="button"
            @click="setMobileView('panel')"
            class="flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors"
            :class="mobileView === 'panel' ? 'bg-zinc-800 text-white' : 'text-zinc-400'"
          >
            <PanelLeft class="w-3.5 h-3.5" />
            <span>Panel</span>
          </button>
          <button
            type="button"
            @click="setMobileView('map')"
            class="flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors"
            :class="mobileView === 'map' ? 'bg-zinc-800 text-white' : 'text-zinc-400'"
          >
            <MapIcon class="w-3.5 h-3.5" />
            <span>Map</span>
          </button>
        </div>

        <button
          type="button"
          @click="openDebugPanel"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap"
          title="Inspect travel matrix and algorithm fairness metrics"
        >
          <Activity class="w-3.5 h-3.5 text-zinc-400" />
          <span class="hidden sm:inline">Travel matrix</span>
        </button>

        <a
          href="https://github.com/theokrammer/equimeet"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center justify-center p-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/[0.08] text-zinc-400 hover:text-white transition-colors"
          title="View EquiMeet on GitHub"
          aria-label="View EquiMeet repository on GitHub"
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path
              fill-rule="evenodd"
              clip-rule="evenodd"
              d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
            />
          </svg>
        </a>
      </div>
    </header>

    <!-- Subtle Routing Fallback Status Banner -->
    <div
      v-if="routingSource === 'fallback' && !fallbackNoticeDismissed"
      class="bg-amber-950/50 border-b border-amber-500/25 px-4 py-1.5 flex items-center justify-between gap-3 text-xs text-amber-200 z-20 shrink-0"
    >
      <div class="flex items-center gap-2 min-w-0">
        <AlertTriangle class="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span class="truncate">
          Live routing is temporarily unavailable — using geometric route and travel-time estimates.
        </span>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <button
          type="button"
          @click="openDebugPanel"
          class="text-amber-300 hover:text-white underline underline-offset-2 font-medium"
        >
          Details
        </button>
        <button
          type="button"
          @click="fallbackNoticeDismissed = true"
          class="p-0.5 rounded hover:bg-amber-900/50 text-amber-300 hover:text-white"
          title="Dismiss notice"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <!-- Main Unified Workspace -->
    <div class="flex-1 flex overflow-hidden relative">
      <!-- Unified Left Workspace (Setup + Live Results) -->
      <aside
        class="w-full sm:w-[430px] bg-zinc-950 border-r border-white/[0.08] flex-col z-20 shrink-0 min-h-0"
        :class="mobileView === 'panel' ? 'flex' : 'hidden sm:flex'"
      >
        <!-- Top Controls Region (always visible without clipping query controls or dropdowns) -->
        <div class="px-4 py-3 border-b border-white/[0.08] space-y-3 shrink-0">
          <StartPointsPanel
            :start-points="startPoints"
            :geocoding-provider="geocodingProvider"
            :is-adding-on-map="isAddingStartPoint"
            :saved-toast="savedToast"
            @add-point="addStartPoint"
            @remove-point="removeStartPoint"
            @update-point-mode="updateStartPointMode"
            @center-point="centerOnPoint"
            @load-sample="loadSampleGroup"
            @clear-all="clearAllStartPoints"
            @toggle-add-on-map="toggleAddStartPoint"
            @save-group="handleSaveGroup"
          />

          <div class="h-px bg-white/[0.06]"></div>

          <SearchControls
            :mode="activeMode"
            :travel-mode="groupTravelMode"
            :visible-centers="visibleCenters"
            :radius-km="radiusKm"
            :selected-category="selectedCategory"
            :custom-query="customQuery"
            :can-search="(startPoints.length >= 2) || (activeMode === 'manual' && !!manualCenter)"
            :is-searching="isSearching"
            :has-target-points="targetPoints.length > 0"
            :results-stale="resultsStale"
            :manual-center="manualCenter"
            :is-setting-manual-center="isSettingManualCenter"
            :geocoding-provider="geocodingProvider"
            @update:mode="selectMode"
            @update:travel-mode="setAllTravelModes"
            @toggle-ring="toggleRingVisibility"
            @update:radius-km="radiusKm = $event"
            @update:selected-category="selectedCategory = $event"
            @update:custom-query="customQuery = $event"
            @search="executeSearch"
            @set-manual-center="setManualCenter"
            @reset-manual-center="resetManualCenterToGroupCenter"
            @toggle-map-placement="toggleMapPlacement"
          />
        </div>

        <!-- Immediate Ranked Venue Results -->
        <TargetPointsList
          :target-points="targetPoints"
          :start-points="startPoints"
          :selected-target-id="selectedTargetId"
          :hovered-target-id="hoveredTargetId"
          :active-mode="activeMode"
          :results-stale="resultsStale"
          :is-searching="isSearching"
          :has-searched="hasSearched"
          @select-target="selectTarget"
          @hover-target="hoveredTargetId = $event"
          @clear-targets="clearAllTargetPoints"
          @refresh-search="executeSearch"
          @share-shortlist="handleShareShortlist"
        />
      </aside>

      <!-- Right Map View Canvas -->
      <main
        class="flex-1 h-full relative z-10"
        :class="mobileView === 'map' ? 'flex' : 'hidden sm:flex'"
      >
        <MapView
          ref="mapViewRef"
          :start-points="startPoints"
          :active-center="activeCenter"
          :all-centers="allCenters"
          :visible-centers="visibleCenters"
          :radius-km="radiusKm"
          :active-mode="activeMode"
          :target-points="targetPoints"
          :selected-target-id="selectedTargetId"
          :hovered-target-id="hoveredTargetId"
          :is-setting-manual-center="isSettingManualCenter"
          :is-adding-start-point="isAddingStartPoint"
          @add-start-point-at="handleAddStartPointAt"
          @select-target="selectTarget"
          @deselect-target="selectedTargetId = null"
          @select-mode="selectMode"
          @set-manual-center="setManualCenter"
          @cancel-set-manual-center="isSettingManualCenter = false"
          @toggle-add-start-point="toggleAddStartPoint"
        />
      </main>
    </div>

    <!-- Algorithm & Travel Matrix Modal -->
    <DebugPanel
      :show="showDebugPanel"
      :debug-data="debugData"
      :active-mode="activeMode"
      :is-loading="isDebugLoading"
      @close="showDebugPanel = false"
    />
  </div>
</template>

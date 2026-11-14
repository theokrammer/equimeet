<script setup lang="ts">
import { ref, computed } from 'vue'
import { FullDebugData, OptimizationMode, TRAVEL_MODE_LABELS } from '../types'
import {
  X,
  Gauge,
  Activity,
  Compass,
  Car,
  Clock,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  TrendingDown,
  Layers,
  Target,
  Loader2,
} from 'lucide-vue-next'

const props = defineProps<{
  show: boolean
  debugData: FullDebugData | null
  activeMode: OptimizationMode
  isLoading?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const activeTab = ref<'matrix' | 'comparison' | 'algorithm'>('matrix')

const formatDist = (meters: number): string => {
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

const formatDuration = (seconds: number): string => {
  const mins = Math.round(seconds / 60)
  if (mins < 60) return `${mins} min`
  const hours = Math.floor(mins / 60)
  const remMins = mins % 60
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`
}

const engineBadge = computed(() => {
  const source = props.debugData?.centers.road?.engineSource || props.debugData?.centers.time?.engineSource
  if (source === 'osrm') {
    return {
      text: 'Live OSM + GTFS Routing',
      color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      icon: CheckCircle2,
    }
  }
  return {
    text: 'Geometric Multi-Mode Estimates',
    color: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    icon: AlertTriangle,
  }
})
</script>

<template>
  <div
    v-if="show"
    class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm animate-fadeIn"
    @click.self="emit('close')"
  >
    <div
      class="bg-zinc-950 border border-white/10 rounded-xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden text-zinc-100"
      role="dialog"
      aria-modal="true"
    >
      <!-- Top Header -->
      <div class="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-zinc-950 shrink-0">
        <div class="flex items-center gap-3">
          <div class="p-2 rounded-lg bg-zinc-900 border border-white/[0.08]">
            <Activity class="w-4 h-4 text-zinc-200" />
          </div>
          <div>
            <div class="flex items-center gap-2.5 flex-wrap">
              <h2 class="text-base sm:text-lg font-display font-semibold text-white tracking-tight">
                Algorithm &amp; Travel Matrix
              </h2>
              <span
                v-if="debugData"
                class="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium"
                :class="engineBadge.icon === CheckCircle2 ? 'text-emerald-400' : 'text-amber-400'"
              >
                <span class="text-zinc-600">·</span>
                <component :is="engineBadge.icon" class="w-3.5 h-3.5" />
                <span>{{ engineBadge.text }}</span>
              </span>
            </div>
            <p class="text-xs text-zinc-400">
              Per-person distance matrix, fairness spread across centers, and scoring weights
            </p>
          </div>
        </div>

        <button
          type="button"
          @click="emit('close')"
          class="p-2 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800 border border-white/[0.08] transition-colors"
          title="Close diagnostics"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <!-- Navigation Tabs -->
      <div class="flex border-b border-white/[0.08] bg-zinc-900/40 px-5 pt-2 shrink-0 overflow-x-auto gap-1">
        <button
          type="button"
          @click="activeTab = 'matrix'"
          class="py-2 px-3.5 text-xs font-medium rounded-t-lg transition-colors flex items-center gap-2 border-b-2 whitespace-nowrap"
          :class="[
            activeTab === 'matrix'
              ? 'border-white text-white bg-zinc-900'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          ]"
        >
          <Layers class="w-3.5 h-3.5" />
          <span>Travel Matrix</span>
        </button>

        <button
          type="button"
          @click="activeTab = 'comparison'"
          class="py-2 px-3.5 text-xs font-medium rounded-t-lg transition-colors flex items-center gap-2 border-b-2 whitespace-nowrap"
          :class="[
            activeTab === 'comparison'
              ? 'border-white text-white bg-zinc-900'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          ]"
        >
          <Gauge class="w-3.5 h-3.5" />
          <span>Center Comparison &amp; Fairness</span>
        </button>

        <button
          type="button"
          @click="activeTab = 'algorithm'"
          class="py-2 px-3.5 text-xs font-medium rounded-t-lg transition-colors flex items-center gap-2 border-b-2 whitespace-nowrap"
          :class="[
            activeTab === 'algorithm'
              ? 'border-white text-white bg-zinc-900'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          ]"
        >
          <HelpCircle class="w-3.5 h-3.5" />
          <span>How Centers &amp; Scores Work</span>
        </button>
      </div>

      <!-- Tab Content Area -->
      <div class="flex-1 overflow-y-auto p-5 space-y-6">
        <div v-if="isLoading" class="py-12 flex flex-col items-center justify-center gap-3 text-zinc-400 text-xs">
          <Loader2 class="w-5 h-5 text-zinc-300 animate-spin" />
          <span>Computing travel matrix across centers...</span>
        </div>

        <!-- TAB 1: Attendee Travel Matrix -->
        <div v-else-if="activeTab === 'matrix'" class="space-y-4">
          <div class="flex items-center justify-between">
            <p class="text-xs text-zinc-400">
              Individual travel distance and duration from each starting location to the computed centers.
            </p>
            <div class="text-xs text-zinc-400 font-mono tabular-nums">
              Attendees: {{ debugData?.startPoints.length ?? 0 }}
            </div>
          </div>

          <div v-if="!debugData || debugData.startPoints.length === 0" class="p-8 text-center text-zinc-500 text-xs">
            No starting locations entered yet. Add at least 2 locations to inspect the matrix.
          </div>

          <div v-else class="overflow-x-auto rounded-lg border border-white/[0.08] bg-zinc-900/40">
            <table class="w-full text-left text-xs border-collapse">
              <thead>
                <tr class="bg-zinc-900 text-zinc-400 border-b border-white/[0.08] text-[11px] uppercase tracking-wider font-medium">
                  <th class="py-3 px-4">Location &amp; Mode</th>
                  <th class="py-3 px-3 text-center text-sky-300 border-l border-white/[0.06]">
                    <div class="flex items-center justify-center gap-1.5">
                      <span class="w-2 h-2 rounded-full bg-sky-400"></span>
                      <span>Air</span>
                      <span v-if="activeMode === 'air'" class="text-[10px] text-white font-semibold">(Active)</span>
                    </div>
                  </th>
                  <th class="py-3 px-3 text-center text-emerald-300 border-l border-white/[0.06]">
                    <div class="flex items-center justify-center gap-1.5">
                      <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
                      <span>Route</span>
                      <span v-if="activeMode === 'road'" class="text-[10px] text-white font-semibold">(Active)</span>
                    </div>
                  </th>
                  <th class="py-3 px-3 text-center text-amber-300 border-l border-white/[0.06]">
                    <div class="flex items-center justify-center gap-1.5">
                      <span class="w-2 h-2 rounded-full bg-amber-400"></span>
                      <span>Travel Time</span>
                      <span v-if="activeMode === 'time'" class="text-[10px] text-white font-semibold">(Active)</span>
                    </div>
                  </th>
                  <th v-if="debugData.centers.manual" class="py-3 px-3 text-center text-violet-300 border-l border-white/[0.06]">
                    <div class="flex items-center justify-center gap-1.5">
                      <span class="w-2 h-2 rounded-sm rotate-45 bg-violet-400"></span>
                      <span>Custom</span>
                      <span v-if="activeMode === 'manual'" class="text-[10px] text-white font-semibold">(Active)</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-white/[0.06]">
                <tr
                  v-for="row in debugData.matrix"
                  :key="row.startPointId"
                  class="hover:bg-zinc-900/80 transition-colors"
                >
                  <td class="py-3 px-4 font-medium">
                    <div class="flex items-center gap-2">
                      <span
                        class="w-2.5 h-2.5 rounded-full shrink-0"
                        :style="{ backgroundColor: row.color }"
                      ></span>
                      <span class="truncate max-w-[160px] sm:max-w-[200px] text-zinc-200" :title="row.startPointName">
                        {{ row.startPointName }}
                      </span>
                      <span class="text-[10px] font-mono text-zinc-400 shrink-0">
                        · {{ TRAVEL_MODE_LABELS[debugData.startPoints.find((s) => s.id === row.startPointId)?.travelMode || 'drive'] }}
                      </span>
                    </div>
                  </td>

                  <td class="py-2.5 px-3 text-center border-l border-white/[0.06] font-mono tabular-nums text-[11px]">
                    <div v-if="row.airCenter" class="space-y-0.5">
                      <div class="text-sky-300 font-semibold flex items-center justify-center gap-1">
                        <Compass class="w-3 h-3 text-sky-400" />
                        <span>{{ formatDist(row.airCenter.airMeters) }}</span>
                      </div>
                      <div class="text-zinc-500 text-[10px] flex items-center justify-center gap-1.5">
                        <span>Road {{ formatDist(row.airCenter.roadMeters) }}</span>
                        <span>·</span>
                        <span>{{ formatDuration(row.airCenter.timeSeconds) }}</span>
                      </div>
                    </div>
                    <span v-else class="text-zinc-600">-</span>
                  </td>

                  <td class="py-2.5 px-3 text-center border-l border-white/[0.06] font-mono tabular-nums text-[11px]">
                    <div v-if="row.roadCenter" class="space-y-0.5">
                      <div class="text-emerald-300 font-semibold flex items-center justify-center gap-1">
                        <Car class="w-3 h-3 text-emerald-400" />
                        <span>{{ formatDist(row.roadCenter.roadMeters) }}</span>
                      </div>
                      <div class="text-zinc-500 text-[10px] flex items-center justify-center gap-1.5">
                        <span>Air {{ formatDist(row.roadCenter.airMeters) }}</span>
                        <span>·</span>
                        <span>{{ formatDuration(row.roadCenter.timeSeconds) }}</span>
                      </div>
                    </div>
                    <span v-else class="text-zinc-600">-</span>
                  </td>

                  <td class="py-2.5 px-3 text-center border-l border-white/[0.06] font-mono tabular-nums text-[11px]">
                    <div v-if="row.timeCenter" class="space-y-0.5">
                      <div class="text-amber-300 font-semibold flex items-center justify-center gap-1">
                        <Clock class="w-3 h-3 text-amber-400" />
                        <span>{{ formatDuration(row.timeCenter.timeSeconds) }}</span>
                      </div>
                      <div class="text-zinc-500 text-[10px] flex items-center justify-center gap-1.5">
                        <span>Road {{ formatDist(row.timeCenter.roadMeters) }}</span>
                        <span>·</span>
                        <span>Air {{ formatDist(row.timeCenter.airMeters) }}</span>
                      </div>
                    </div>
                    <span v-else class="text-zinc-600">-</span>
                  </td>

                  <td v-if="debugData.centers.manual" class="py-2.5 px-3 text-center border-l border-white/[0.06] font-mono tabular-nums text-[11px]">
                    <div v-if="row.manualCenter" class="space-y-0.5">
                      <div class="text-violet-300 font-semibold flex items-center justify-center gap-1">
                        <Target class="w-3 h-3 text-violet-400" />
                        <span>{{ formatDist(row.manualCenter.airMeters) }}</span>
                      </div>
                      <div class="text-zinc-500 text-[10px] flex items-center justify-center gap-1.5">
                        <span>Road {{ formatDist(row.manualCenter.roadMeters) }}</span>
                        <span>·</span>
                        <span>{{ formatDuration(row.manualCenter.timeSeconds) }}</span>
                      </div>
                    </div>
                    <span v-else class="text-zinc-600">-</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- TAB 2: Center Comparison & Fairness -->
        <div v-else-if="activeTab === 'comparison'" class="space-y-5">
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            <!-- Air Center Card -->
            <div
              v-if="debugData?.centers.air"
              class="p-4 rounded-lg border bg-zinc-900/60 flex flex-col justify-between space-y-4"
              :class="activeMode === 'air' ? 'border-sky-400/70' : 'border-white/[0.08]'"
            >
              <div>
                <div class="flex items-center justify-between mb-1.5">
                  <div class="flex items-center gap-2">
                    <span class="w-2.5 h-2.5 rounded-full bg-sky-400"></span>
                    <h3 class="text-sm font-semibold text-white">Air Distance</h3>
                  </div>
                  <span class="text-[11px] text-zinc-500 font-mono">Weiszfeld</span>
                </div>
                <p class="text-xs text-zinc-400">
                  Geometric median minimizing straight-line Haversine distance.
                </p>
                <div class="mt-3 p-2 rounded-md bg-zinc-950 border border-white/[0.06] text-[11px] font-mono tabular-nums text-zinc-400">
                  <div>{{ debugData.centers.air.center.lat.toFixed(5) }}, {{ debugData.centers.air.center.lon.toFixed(5) }}</div>
                </div>
              </div>

              <div class="space-y-1.5 text-xs border-t border-white/[0.06] pt-3 font-mono tabular-nums">
                <div class="flex justify-between">
                  <span class="text-zinc-400">Mean air trip</span>
                  <span class="text-sky-300 font-semibold">{{ formatDist(debugData.centers.air.stats.airDistance.mean) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-zinc-400">Mean road dist</span>
                  <span class="text-zinc-200">{{ formatDist(debugData.centers.air.stats.roadDistance.mean) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-zinc-400">Mean drive time</span>
                  <span class="text-zinc-200">{{ formatDuration(debugData.centers.air.stats.drivingTime.mean) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-zinc-400">Spread (σ)</span>
                  <span class="text-zinc-300">{{ formatDist(debugData.centers.air.stats.airDistance.stdDev) }}</span>
                </div>
              </div>
            </div>

            <!-- Road Center Card -->
            <div
              v-if="debugData?.centers.road"
              class="p-4 rounded-lg border bg-zinc-900/60 flex flex-col justify-between space-y-4"
              :class="activeMode === 'road' ? 'border-emerald-400/70' : 'border-white/[0.08]'"
            >
              <div>
                <div class="flex items-center justify-between mb-1.5">
                  <div class="flex items-center gap-2">
                    <span class="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
                    <h3 class="text-sm font-semibold text-white">Road Distance</h3>
                  </div>
                  <span class="text-[11px] text-zinc-500 font-mono">Shortest path</span>
                </div>
                <p class="text-xs text-zinc-400">
                  Minimizes actual physical road kilometers driven across the group.
                </p>
                <div class="mt-3 p-2 rounded-md bg-zinc-950 border border-white/[0.06] text-[11px] font-mono tabular-nums text-zinc-400">
                  <div>{{ debugData.centers.road.center.lat.toFixed(5) }}, {{ debugData.centers.road.center.lon.toFixed(5) }}</div>
                </div>
              </div>

              <div class="space-y-1.5 text-xs border-t border-white/[0.06] pt-3 font-mono tabular-nums">
                <div class="flex justify-between">
                  <span class="text-zinc-400">Mean road (μ)</span>
                  <span class="text-emerald-300 font-semibold">{{ formatDist(debugData.centers.road.stats.roadDistance.mean) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-zinc-400">Spread (σ)</span>
                  <span class="text-zinc-200">{{ formatDist(debugData.centers.road.stats.roadDistance.stdDev) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-zinc-400">Disparity (Δ)</span>
                  <span class="text-zinc-300">
                    {{ formatDist(debugData.centers.road.stats.roadDistance.max - debugData.centers.road.stats.roadDistance.min) }}
                  </span>
                </div>
                <div class="flex justify-between font-semibold pt-1 border-t border-white/[0.06]">
                  <span class="text-zinc-400">Fairness (μ+1.25σ)</span>
                  <span class="text-emerald-400">{{ (debugData.centers.road.stats.roadDistance.score / 1000).toFixed(1) }} km</span>
                </div>
              </div>
            </div>

            <!-- Driving Time Center Card -->
            <div
              v-if="debugData?.centers.time"
              class="p-4 rounded-lg border bg-zinc-900/60 flex flex-col justify-between space-y-4"
              :class="activeMode === 'time' ? 'border-amber-400/70' : 'border-white/[0.08]'"
            >
              <div>
                <div class="flex items-center justify-between mb-1.5">
                  <div class="flex items-center gap-2">
                    <span class="w-2.5 h-2.5 rounded-full bg-amber-400"></span>
                    <h3 class="text-sm font-semibold text-white">Drive Time</h3>
                  </div>
                  <span class="text-[11px] text-zinc-500 font-mono">Fastest arrival</span>
                </div>
                <p class="text-xs text-zinc-400">
                  Minimizes travel minutes, favoring high-speed arterial corridors.
                </p>
                <div class="mt-3 p-2 rounded-md bg-zinc-950 border border-white/[0.06] text-[11px] font-mono tabular-nums text-zinc-400">
                  <div>{{ debugData.centers.time.center.lat.toFixed(5) }}, {{ debugData.centers.time.center.lon.toFixed(5) }}</div>
                </div>
              </div>

              <div class="space-y-1.5 text-xs border-t border-white/[0.06] pt-3 font-mono tabular-nums">
                <div class="flex justify-between">
                  <span class="text-zinc-400">Mean time (μ)</span>
                  <span class="text-amber-300 font-semibold">{{ formatDuration(debugData.centers.time.stats.drivingTime.mean) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-zinc-400">Spread (σ)</span>
                  <span class="text-zinc-200">{{ formatDuration(debugData.centers.time.stats.drivingTime.stdDev) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-zinc-400">Disparity (Δ)</span>
                  <span class="text-zinc-300">
                    {{ formatDuration(debugData.centers.time.stats.drivingTime.max - debugData.centers.time.stats.drivingTime.min) }}
                  </span>
                </div>
                <div class="flex justify-between font-semibold pt-1 border-t border-white/[0.06]">
                  <span class="text-zinc-400">Fairness (μ+1.25σ)</span>
                  <span class="text-amber-400">{{ formatDuration(debugData.centers.time.stats.drivingTime.score) }}</span>
                </div>
              </div>
            </div>

            <!-- Manual Center Card -->
            <div
              v-if="debugData?.centers.manual"
              class="p-4 rounded-lg border bg-zinc-900/60 flex flex-col justify-between space-y-4"
              :class="activeMode === 'manual' ? 'border-violet-400/70' : 'border-white/[0.08]'"
            >
              <div>
                <div class="flex items-center justify-between mb-1.5">
                  <div class="flex items-center gap-2">
                    <span class="w-2.5 h-2.5 rounded-sm rotate-45 bg-violet-400"></span>
                    <h3 class="text-sm font-semibold text-white">Custom Center</h3>
                  </div>
                  <span class="text-[11px] text-zinc-500 font-mono">Pinned</span>
                </div>
                <p class="text-xs text-zinc-400">
                  User-selected center for targeted neighborhood or landmark searches.
                </p>
                <div class="mt-3 p-2 rounded-md bg-zinc-950 border border-white/[0.06] text-[11px] font-mono tabular-nums text-zinc-400">
                  <div>{{ debugData.centers.manual.center.lat.toFixed(5) }}, {{ debugData.centers.manual.center.lon.toFixed(5) }}</div>
                </div>
              </div>

              <div class="space-y-1.5 text-xs border-t border-white/[0.06] pt-3 font-mono tabular-nums">
                <div class="flex justify-between">
                  <span class="text-zinc-400">Mean road dist</span>
                  <span class="text-violet-300 font-semibold">{{ formatDist(debugData.centers.manual.stats.roadDistance.mean) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-zinc-400">Mean drive time</span>
                  <span class="text-zinc-200">{{ formatDuration(debugData.centers.manual.stats.drivingTime.mean) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-zinc-400">Spread (σ)</span>
                  <span class="text-zinc-300">{{ formatDist(debugData.centers.manual.stats.roadDistance.stdDev) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-zinc-400">Disparity (Δ)</span>
                  <span class="text-zinc-300">
                    {{ formatDist(debugData.centers.manual.stats.roadDistance.max - debugData.centers.manual.stats.roadDistance.min) }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- TAB 3: How Centers & Scores Work -->
        <div v-else-if="activeTab === 'algorithm'" class="space-y-4 text-xs text-zinc-300 leading-relaxed">
          <div class="p-4 rounded-lg border border-white/[0.08] bg-zinc-900/50 space-y-2.5">
            <h3 class="text-sm font-display font-semibold text-white flex items-center gap-2">
              <Car class="w-4 h-4 text-zinc-300" />
              <span>1. How each optimization center is computed</span>
            </h3>
            <ul class="list-disc list-inside space-y-1.5 pl-1 text-zinc-400">
              <li>
                <strong class="text-sky-300">Air Distance Center:</strong> Uses Weiszfeld's iterative algorithm to find the Fermat-Weber geometric median minimizing straight-line Haversine distance.
              </li>
              <li>
                <strong class="text-emerald-300">Route Distance &amp; Travel Time Centers:</strong> Evaluates up to 32 multi-geometry candidates using each location's chosen travel mode: OSRM driving matrices for cars, OSM Bike / Valhalla matrices for cyclists, and Transitous (MOTIS + GTFS + OSM walk) itineraries for public transit.
              </li>
              <li>
                <strong class="text-amber-300">Mixed-Mode Fairness:</strong> When attendees mix Drive, Bike, and Transit, every origin is routed in its own network graph so the Travel Time center naturally shifts toward transit hubs or bike corridors when needed.
              </li>
            </ul>
          </div>

          <div class="p-4 rounded-lg border border-white/[0.08] bg-zinc-900/50 space-y-3">
            <h3 class="text-sm font-display font-semibold text-white flex items-center gap-2">
              <TrendingDown class="w-4 h-4 text-zinc-300" />
              <span>2. Group fairness &amp; TriShield qualification</span>
            </h3>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div class="p-3 rounded-lg bg-zinc-950 border border-white/[0.07] space-y-1">
                <span class="font-semibold text-zinc-100">Fairness Objective</span>
                <p class="text-zinc-400">
                  Every candidate center and venue is penalized for unequal commutes using
                  <code class="text-emerald-400 font-mono">Score = Mean + 1.25 × StdDev</code>, ensuring no attendee gets stuck with an extreme outlier trip.
                </p>
              </div>
              <div class="p-3 rounded-lg bg-zinc-950 border border-white/[0.07] space-y-1">
                <span class="font-semibold text-zinc-100">TriShield &amp; Composite Score (0–100)</span>
                <p class="text-zinc-400">
                  A venue's TriShield facet lights up when it is within 25% of the best venue in that mode and passes the spread cap (<code class="text-amber-400 font-mono">StdDev ≤ 1.5 × Mean</code>). Results weight 60% active mode and 20% each other mode.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Bottom Footer -->
      <div class="px-5 py-3 border-t border-white/[0.08] bg-zinc-950 flex items-center justify-between text-xs text-zinc-400 shrink-0">
        <span v-if="debugData" class="font-mono tabular-nums">
          Updated {{ debugData.lastUpdated.toLocaleTimeString() }}
        </span>
        <span v-else>No metrics computed</span>

        <button
          type="button"
          @click="emit('close')"
          class="px-4 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-200 font-medium transition-colors"
        >
          Close
        </button>
      </div>
    </div>
  </div>
</template>

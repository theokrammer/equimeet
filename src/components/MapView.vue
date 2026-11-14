<script setup lang="ts">
import { ref, onMounted, watch, onUnmounted } from 'vue'
import L from 'leaflet'
import { StartPoint, CenterPoint, TargetPoint, OptimizationMode, MODE_COLORS, TRAVEL_MODE_LABELS } from '../types'
import { haversineDistance } from '../services/providers/osrm-routing'
import { MousePointerClick, Maximize2, LocateFixed } from 'lucide-vue-next'

const props = defineProps<{
  startPoints: StartPoint[]
  activeCenter: CenterPoint | null
  allCenters: {
    air: CenterPoint | null
    road: CenterPoint | null
    time: CenterPoint | null
    manual?: CenterPoint | null
  }
  visibleCenters: {
    air: boolean
    road: boolean
    time: boolean
    manual?: boolean
  }
  radiusKm: number
  activeMode: OptimizationMode
  targetPoints: TargetPoint[]
  selectedTargetId: string | null
  hoveredTargetId: string | null
  isSettingManualCenter?: boolean
  isAddingStartPoint?: boolean
}>()

const emit = defineEmits<{
  (e: 'add-start-point-at', coords: { lat: number; lon: number }): void
  (e: 'select-target', target: TargetPoint): void
  (e: 'deselect-target'): void
  (e: 'select-mode', mode: OptimizationMode): void
  (e: 'set-manual-center', coords: { lat: number; lon: number }): void
  (e: 'cancel-set-manual-center'): void
  (e: 'toggle-add-start-point'): void
}>()

const mapContainer = ref<HTMLDivElement | null>(null)
let map: L.Map | null = null
const startMarkersLayer = L.layerGroup()
const centersLayer = L.layerGroup()
const targetMarkersLayer = L.layerGroup()

const targetMarkersById = new Map<string, L.Marker>()
const centerMarkersByMode = new Map<OptimizationMode, L.Marker>()
let pendingOpenCenterPopup: OptimizationMode | null = null
let clickTimer: ReturnType<typeof setTimeout> | null = null
let isLocating = ref(false)

function escapeHtml(value: unknown): string {
  const str = String(value ?? '')
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeHref(url?: string): string | null {
  if (!url) return null
  const trimmed = url.trim()
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) return `https://${trimmed}`
  return null
}

function createTriShieldSvg(
  air: boolean,
  road: boolean,
  time: boolean,
  rank: number,
  isSelected: boolean,
  isHovered: boolean
): string {
  const inactiveFill = '#52525b'
  const inactiveStroke = '#71717a'

  const airFill = air ? '#0284c7' : inactiveFill
  const airStroke = air ? '#38bdf8' : inactiveStroke

  const roadFill = road ? '#059669' : inactiveFill
  const roadStroke = road ? '#34d399' : inactiveStroke

  const timeFill = time ? '#d97706' : inactiveFill
  const timeStroke = time ? '#fbbf24' : inactiveStroke

  const active = isSelected || isHovered
  const width = isSelected ? 46 : isHovered ? 40 : 34
  const height = isSelected ? 54 : isHovered ? 47 : 40
  const outerBorderColor = isSelected ? '#fafafa' : isHovered ? '#38bdf8' : '#e4e4e7'
  const outerBorderWidth = isSelected ? '5.5' : isHovered ? '4.8' : '4'
  const glow = isSelected
    ? 'filter: drop-shadow(0 0 14px rgba(255, 255, 255, 0.55)) drop-shadow(0 4px 8px rgba(0,0,0,0.65));'
    : isHovered
      ? 'filter: drop-shadow(0 0 10px rgba(56, 189, 248, 0.75)) drop-shadow(0 4px 6px rgba(0,0,0,0.55));'
      : 'filter: drop-shadow(0 3px 6px rgba(0,0,0,0.5));'

  return `
    <div style="position: relative; width: ${width}px; height: ${height}px; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: all 0.15s; ${glow}">
      <svg viewBox="0 0 100 105" style="width: 100%; height: 100%;">
        <polygon points="8,10 92,10 50,94" fill="#18181b" stroke="${outerBorderColor}" stroke-width="${outerBorderWidth}" stroke-linejoin="round" stroke-linecap="round"/>
        <polygon points="9,11 91,11 50,46" fill="${airFill}" stroke="${airStroke}" stroke-width="1.2" stroke-linejoin="round"/>
        <polygon points="9,11 50,46 50,92" fill="${roadFill}" stroke="${roadStroke}" stroke-width="1.2" stroke-linejoin="round"/>
        <polygon points="91,11 50,46 50,92" fill="${timeFill}" stroke="${timeStroke}" stroke-width="1.2" stroke-linejoin="round"/>
        <line x1="8" y1="10" x2="50" y2="46" stroke="${outerBorderColor}" stroke-width="${active ? '2.5' : '2'}" stroke-linecap="round"/>
        <line x1="92" y1="10" x2="50" y2="46" stroke="${outerBorderColor}" stroke-width="${active ? '2.5' : '2'}" stroke-linecap="round"/>
        <line x1="50" y1="46" x2="50" y2="94" stroke="${outerBorderColor}" stroke-width="${active ? '3' : '2.5'}" stroke-linecap="round"/>
        <polygon points="8,10 92,10 50,94" fill="none" stroke="${outerBorderColor}" stroke-width="${isSelected ? '4' : '3'}" stroke-linejoin="round"/>
        <circle cx="50" cy="46" r="3.5" fill="${outerBorderColor}" stroke="#09090b" stroke-width="1"/>
      </svg>
      <span style="position: absolute; top: -6px; right: -6px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9999px; background: ${isSelected ? '#fafafa' : '#09090b'}; color: ${isSelected ? '#09090b' : '#fafafa'}; border: 1.5px solid ${isSelected ? '#09090b' : '#d4d4d8'}; font-size: 10px; font-weight: 700; line-height: 14px; text-align: center; box-shadow: 0 2px 4px rgba(0,0,0,0.5);">
        ${rank}
      </span>
    </div>
  `
}

function getTargetIcon(target: TargetPoint, rank: number, isSelected: boolean, isHovered: boolean): L.DivIcon {
  const iconHtml = createTriShieldSvg(
    target.metrics.air.qualifies,
    target.metrics.road.qualifies,
    target.metrics.time.qualifies,
    rank,
    isSelected,
    isHovered
  )
  const size: [number, number] = isSelected ? [46, 54] : isHovered ? [40, 47] : [34, 40]
  const anchor: [number, number] = isSelected ? [23, 53] : isHovered ? [20, 46] : [17, 39]

  return L.divIcon({
    html: iconHtml,
    className: isSelected ? 'marker-highlight' : '',
    iconSize: size,
    iconAnchor: anchor,
    popupAnchor: [0, -anchor[1]],
  })
}

function buildTargetPopupHtml(target: TargetPoint, rank: number): string {
  const safeName = escapeHtml(target.name)
  const safeCategory = escapeHtml(target.category)
  const safeAddress = target.address ? escapeHtml(target.address) : ''
  const safeHours = target.openingHours?.raw ? escapeHtml(target.openingHours.raw) : ''
  const safePhone = target.phone ? escapeHtml(target.phone) : ''
  const safeWeb = safeHref(target.website)
  const osmUrl = `https://www.openstreetmap.org/?mlat=${target.lat}&mlon=${target.lon}#map=17/${target.lat}/${target.lon}`
  const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${target.lat},${target.lon}`

  return `
    <div style="font-family: inherit; min-width: 220px; max-width: 270px;">
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; font-size: 11px;">
        <span style="color: #a1a1aa; font-weight: 600;">#${rank} · ${safeCategory}</span>
        <span style="color: #e4e4e7; font-weight: 600; font-variant-numeric: tabular-nums;">Score ${target.compositeScore}</span>
      </div>
      <div style="font-weight: 600; font-size: 14px; color: #fafafa; margin-top: 2px;">${safeName}</div>
      ${safeAddress ? `<div style="font-size: 11px; color: #a1a1aa; margin-top: 2px;">${safeAddress}</div>` : ''}

      <div style="display: flex; gap: 10px; margin-top: 8px; font-size: 11px; font-weight: 500;">
        <span style="color: ${target.metrics.air.qualifies ? '#38bdf8' : '#52525b'};">● Air</span>
        <span style="color: ${target.metrics.road.qualifies ? '#34d399' : '#52525b'};">● Road</span>
        <span style="color: ${target.metrics.time.qualifies ? '#fbbf24' : '#52525b'};">● Time</span>
      </div>

      ${safeHours ? `<div style="font-size: 11px; color: #d4d4d8; margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08);">${safeHours}</div>` : ''}
      ${safePhone ? `<div style="font-size: 11px; color: #d4d4d8; margin-top: 4px;"><a href="tel:${safePhone}" style="color: #e4e4e7; text-decoration: none;">${safePhone}</a></div>` : ''}

      <div style="display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08); font-size: 11px;">
        ${safeWeb ? `<a href="${escapeHtml(safeWeb)}" target="_blank" rel="noopener noreferrer" style="color: #fafafa; text-decoration: none; font-weight: 600;">Website ↗</a>` : ''}
        <a href="${gmapsUrl}" target="_blank" rel="noopener noreferrer" style="color: #d4d4d8; text-decoration: none; font-weight: 500;">Directions ↗</a>
        <a href="${osmUrl}" target="_blank" rel="noopener noreferrer" style="color: #a1a1aa; text-decoration: none; font-weight: 500;">OSM ↗</a>
      </div>
    </div>
  `
}

onMounted(() => {
  if (!mapContainer.value) return

  map = L.map(mapContainer.value, {
    center: [52.5200, 13.4050],
    zoom: 12,
    zoomControl: false,
  })

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors',
  }).addTo(map)

  L.control.zoom({ position: 'topright' }).addTo(map)

  startMarkersLayer.addTo(map)
  centersLayer.addTo(map)
  targetMarkersLayer.addTo(map)

  // Cancel single-click action if user is double-clicking to zoom
  map.on('dblclick', () => {
    if (clickTimer) {
      clearTimeout(clickTimer)
      clickTimer = null
    }
  })

  map.on('click', (e: L.LeafletMouseEvent) => {
    if (clickTimer) clearTimeout(clickTimer)
    const latlng = e.latlng
    clickTimer = setTimeout(() => {
      clickTimer = null
      if (props.isSettingManualCenter) {
        emit('set-manual-center', { lat: latlng.lat, lon: latlng.lng })
      } else if (props.isAddingStartPoint) {
        emit('add-start-point-at', { lat: latlng.lat, lon: latlng.lng })
      } else {
        emit('deselect-target')
        map?.closePopup()
      }
    }, 210)
  })

  // Right-click anywhere on the map to add a Start-Point quickly
  map.on('contextmenu', (e: L.LeafletMouseEvent) => {
    emit('add-start-point-at', { lat: e.latlng.lat, lon: e.latlng.lng })
  })

  renderStartPoints()
  renderCenters()
  renderTargets()
  fitMapToBounds()
})

onUnmounted(() => {
  if (clickTimer) clearTimeout(clickTimer)
  targetMarkersById.clear()
  centerMarkersByMode.clear()
  if (map) {
    map.remove()
    map = null
  }
})

function renderStartPoints() {
  if (!map) return
  startMarkersLayer.clearLayers()

  props.startPoints.forEach((sp, idx) => {
    const iconHtml = `
      <div style="background-color: ${escapeHtml(sp.color)}; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 13px; border: 2.5px solid white; box-shadow: 0 4px 8px rgba(0,0,0,0.4);">
        ${idx + 1}
      </div>
    `
    const markerIcon = L.divIcon({
      html: iconHtml,
      className: 'start-point-pin',
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    })

    const modeLabel = TRAVEL_MODE_LABELS[sp.travelMode || 'drive']
    const marker = L.marker([sp.lat, sp.lon], { icon: markerIcon }).bindPopup(`
      <div style="font-family: inherit;">
        <div style="font-size: 11px; text-transform: uppercase; color: #a1a1aa; font-weight: 600;">Location ${idx + 1} · ${escapeHtml(modeLabel)}</div>
        <div style="font-weight: 600; font-size: 13px; color: #fafafa; margin-top: 2px;">${escapeHtml(sp.name)}</div>
        <div style="font-size: 10px; color: #71717a; margin-top: 2px; font-variant-numeric: tabular-nums;">${sp.lat.toFixed(4)}, ${sp.lon.toFixed(4)}</div>
      </div>
    `)
    startMarkersLayer.addLayer(marker)
  })
}

function renderCenters() {
  if (!map) return
  centersLayer.clearLayers()
  centerMarkersByMode.clear()

  const modes: OptimizationMode[] = ['air', 'road', 'time', 'manual']
  const visibleEntries = modes
    .map((m) => ({ mode: m, center: props.allCenters[m] }))
    .filter((entry): entry is { mode: OptimizationMode; center: CenterPoint } =>
      Boolean(props.visibleCenters[entry.mode] && entry.center)
    )

  const radiusMeters = props.radiusKm * 1000
  const overlapThreshold = Math.max(150, radiusMeters * 0.03)

  // Group overlapping centers so we can stagger dash offsets when rings overlap
  const overlapClusters = new Map<OptimizationMode, { idx: number; size: number; hasPrimary: boolean }>()
  visibleEntries.forEach((entry) => {
    const overlapping = visibleEntries.filter(
      (other) =>
        haversineDistance(entry.center.lat, entry.center.lon, other.center.lat, other.center.lon) <=
        overlapThreshold
    )
    const clusterIdx = overlapping.findIndex((o) => o.mode === entry.mode)
    const hasPrimary = overlapping.some((o) => o.mode === props.activeMode)
    overlapClusters.set(entry.mode, {
      idx: clusterIdx,
      size: overlapping.length,
      hasPrimary,
    })
  })

  visibleEntries.forEach(({ mode: m, center }) => {
    const centerLatLng = [center.lat, center.lon] as [number, number]
    const modeColor = MODE_COLORS[m]
    const isPrimaryActive = m === props.activeMode
    const cluster = overlapClusters.get(m) || { idx: 0, size: 1, hasPrimary: isPrimaryActive }
    const isOverlapping = cluster.size > 1

    let centerIcon: L.DivIcon
    let centerMarker: L.Marker

    if (m === 'manual') {
      const size = isPrimaryActive ? 36 : 30
      const centerIconHtml = `
        <div style="width: ${size}px; height: ${size}px; display: flex; align-items: center; justify-content: center; cursor: grab; filter: drop-shadow(0 0 ${isPrimaryActive ? 14 : 7}px rgba(139, 92, 246, 0.95)) drop-shadow(0 4px 6px rgba(0,0,0,0.5)); transition: transform 0.2s;">
          <svg viewBox="0 0 36 36" width="${size}" height="${size}">
            <polygon points="18,3 33,18 18,33 3,18" fill="#8b5cf6" stroke="#ffffff" stroke-width="${isPrimaryActive ? 3 : 2}" stroke-linejoin="round"/>
            <circle cx="18" cy="18" r="7.5" fill="none" stroke="#ffffff" stroke-width="1.8"/>
            <circle cx="18" cy="18" r="2.8" fill="#ffffff"/>
            <line x1="18" y1="4" x2="18" y2="9" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
            <line x1="18" y1="27" x2="18" y2="32" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
            <line x1="4" y1="18" x2="9" y2="18" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
            <line x1="27" y1="18" x2="32" y2="18" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </div>
      `
      centerIcon = L.divIcon({
        html: centerIconHtml,
        className: 'manual-center-pin',
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      })

      centerMarker = L.marker(centerLatLng, {
        icon: centerIcon,
        draggable: true,
        zIndexOffset: isPrimaryActive ? 700 : 450,
      }).bindPopup(`
        <div style="font-family: inherit;">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="width: 8px; height: 8px; transform: rotate(45deg); background: #8b5cf6; display: inline-block;"></span>
            <span style="font-size: 11px; text-transform: uppercase; color: #c4b5fd; font-weight: 600;">${escapeHtml(center.label || 'Custom Center')}</span>
          </div>
          <div style="font-size: 12px; color: #d4d4d8; margin-top: 4px;">Search radius: <strong>${props.radiusKm} km</strong></div>
          <div style="font-size: 10px; color: #a1a1aa; margin-top: 2px; font-variant-numeric: tabular-nums;">${center.lat.toFixed(5)}, ${center.lon.toFixed(5)}</div>
          <div style="font-size: 10px; color: #c4b5fd; font-weight: 500; margin-top: 4px;">Drag pin to relocate</div>
          ${isPrimaryActive ? '<div style="font-size: 10px; color: #fafafa; font-weight: 600; margin-top: 3px;">Active search center</div>' : ''}
        </div>
      `)

      centerMarker.on('dragend', (e: L.DragEndEvent) => {
        const latLng = (e.target as L.Marker).getLatLng()
        emit('set-manual-center', { lat: latLng.lat, lon: latLng.lng })
      })
    } else {
      const modeLetter = m === 'air' ? 'A' : m === 'road' ? 'R' : 'T'
      const markerSize = isPrimaryActive ? 28 : 24
      const centerIconHtml = `
        <div style="width: ${markerSize}px; height: ${markerSize}px; border-radius: 50%; background: ${modeColor}; border: ${isPrimaryActive ? 3.5 : 2.5}px solid white; box-shadow: 0 0 ${isPrimaryActive ? 14 : 8}px ${modeColor}; display: flex; align-items: center; justify-content: center; font-size: ${isPrimaryActive ? 12 : 10}px; font-weight: bold; color: white;">
          ${modeLetter}
        </div>
      `
      centerIcon = L.divIcon({
        html: centerIconHtml,
        className: 'center-point-pin',
        iconSize: [markerSize, markerSize],
        iconAnchor: [markerSize / 2, markerSize / 2],
      })

      centerMarker = L.marker(centerLatLng, {
        icon: centerIcon,
        zIndexOffset: isPrimaryActive ? 600 : 400,
      }).bindPopup(`
        <div style="font-family: inherit;">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="width: 8px; height: 8px; border-radius: 50%; background: ${modeColor};"></span>
            <span style="font-size: 11px; text-transform: uppercase; color: ${modeColor}; font-weight: 600;">${escapeHtml(center.label)}</span>
          </div>
          <div style="font-size: 12px; color: #d4d4d8; margin-top: 4px;">Search radius: <strong>${props.radiusKm} km</strong></div>
          ${isPrimaryActive ? '<div style="font-size: 10px; color: #fafafa; font-weight: 600; margin-top: 3px;">Active search center</div>' : ''}
        </div>
      `)
    }

    centerMarker.on('click', (ev) => {
      L.DomEvent.stopPropagation(ev)
      pendingOpenCenterPopup = m
      if (m !== props.activeMode) {
        emit('select-mode', m)
      } else {
        centerMarker.openPopup()
      }
    })
    centersLayer.addLayer(centerMarker)
    centerMarkersByMode.set(m, centerMarker)

    // Keep all 4 rings distinct; stagger dashes & avoid stacked fills only when rings overlap
    const dashLen = 10
    const gapLen = Math.max(8, (cluster.size - 1) * 10)
    const dashArray = isOverlapping
      ? `${dashLen}, ${gapLen}`
      : m === 'manual'
        ? isPrimaryActive ? '8, 6' : '4, 6'
        : isPrimaryActive ? '6, 6' : '3, 6'
    const dashOffset = isOverlapping ? String(cluster.idx * (dashLen + 2)) : '0'
    const shouldFill = isOverlapping
      ? (cluster.hasPrimary ? isPrimaryActive : cluster.idx === 0)
      : true

    const circle = L.circle(centerLatLng, {
      radius: radiusMeters,
      color: modeColor,
      weight: isPrimaryActive ? 2.5 : isOverlapping ? 2.0 : 1.5,
      opacity: isPrimaryActive ? 0.95 : isOverlapping ? 0.85 : 0.6,
      dashArray,
      dashOffset,
      fillColor: modeColor,
      fillOpacity: shouldFill ? (isPrimaryActive ? 0.09 : 0.03) : 0,
      interactive: false,
    })
    centersLayer.addLayer(circle)
  })

  if (pendingOpenCenterPopup) {
    const markerToOpen = centerMarkersByMode.get(pendingOpenCenterPopup)
    pendingOpenCenterPopup = null
    if (markerToOpen) markerToOpen.openPopup()
  }
}

function renderTargets() {
  if (!map) return
  targetMarkersLayer.clearLayers()
  targetMarkersById.clear()

  props.targetPoints.forEach((target, idx) => {
    const rank = idx + 1
    const isSelected = target.id === props.selectedTargetId
    const isHovered = target.id === props.hoveredTargetId

    const marker = L.marker([target.lat, target.lon], {
      icon: getTargetIcon(target, rank, isSelected, isHovered),
      zIndexOffset: isSelected ? 1000 : isHovered ? 850 : 100,
    })

    marker.bindPopup(buildTargetPopupHtml(target, rank))
    marker.on('click', (ev) => {
      L.DomEvent.stopPropagation(ev)
      emit('select-target', target)
    })

    targetMarkersLayer.addLayer(marker)
    targetMarkersById.set(target.id, marker)
    if (isSelected) {
      marker.openPopup()
    }
  })
}

function updateTargetMarkerStyles(idsToUpdate: (string | null)[]) {
  const uniqueIds = new Set(idsToUpdate.filter((id): id is string => Boolean(id)))
  uniqueIds.forEach((id) => {
    const idx = props.targetPoints.findIndex((t) => t.id === id)
    if (idx === -1) return
    const target = props.targetPoints[idx]
    const marker = targetMarkersById.get(id)
    if (!marker) return

    const isSelected = id === props.selectedTargetId
    const isHovered = id === props.hoveredTargetId
    marker.setIcon(getTargetIcon(target, idx + 1, isSelected, isHovered))
    marker.setZIndexOffset(isSelected ? 1000 : isHovered ? 850 : 100)
    if (isSelected) {
      marker.openPopup()
    }
  })
}

function fitMapToBounds() {
  if (!map) return
  const bounds = L.latLngBounds([])

  props.startPoints.forEach((sp) => bounds.extend([sp.lat, sp.lon]))

  const modes: OptimizationMode[] = ['air', 'road', 'time', 'manual']
  modes.forEach((m) => {
    if (!props.visibleCenters[m]) return
    const c = props.allCenters[m]
    if (!c) return
    bounds.extend([c.lat, c.lon])
    const latDelta = (props.radiusKm * 1000) / 111320
    const lonDelta =
      (props.radiusKm * 1000) / (111320 * Math.max(Math.cos((c.lat * Math.PI) / 180), 0.1))
    bounds.extend([c.lat + latDelta, c.lon + lonDelta])
    bounds.extend([c.lat - latDelta, c.lon - lonDelta])
  })

  props.targetPoints.forEach((t) => bounds.extend([t.lat, t.lon]))

  if (bounds.isValid() && (props.startPoints.length > 0 || props.targetPoints.length > 0 || props.activeCenter)) {
    map.fitBounds(bounds, { padding: [50, 50], maxZoom: 14 })
  }
}

const locateMe = () => {
  if (!navigator.geolocation || !map) return
  isLocating.value = true
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      isLocating.value = false
      map?.setView([pos.coords.latitude, pos.coords.longitude], 13, { animate: true })
    },
    () => {
      isLocating.value = false
    },
    { timeout: 5000 }
  )
}

// Separate granular watchers so selection/hover never rebuilds layers or resets viewport
watch(
  () => props.startPoints,
  () => {
    renderStartPoints()
    fitMapToBounds()
  },
  { deep: true }
)

watch(
  () => [props.allCenters, props.visibleCenters, props.radiusKm, props.activeMode],
  () => {
    renderCenters()
  },
  { deep: true }
)

watch(
  () => props.targetPoints,
  () => {
    renderTargets()
    if (props.targetPoints.length > 0) {
      fitMapToBounds()
    }
  }
)

watch(
  () => props.selectedTargetId,
  (newId, oldId) => {
    updateTargetMarkerStyles([oldId, newId])
    if (!newId && map) {
      map.closePopup()
    }
  }
)

watch(
  () => props.hoveredTargetId,
  (newId, oldId) => {
    updateTargetMarkerStyles([oldId, newId])
  }
)

defineExpose({
  panTo(lat: number, lon: number, zoom = 15) {
    if (map) {
      map.setView([lat, lon], zoom, { animate: true })
    }
  },
  fitView() {
    fitMapToBounds()
  },
  invalidateSize() {
    if (map) {
      map.invalidateSize()
    }
  },
})
</script>

<template>
  <div class="relative w-full h-full">
    <!-- Leaflet Map Canvas -->
    <div
      ref="mapContainer"
      class="w-full h-full z-0"
      :class="{ 'cursor-crosshair': isSettingManualCenter || isAddingStartPoint }"
    ></div>

    <!-- Active Placement Banners -->
    <div v-if="isSettingManualCenter" class="absolute top-4 left-1/2 -translate-x-1/2 z-20 max-w-[92%]">
      <div class="bg-zinc-950/95 border border-violet-400/50 px-4 py-2 rounded-lg shadow-2xl flex items-center gap-3 text-zinc-100 text-xs font-medium backdrop-blur-md">
        <span class="w-2 h-2 rounded-full bg-violet-400 shrink-0"></span>
        <span>Click anywhere on the map to set the <strong class="text-white">Custom Center</strong></span>
        <button
          type="button"
          @click="emit('cancel-set-manual-center')"
          class="ml-1 px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium border border-white/10 transition-colors shrink-0"
        >
          Cancel
        </button>
      </div>
    </div>

    <div v-else-if="isAddingStartPoint" class="absolute top-4 left-1/2 -translate-x-1/2 z-20 max-w-[92%]">
      <div class="bg-zinc-950/95 border border-emerald-400/50 px-4 py-2 rounded-lg shadow-2xl flex items-center gap-3 text-zinc-100 text-xs font-medium backdrop-blur-md">
        <span class="w-2 h-2 rounded-full bg-emerald-400 shrink-0"></span>
        <span>Click on the map to place a <strong class="text-white">starting location</strong></span>
        <button
          type="button"
          @click="emit('toggle-add-start-point')"
          class="ml-1 px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium border border-white/10 transition-colors shrink-0"
        >
          Done
        </button>
      </div>
    </div>

    <!-- Bottom-Right Quick Map Controls (Fit View & Locate Me) -->
    <div class="absolute bottom-8 right-3 z-10 flex flex-col gap-1.5">
      <button
        type="button"
        @click="fitMapToBounds"
        class="p-2 rounded-lg bg-zinc-950/90 hover:bg-zinc-900 border border-white/10 text-zinc-200 shadow-lg backdrop-blur-md transition-colors"
        title="Fit map to all locations and search area"
      >
        <Maximize2 class="w-4 h-4" />
      </button>
      <button
        type="button"
        @click="locateMe"
        :disabled="isLocating"
        class="p-2 rounded-lg bg-zinc-950/90 hover:bg-zinc-900 border border-white/10 text-zinc-200 shadow-lg backdrop-blur-md transition-colors disabled:opacity-50"
        title="Center map on my current location"
      >
        <LocateFixed class="w-4 h-4" :class="{ 'text-sky-400': isLocating }" />
      </button>
    </div>

    <!-- Bottom-Left Interactive Map Mode Control -->
    <div class="absolute bottom-4 left-4 z-10 flex items-center gap-2">
      <button
        type="button"
        @click="emit('toggle-add-start-point')"
        class="px-3 py-1.5 rounded-lg border shadow-lg text-xs font-medium backdrop-blur-md flex items-center gap-2 transition-colors"
        :class="
          isAddingStartPoint
            ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-100'
            : 'bg-zinc-950/90 hover:bg-zinc-900 border-white/10 text-zinc-200'
        "
        title="Toggle click-to-add mode (or right-click anywhere on map)"
      >
        <MousePointerClick class="w-3.5 h-3.5" :class="isAddingStartPoint ? 'text-emerald-300' : 'text-zinc-400'" />
        <span>{{ isAddingStartPoint ? 'Click map to place' : 'Add location on map' }}</span>
      </button>
      <span class="hidden md:inline-block bg-zinc-950/85 border border-white/[0.08] px-2.5 py-1.5 rounded-lg text-[11px] text-zinc-400 backdrop-blur-md pointer-events-none">
        Right-click map to add
      </span>
    </div>
  </div>
</template>

<style scoped>
.cursor-crosshair :deep(.leaflet-container) {
  cursor: crosshair !important;
}
</style>

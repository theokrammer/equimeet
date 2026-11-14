import { TravelMode } from '../../types'
import { RoutingMatrixOptions, RoutingOrigin, RoutingProvider } from '../interfaces'

// Haversine formula for air distance in meters
export function haversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000 // Earth radius in meters
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

interface CachedMatrixResult {
  roadDistances: number[][]
  drivingTimes: number[][]
  source: 'osrm' | 'fallback'
}

interface TransitTripResult {
  distanceMeters: number
  durationSeconds: number
}

const MAX_LIVE_TRANSIT_DESTS = 12
const TRANSIT_CONCURRENCY = 4

export class OsrmRoutingProvider implements RoutingProvider {
  private driveUrls = [
    'https://router.project-osrm.org/table/v1/driving',
    'https://routing.openstreetmap.de/routed-car/table/v1/driving',
  ]
  private bikeOsrmUrl = 'https://routing.openstreetmap.de/routed-bike/table/v1/driving'
  private valhallaUrl = 'https://valhalla1.openstreetmap.de/sources_to_targets'
  private transitousPlanUrl = 'https://api.transitous.org/api/v1/plan'

  private matrixCache = new Map<string, CachedMatrixResult>()
  private transitPairCache = new Map<string, TransitTripResult>()
  public lastSource: 'osrm' | 'fallback' = 'osrm'

  private buildCacheKey(
    origins: RoutingOrigin[],
    destinations: { lat: number; lon: number }[],
    fastCenterSweep?: boolean
  ): string {
    const oKey = origins
      .map((p) => `${p.travelMode || 'drive'}:${p.lat.toFixed(5)},${p.lon.toFixed(5)}`)
      .join('|')
    const dKey = destinations.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join('|')
    return `${fastCenterSweep ? 'sweep' : 'full'}::${oKey}=>${dKey}`
  }

  private setCache(key: string, value: CachedMatrixResult) {
    if (this.matrixCache.size >= 40) {
      const oldest = this.matrixCache.keys().next().value
      if (oldest !== undefined) this.matrixCache.delete(oldest)
    }
    this.matrixCache.set(key, value)
  }

  private setTransitCache(key: string, value: TransitTripResult) {
    if (this.transitPairCache.size >= 400) {
      const oldest = this.transitPairCache.keys().next().value
      if (oldest !== undefined) this.transitPairCache.delete(oldest)
    }
    this.transitPairCache.set(key, value)
  }

  /**
   * Calculates route distance matrix (meters) and travel duration matrix (seconds)
   * between heterogeneous-mode origins (drive, bike, transit) and destinations.
   */
  async getDistanceMatrix(
    origins: RoutingOrigin[],
    destinations: { lat: number; lon: number }[],
    options?: RoutingMatrixOptions
  ): Promise<{
    roadDistances: number[][]
    drivingTimes: number[][]
    source?: 'osrm' | 'fallback'
  }> {
    if (origins.length === 0 || destinations.length === 0) {
      return { roadDistances: [], drivingTimes: [], source: 'osrm' }
    }

    const fastSweep = Boolean(options?.fastCenterSweep)
    const cacheKey = this.buildCacheKey(origins, destinations, fastSweep)
    const cached = this.matrixCache.get(cacheKey)
    if (cached) {
      this.lastSource = cached.source
      return {
        roadDistances: cached.roadDistances.map((r) => [...r]),
        drivingTimes: cached.drivingTimes.map((r) => [...r]),
        source: cached.source,
      }
    }

    const roadDistances: number[][] = origins.map(() => new Array(destinations.length).fill(0))
    const drivingTimes: number[][] = origins.map(() => new Array(destinations.length).fill(0))

    // Group origin indices by travel mode
    const groups: Record<TravelMode, number[]> = {
      drive: [],
      bike: [],
      transit: [],
    }
    origins.forEach((o, idx) => {
      const mode: TravelMode = o.travelMode || 'drive'
      groups[mode].push(idx)
    })

    let usedFallback = false

    const tasks: Promise<void>[] = []

    if (groups.drive.length > 0) {
      tasks.push(
        this.computeDriveRows(
          groups.drive.map((idx) => origins[idx]),
          destinations
        ).then((res) => {
          if (res.source === 'fallback') usedFallback = true
          groups.drive.forEach((origIdx, rowIdx) => {
            roadDistances[origIdx] = res.distances[rowIdx]
            drivingTimes[origIdx] = res.times[rowIdx]
          })
        })
      )
    }

    if (groups.bike.length > 0) {
      tasks.push(
        this.computeBikeRows(
          groups.bike.map((idx) => origins[idx]),
          destinations
        ).then((res) => {
          if (res.source === 'fallback') usedFallback = true
          groups.bike.forEach((origIdx, rowIdx) => {
            roadDistances[origIdx] = res.distances[rowIdx]
            drivingTimes[origIdx] = res.times[rowIdx]
          })
        })
      )
    }

    if (groups.transit.length > 0) {
      tasks.push(
        this.computeTransitRows(
          groups.transit.map((idx) => origins[idx]),
          destinations,
          fastSweep
        ).then((res) => {
          if (res.source === 'fallback') usedFallback = true
          groups.transit.forEach((origIdx, rowIdx) => {
            roadDistances[origIdx] = res.distances[rowIdx]
            drivingTimes[origIdx] = res.times[rowIdx]
          })
        })
      )
    }

    await Promise.all(tasks)

    const source: 'osrm' | 'fallback' = usedFallback ? 'fallback' : 'osrm'
    this.lastSource = source

    const result: CachedMatrixResult = {
      roadDistances,
      drivingTimes,
      source,
    }

    // Only cache live-engine full results (avoid locking transient fallback or sweep estimates)
    if (!usedFallback && !fastSweep) {
      this.setCache(cacheKey, result)
    }

    return result
  }

  private async fetchOsrmMatrix(
    baseUrl: string,
    origins: { lat: number; lon: number }[],
    destinations: { lat: number; lon: number }[],
    fallbackDistFn: (o: { lat: number; lon: number }, d: { lat: number; lon: number }) => number,
    fallbackTimeFn: (distMeters: number) => number
  ): Promise<{ distances: number[][]; times: number[][] }> {
    const CHUNK_SIZE = 25
    const allDistances: number[][] = origins.map(() => [])
    const allTimes: number[][] = origins.map(() => [])

    for (let i = 0; i < destinations.length; i += CHUNK_SIZE) {
      const destChunk = destinations.slice(i, i + CHUNK_SIZE)
      const coords = [...origins, ...destChunk]
        .map((pt) => `${pt.lon.toFixed(6)},${pt.lat.toFixed(6)}`)
        .join(';')

      const sources = origins.map((_, idx) => idx).join(';')
      const destIndices = destChunk.map((_, idx) => origins.length + idx).join(';')
      const url = `${baseUrl}/${coords}?sources=${sources}&destinations=${destIndices}&annotations=duration,distance`

      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 8000)
      let res: Response
      try {
        res = await fetch(url, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        })
      } finally {
        clearTimeout(timeoutId)
      }

      if (!res.ok) {
        throw new Error(`OSRM HTTP status ${res.status}`)
      }

      const data = await res.json()
      if (data.code !== 'Ok' || !data.distances || !data.durations) {
        throw new Error(`OSRM error code: ${data.code}`)
      }

      for (let originIdx = 0; originIdx < origins.length; originIdx++) {
        const distRow = data.distances[originIdx] || []
        const timeRow = data.durations[originIdx] || []

        for (let cIdx = 0; cIdx < destChunk.length; cIdx++) {
          const d =
            distRow[cIdx] != null
              ? distRow[cIdx]
              : fallbackDistFn(origins[originIdx], destChunk[cIdx])
          const t =
            timeRow[cIdx] != null
              ? timeRow[cIdx]
              : fallbackTimeFn(d)
          allDistances[originIdx].push(d)
          allTimes[originIdx].push(t)
        }
      }
    }

    return { distances: allDistances, times: allTimes }
  }

  private async computeDriveRows(
    origins: { lat: number; lon: number }[],
    destinations: { lat: number; lon: number }[]
  ): Promise<{ distances: number[][]; times: number[][]; source: 'osrm' | 'fallback' }> {
    for (const url of this.driveUrls) {
      try {
        const res = await this.fetchOsrmMatrix(
          url,
          origins,
          destinations,
          (o, d) => this.estimateRoadDist(o, d),
          (m) => this.estimateDrivingTime(m)
        )
        return { ...res, source: 'osrm' }
      } catch (err) {
        console.warn(`Drive routing failed on ${url}:`, err)
      }
    }

    return this.buildFallbackRows(
      origins,
      destinations,
      (o, d) => this.estimateRoadDist(o, d),
      (m) => this.estimateDrivingTime(m)
    )
  }

  private async computeBikeRows(
    origins: { lat: number; lon: number }[],
    destinations: { lat: number; lon: number }[]
  ): Promise<{ distances: number[][]; times: number[][]; source: 'osrm' | 'fallback' }> {
    // 1. Try FOSSGIS OSM Bike OSRM matrix
    try {
      const res = await this.fetchOsrmMatrix(
        this.bikeOsrmUrl,
        origins,
        destinations,
        (o, d) => this.estimateBikeDist(o, d),
        (m) => this.estimateBikeTime(m)
      )
      return { ...res, source: 'osrm' }
    } catch (err) {
      console.warn('FOSSGIS routed-bike matrix failed, trying Valhalla bicycle fallback:', err)
    }

    // 2. Try Valhalla OSM Bicycle matrix
    try {
      const res = await this.fetchValhallaBikeMatrix(origins, destinations)
      return { ...res, source: 'osrm' }
    } catch (err) {
      console.warn('Valhalla bicycle matrix failed, using geometric bike fallback:', err)
    }

    // 3. Geometric bike estimate
    return this.buildFallbackRows(
      origins,
      destinations,
      (o, d) => this.estimateBikeDist(o, d),
      (m) => this.estimateBikeTime(m)
    )
  }

  private async fetchValhallaBikeMatrix(
    origins: { lat: number; lon: number }[],
    destinations: { lat: number; lon: number }[]
  ): Promise<{ distances: number[][]; times: number[][] }> {
    const CHUNK_SIZE = 25
    const allDistances: number[][] = origins.map(() => [])
    const allTimes: number[][] = origins.map(() => [])

    for (let i = 0; i < destinations.length; i += CHUNK_SIZE) {
      const destChunk = destinations.slice(i, i + CHUNK_SIZE)
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 8000)

      let res: Response
      try {
        res = await fetch(this.valhallaUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            sources: origins.map((o) => ({ lat: o.lat, lon: o.lon })),
            targets: destChunk.map((d) => ({ lat: d.lat, lon: d.lon })),
            costing: 'bicycle',
            units: 'kilometers',
          }),
          signal: controller.signal,
        })
      } finally {
        clearTimeout(timeoutId)
      }

      if (!res.ok) throw new Error(`Valhalla HTTP status ${res.status}`)
      const data = await res.json()
      const grid = data?.sources_to_targets
      if (!Array.isArray(grid)) throw new Error('Invalid Valhalla response')

      for (let oIdx = 0; oIdx < origins.length; oIdx++) {
        const row = grid[oIdx] || []
        for (let cIdx = 0; cIdx < destChunk.length; cIdx++) {
          const cell = row[cIdx]
          const d =
            cell && typeof cell.distance === 'number'
              ? Math.round(cell.distance * 1000)
              : this.estimateBikeDist(origins[oIdx], destChunk[cIdx])
          const t =
            cell && typeof cell.time === 'number'
              ? Math.round(cell.time)
              : this.estimateBikeTime(d)
          allDistances[oIdx].push(d)
          allTimes[oIdx].push(t)
        }
      }
    }

    return { distances: allDistances, times: allTimes }
  }

  private async computeTransitRows(
    origins: { lat: number; lon: number }[],
    destinations: { lat: number; lon: number }[],
    fastSweep: boolean
  ): Promise<{ distances: number[][]; times: number[][]; source: 'osrm' | 'fallback' }> {
    if (fastSweep) {
      return this.buildFallbackRows(
        origins,
        destinations,
        (o, d) => this.estimateTransitDist(o, d),
        (m) => this.estimateTransitTime(m)
      )
    }

    const distances: number[][] = origins.map(() => new Array(destinations.length).fill(0))
    const times: number[][] = origins.map(() => new Array(destinations.length).fill(0))

    // Prioritize closest destinations to the transit origins for live OSM + GTFS /plan evaluation
    const destOrder = destinations
      .map((d, idx) => {
        const avgAir =
          origins.reduce((sum, o) => sum + haversineDistance(o.lat, o.lon, d.lat, d.lon), 0) /
          Math.max(origins.length, 1)
        return { idx, avgAir }
      })
      .sort((a, b) => a.avgAir - b.avgAir)

    const liveDestSet = new Set(destOrder.slice(0, MAX_LIVE_TRANSIT_DESTS).map((d) => d.idx))

    // Build pair tasks for live GTFS queries
    const livePairs: { oIdx: number; dIdx: number }[] = []
    for (let oIdx = 0; oIdx < origins.length; oIdx++) {
      for (let dIdx = 0; dIdx < destinations.length; dIdx++) {
        if (liveDestSet.has(dIdx)) {
          livePairs.push({ oIdx, dIdx })
        } else {
          const estDist = this.estimateTransitDist(origins[oIdx], destinations[dIdx])
          distances[oIdx][dIdx] = estDist
          times[oIdx][dIdx] = this.estimateTransitTime(estDist)
        }
      }
    }

    let liveSuccesses = 0
    let liveFailures = 0
    let cursor = 0

    const worker = async () => {
      while (cursor < livePairs.length) {
        const current = livePairs[cursor++]
        const origin = origins[current.oIdx]
        const dest = destinations[current.dIdx]
        try {
          const trip = await this.fetchTransitousTrip(origin, dest)
          distances[current.oIdx][current.dIdx] = trip.distanceMeters
          times[current.oIdx][current.dIdx] = trip.durationSeconds
          liveSuccesses++
        } catch {
          const estDist = this.estimateTransitDist(origin, dest)
          distances[current.oIdx][current.dIdx] = estDist
          times[current.oIdx][current.dIdx] = this.estimateTransitTime(estDist)
          liveFailures++
        }
      }
    }

    const workerCount = Math.min(TRANSIT_CONCURRENCY, livePairs.length)
    await Promise.all(Array.from({ length: workerCount }, () => worker()))

    const source: 'osrm' | 'fallback' = liveSuccesses > 0 || liveFailures === 0 ? 'osrm' : 'fallback'
    return { distances, times, source }
  }

  private async fetchTransitousTrip(
    origin: { lat: number; lon: number },
    dest: { lat: number; lon: number }
  ): Promise<TransitTripResult> {
    const air = haversineDistance(origin.lat, origin.lon, dest.lat, dest.lon)
    if (air < 80) {
      return {
        distanceMeters: Math.round(air * 1.2),
        durationSeconds: Math.max(60, Math.round(air / 1.3)),
      }
    }

    // Bucket by 15-minute window so same-session searches reuse live GTFS schedules
    const timeBucket = Math.floor(Date.now() / (15 * 60 * 1000))
    const cacheKey = `${timeBucket}:${origin.lat.toFixed(4)},${origin.lon.toFixed(4)}=>${dest.lat.toFixed(4)},${dest.lon.toFixed(4)}`
    const cached = this.transitPairCache.get(cacheKey)
    if (cached) return cached

    const url = `${this.transitousPlanUrl}?fromPlace=${origin.lat.toFixed(5)},${origin.lon.toFixed(5)}&toPlace=${dest.lat.toFixed(5)},${dest.lon.toFixed(5)}&numItineraries=1`

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 6000)

    let res: Response
    try {
      res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timeoutId)
    }

    if (!res.ok) {
      throw new Error(`Transitous HTTP ${res.status}`)
    }

    const data = await res.json()
    const itineraries = Array.isArray(data?.itineraries) ? data.itineraries : []
    const direct = Array.isArray(data?.direct) ? data.direct : []
    const candidates = [...itineraries, ...direct].filter(
      (it: any) => typeof it?.duration === 'number' && it.duration > 0
    )

    if (candidates.length === 0) {
      throw new Error('No transit itinerary returned')
    }

    candidates.sort((a: any, b: any) => a.duration - b.duration)
    const best = candidates[0]

    let totalDist = 0
    if (Array.isArray(best.legs) && best.legs.length > 0) {
      for (const leg of best.legs) {
        if (typeof leg.distance === 'number' && leg.distance > 0) {
          totalDist += leg.distance
        } else if (
          leg.from &&
          leg.to &&
          typeof leg.from.lat === 'number' &&
          typeof leg.from.lon === 'number' &&
          typeof leg.to.lat === 'number' &&
          typeof leg.to.lon === 'number'
        ) {
          totalDist += haversineDistance(leg.from.lat, leg.from.lon, leg.to.lat, leg.to.lon) * 1.15
        }
      }
    }

    const trip: TransitTripResult = {
      distanceMeters: totalDist > 0 ? Math.round(totalDist) : this.estimateTransitDist(origin, dest),
      durationSeconds: Math.round(best.duration),
    }

    this.setTransitCache(cacheKey, trip)
    return trip
  }

  private buildFallbackRows(
    origins: { lat: number; lon: number }[],
    destinations: { lat: number; lon: number }[],
    distFn: (o: { lat: number; lon: number }, d: { lat: number; lon: number }) => number,
    timeFn: (distMeters: number) => number
  ): { distances: number[][]; times: number[][]; source: 'fallback' } {
    const distances: number[][] = []
    const times: number[][] = []

    for (let o = 0; o < origins.length; o++) {
      distances[o] = []
      times[o] = []
      for (let d = 0; d < destinations.length; d++) {
        const dist = distFn(origins[o], destinations[d])
        const time = timeFn(dist)
        distances[o].push(dist)
        times[o].push(time)
      }
    }

    return { distances, times, source: 'fallback' }
  }

  private estimateRoadDist(origin: { lat: number; lon: number }, dest: { lat: number; lon: number }): number {
    const air = haversineDistance(origin.lat, origin.lon, dest.lat, dest.lon)
    const detourFactor = air < 20000 ? 1.40 : air < 70000 ? 1.30 : 1.22
    return air * detourFactor
  }

  private estimateDrivingTime(roadMeters: number): number {
    if (roadMeters < 15000) {
      return Math.round(roadMeters / 10.5)
    } else if (roadMeters < 60000) {
      return Math.round(roadMeters / 18.9)
    } else {
      const highwayMeters = roadMeters - 60000
      return Math.round(1429 + 2381 + highwayMeters / 30.0)
    }
  }

  private estimateBikeDist(origin: { lat: number; lon: number }, dest: { lat: number; lon: number }): number {
    const air = haversineDistance(origin.lat, origin.lon, dest.lat, dest.lon)
    return air * 1.28
  }

  private estimateBikeTime(bikeMeters: number): number {
    // Average urban cycling speed ~16.5 km/h (~4.6 m/s)
    return Math.round(bikeMeters / 4.6)
  }

  private estimateTransitDist(origin: { lat: number; lon: number }, dest: { lat: number; lon: number }): number {
    const air = haversineDistance(origin.lat, origin.lon, dest.lat, dest.lon)
    return air * 1.32
  }

  private estimateTransitTime(transitMeters: number): number {
    if (transitMeters < 800) {
      // Short walk (~4.8 km/h)
      return Math.max(60, Math.round(transitMeters / 1.33))
    }
    // Walk access + wait/transfer overhead (~300s) + urban transit average (~26 km/h = 7.2 m/s)
    return Math.round(300 + transitMeters / 7.2)
  }
}

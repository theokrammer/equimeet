import { RoutingProvider } from '../interfaces'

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

export class OsrmRoutingProvider implements RoutingProvider {
  private baseUrl = 'https://router.project-osrm.org/table/v1/driving'
  private matrixCache = new Map<string, CachedMatrixResult>()
  public lastSource: 'osrm' | 'fallback' = 'osrm'

  private buildCacheKey(
    origins: { lat: number; lon: number }[],
    destinations: { lat: number; lon: number }[]
  ): string {
    const oKey = origins.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join('|')
    const dKey = destinations.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join('|')
    return `${oKey}=>${dKey}`
  }

  private setCache(key: string, value: CachedMatrixResult) {
    if (this.matrixCache.size >= 40) {
      const oldest = this.matrixCache.keys().next().value
      if (oldest !== undefined) this.matrixCache.delete(oldest)
    }
    this.matrixCache.set(key, value)
  }

  /**
   * Calculates driving distance matrix (meters) and duration matrix (seconds)
   * between origins and destinations.
   */
  async getDistanceMatrix(
    origins: { lat: number; lon: number }[],
    destinations: { lat: number; lon: number }[]
  ): Promise<{
    roadDistances: number[][]
    drivingTimes: number[][]
    source?: 'osrm' | 'fallback'
  }> {
    if (origins.length === 0 || destinations.length === 0) {
      return { roadDistances: [], drivingTimes: [], source: 'osrm' }
    }

    const cacheKey = this.buildCacheKey(origins, destinations)
    const cached = this.matrixCache.get(cacheKey)
    if (cached) {
      this.lastSource = cached.source
      return {
        roadDistances: cached.roadDistances.map((r) => [...r]),
        drivingTimes: cached.drivingTimes.map((r) => [...r]),
        source: cached.source,
      }
    }

    try {
      // Chunk destinations to avoid URL length limitations (max ~25 destinations per batch)
      const CHUNK_SIZE = 25
      const allDistances: number[][] = origins.map(() => [])
      const allTimes: number[][] = origins.map(() => [])

      for (let i = 0; i < destinations.length; i += CHUNK_SIZE) {
        const destChunk = destinations.slice(i, i + CHUNK_SIZE)
        const coords = [...origins, ...destChunk]
          .map((pt) => `${pt.lon.toFixed(6)},${pt.lat.toFixed(6)}`)
          .join(';')

        const sources = origins.map((_, idx) => idx).join(';')
        const destIndices = destChunk
          .map((_, idx) => origins.length + idx)
          .join(';')

        const url = `${this.baseUrl}/${coords}?sources=${sources}&destinations=${destIndices}&annotations=duration,distance`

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

        // Append chunk results
        for (let originIdx = 0; originIdx < origins.length; originIdx++) {
          const distRow = data.distances[originIdx] || []
          const timeRow = data.durations[originIdx] || []

          for (let cIdx = 0; cIdx < destChunk.length; cIdx++) {
            const d =
              distRow[cIdx] != null
                ? distRow[cIdx]
                : this.estimateRoadDist(origins[originIdx], destChunk[cIdx])
            const t =
              timeRow[cIdx] != null
                ? timeRow[cIdx]
                : this.estimateDrivingTime(d)
            allDistances[originIdx].push(d)
            allTimes[originIdx].push(t)
          }
        }
      }

      const result: CachedMatrixResult = {
        roadDistances: allDistances,
        drivingTimes: allTimes,
        source: 'osrm',
      }
      this.lastSource = 'osrm'
      this.setCache(cacheKey, result)
      return result
    } catch (err) {
      console.warn('OSRM matrix request failed, using intelligent geometric estimation fallback:', err)
      this.lastSource = 'fallback'
      return this.fallbackEstimates(origins, destinations)
    }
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

  private fallbackEstimates(
    origins: { lat: number; lon: number }[],
    destinations: { lat: number; lon: number }[]
  ): { roadDistances: number[][]; drivingTimes: number[][]; source: 'fallback' } {
    const roadDistances: number[][] = []
    const drivingTimes: number[][] = []

    for (let o = 0; o < origins.length; o++) {
      roadDistances[o] = []
      drivingTimes[o] = []
      for (let d = 0; d < destinations.length; d++) {
        const dist = this.estimateRoadDist(origins[o], destinations[d])
        const time = this.estimateDrivingTime(dist)
        roadDistances[o].push(dist)
        drivingTimes[o].push(time)
      }
    }

    return { roadDistances, drivingTimes, source: 'fallback' }
  }
}

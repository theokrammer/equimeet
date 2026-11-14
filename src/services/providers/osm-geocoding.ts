import { GeocodingProvider } from '../interfaces'
import { StartPoint } from '../../types'

export class OsmGeocodingProvider implements GeocodingProvider {
  private searchCache = new Map<string, Omit<StartPoint, 'color'>[]>()
  private reverseCache = new Map<string, string>()

  private setSearchCache(key: string, val: Omit<StartPoint, 'color'>[]) {
    if (this.searchCache.size >= 100) {
      const oldestKey = this.searchCache.keys().next().value
      if (oldestKey !== undefined) this.searchCache.delete(oldestKey)
    }
    this.searchCache.set(key, val)
  }

  private setReverseCache(key: string, val: string) {
    if (this.reverseCache.size >= 200) {
      const oldestKey = this.reverseCache.keys().next().value
      if (oldestKey !== undefined) this.reverseCache.delete(oldestKey)
    }
    this.reverseCache.set(key, val)
  }

  private async fetchWithTimeout(
    url: string,
    timeoutMs: number,
    externalSignal?: AbortSignal
  ): Promise<Response> {
    const controller = new AbortController()
    let timedOut = false
    const onExternalAbort = () => controller.abort()
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true })
    const timeoutId = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)

    try {
      return await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
    } catch (err: any) {
      if (timedOut && !externalSignal?.aborted) {
        throw new Error(`Request timed out after ${timeoutMs}ms`)
      }
      throw err
    } finally {
      clearTimeout(timeoutId)
      externalSignal?.removeEventListener('abort', onExternalAbort)
    }
  }

  /**
   * Search for locations using Photon API (Komoot/OSM) with Nominatim fallback.
   */
  async search(query: string, signal?: AbortSignal): Promise<Omit<StartPoint, 'color'>[]> {
    const normalized = query?.trim() || ''
    if (normalized.length < 2) return []

    const cacheKey = normalized.toLowerCase()
    const cached = this.searchCache.get(cacheKey)
    if (cached) {
      return cached.map((item, idx) => ({
        ...item,
        id: `geo-cache-${idx}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      }))
    }

    try {
      // 1. Primary: Photon API (Fast, CORS-friendly, designed for autocomplete)
      const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(normalized)}&limit=7`
      const res = await this.fetchWithTimeout(photonUrl, 5000, signal)

      if (res.ok) {
        const data = await res.json()
        if (data && data.features && data.features.length > 0) {
          const mapped = data.features.map((f: any, idx: number) => {
            const props = f.properties || {}
            const parts = [
              props.name,
              props.street,
              props.housenumber,
              props.postcode,
              props.city || props.town || props.village,
              props.country,
            ].filter(Boolean)

            const displayName =
              parts.length > 0 ? parts.join(', ') : props.name || 'Unknown Location'
            return {
              id: `geo-${props.osm_id || idx}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              name: displayName,
              lat: f.geometry.coordinates[1],
              lon: f.geometry.coordinates[0],
            }
          })
          this.setSearchCache(cacheKey, mapped)
          return mapped
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err
      console.warn('Photon geocoding failed, trying Nominatim fallback:', err)
    }

    if (signal?.aborted) return []

    // 2. Fallback: Nominatim OpenStreetMap
    try {
      const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(normalized)}&limit=5&addressdetails=1`
      const nomRes = await this.fetchWithTimeout(nomUrl, 5000, signal)
      if (nomRes.ok) {
        const nomData = await nomRes.json()
        const mapped = nomData.map((item: any) => ({
          id: `nom-${item.place_id}-${Date.now()}`,
          name: item.display_name,
          lat: parseFloat(item.lat),
          lon: parseFloat(item.lon),
        }))
        if (mapped.length > 0) this.setSearchCache(cacheKey, mapped)
        return mapped
      }
    } catch (fallbackErr: any) {
      if (fallbackErr?.name === 'AbortError') throw fallbackErr
      console.error('All geocoding lookups failed:', fallbackErr)
    }

    return []
  }

  /**
   * Reverse geocode coordinates to get address or place name.
   */
  async reverse(lat: number, lon: number, signal?: AbortSignal): Promise<string> {
    const cacheKey = `${lat.toFixed(4)},${lon.toFixed(4)}`
    const cached = this.reverseCache.get(cacheKey)
    if (cached) return cached

    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1`
      const res = await this.fetchWithTimeout(url, 5000, signal)
      if (res.ok) {
        const data = await res.json()
        if (data && data.display_name) {
          const addr = data.address || {}
          const namePart =
            addr.amenity ||
            addr.leisure ||
            addr.building ||
            addr.shop ||
            addr.road ||
            addr.suburb ||
            addr.city
          const cityPart = addr.city || addr.town || addr.village || addr.country || ''
          const formatted = namePart
            ? [namePart, cityPart].filter(Boolean).join(', ')
            : data.display_name.split(',').slice(0, 3).join(',')
          this.setReverseCache(cacheKey, formatted)
          return formatted
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err
      console.warn('Reverse geocoding failed:', err)
    }
    return `Point (${lat.toFixed(4)}, ${lon.toFixed(4)})`
  }
}

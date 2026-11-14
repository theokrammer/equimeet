import { StartPoint, TargetPoint, TravelMode } from '../types'

/**
 * Geocoding Provider Interface
 * Decouples location lookup and reverse geocoding from specific third-party APIs.
 */
export interface GeocodingProvider {
  /**
   * Search for places or addresses matching the query.
   */
  search(query: string, signal?: AbortSignal): Promise<Omit<StartPoint, 'color'>[]>

  /**
   * Reverse geocode coordinates to a readable address or place name.
   */
  reverse(lat: number, lon: number, signal?: AbortSignal): Promise<string>
}

export interface RoutingOrigin {
  lat: number
  lon: number
  travelMode?: TravelMode
}

export interface RoutingMatrixOptions {
  /** Skip per-pair GTFS /plan calls on large candidate grids; use fast network approximations instead */
  fastCenterSweep?: boolean
}

/**
 * Routing Provider Interface
 * Calculates distance and travel duration matrices between origins and destinations.
 */
export interface RoutingProvider {
  /**
   * Returns distance matrix in meters and duration matrix in seconds.
   * rows: origins, cols: destinations
   */
  getDistanceMatrix(
    origins: RoutingOrigin[],
    destinations: { lat: number; lon: number }[],
    options?: RoutingMatrixOptions
  ): Promise<{
    roadDistances: number[][] // in meters
    drivingTimes: number[][]  // in seconds
    source?: 'osrm' | 'fallback'
  }>
}

/**
 * Target Point POI Provider Interface
 * Searches for amenities and points of interest within a specified search radius.
 */
export interface TargetPointProvider {
  /**
   * Search for POIs around center coordinates within radiusMeters.
   */
  searchPOIs(
    center: { lat: number; lon: number },
    radiusMeters: number,
    queryOrCategory: string,
    signal?: AbortSignal
  ): Promise<TargetPoint[]>
}

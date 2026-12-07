export interface UsgsGeometry {
  type?: unknown;
  coordinates?: unknown;
}

export interface UsgsProperties {
  type?: unknown;
  place?: unknown;
  mag?: unknown;
  magType?: unknown;
  time?: unknown;
  url?: unknown;
  title?: unknown;
}

export interface UsgsFeature {
  id?: unknown;
  type?: unknown;
  geometry?: UsgsGeometry | null;
  properties?: UsgsProperties | null;
}

export interface UsgsMetadata {
  generated?: unknown;
  title?: unknown;
  count?: unknown;
}

export interface UsgsGeoJsonResponse {
  type?: unknown;
  metadata?: UsgsMetadata | null;
  features?: unknown;
}

export interface EarthquakeFeature {
  id: string;
  lat: number;
  lon: number;
  depthKm: number | null;
  mag: number | null;
  magType: string | null;
  place: string | null;
  timeMs: number | null;
  usgsUrl: string | null;
}

export interface ParsedEarthquakeFeed {
  earthquakes: EarthquakeFeature[];
  excludedCount: number;
  generatedAtMs: number | null;
}

export type FetchStatus = 'loading' | 'success' | 'empty' | 'error';

export type PeriodKey = '24h' | '7d' | '30d';

export type DepthFilterKey = 'all' | 'shallow' | 'intermediate' | 'deep' | 'unknown';

export type PlateBoundaryKind = 'convergent' | 'divergent' | 'transform' | 'other';

export type PlateFetchStatus = 'idle' | 'loading' | 'success' | 'error';

export interface PlateBoundaryProperties {
  id: string;
  kind: PlateBoundaryKind;
  kindLabel: string;
  rawLabel: string | null;
  rawName: string | null;
}

export interface PlateBoundaryGeoJsonFeature {
  type: 'Feature';
  id: string;
  geometry: {
    type: 'MultiLineString';
    coordinates: [number, number][][];
  };
  properties: PlateBoundaryProperties;
}

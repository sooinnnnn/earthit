import { PlateBoundaryGeoJsonFeature, PlateBoundaryKind } from '../types/earthquake';

export const PLATE_BOUNDARIES_SERVICE_URL =
  'https://earthquake.usgs.gov/arcgis/rest/services/eq/map_plateboundaries/MapServer';

export const PLATE_BOUNDARIES_LAYER_METADATA_URL =
  'https://earthquake.usgs.gov/arcgis/rest/services/eq/map_plateboundaries/MapServer/1?f=json';

export const PLATE_BOUNDARIES_QUERY_URL =
  'https://earthquake.usgs.gov/arcgis/rest/services/eq/map_plateboundaries/MapServer/1/query?where=1%3D1&outFields=NAME%2CLABEL&outSR=4326&f=geojson';

export interface PlateBoundaryStyleInfo {
  kind: PlateBoundaryKind;
  label: string;
  lineDescription: string;
  color: string;
  weight: number;
  opacity: number;
  dashArray?: string;
}

export const PLATE_BOUNDARY_STYLES: Record<PlateBoundaryKind, PlateBoundaryStyleInfo> = {
  convergent: {
    kind: 'convergent',
    label: '수렴 경계',
    lineDescription: '짙은 붉은 실선',
    color: '#991b1b',
    weight: 2.3,
    opacity: 0.9,
  },
  divergent: {
    kind: 'divergent',
    label: '발산 경계',
    lineDescription: '짙은 청록색 긴 점선',
    color: '#0f766e',
    weight: 2.3,
    opacity: 0.9,
    dashArray: '10 6',
  },
  transform: {
    kind: 'transform',
    label: '보존 경계',
    lineDescription: '짙은 회색 짧은 점선',
    color: '#334155',
    weight: 2.1,
    opacity: 0.9,
    dashArray: '4 4',
  },
  other: {
    kind: 'other',
    label: '기타·미분류 경계',
    lineDescription: '옅은 회색 점선',
    color: '#94a3b8',
    weight: 1.8,
    opacity: 0.85,
    dashArray: '2 5',
  },
};

export const PLATE_BOUNDARY_KIND_ORDER: readonly PlateBoundaryKind[] = [
  'convergent',
  'divergent',
  'transform',
  'other',
];

export function classifyPlateLabel(rawLabel: unknown): {
  kind: PlateBoundaryKind;
  kindLabel: string;
  rawLabelText: string | null;
} {
  if (typeof rawLabel !== 'string') {
    return {
      kind: 'other',
      kindLabel: PLATE_BOUNDARY_STYLES.other.label,
      rawLabelText: null,
    };
  }

  const trimmed = rawLabel.trim();
  if (!trimmed) {
    return {
      kind: 'other',
      kindLabel: PLATE_BOUNDARY_STYLES.other.label,
      rawLabelText: null,
    };
  }

  const normalized = trimmed.toLowerCase();
  if (normalized === 'convergent boundary') {
    return {
      kind: 'convergent',
      kindLabel: PLATE_BOUNDARY_STYLES.convergent.label,
      rawLabelText: trimmed,
    };
  }
  if (normalized === 'divergent boundary') {
    return {
      kind: 'divergent',
      kindLabel: PLATE_BOUNDARY_STYLES.divergent.label,
      rawLabelText: trimmed,
    };
  }
  if (normalized === 'transform boundary') {
    return {
      kind: 'transform',
      kindLabel: PLATE_BOUNDARY_STYLES.transform.label,
      rawLabelText: trimmed,
    };
  }

  return {
    kind: 'other',
    kindLabel: PLATE_BOUNDARY_STYLES.other.label,
    rawLabelText: trimmed,
  };
}

function normalizeLongitude(lon: number): number {
  if (lon === 180 || lon === -180) {
    return lon;
  }
  const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 && lon > 0 ? 180 : wrapped;
}

/**
 * Splits a coordinate sequence across the ±180° antimeridian so Leaflet does not
 * draw a horizontal segment across the entire world map between +180° and -180°.
 */
export function splitAntimeridianLine(rawPoints: unknown[]): [number, number][][] {
  const validPoints: [number, number][] = [];

  for (const pt of rawPoints) {
    if (!Array.isArray(pt) || pt.length < 2) {
      continue;
    }
    const rawLon = pt[0];
    const rawLat = pt[1];
    if (
      typeof rawLon !== 'number' ||
      !Number.isFinite(rawLon) ||
      typeof rawLat !== 'number' ||
      !Number.isFinite(rawLat)
    ) {
      continue;
    }
    if (rawLat < -90 || rawLat > 90) {
      continue;
    }
    const lon = normalizeLongitude(rawLon);
    validPoints.push([lon, rawLat]);
  }

  if (validPoints.length < 2) {
    return [];
  }

  const segments: [number, number][][] = [];
  let current: [number, number][] = [validPoints[0]];

  for (let i = 1; i < validPoints.length; i += 1) {
    const [prevLon, prevLat] = current[current.length - 1];
    const [nextLon, nextLat] = validPoints[i];
    const delta = nextLon - prevLon;

    if (delta < -180) {
      // Crossed eastward across +180° -> -180°
      const unwrappedLon = nextLon + 360;
      const denom = unwrappedLon - prevLon;
      const t = denom !== 0 ? (180 - prevLon) / denom : 0.5;
      const crossLat = prevLat + t * (nextLat - prevLat);

      current.push([180, crossLat]);
      if (current.length >= 2) {
        segments.push(current);
      }
      current = [
        [-180, crossLat],
        [nextLon, nextLat],
      ];
    } else if (delta > 180) {
      // Crossed westward across -180° -> +180°
      const unwrappedLon = nextLon - 360;
      const denom = unwrappedLon - prevLon;
      const t = denom !== 0 ? (-180 - prevLon) / denom : 0.5;
      const crossLat = prevLat + t * (nextLat - prevLat);

      current.push([-180, crossLat]);
      if (current.length >= 2) {
        segments.push(current);
      }
      current = [
        [180, crossLat],
        [nextLon, nextLat],
      ];
    } else {
      current.push([nextLon, nextLat]);
    }
  }

  if (current.length >= 2) {
    segments.push(current);
  }

  return segments;
}

interface ArcGisErrorShape {
  error?: {
    code?: unknown;
    message?: unknown;
  };
}

function assertNoArcGisError(raw: unknown): void {
  if (!raw || typeof raw !== 'object') {
    throw new Error('판 경계 응답이 올바른 JSON 객체가 아닙니다.');
  }

  const maybeError = (raw as ArcGisErrorShape).error;
  if (maybeError && typeof maybeError === 'object') {
    const msg =
      typeof maybeError.message === 'string' && maybeError.message.trim()
        ? maybeError.message.trim()
        : 'ArcGIS 서비스가 오류를 반환했습니다.';
    const code =
      typeof maybeError.code === 'number' ? ` (코드 ${maybeError.code})` : '';
    throw new Error(`${msg}${code}`);
  }
}

function assertWgs84CrsIfPresent(rawObj: Record<string, unknown>): void {
  const crs = rawObj.crs;
  if (!crs || typeof crs !== 'object') {
    return;
  }
  const props = (crs as { properties?: unknown }).properties;
  if (!props || typeof props !== 'object') {
    return;
  }
  const name = (props as { name?: unknown }).name;
  if (typeof name !== 'string') {
    return;
  }
  const upper = name.toUpperCase();
  const isWgs84 =
    upper.includes('4326') ||
    upper.includes('CRS84') ||
    upper.includes('OGC:CRS84');
  if (!isWgs84) {
    throw new Error(`지원하지 않는 좌표계(${name}) 응답입니다.`);
  }
}

interface ParsedPlatePage {
  features: PlateBoundaryGeoJsonFeature[];
  exceededTransferLimit: boolean;
}

export function parsePlateBoundaryGeoJsonPage(
  raw: unknown,
  idOffset = 0
): ParsedPlatePage {
  assertNoArcGisError(raw);

  const obj = raw as Record<string, unknown>;
  if (obj.type !== 'FeatureCollection' || !Array.isArray(obj.features)) {
    throw new Error('판 경계 응답이 GeoJSON FeatureCollection 형식이 아닙니다.');
  }

  assertWgs84CrsIfPresent(obj);

  const rootExceeded = obj.exceededTransferLimit === true;
  const propsExceeded =
    obj.properties &&
    typeof obj.properties === 'object' &&
    (obj.properties as { exceededTransferLimit?: unknown }).exceededTransferLimit === true;
  const exceededTransferLimit = Boolean(rootExceeded || propsExceeded);

  const parsedFeatures: PlateBoundaryGeoJsonFeature[] = [];

  obj.features.forEach((rawFeature, index) => {
    if (!rawFeature || typeof rawFeature !== 'object') {
      return;
    }
    const f = rawFeature as {
      id?: unknown;
      geometry?: { type?: unknown; coordinates?: unknown } | null;
      properties?: { NAME?: unknown; LABEL?: unknown } | null;
    };

    const geometry = f.geometry;
    if (!geometry || typeof geometry !== 'object') {
      return;
    }

    let splitLines: [number, number][][] = [];
    if (geometry.type === 'LineString' && Array.isArray(geometry.coordinates)) {
      splitLines = splitAntimeridianLine(geometry.coordinates);
    } else if (
      geometry.type === 'MultiLineString' &&
      Array.isArray(geometry.coordinates)
    ) {
      for (const line of geometry.coordinates) {
        if (Array.isArray(line)) {
          splitLines.push(...splitAntimeridianLine(line));
        }
      }
    } else {
      return;
    }

    if (splitLines.length === 0) {
      return;
    }

    const props = f.properties && typeof f.properties === 'object' ? f.properties : {};
    const { kind, kindLabel, rawLabelText } = classifyPlateLabel(props.LABEL);
    const rawName =
      typeof props.NAME === 'string' && props.NAME.trim().length > 0
        ? props.NAME.trim()
        : null;

    const featureId =
      typeof f.id === 'string' || typeof f.id === 'number'
        ? `plate-${String(f.id)}`
        : `plate-${idOffset + index}`;

    parsedFeatures.push({
      type: 'Feature',
      id: featureId,
      geometry: {
        type: 'MultiLineString',
        coordinates: splitLines,
      },
      properties: {
        id: featureId,
        kind,
        kindLabel,
        rawLabel: rawLabelText,
        rawName,
      },
    });
  });

  return {
    features: parsedFeatures,
    exceededTransferLimit,
  };
}

async function fetchJsonChecked(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/geo+json, application/json',
    },
    signal,
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} 응답을 받았습니다.`);
  }

  return response.json();
}

interface LayerMetadataInfo {
  maxRecordCount: number | null;
  supportsPagination: boolean;
}

async function fetchLayerMetadata(signal: AbortSignal): Promise<LayerMetadataInfo> {
  try {
    const raw = await fetchJsonChecked(PLATE_BOUNDARIES_LAYER_METADATA_URL, signal);
    assertNoArcGisError(raw);
    const obj = raw as {
      maxRecordCount?: unknown;
      advancedQueryCapabilities?: { supportsPagination?: unknown } | null;
    };
    const maxRecordCount =
      typeof obj.maxRecordCount === 'number' && obj.maxRecordCount > 0
        ? obj.maxRecordCount
        : null;
    const supportsPagination = Boolean(
      obj.advancedQueryCapabilities?.supportsPagination === true
    );
    return { maxRecordCount, supportsPagination };
  } catch {
    return { maxRecordCount: null, supportsPagination: false };
  }
}

async function fetchByObjectIdChunks(
  batchSize: number,
  signal: AbortSignal
): Promise<PlateBoundaryGeoJsonFeature[] | null> {
  const idsUrl =
    'https://earthquake.usgs.gov/arcgis/rest/services/eq/map_plateboundaries/MapServer/1/query?where=1%3D1&returnIdsOnly=true&f=json';
  const idsRaw = await fetchJsonChecked(idsUrl, signal);
  assertNoArcGisError(idsRaw);

  const objectIds = (idsRaw as { objectIds?: unknown }).objectIds;
  if (!Array.isArray(objectIds) || objectIds.length === 0) {
    return null;
  }

  const validIds = objectIds.filter(
    (id): id is number => typeof id === 'number' && Number.isFinite(id)
  );
  if (validIds.length === 0) {
    return null;
  }

  const allFeatures: PlateBoundaryGeoJsonFeature[] = [];
  const safeBatchSize = Math.max(50, Math.min(batchSize, 500));

  for (let i = 0; i < validIds.length; i += safeBatchSize) {
    const chunk = validIds.slice(i, i + safeBatchSize);
    const chunkUrl = `https://earthquake.usgs.gov/arcgis/rest/services/eq/map_plateboundaries/MapServer/1/query?objectIds=${chunk.join(',')}&outFields=NAME%2CLABEL&outSR=4326&f=geojson`;
    const pageRaw = await fetchJsonChecked(chunkUrl, signal);
    const parsed = parsePlateBoundaryGeoJsonPage(pageRaw, allFeatures.length);
    allFeatures.push(...parsed.features);
  }

  return allFeatures;
}

async function fetchRemainingByOffset(
  initialFeatures: PlateBoundaryGeoJsonFeature[],
  pageSize: number,
  signal: AbortSignal
): Promise<PlateBoundaryGeoJsonFeature[]> {
  const allFeatures = [...initialFeatures];
  let offset = initialFeatures.length;
  const maxPages = 30;

  for (let page = 0; page < maxPages; page += 1) {
    const pagedUrl = `${PLATE_BOUNDARIES_QUERY_URL}&resultOffset=${offset}&resultRecordCount=${pageSize}`;
    const pageRaw = await fetchJsonChecked(pagedUrl, signal);
    const parsed = parsePlateBoundaryGeoJsonPage(pageRaw, allFeatures.length);

    if (parsed.features.length === 0) {
      break;
    }

    allFeatures.push(...parsed.features);
    offset += parsed.features.length;

    if (!parsed.exceededTransferLimit && parsed.features.length < pageSize) {
      break;
    }
  }

  return allFeatures;
}

export async function fetchAllPlateBoundaries(
  signal: AbortSignal
): Promise<PlateBoundaryGeoJsonFeature[]> {
  const firstRaw = await fetchJsonChecked(PLATE_BOUNDARIES_QUERY_URL, signal);
  const firstPage = parsePlateBoundaryGeoJsonPage(firstRaw, 0);

  let needsMore = firstPage.exceededTransferLimit;
  let maxRecordCount: number | null = null;
  let supportsPagination = false;

  // Even when exceededTransferLimit is omitted, check layer maxRecordCount if result count is suspiciously large.
  if (needsMore || firstPage.features.length >= 500) {
    const meta = await fetchLayerMetadata(signal);
    maxRecordCount = meta.maxRecordCount;
    supportsPagination = meta.supportsPagination;
    if (maxRecordCount !== null && firstPage.features.length >= maxRecordCount) {
      needsMore = true;
    }
  }

  if (!needsMore) {
    return firstPage.features;
  }

  if (supportsPagination) {
    const pageSize = maxRecordCount ?? firstPage.features.length;
    return fetchRemainingByOffset(firstPage.features, Math.max(100, pageSize), signal);
  }

  const chunked = await fetchByObjectIdChunks(maxRecordCount ?? 500, signal);
  if (chunked && chunked.length > 0) {
    return chunked;
  }

  // Fallback to offset pagination if returnIdsOnly returned nothing usable
  return fetchRemainingByOffset(
    firstPage.features,
    Math.max(100, firstPage.features.length),
    signal
  );
}

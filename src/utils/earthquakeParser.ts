import {
  EarthquakeFeature,
  ParsedEarthquakeFeed,
  UsgsFeature,
  UsgsGeoJsonResponse,
} from '../types/earthquake';

const KST_FORMATTER = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export function formatKstDateTime(epochMs: number | null): string | null {
  if (epochMs === null || !Number.isFinite(epochMs)) {
    return null;
  }
  return `${KST_FORMATTER.format(new Date(epochMs))} (한국시간 KST)`;
}

export function validateUsgsHttpsUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    const hostname = parsed.hostname.toLowerCase();
    if (hostname !== 'earthquake.usgs.gov' && !hostname.endsWith('.usgs.gov')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function toFiniteNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return null;
}

function toNonEmptyStringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function parseUsgsGeoJson(raw: unknown): ParsedEarthquakeFeed {
  if (!raw || typeof raw !== 'object') {
    throw new Error('올바르지 않은 GeoJSON 형식입니다.');
  }

  const data = raw as UsgsGeoJsonResponse;
  if (!Array.isArray(data.features)) {
    throw new Error('지진 목록(features) 데이터를 찾을 수 없습니다.');
  }

  const generatedAtMs = toFiniteNumberOrNull(data.metadata?.generated);
  const earthquakes: EarthquakeFeature[] = [];
  let excludedCount = 0;

  data.features.forEach((rawFeature, index) => {
    if (!rawFeature || typeof rawFeature !== 'object') {
      return;
    }

    const feature = rawFeature as UsgsFeature;
    const props = feature.properties;
    if (!props || typeof props !== 'object') {
      return;
    }

    if (props.type !== 'earthquake') {
      return;
    }

    const geometry = feature.geometry;
    const coords = geometry && geometry.type === 'Point' ? geometry.coordinates : null;

    if (!Array.isArray(coords) || coords.length < 2) {
      excludedCount += 1;
      return;
    }

    const lon = toFiniteNumberOrNull(coords[0]);
    const lat = toFiniteNumberOrNull(coords[1]);

    if (
      lon === null ||
      lat === null ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      excludedCount += 1;
      return;
    }

    const depthKm = coords.length >= 3 ? toFiniteNumberOrNull(coords[2]) : null;
    const mag = toFiniteNumberOrNull(props.mag);
    const magType = toNonEmptyStringOrNull(props.magType);
    const place = toNonEmptyStringOrNull(props.place);
    const timeMs = toFiniteNumberOrNull(props.time);
    const usgsUrl = validateUsgsHttpsUrl(props.url);

    const rawId = toNonEmptyStringOrNull(feature.id);
    const id = rawId ?? `eq-${index}-${lat}-${lon}-${timeMs ?? 'unknown'}`;

    earthquakes.push({
      id,
      lat,
      lon,
      depthKm,
      mag,
      magType,
      place,
      timeMs,
      usgsUrl,
    });
  });

  return {
    earthquakes,
    excludedCount,
    generatedAtMs,
  };
}

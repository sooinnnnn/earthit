import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import L from 'leaflet';
import {
  EarthquakeFeature,
  PlateBoundaryGeoJsonFeature,
  PlateBoundaryKind,
  PlateBoundaryProperties,
} from '../types/earthquake';
import { formatKstDateTime, validateUsgsHttpsUrl } from '../utils/earthquakeParser';
import { getDepthStyle, getMagnitudeRadius } from '../utils/earthquakeStyle';
import {
  PLATE_BOUNDARY_KIND_ORDER,
  PLATE_BOUNDARY_STYLES,
} from '../utils/plateBoundaryParser';

export const INITIAL_CENTER: [number, number] = [20, 0];
export const INITIAL_ZOOM = 2;
export const MIN_ZOOM = 2;
export const MAX_ZOOM = 18;
export const ZOOM_SNAP = 1;

export interface MapViewState {
  lat: number;
  lng: number;
  zoom: number;
}

export interface WorldMapHandle {
  resetView: () => void;
}

interface WorldMapProps {
  earthquakes: EarthquakeFeature[];
  selectedEarthquakeId: string | null;
  onSelectEarthquake?: (earthquake: EarthquakeFeature) => void;
  plateBoundaries: PlateBoundaryGeoJsonFeature[];
  showPlateBoundaries: boolean;
  visiblePlateKinds: Record<PlateBoundaryKind, boolean>;
  onSelectPlateBoundary?: (plate: PlateBoundaryProperties) => void;
  onViewChange?: (view: MapViewState) => void;
}

function getCircleStyle(eq: EarthquakeFeature, isSelected: boolean): L.CircleMarkerOptions {
  const depthStyle = getDepthStyle(eq.depthKm);
  const radius = getMagnitudeRadius(eq.mag);

  if (isSelected) {
    return {
      pane: 'earthquakesPane',
      radius,
      color: '#0f172a',
      weight: 3,
      fillColor: depthStyle.fillColor,
      fillOpacity: 0.92,
    };
  }

  return {
    pane: 'earthquakesPane',
    radius,
    color: depthStyle.strokeColor,
    weight: 1.5,
    fillColor: depthStyle.fillColor,
    fillOpacity: 0.72,
  };
}

function createSafeEarthquakePopupElement(eq: EarthquakeFeature): HTMLElement {
  const depthStyle = getDepthStyle(eq.depthKm);

  const container = document.createElement('div');
  container.className = 'text-xs leading-relaxed text-slate-800 min-w-[220px] max-w-[280px] space-y-1.5';

  const title = document.createElement('div');
  title.className = 'font-semibold text-slate-900 text-[13px] leading-snug break-words';
  title.textContent = eq.place ?? '위치 설명 정보 없음';
  container.appendChild(title);

  const list = document.createElement('dl');
  list.className = 'space-y-1 pt-1 border-t border-slate-200';

  const appendRow = (label: string, value: string) => {
    const row = document.createElement('div');
    row.className = 'flex items-start justify-between gap-2';

    const dt = document.createElement('dt');
    dt.className = 'text-slate-500 shrink-0';
    dt.textContent = label;

    const dd = document.createElement('dd');
    dd.className = 'text-slate-900 font-medium text-right break-words';
    dd.textContent = value;

    row.appendChild(dt);
    row.appendChild(dd);
    list.appendChild(row);
  };

  const magText =
    eq.mag !== null
      ? eq.magType !== null
        ? `${eq.mag.toFixed(1)} (${eq.magType})`
        : eq.mag.toFixed(1)
      : eq.magType !== null
        ? `값 없음 (종류: ${eq.magType})`
        : '값 없음';

  const depthText =
    eq.depthKm !== null
      ? `${eq.depthKm.toFixed(1)} km (${depthStyle.label} · ${depthStyle.colorName})`
      : `값 없음 (${depthStyle.label} · ${depthStyle.colorName})`;

  const timeText = formatKstDateTime(eq.timeMs) ?? '발생 시각 정보 없음';

  appendRow('규모', magText);
  appendRow('깊이', depthText);
  appendRow('발생 시각', timeText);
  container.appendChild(list);

  if (eq.depthKm !== null && eq.depthKm < 0) {
    const depthNote = document.createElement('p');
    depthNote.className = 'text-[11px] text-slate-500 leading-snug pt-0.5';
    depthNote.textContent =
      '음수 깊이는 0으로 바꾸지 않은 원자료 값이며, 기준면·추정값과 관련될 수 있습니다.';
    container.appendChild(depthNote);
  }

  const linkWrap = document.createElement('div');
  linkWrap.className = 'pt-1.5 border-t border-slate-200';

  const safeUrl = validateUsgsHttpsUrl(eq.usgsUrl);
  if (safeUrl) {
    const link = document.createElement('a');
    link.href = safeUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'text-sky-700 hover:text-sky-900 underline underline-offset-2 font-medium';
    link.textContent = 'USGS 상세 페이지 열기';
    linkWrap.appendChild(link);
  } else {
    const fallback = document.createElement('span');
    fallback.className = 'text-slate-500';
    fallback.textContent = '유효한 USGS 상세 페이지 링크가 없습니다.';
    linkWrap.appendChild(fallback);
  }

  container.appendChild(linkWrap);
  return container;
}

function createSafePlatePopupElement(props: PlateBoundaryProperties): HTMLElement {
  const container = document.createElement('div');
  container.className = 'text-xs leading-relaxed text-slate-800 min-w-[190px] max-w-[260px] space-y-1.5';

  const header = document.createElement('div');
  header.className = 'font-semibold text-slate-900 text-[13px]';
  header.textContent = props.kindLabel;
  container.appendChild(header);

  const list = document.createElement('dl');
  list.className = 'space-y-1 pt-1 border-t border-slate-200';

  const nameRow = document.createElement('div');
  nameRow.className = 'flex items-start justify-between gap-2';

  const nameDt = document.createElement('dt');
  nameDt.className = 'text-slate-500 shrink-0';
  nameDt.textContent = '원문 이름(NAME)';

  const nameDd = document.createElement('dd');
  nameDd.className = 'text-slate-900 font-medium text-right break-words';
  nameDd.textContent = props.rawName ?? '이름 정보 없음';

  nameRow.appendChild(nameDt);
  nameRow.appendChild(nameDd);
  list.appendChild(nameRow);

  container.appendChild(list);
  return container;
}

export const WorldMap = forwardRef<WorldMapHandle, WorldMapProps>(function WorldMap(
  {
    earthquakes,
    selectedEarthquakeId,
    onSelectEarthquake,
    plateBoundaries,
    showPlateBoundaries,
    visiblePlateKinds,
    onSelectPlateBoundary,
    onViewChange,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const earthquakeLayerRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, { marker: L.CircleMarker; eq: EarthquakeFeature }>>(
    new Map()
  );
  const plateLayersByKindRef = useRef<Record<PlateBoundaryKind, L.GeoJSON | null>>({
    convergent: null,
    divergent: null,
    transform: null,
    other: null,
  });

  const onViewChangeRef = useRef(onViewChange);
  const onSelectEarthquakeRef = useRef(onSelectEarthquake);
  const onSelectPlateBoundaryRef = useRef(onSelectPlateBoundary);

  useEffect(() => {
    onViewChangeRef.current = onViewChange;
  }, [onViewChange]);

  useEffect(() => {
    onSelectEarthquakeRef.current = onSelectEarthquake;
  }, [onSelectEarthquake]);

  useEffect(() => {
    onSelectPlateBoundaryRef.current = onSelectPlateBoundary;
  }, [onSelectPlateBoundary]);

  useImperativeHandle(ref, () => ({
    resetView: () => {
      const map = mapRef.current;
      if (!map) return;
      map.setView(INITIAL_CENTER, INITIAL_ZOOM, { animate: true });
    },
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) {
      return;
    }

    const map = L.map(container, {
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      zoomSnap: ZOOM_SNAP,
      zoomDelta: 1,
      scrollWheelZoom: true,
      dragging: true,
      touchZoom: true,
      doubleClickZoom: true,
      boxZoom: true,
      keyboard: true,
      attributionControl: true,
    });

    mapRef.current = map;

    const platePane = map.createPane('plateBoundariesPane');
    platePane.style.zIndex = '380';

    const earthquakesPane = map.createPane('earthquakesPane');
    earthquakesPane.style.zIndex = '450';

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: MAX_ZOOM,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    earthquakeLayerRef.current = layerGroup;

    const handleWheel = (event: WheelEvent) => {
      const zoomSnap = map.options.zoomSnap ?? ZOOM_SNAP;
      if (event.deltaY > 0 && map.getZoom() - zoomSnap < map.getMinZoom()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    container.addEventListener('wheel', handleWheel, { capture: true, passive: false });

    const emitViewState = () => {
      const center = map.getCenter();
      onViewChangeRef.current?.({
        lat: center.lat,
        lng: center.lng,
        zoom: map.getZoom(),
      });
    };

    map.on('moveend zoomend', emitViewState);
    emitViewState();

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      map.off('moveend zoomend', emitViewState);
      container.removeEventListener('wheel', handleWheel, { capture: true });
      markersByIdRef.current.clear();
      earthquakeLayerRef.current = null;
      PLATE_BOUNDARY_KIND_ORDER.forEach((kind) => {
        plateLayersByKindRef.current[kind] = null;
      });
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Build and store cached L.geoJSON layers per boundary kind once plate boundary data is fetched.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    PLATE_BOUNDARY_KIND_ORDER.forEach((kind) => {
      const existing = plateLayersByKindRef.current[kind];
      if (existing) {
        if (map.hasLayer(existing)) {
          map.removeLayer(existing);
        }
        plateLayersByKindRef.current[kind] = null;
      }
    });

    if (plateBoundaries.length === 0) {
      return;
    }

    const grouped: Record<PlateBoundaryKind, PlateBoundaryGeoJsonFeature[]> = {
      convergent: [],
      divergent: [],
      transform: [],
      other: [],
    };

    for (const feature of plateBoundaries) {
      grouped[feature.properties.kind].push(feature);
    }

    PLATE_BOUNDARY_KIND_ORDER.forEach((kind) => {
      const featuresForKind = grouped[kind];
      if (featuresForKind.length === 0) {
        return;
      }

      const styleInfo = PLATE_BOUNDARY_STYLES[kind];
      const featureCollection: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: featuresForKind,
      };
      const geoJsonLayer = L.geoJSON(
        featureCollection,
        {
          pane: 'plateBoundariesPane',
          style: () => ({
            color: styleInfo.color,
            weight: styleInfo.weight,
            opacity: styleInfo.opacity,
            dashArray: styleInfo.dashArray,
            lineCap: 'round',
            lineJoin: 'round',
          }),
          onEachFeature: (feature, layer) => {
            const props = feature.properties as PlateBoundaryProperties;
            layer.bindPopup(() => createSafePlatePopupElement(props), {
              maxWidth: 280,
            });
            layer.on('click', () => {
              onSelectPlateBoundaryRef.current?.(props);
            });
          },
        }
      );

      plateLayersByKindRef.current[kind] = geoJsonLayer;
    });
  }, [plateBoundaries]);

  // Toggle cached plate boundary layers without re-fetching or rebuilding GeoJSON.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    PLATE_BOUNDARY_KIND_ORDER.forEach((kind) => {
      const layer = plateLayersByKindRef.current[kind];
      if (!layer) {
        return;
      }
      const shouldShow = showPlateBoundaries && visiblePlateKinds[kind];
      if (shouldShow) {
        if (!map.hasLayer(layer)) {
          layer.addTo(map);
        }
      } else if (map.hasLayer(layer)) {
        map.removeLayer(layer);
      }
    });
  }, [plateBoundaries, showPlateBoundaries, visiblePlateKinds]);

  useEffect(() => {
    const layerGroup = earthquakeLayerRef.current;
    if (!layerGroup) {
      return;
    }

    layerGroup.clearLayers();
    markersByIdRef.current.clear();

    earthquakes.forEach((eq) => {
      // GeoJSON coordinates are [lon, lat, depth]; Leaflet circleMarker takes [lat, lon].
      const marker = L.circleMarker([eq.lat, eq.lon], getCircleStyle(eq, false));
      marker.bindPopup(() => createSafeEarthquakePopupElement(eq), {
        maxWidth: 300,
      });
      marker.on('click', () => {
        onSelectEarthquakeRef.current?.(eq);
      });
      marker.addTo(layerGroup);
      markersByIdRef.current.set(eq.id, { marker, eq });
    });
  }, [earthquakes]);

  useEffect(() => {
    markersByIdRef.current.forEach(({ marker, eq }, id) => {
      const isSelected = id === selectedEarthquakeId;
      marker.setStyle(getCircleStyle(eq, isSelected));
      if (isSelected) {
        marker.bringToFront();
      }
    });
  }, [selectedEarthquakeId, earthquakes]);

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="USGS 지진 및 판 경계 세계지도"
      className="h-[400px] sm:h-[500px] lg:h-[620px] w-full relative z-0 focus:outline-none"
    />
  );
});

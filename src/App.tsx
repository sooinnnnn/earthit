import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Filter,
  Globe2,
  Info,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { EarthquakeLegend } from './components/EarthquakeLegend';
import {
  INITIAL_CENTER,
  INITIAL_ZOOM,
  MapViewState,
  WorldMap,
  WorldMapHandle,
} from './components/WorldMap';
import {
  DepthFilterKey,
  EarthquakeFeature,
  FetchStatus,
  PeriodKey,
  PlateBoundaryGeoJsonFeature,
  PlateBoundaryKind,
  PlateBoundaryProperties,
  PlateFetchStatus,
} from './types/earthquake';
import {
  formatKstDateTime,
  parseUsgsGeoJson,
  validateUsgsHttpsUrl,
} from './utils/earthquakeParser';
import { getDepthStyle } from './utils/earthquakeStyle';
import {
  fetchAllPlateBoundaries,
  PLATE_BOUNDARIES_SERVICE_URL,
  PLATE_BOUNDARY_KIND_ORDER,
  PLATE_BOUNDARY_STYLES,
} from './utils/plateBoundaryParser';

interface FeedConfig {
  label: string;
  url: string;
}

const USGS_FEEDS: Record<PeriodKey, FeedConfig> = {
  '24h': {
    label: '최근 24시간',
    url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson',
  },
  '7d': {
    label: '최근 7일',
    url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson',
  },
  '30d': {
    label: '최근 30일',
    url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_month.geojson',
  },
};

const PERIOD_OPTIONS: readonly PeriodKey[] = ['24h', '7d', '30d'];

const MIN_MAGNITUDE_OPTIONS: readonly number[] = [
  2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0,
];

const DEPTH_FILTER_OPTIONS: readonly { key: DepthFilterKey; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'shallow', label: '70km 미만' },
  { key: 'intermediate', label: '70~300km 미만' },
  { key: 'deep', label: '300km 이상' },
  { key: 'unknown', label: '정보 없음' },
];

const DEFAULT_PERIOD: PeriodKey = '7d';
const DEFAULT_MIN_MAGNITUDE = 2.5;
const DEFAULT_DEPTH_FILTER: DepthFilterKey = 'all';
const CACHE_TTL_MS = 3 * 60 * 1000;

interface CachedFeedEntry {
  earthquakes: EarthquakeFeature[];
  excludedCount: number;
  generatedAtMs: number | null;
  lastFetchedAtMs: number;
  cachedAtMs: number;
}

function formatLatitude(lat: number): string {
  const clamped = Math.max(-90, Math.min(90, lat));
  const direction = clamped >= 0 ? 'N' : 'S';
  return `${Math.abs(clamped).toFixed(1)}° ${direction}`;
}

function formatLongitude(lng: number): string {
  const normalized = ((((lng + 180) % 360) + 360) % 360) - 180;
  const direction = normalized >= 0 ? 'E' : 'W';
  return `${Math.abs(normalized).toFixed(1)}° ${direction}`;
}

export default function App() {
  const mapHandleRef = useRef<WorldMapHandle | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightPeriodRef = useRef<PeriodKey | null>(null);
  const requestSeqRef = useRef(0);
  const cacheRef = useRef<Partial<Record<PeriodKey, CachedFeedEntry>>>({});

  const plateAbortRef = useRef<AbortController | null>(null);
  const isFetchingPlatesRef = useRef(false);

  const [viewState, setViewState] = useState<MapViewState>({
    lat: INITIAL_CENTER[0],
    lng: INITIAL_CENTER[1],
    zoom: INITIAL_ZOOM,
  });

  const [period, setPeriod] = useState<PeriodKey>(DEFAULT_PERIOD);
  const [minMagnitude, setMinMagnitude] = useState<number>(DEFAULT_MIN_MAGNITUDE);
  const [depthFilter, setDepthFilter] = useState<DepthFilterKey>(DEFAULT_DEPTH_FILTER);

  const [fetchStatus, setFetchStatus] = useState<FetchStatus>('loading');
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [rawEarthquakes, setRawEarthquakes] = useState<EarthquakeFeature[]>([]);
  const [excludedCount, setExcludedCount] = useState<number>(0);
  const [generatedAtMs, setGeneratedAtMs] = useState<number | null>(null);
  const [lastFetchedAtMs, setLastFetchedAtMs] = useState<number | null>(null);
  const [selectedEarthquake, setSelectedEarthquake] = useState<EarthquakeFeature | null>(null);

  const [showPlateBoundaries, setShowPlateBoundaries] = useState<boolean>(false);
  const [visiblePlateKinds, setVisiblePlateKinds] = useState<Record<PlateBoundaryKind, boolean>>({
    convergent: true,
    divergent: true,
    transform: true,
    other: true,
  });
  const [plateStatus, setPlateStatus] = useState<PlateFetchStatus>('idle');
  const [plateError, setPlateError] = useState<string | null>(null);
  const [plateBoundaries, setPlateBoundaries] = useState<PlateBoundaryGeoJsonFeature[]>([]);
  const [selectedPlateBoundary, setSelectedPlateBoundary] =
    useState<PlateBoundaryProperties | null>(null);

  const loadPeriodFeed = useCallback(async (targetPeriod: PeriodKey, forceRefresh: boolean) => {
    if (!forceRefresh) {
      const cached = cacheRef.current[targetPeriod];
      if (cached && Date.now() - cached.cachedAtMs < CACHE_TTL_MS) {
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
          abortControllerRef.current = null;
        }
        inFlightPeriodRef.current = null;
        requestSeqRef.current += 1;

        setRawEarthquakes(cached.earthquakes);
        setExcludedCount(cached.excludedCount);
        setGeneratedAtMs(cached.generatedAtMs);
        setLastFetchedAtMs(cached.lastFetchedAtMs);
        setErrorDetail(null);
        setFetchStatus(cached.earthquakes.length === 0 ? 'empty' : 'success');
        return;
      }
    }

    if (inFlightPeriodRef.current === targetPeriod) {
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    inFlightPeriodRef.current = targetPeriod;
    const requestId = ++requestSeqRef.current;

    setFetchStatus('loading');
    setErrorDetail(null);

    try {
      const response = await fetch(USGS_FEEDS[targetPeriod].url, {
        method: 'GET',
        headers: {
          Accept: 'application/geo+json, application/json',
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} 응답을 받았습니다.`);
      }

      const rawJson: unknown = await response.json();
      const parsed = parseUsgsGeoJson(rawJson);

      if (controller.signal.aborted || requestId !== requestSeqRef.current) {
        return;
      }

      const nowMs = Date.now();
      cacheRef.current[targetPeriod] = {
        earthquakes: parsed.earthquakes,
        excludedCount: parsed.excludedCount,
        generatedAtMs: parsed.generatedAtMs,
        lastFetchedAtMs: nowMs,
        cachedAtMs: nowMs,
      };

      setRawEarthquakes(parsed.earthquakes);
      setExcludedCount(parsed.excludedCount);
      setGeneratedAtMs(parsed.generatedAtMs);
      setLastFetchedAtMs(nowMs);
      setFetchStatus(parsed.earthquakes.length === 0 ? 'empty' : 'success');
    } catch (error) {
      if (controller.signal.aborted || requestId !== requestSeqRef.current) {
        return;
      }

      const message =
        error instanceof Error && error.message
          ? error.message
          : '알 수 없는 네트워크 오류가 발생했습니다.';
      setRawEarthquakes([]);
      setExcludedCount(0);
      setErrorDetail(message);
      setFetchStatus('error');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        inFlightPeriodRef.current = null;
      }
    }
  }, []);

  const loadPlateBoundaries = useCallback(async () => {
    if (isFetchingPlatesRef.current || plateBoundaries.length > 0) {
      return;
    }

    isFetchingPlatesRef.current = true;
    const controller = new AbortController();
    plateAbortRef.current = controller;

    setPlateStatus('loading');
    setPlateError(null);

    try {
      const features = await fetchAllPlateBoundaries(controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      if (features.length === 0) {
        throw new Error('표시할 유효한 판 경계 선형 데이터를 찾지 못했습니다.');
      }
      setPlateBoundaries(features);
      setPlateStatus('success');
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : '판 경계 데이터를 가져오는 중 오류가 발생했습니다.';
      setPlateError(message);
      setPlateStatus('error');
    } finally {
      if (plateAbortRef.current === controller) {
        plateAbortRef.current = null;
        isFetchingPlatesRef.current = false;
      }
    }
  }, [plateBoundaries.length]);

  useEffect(() => {
    void loadPeriodFeed(period, false);
  }, [period, loadPeriodFeed]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      inFlightPeriodRef.current = null;
      if (plateAbortRef.current) {
        plateAbortRef.current.abort();
        plateAbortRef.current = null;
      }
      isFetchingPlatesRef.current = false;
    };
  }, []);

  const filteredEarthquakes = useMemo(() => {
    return rawEarthquakes.filter((eq) => {
      const matchesMagnitude =
        eq.mag === null ? minMagnitude === DEFAULT_MIN_MAGNITUDE : eq.mag >= minMagnitude;
      if (!matchesMagnitude) {
        return false;
      }
      if (depthFilter === 'all') {
        return true;
      }
      return getDepthStyle(eq.depthKm).key === depthFilter;
    });
  }, [rawEarthquakes, minMagnitude, depthFilter]);

  const visibleSelectedEarthquake = useMemo(() => {
    if (!selectedEarthquake) {
      return null;
    }
    return filteredEarthquakes.some((eq) => eq.id === selectedEarthquake.id)
      ? selectedEarthquake
      : null;
  }, [selectedEarthquake, filteredEarthquakes]);

  const visibleSelectedPlateBoundary = useMemo(() => {
    if (!showPlateBoundaries || !selectedPlateBoundary) {
      return null;
    }
    return visiblePlateKinds[selectedPlateBoundary.kind] ? selectedPlateBoundary : null;
  }, [showPlateBoundaries, selectedPlateBoundary, visiblePlateKinds]);

  const handleViewChange = useCallback((nextView: MapViewState) => {
    setViewState(nextView);
  }, []);

  const handleSelectEarthquake = useCallback((eq: EarthquakeFeature) => {
    setSelectedEarthquake(eq);
  }, []);

  const handleSelectPlateBoundary = useCallback((plate: PlateBoundaryProperties) => {
    setSelectedPlateBoundary(plate);
  }, []);

  const handleTogglePlateBoundaries = () => {
    const nextShow = !showPlateBoundaries;
    setShowPlateBoundaries(nextShow);
    if (nextShow && plateBoundaries.length === 0 && !isFetchingPlatesRef.current) {
      void loadPlateBoundaries();
    }
  };

  const handleTogglePlateKind = (kind: PlateBoundaryKind) => {
    setVisiblePlateKinds((prev) => ({
      ...prev,
      [kind]: !prev[kind],
    }));
  };

  const handleResetView = () => {
    mapHandleRef.current?.resetView();
  };

  const handleManualRefresh = () => {
    void loadPeriodFeed(period, true);
  };

  const handleResetFilters = () => {
    setPeriod(DEFAULT_PERIOD);
    setMinMagnitude(DEFAULT_MIN_MAGNITUDE);
    setDepthFilter(DEFAULT_DEPTH_FILTER);
  };

  const currentPeriodLabel = USGS_FEEDS[period].label;
  const currentDepthLabel =
    DEPTH_FILTER_OPTIONS.find((opt) => opt.key === depthFilter)?.label ?? '전체';

  const generatedTimeText = formatKstDateTime(generatedAtMs) ?? '정보 없음';
  const lastFetchedTimeText = formatKstDateTime(lastFetchedAtMs) ?? '수신 기록 없음';
  const safeSelectedUrl = visibleSelectedEarthquake
    ? validateUsgsHttpsUrl(visibleSelectedEarthquake.usgsUrl)
    : null;
  const selectedDepthStyle = visibleSelectedEarthquake
    ? getDepthStyle(visibleSelectedEarthquake.depthKm)
    : null;

  const isDefaultFilters =
    period === DEFAULT_PERIOD &&
    minMagnitude === DEFAULT_MIN_MAGNITUDE &&
    depthFilter === DEFAULT_DEPTH_FILTER;

  const isFilteredEmpty =
    fetchStatus !== 'loading' &&
    fetchStatus !== 'error' &&
    filteredEarthquakes.length === 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <header className="mb-5 sm:mb-6">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm font-medium text-sky-700 mb-1.5">
            <span className="inline-flex items-center gap-1.5">
              <Globe2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>중학교 과학 · 지구과학 탐구</span>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-slate-700">USGS {currentPeriodLabel} · 규모 2.5 이상 자료</span>
          </div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 text-balance">
            지구는 지금 어디서 흔들릴까?
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600 max-w-3xl leading-relaxed">
            USGS에서 공개한 기간별 규모 2.5 이상 지진 자료와 판 경계 참고 레이어를 함께 살펴보며 지진 분포와 판의 경계를 탐구해 보세요.
          </p>
        </header>

        <section
          aria-label="지진 조회 조건 및 판 경계 레이어 설정"
          className="mb-5 bg-white border border-slate-200 rounded-xl shadow-xs p-4 sm:px-5 space-y-4"
        >
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 flex-1">
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700">기간</span>
                <div
                  role="group"
                  aria-label="조회 기간 선택"
                  className="inline-flex w-full rounded-lg bg-slate-100 p-1 gap-1"
                >
                  {PERIOD_OPTIONS.map((key) => {
                    const isActive = period === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setPeriod(key)}
                        aria-pressed={isActive}
                        className={`flex-1 min-h-[36px] px-2.5 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                          isActive
                            ? 'bg-white text-sky-800 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {USGS_FEEDS[key].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="min-magnitude-select"
                  className="block text-xs font-semibold text-slate-700"
                >
                  최소 규모
                </label>
                <select
                  id="min-magnitude-select"
                  value={minMagnitude}
                  onChange={(event) => setMinMagnitude(Number(event.target.value))}
                  className="w-full min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 font-medium focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                >
                  {MIN_MAGNITUDE_OPTIONS.map((mag) => (
                    <option key={mag} value={mag}>
                      규모 {mag.toFixed(1)} 이상
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="depth-filter-select"
                  className="block text-xs font-semibold text-slate-700"
                >
                  깊이
                </label>
                <select
                  id="depth-filter-select"
                  value={depthFilter}
                  onChange={(event) => setDepthFilter(event.target.value as DepthFilterKey)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 font-medium focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                >
                  {DEPTH_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetFilters}
                disabled={isDefaultFilters}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Filter className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>조건 초기화</span>
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={showPlateBoundaries}
                onClick={handleTogglePlateBoundaries}
                className={`inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                  showPlateBoundaries
                    ? 'border-sky-300 bg-sky-50 text-sky-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>판 경계 표시: {showPlateBoundaries ? '켜짐' : '꺼짐'}</span>
              </button>

              <fieldset
                disabled={!showPlateBoundaries}
                aria-label="판 경계 종류별 표시 선택"
                className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${
                  !showPlateBoundaries ? 'opacity-50' : ''
                }`}
              >
                <legend className="sr-only">판 경계 종류별 표시</legend>
                {PLATE_BOUNDARY_KIND_ORDER.map((kind) => {
                  const styleInfo = PLATE_BOUNDARY_STYLES[kind];
                  const checked = visiblePlateKinds[kind];
                  return (
                    <label
                      key={kind}
                      className={`inline-flex items-center gap-1.5 text-xs sm:text-sm select-none ${
                        showPlateBoundaries ? 'cursor-pointer text-slate-800' : 'cursor-not-allowed text-slate-500'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!showPlateBoundaries}
                        onChange={() => handleTogglePlateKind(kind)}
                        className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                      />
                      <svg width="20" height="8" viewBox="0 0 20 8" aria-hidden="true" className="shrink-0">
                        <line
                          x1="1"
                          y1="4"
                          x2="19"
                          y2="4"
                          stroke={styleInfo.color}
                          strokeWidth="2.2"
                          strokeDasharray={styleInfo.dashArray}
                          strokeLinecap="round"
                        />
                      </svg>
                      <span className="whitespace-nowrap">{styleInfo.label}</span>
                    </label>
                  );
                })}
              </fieldset>
            </div>

            <div className="text-xs flex flex-wrap items-center gap-2">
              {plateStatus === 'idle' && (
                <span className="text-slate-500">
                  판 경계는 기본 꺼짐 상태이며, 처음 켤 때 USGS 자료를 불러옵니다.
                </span>
              )}
              {plateStatus === 'loading' && (
                <span className="inline-flex items-center gap-1.5 text-sky-700 font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                  <span>판 경계 자료를 불러오는 중입니다...</span>
                </span>
              )}
              {plateStatus === 'success' && (
                <span className="inline-flex items-center gap-1.5 text-slate-600 font-mono-tabular">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span>판 경계 {plateBoundaries.length}개 구간 보관 중</span>
                </span>
              )}
              {plateStatus === 'error' && (
                <div className="flex flex-wrap items-center gap-2 text-red-700">
                  <span className="inline-flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      판 경계 불러오기 실패 ({plateError ?? '오류'}) · 지진 지도는 계속 사용할 수 있습니다.
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadPlateBoundaries()}
                    className="underline underline-offset-2 font-medium text-red-800 hover:text-red-950 cursor-pointer"
                  >
                    판 경계 다시 시도
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-700">
              <span className="font-semibold text-slate-900">현재 조건</span>
              <span className="font-mono-tabular">
                {currentPeriodLabel} · 규모 {minMagnitude.toFixed(1)} 이상 · 깊이 {currentDepthLabel}
              </span>
            </div>

            <div className="text-slate-700">
              {fetchStatus === 'loading' && (
                <span className="text-sky-700 font-medium">지진 데이터를 불러오는 중입니다...</span>
              )}
              {fetchStatus === 'error' && (
                <span className="text-red-700 font-medium">
                  요청 실패로 지진 개수를 확인할 수 없습니다.
                </span>
              )}
              {fetchStatus !== 'loading' && fetchStatus !== 'error' && (
                <span className="font-mono-tabular">
                  조건에 맞는 지진{' '}
                  <strong className="font-semibold text-slate-900">
                    {filteredEarthquakes.length}건
                  </strong>{' '}
                  <span className="text-xs text-slate-500">
                    (현재 지도 화면 안쪽이 아닌 선택 조건 전체 개수)
                  </span>
                </span>
              )}
            </div>
          </div>

          {isFilteredEmpty && (
            <div
              role="status"
              className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 flex items-center gap-2 text-xs sm:text-sm text-amber-900"
            >
              <Info className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>현재 조건에 맞는 지진이 없습니다. 기간을 늘리거나 최소 규모를 낮춰 보세요.</span>
            </div>
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <section
            aria-label="세계지도 영역"
            className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden flex flex-col"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-white">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-600">
                <span className="font-medium text-slate-800">현재 지도 위치</span>
                <span aria-hidden="true" className="text-slate-300">|</span>
                <span className="font-mono-tabular">
                  {formatLatitude(viewState.lat)} · {formatLongitude(viewState.lng)}
                </span>
                <span aria-hidden="true" className="text-slate-300">|</span>
                <span className="font-mono-tabular">확대 수준 {viewState.zoom}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={fetchStatus === 'loading'}
                  aria-busy={fetchStatus === 'loading'}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-sky-200 bg-sky-600 text-xs sm:text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 shrink-0 ${fetchStatus === 'loading' ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{fetchStatus === 'loading' ? '불러오는 중...' : '데이터 새로고침'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetView}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs sm:text-sm font-medium text-slate-700 hover:bg-sky-50 hover:border-sky-200 hover:text-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>처음 위치로</span>
                </button>
              </div>
            </div>

            <div className="flex-1">
              <WorldMap
                ref={mapHandleRef}
                earthquakes={filteredEarthquakes}
                selectedEarthquakeId={visibleSelectedEarthquake?.id ?? null}
                onSelectEarthquake={handleSelectEarthquake}
                plateBoundaries={plateBoundaries}
                showPlateBoundaries={showPlateBoundaries}
                visiblePlateKinds={visiblePlateKinds}
                onSelectPlateBoundary={handleSelectPlateBoundary}
                onViewChange={handleViewChange}
              />
            </div>
          </section>

          <div className="lg:col-span-4">
            <EarthquakeLegend earthquakes={filteredEarthquakes} />
          </div>
        </div>

        <div className="mt-4 sm:mt-5 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
          <section
            aria-label="지진 데이터 상태 안내"
            className="lg:col-span-6 rounded-xl border border-slate-200 bg-white px-4 sm:px-5 py-4 flex flex-col justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              {fetchStatus === 'loading' && (
                <Loader2
                  className="w-5 h-5 text-sky-700 shrink-0 mt-0.5 animate-spin"
                  aria-hidden="true"
                />
              )}
              {fetchStatus === 'success' && !isFilteredEmpty && (
                <CheckCircle2
                  className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              )}
              {(fetchStatus === 'empty' || isFilteredEmpty) && (
                <Info
                  className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              )}
              {fetchStatus === 'error' && (
                <AlertCircle
                  className="w-5 h-5 text-red-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              )}

              <div className="space-y-1 min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">
                  {fetchStatus === 'loading' && '지진 데이터 상태 · 불러오는 중'}
                  {fetchStatus === 'success' && !isFilteredEmpty && '지진 데이터 상태 · 수신 완료'}
                  {(fetchStatus === 'empty' || isFilteredEmpty) &&
                    '지진 데이터 상태 · 조건 일치 결과 0건'}
                  {fetchStatus === 'error' && '지진 데이터 상태 · 네트워크 요청 실패'}
                </h2>

                {fetchStatus === 'loading' && (
                  <p className="text-sm text-slate-700 leading-relaxed">
                    USGS {currentPeriodLabel} 규모 2.5 이상 지진 자료를 가져오고 있습니다.
                  </p>
                )}

                {fetchStatus !== 'loading' && fetchStatus !== 'error' && !isFilteredEmpty && (
                  <p className="text-sm text-slate-700 leading-relaxed font-mono-tabular">
                    전체 수신 {rawEarthquakes.length}건 중 조건 일치 {filteredEarthquakes.length}건 표시
                    {excludedCount > 0
                      ? ` · 좌표 이상으로 제외된 항목: ${excludedCount}건`
                      : ' · 좌표 이상으로 제외된 항목: 0건'}
                  </p>
                )}

                {isFilteredEmpty && (
                  <p className="text-sm text-amber-900 leading-relaxed">
                    현재 조건에 맞는 지진이 없습니다. 기간을 늘리거나 최소 규모를 낮춰 보세요.
                    {excludedCount > 0
                      ? ` (좌표 이상으로 제외된 항목: ${excludedCount}건)`
                      : ''}
                  </p>
                )}

                {fetchStatus === 'error' && (
                  <div className="space-y-1">
                    <p className="text-sm text-red-800 leading-relaxed">
                      USGS 지진 데이터를 불러오지 못했습니다. 연결 상태를 확인한 뒤 ‘데이터 새로고침’ 버튼을 눌러 다시 시도해 주세요.
                    </p>
                    {errorDetail && (
                      <p className="text-xs text-red-700 break-words">{errorDetail}</p>
                    )}
                  </div>
                )}
              </div>
            </div>

            <dl className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="space-y-0.5">
                <dt className="text-slate-500">USGS 지진 데이터 생성 시각</dt>
                <dd className="text-slate-800 font-medium font-mono-tabular">{generatedTimeText}</dd>
              </div>
              <div className="space-y-0.5">
                <dt className="text-slate-500">앱에서 마지막으로 받은 시각</dt>
                <dd className="text-slate-800 font-medium font-mono-tabular">{lastFetchedTimeText}</dd>
              </div>
            </dl>
          </section>

          <section
            aria-label="선택한 지진 및 판 경계 정보"
            className="lg:col-span-6 rounded-xl border border-slate-200 bg-white px-4 sm:px-5 py-4 space-y-4"
          >
            <div>
              <div className="flex items-center gap-2 mb-2.5">
                <MapPin className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900">선택한 지진 정보</h2>
              </div>

              {!visibleSelectedEarthquake ? (
                <p className="text-sm text-slate-600 leading-relaxed">
                  지도에 표시된 원을 누르면 위치 설명, 규모와 종류, 깊이(km) 및 깊이 구간, 발생 시각(한국시간 KST), USGS 상세 페이지 링크를 볼 수 있습니다.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-sm sm:text-base font-semibold text-slate-900 break-words">
                    {visibleSelectedEarthquake.place ?? '위치 설명 정보 없음'}
                  </p>

                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs sm:text-sm">
                    <div>
                      <dt className="text-slate-500">규모</dt>
                      <dd className="font-medium text-slate-900 font-mono-tabular">
                        {visibleSelectedEarthquake.mag !== null
                          ? visibleSelectedEarthquake.magType !== null
                            ? `${visibleSelectedEarthquake.mag.toFixed(1)} (${visibleSelectedEarthquake.magType})`
                            : visibleSelectedEarthquake.mag.toFixed(1)
                          : visibleSelectedEarthquake.magType !== null
                            ? `값 없음 (종류: ${visibleSelectedEarthquake.magType})`
                            : '값 없음'}
                      </dd>
                    </div>

                    <div>
                      <dt className="text-slate-500">깊이</dt>
                      <dd className="font-medium text-slate-900 font-mono-tabular">
                        {visibleSelectedEarthquake.depthKm !== null
                          ? `${visibleSelectedEarthquake.depthKm.toFixed(1)} km`
                          : '값 없음'}
                        {selectedDepthStyle && (
                          <span className="text-slate-600 font-normal">
                            {' '}
                            ({selectedDepthStyle.label} · {selectedDepthStyle.colorName})
                          </span>
                        )}
                      </dd>
                    </div>

                    {visibleSelectedEarthquake.depthKm !== null &&
                      visibleSelectedEarthquake.depthKm < 0 && (
                        <div className="sm:col-span-2">
                          <p className="text-xs text-slate-500 leading-relaxed">
                            음수 깊이는 0으로 바꾸지 않은 원자료 값이며, 해수면 등 기준면 위치나 깊이 추정값과 관련될 수 있습니다.
                          </p>
                        </div>
                      )}

                    <div className="sm:col-span-2">
                      <dt className="text-slate-500">발생 시각</dt>
                      <dd className="font-medium text-slate-900 font-mono-tabular">
                        {formatKstDateTime(visibleSelectedEarthquake.timeMs) ?? '발생 시각 정보 없음'}
                      </dd>
                    </div>

                    <div className="sm:col-span-2 pt-0.5">
                      <dt className="text-slate-500 mb-0.5">USGS 상세 페이지</dt>
                      <dd>
                        {safeSelectedUrl ? (
                          <a
                            href={safeSelectedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-sky-700 hover:text-sky-900 underline underline-offset-2 font-medium break-all"
                          >
                            <span>USGS 상세 페이지에서 보기</span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="text-slate-600">
                            유효한 USGS 상세 페이지 링크가 없습니다.
                          </span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
            </div>

            {visibleSelectedPlateBoundary && (
              <div className="pt-3 border-t border-slate-200 space-y-1.5">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-slate-900">선택한 판 경계</h3>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:text-sm">
                  <div>
                    <dt className="text-slate-500">경계 종류</dt>
                    <dd className="font-medium text-slate-900">
                      {visibleSelectedPlateBoundary.kindLabel}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">원문 이름(NAME)</dt>
                    <dd className="font-medium text-slate-900 break-words">
                      {visibleSelectedPlateBoundary.rawName ?? '이름 정보 없음'}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pb-6 pt-1 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>지구는 지금 어디서 흔들릴까?</span>
          <span aria-hidden="true">·</span>
          <span>지진 자료: USGS Earthquake Hazards Program</span>
          <span aria-hidden="true">·</span>
          <span>
            판 경계:{' '}
            <a
              href={PLATE_BOUNDARIES_SERVICE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-700 underline underline-offset-2 hover:text-sky-900"
            >
              USGS Tectonic Plate Boundaries
            </a>{' '}
            (원자료 Peter Bird, 2003)
          </span>
        </div>
        <span>
          지도 타일 출처:{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-700 underline underline-offset-2 hover:text-sky-900"
          >
            © OpenStreetMap contributors
          </a>
        </span>
      </footer>
    </div>
  );
}

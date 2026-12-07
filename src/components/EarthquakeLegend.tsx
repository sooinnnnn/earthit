import { ExternalLink } from 'lucide-react';
import { EarthquakeFeature } from '../types/earthquake';
import { DEPTH_CATEGORIES, getMagnitudeRadius } from '../utils/earthquakeStyle';
import {
  PLATE_BOUNDARIES_SERVICE_URL,
  PLATE_BOUNDARY_KIND_ORDER,
  PLATE_BOUNDARY_STYLES,
} from '../utils/plateBoundaryParser';

interface EarthquakeLegendProps {
  earthquakes: EarthquakeFeature[];
}

const MAGNITUDE_SAMPLES = [
  { label: '규모 2.5', mag: 2.5 },
  { label: '규모 4.5', mag: 4.5 },
  { label: '규모 6.5', mag: 6.5 },
  { label: '규모 8.5 이상', mag: 8.5 },
];

export function EarthquakeLegend({ earthquakes }: EarthquakeLegendProps) {
  let maxMagnitude: number | null = null;
  let validMagCount = 0;

  for (const eq of earthquakes) {
    if (eq.mag !== null && Number.isFinite(eq.mag)) {
      validMagCount += 1;
      if (maxMagnitude === null || eq.mag > maxMagnitude) {
        maxMagnitude = eq.mag;
      }
    }
  }

  return (
    <aside
      aria-label="지진 및 판 경계 범례"
      className="bg-white border border-slate-200 rounded-xl shadow-xs p-4 sm:p-5 flex flex-col justify-between gap-4 h-full"
    >
      <div className="space-y-4">
        <section aria-labelledby="legend-depth-heading" className="space-y-2.5">
          <div>
            <h2 id="legend-depth-heading" className="text-sm font-semibold text-slate-900">
              지진 깊이 원 색 범례
            </h2>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              진원 깊이에 따른 구분이며 위험 등급을 뜻하지 않습니다.
            </p>
          </div>

          <ul className="space-y-2">
            {DEPTH_CATEGORIES.map((category) => (
              <li key={category.key} className="flex items-center justify-between gap-3 text-xs sm:text-sm">
                <span className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className="w-3.5 h-3.5 rounded-full shrink-0 border"
                    style={{
                      backgroundColor: category.fillColor,
                      borderColor: category.strokeColor,
                    }}
                  />
                  <span className="text-slate-800 font-medium">{category.label}</span>
                </span>
                <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                  {category.colorName}
                </span>
              </li>
            ))}
          </ul>

          <p className="text-[11px] text-slate-500 leading-relaxed pt-1 border-t border-slate-100">
            원자료의 음수 깊이는 0으로 바꾸지 않고 유지하며, 기준면 위치나 깊이 추정값과 관련될 수 있습니다.
          </p>
        </section>

        <div className="border-t border-slate-200" />

        <section aria-labelledby="legend-mag-heading" className="space-y-2.5">
          <div>
            <h2 id="legend-mag-heading" className="text-sm font-semibold text-slate-900">
              지진 규모 원 크기 범례
            </h2>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              규모 정보가 없으면 ‘값 없음’으로 표시하며 최소 반지름(4px)으로 나타냅니다.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-0.5">
            {MAGNITUDE_SAMPLES.map((sample) => {
              const radius = getMagnitudeRadius(sample.mag);
              const diameter = radius * 2;
              return (
                <div key={sample.label} className="flex items-center gap-2 py-0.5">
                  <div className="w-11 h-11 flex items-center justify-center shrink-0">
                    <span
                      aria-hidden="true"
                      className="rounded-full border border-slate-500 bg-slate-200/70 block"
                      style={{
                        width: `${diameter}px`,
                        height: `${diameter}px`,
                      }}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-800 whitespace-nowrap">
                      {sample.label}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono-tabular">
                      반지름 {radius}px
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">유효한 규모 최댓값</span>
              <span className="font-semibold text-slate-900 font-mono-tabular">
                {maxMagnitude !== null ? `${maxMagnitude.toFixed(1)}` : '값 없음'}
              </span>
            </div>
            {validMagCount > 0 && validMagCount < earthquakes.length && (
              <p className="text-[11px] text-slate-500 font-mono-tabular">
                규모 값 없음 {earthquakes.length - validMagCount}건은 최댓값 계산에서 제외되었습니다.
              </p>
            )}
            <p className="text-xs text-slate-600 leading-relaxed">
              이 원 크기 식은 시각적 비교를 위한 것이며 실제 에너지 비율이나 피해 반경을 뜻하지 않습니다.
            </p>
            <p className="text-xs text-slate-700 leading-relaxed font-medium pt-0.5">
              규모는 지진의 크기를 나타내는 값이고, 진도는 장소에 따라 달라지는 흔들림의 정도입니다.
            </p>
          </div>
        </section>

        <div className="border-t border-slate-200" />

        <section aria-labelledby="legend-plate-heading" className="space-y-2.5">
          <h2 id="legend-plate-heading" className="text-sm font-semibold text-slate-900">
            판 경계 선 범례
          </h2>

          <ul className="space-y-2">
            {PLATE_BOUNDARY_KIND_ORDER.map((kind) => {
              const info = PLATE_BOUNDARY_STYLES[kind];
              return (
                <li key={kind} className="flex items-center justify-between gap-3 text-xs sm:text-sm">
                  <span className="flex items-center gap-2.5 min-w-0">
                    <svg
                      width="32"
                      height="10"
                      viewBox="0 0 32 10"
                      aria-hidden="true"
                      className="shrink-0"
                    >
                      <line
                        x1="1"
                        y1="5"
                        x2="31"
                        y2="5"
                        stroke={info.color}
                        strokeWidth={info.weight + 0.4}
                        strokeDasharray={info.dashArray}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="text-slate-800 font-medium">{info.label}</span>
                  </span>
                  <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                    {info.lineDescription}
                  </span>
                </li>
              );
            })}
          </ul>

          <p className="text-xs text-slate-600 leading-relaxed pt-1 border-t border-slate-100">
            판 경계는 참고 모델입니다. 지진은 판 내부에서도 발생할 수 있으며, 이 지도는 미래 지진을 예측하지 않습니다.
          </p>
        </section>
      </div>

      <div className="pt-3 border-t border-slate-200 text-[11px] text-slate-500 space-y-1">
        <div>
          판 경계 출처: USGS Tectonic Plate Boundaries · 원자료 Peter Bird (2003)
        </div>
        <div>
          <a
            href={PLATE_BOUNDARIES_SERVICE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sky-700 hover:text-sky-900 underline underline-offset-2 font-medium"
          >
            <span>USGS 판 경계 공식 서비스</span>
            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </div>
    </aside>
  );
}

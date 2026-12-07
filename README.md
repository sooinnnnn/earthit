# 지구는 지금 어디서 흔들릴까?

중학교 과학 수업을 위해 제작된 React + Vite 기반 정적 지구과학 탐구 웹앱입니다.  
별도의 서버, 데이터베이스, 로그인, API 키 없이 브라우저에서 공개 USGS 지진·판 경계 데이터를 직접 불러와 세계지도 위에 시각화합니다.

## 앱 목적

- 전 세계에서 최근 발생한 지진의 분포를 세계지도에서 직접 탐색합니다.
- 기간(최근 24시간 · 7일 · 30일), 최소 규모(2.5~7.0), 진원 깊이 조건을 바꿔 가며 지진 발생 양상을 비교합니다.
- 선택적으로 판 경계(수렴 · 발산 · 보존 · 기타·미분류)를 겹쳐 보며 지진대와 판 경계 사이의 관계를 관찰합니다.

## 데이터 출처

- **배경 지도**: [OpenStreetMap](https://www.openstreetmap.org/copyright) 타일 (`© OpenStreetMap contributors`)
- **지진 데이터**: [USGS Earthquake Hazards Program](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) 공개 GeoJSON 피드 (규모 2.5 이상 최근 24시간 / 7일 / 30일)
- **판 경계 데이터**: [USGS Tectonic Plate Boundaries](https://earthquake.usgs.gov/arcgis/rest/services/eq/map_plateboundaries/MapServer) 공개 ArcGIS REST GeoJSON (원자료: Peter Bird, 2003)

## 로컬 개발 및 빌드 명령

```bash
npm install
npm run dev      # 로컬 개발 서버 실행 (http://localhost:3000)
npm run lint     # TypeScript 타입 검사 (tsc --noEmit)
npm run build    # 정적 배포 파일 생성 (dist/)
```

## Netlify 배포 설정

루트의 `netlify.toml`에 다음 설정이 포함되어 있습니다.

- **Build command**: `npm run build`
- **Publish directory**: `dist`
- **환경 변수**: 불필요 (`.env` 파일이나 비밀 키 설정 없이 배포 가능)

한 화면으로 동작하는 정적 사이트이므로 별도의 서버 측 라우팅이나 리다이렉트 규칙을 두지 않았습니다.

## 자료의 한계

- **규모 기준**: USGS 규모 2.5 이상 피드를 사용하므로 규모 2.5 미만의 작은 지진은 포함되지 않으며, 전 세계 모든 미소 지진을 빠짐없이 보여 주지는 않습니다.
- **원 크기 표현**: 지도 위 원의 반지름은 시각적 비교를 위한 식(`Math.max(4, Math.min(22, 4 + (mag - 2.5) * 3))`)을 사용하며, 실제 지진 에너지 비율이나 피해 반경을 뜻하지 않습니다.
- **규모와 진도의 구분**: 규모는 지진 자체의 크기를 나타내는 값이고, 진도는 장소에 따라 달라지는 흔들림의 정도입니다.
- **깊이 표현**: 깊이 구간별 색상은 진원 깊이의 물리적 구분일 뿐 위험 등급을 의미하지 않습니다. 원자료의 음수 깊이는 기준면 위치나 깊이 추정값과 관련된 값으로 0으로 변환하지 않고 유지합니다.
- **판 경계 모델**: 판 경계는 참고 모델이며, 지진은 판 내부에서도 발생할 수 있고 이 지도는 미래의 지진을 예측하지 않습니다.

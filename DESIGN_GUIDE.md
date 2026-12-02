# 틈 (Teum) 공식 디자인 시스템 & 구현 가이드

> **대상 프로덕트:** 서전고 디지털 포털 `틈 (Teum)`  
> **최종 기준 버전:** Apple iOS Liquid Glass + OLED Graphite Dark + 단일 플로팅 Dock (`style.css` / `index.html` / `manifest.json`)  
> **목적:** 어떤 AI 에이전트나 사람(디자이너·개발자)이 작업하더라도 `틈`의 현재 룩앤필, 토큰, 레이아웃, PWA 규격을 100% 동일하게 재현할 수 있도록 정의한 단일 기준 문서(Single Source of Truth)입니다.

---

## 1. 핵심 디자인 철학 & 금지 원칙 (Do & Don't)

### 반드시 지킬 것 (Do)
1. **단 하나의 네비게이션 바**: 모바일·태블릿·PC 전 해상도에서 화면 하단 중앙에 떠 있는 **플로팅 글래스 필 바(`.bottom-nav`) 1개**만 유지합니다. (`홈 · 일정 · 탐색 · 마이` 4탭)
2. **순수 타이포그래피 오프닝**: 상단 고정 바(`.top-bar` sticky/fixed)와 데스크톱 좌측 사이드바를 두지 않습니다. 화면 최상단은 스크롤되는 메타 정보(`서전고 1-1 · 상태`)와 굵은 한글 타이틀(`틈`)로 시작합니다.
3. **프로스트 글래스 깊이감**: 반투명 서피스(`backdrop-filter: blur(24px) saturate(180%)`)와 26px 스쿼클 곡률, 은은한 앰비언트 배경으로 입체감을 만듭니다.
4. **외곽 테두리와 내부 버튼 테두리 분리**: 글래스 카드의 외곽선(`--glass-border`)과 카드 내부 버튼·도트·구분선(`--border`, `--surface-subtle`)은 반드시 다른 토큰을 사용합니다.

### 절대 하지 말 것 (Don't)
* **상단 고정 헤더 / 좌측 사이드바 부활 금지**
* **과거 스타일 회귀 금지**: 베이지/포레스트 그린(`#257A54`) 톤, 칙칙한 남색 다크모드(`#0B0F19`), 그림자 없는 평면 흰 박스 위 알약 배지·`보기` 버튼 남발 금지
* **불필요한 영문/테크 라벨 금지**: `SYS`, `EST`, `VOL`, `STATUS` 같은 장식용 영문 라벨 대신 100% 자연스러운 한국어를 사용합니다.
* **썸네일 이미지 위 배지 금지**: `탐색` 탭의 `84×84` 정사각 썸네일 위에는 말머리 배지나 텍스트를 얹지 않습니다.
* **댓글 · DM UI 추가 금지**: 학생 반응은 `❤️ 공감`과 `🔖 보관`만 제공합니다.

---

## 2. 컬러 토큰 & 라이트/다크 모드 명세

모든 색상은 `:root`에서 CSS `light-dark(라이트값, 다크값)`로 선언하며, `<meta name="color-scheme" content="light dark">`와 연동됩니다.

### 2.1 핵심 토큰 테이블

| CSS 변수 | 라이트 모드 | 다크 모드 (OLED 그라파이트) | 용도 |
| :--- | :--- | :--- | :--- |
| `--accent` | `#007AFF` | `#0A84FF` | 활성 탭, 주요 CTA, 강조 텍스트 |
| `--accent-fg` | `#FFFFFF` | `#FFFFFF` | 강조 버튼 위 텍스트 |
| `--accent-weak` | `rgba(0, 122, 255, 0.12)` | `rgba(10, 132, 255, 0.2)` | 활성 탭/칩 배경, 보조 액션 버튼 |
| `--bg` | `#EEF3FA` | `#050507` | 기본 캔버스 폴백 배경 |
| `--surface` | `rgba(255, 255, 255, 0.72)` | `rgba(28, 28, 32, 0.76)` | 글래스 카드·위젯 기본 배경 |
| `--surface-solid` | `#FFFFFF` | `#141416` | 불투명 폴백 서피스 |
| `--surface-subtle` | `rgba(255, 255, 255, 0.5)` | `rgba(255, 255, 255, 0.07)` | 보조 서피스·인풋·리스트 hover 배경 |
| `--text` | `#111827` | `#F5F5F7` | 기본 본문 및 제목 |
| `--text-muted` | `#64748B` | `#8E8E93` | 메타 정보, 부제목, 비활성 탭 |
| `--border` | `rgba(255, 255, 255, 0.85)` | `rgba(255, 255, 255, 0.09)` | 글래스 카드·Dock·시트 외곽 1px 하이라이트 및 기본 테두리 |
| `--border-hairline` | `rgba(15, 23, 42, 0.06)` | `rgba(255, 255, 255, 0.08)` | 리스트 행 구분선 |
| `--chip-bg` | `rgba(255, 255, 255, 0.56)` | `rgba(255, 255, 255, 0.09)` | 필터 칩·비활성 배지 배경 |
| `--warn-text` | `#FF3B30` | `#FF453A` | 임박 D-Day / 경고 텍스트 |
| `--live-text` | `#007AFF` | `#38BDF8` | 진행 중 상태 텍스트 |
| `--shadow` | `0 12px 32px rgba(15, 23, 42, 0.06)` | `0 12px 32px rgba(0, 0, 0, 0.55)` | 카드 깊이감 그림자 |

### 2.2 앰비언트 배경 그라데이션 & `light-dark()` 주의사항

> [!IMPORTANT]
> CSS `light-dark()` 함수는 **단일 `<color>` 값만** 허용합니다. `linear-gradient(...)`나 `box-shadow` 전체를 `light-dark()`로 감싸면 브라우저가 무효 처리하므로, 반드시 **그라데이션/그림자 내부의 색상 인자만** `light-dark(color1, color2)`로 감싸야 합니다.

```css
html, body {
  background-color: var(--bg);
  background-image:
    radial-gradient(at 15% 10%, light-dark(rgba(186, 214, 255, 0.55), rgba(56, 189, 248, 0.08)) 0px, transparent 52%),
    radial-gradient(at 88% 18%, light-dark(rgba(216, 208, 255, 0.45), rgba(255, 255, 255, 0.04)) 0px, transparent 48%),
    linear-gradient(180deg, light-dark(#F3F6FB, #050507) 0%, light-dark(#E7EFF9, #0B0B0E) 55%, light-dark(#EFF3FA, #08080A) 100%);
  background-attachment: fixed;
}
```

* 다크모드 배경에 남색(`#0B0F19` 등)이나 보라색을 섞지 않습니다. 순수 뉴트럴 OLED 블랙/그라파이트(`#050507` ~ `#0B0B0E`)를 유지합니다.
* `scrollbar-color`에는 트랜지션/애니메이션을 걸지 않습니다.

---

## 3. 타이포그래피 & 형태(Shape) 규격

* **폰트 스택**: `"Pretendard Variable", "Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", -apple-system, BlinkMacSystemFont, system-ui, sans-serif`
* **숫자 정렬**: `font-variant-numeric: tabular-nums` 전역 적용 (시간표, D-Day, 칼로리, 회계 금액)
* **기본 행간**: `line-height: 1.5`
* **오프닝 타이틀 (`.brand-mark`)**: `2rem`, `font-weight: 800`, `letter-spacing: -0.04em`, `line-height: 1.1`
* **메타 라인 (`.school-pill`, `.live-status-pill`)**: `0.82rem`, `font-weight: 500`, `color: var(--text-muted)`, 배경·테두리 없는 텍스트 형태

### 곡률 & 블러 규격
| 컴포넌트 | `border-radius` | `backdrop-filter` | 비고 |
| :--- | :--- | :--- | :--- |
| 위젯/아카이브 카드 (`.widget-card` 등) | `26px` | `blur(24px) saturate(180%)` | `padding: 20px`, `border: 1px solid var(--glass-border)` |
| 하단 플로팅 Dock (`.bottom-nav`) | `9999px` | `blur(28px) saturate(190%)` | `height: 64px`, `padding: 6px 10px` |
| 바텀 시트 (`.sheet-inner`) | `28px 28px 0 0` | `blur(32px) saturate(180%)` | 백드롭: `blur(8px)` |
| 칩 / 배지 / 활성 탭 버튼 | `9999px` | — | 눌림 피드백: `transform: scale(0.988)` (카드), `0.96` (탭 버튼) |

---

## 4. 레이아웃 & 반응형 브레이크포인트

전 해상도에서 좌측 사이드바 없이 **중앙 정렬 `.app-shell` + 하단 플로팅 Dock** 구조를 유지합니다.

| 구간 | `.app-shell` 최대 폭 | 하단 여백 | 피드 그리드 / Dock 폭 |
| :--- | :--- | :--- | :--- |
| **모바일** (`< 720px`) | `480px` | `108px` | 1열 (일부 벤토 2열) / Dock `calc(100% - 32px)`, `max-width: 420px` |
| **태블릿** (`720px ~ 1023px`) | `840px` | `112px` | 2열 / Dock `max-width: 440px` |
| **PC / 가로 태블릿** (`1024px+`) | `1140px` | `116px` | 3열 (`repeat(3, minmax(0, 1fr))`) / Dock `max-width: 440px`, `bottom: 20px` |

* `.bottom-nav` 내부의 `.nav-sub-group`은 전 해상도에서 `display: none`을 유지해 4개 탭(`홈`, `일정`, `탐색`, `마이`)이 1줄(`grid-template-columns: repeat(4, 1fr)`)에서 밀리지 않도록 합니다.

---

## 5. PWA · 타이틀바 · 앱 아이콘 규격

### 5.1 창 타이틀바 색상 (배경 일체화)
데스크톱/모바일 PWA 실행 시 상단 창 프레임이 튀는 원색(초록/파랑)이 되지 않도록 **캔버스 배경색과 동일하게** 맞춥니다.

* `manifest.json`: `"background_color": "#F3F6FB"`, `"theme_color": "#F3F6FB"`
* `index.html`:
  ```html
  <meta name="theme-color" content="#F3F6FB" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#050507" media="(prefers-color-scheme: dark)">
  ```
* `app.js`에서 런타임에 `theme-color`를 포인트 컬러(`--accent`)로 덮어쓰지 않습니다.

### 5.2 앱 아이콘 디자인 & 파일 규격
* **심볼 컨셉**: Things 3 스타일의 겹쳐진 카드 위젯(앞: 순백 + 딥 차콜 `'틈'`, 뒤: `#007AFF` 블루 레이어) + 카드를 감싸는 블루 오르빗 궤도 + 우상단 4각 별 포인트 (`#F3F6FA` 오프화이트 배경)
* **필수 출력 파일 (`assets/icons/`)**:
  * `icon-192.png` (192×192)
  * `icon-512.png` (512×512)
  * `icon-maskable-512.png` (512×512, 사방 8% 안전 여백 패딩)
  * `apple-touch-icon.png` (180×180)
* **캐시 버스트 규칙**: 아이콘 또는 CSS 변경 시 `index.html`(`?v=`), `manifest.json` 아이콘 URL(`?v=`), `sw.js`(`CACHE_NAME = 'teum-shell-vXX'`)를 함께 올려 구버전 캐시를 즉시 무효화합니다.

---

## 6. 관련 핵심 파일
* [index.html](file:///c:/왕관의%20무게/index.html) — 시맨틱 셸, 테마 메타, 4탭 네비, `#halfSheet` / `#fullSheet`
* [style.css](file:///c:/왕관의%20무게/style.css) — `:root` 토큰 및 하단 `Apple iOS Liquid Glass Widget Theme` 섹션
* [config.json](file:///c:/왕관의%20무게/config.json) — `siteTitle: "틈"`, `accentColor: "#007AFF"`
* [manifest.json](file:///c:/왕관의%20무게/manifest.json) & [sw.js](file:///c:/왕관의%20무게/sw.js) — PWA 매니페스트 및 오프라인 셸 캐시

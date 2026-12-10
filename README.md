# VOID PARCEL

검은 심해 지도 위에서 흔적을 그려 빈 공간을 점령하는 한 화면 WebGL 아케이드 게임. 고전 땅따먹기 규칙에서 영감을 받은 독자적인 구현입니다. [브라우저에서 플레이](https://jhl-labs.github.io/dodge/)

- 바닐라 HTML/CSS/ES modules, 빌드 없는 정적 사이트
- 게임 엔진은 DOM/WebGL 없이 분리 — `node --test`로 검증
- 렌더러는 WebGL 셰이더와 버퍼로 보드·적을 실제로 그림

## 게임 방법

- 외곽 청록 안전 지대에서 시작합니다.
- 이동: **방향키 / WASD** (모바일은 화면 방향 버튼)
- 빈 공간에 흔적을 그리고 **안전 지대로 돌아오면**, 적이 없는 연결 영역을 flood fill로 점령합니다.
- 적이 흔적이나 그리는 중인 플레이어를 건드리면 목숨을 잃습니다.
- 보드의 **75% 이상**을 점령하면 다음 스테이지 (보드·적·속도 증가, 점수 보너스).
- `Space`로 시작하거나 일시정지합니다. `RESTART`로 다시 시작하며, 최고 점수는 현재 브라우저에 저장됩니다.

## 로컬 구동

정적 사이트이므로 아무 정적 서버로 루트를 서빙하면 됩니다. (ES modules은 `file://` 직접 열기 불가)

```bash
python3 -m http.server 8000
# http://localhost:8000/ 접속
```

단위 테스트 (게임 엔진, DOM/WebGL 불필요):

```bash
npm test
```

## GitHub Pages 게시 (main 루트)

1. 저장소를 GitHub에 push합니다 (최상위에 `index.html`이 있으므로 루트 게시로 충분).
2. 저장소 **Settings → Pages**에서 Source를 `Deploy from a branch`, Branch `main` / `/ (root)`로 설정합니다.
3. 사이트는 `https://<user>.github.io/<repo>/` 하위 경로에서 서빙됩니다. 이 게임은 모든 참조를 상대 경로(`./src/...`, `./styles.css`)로 쓰고 캔버스 크기도 CSS 컨테이너 기반이라 하위 경로에서 그대로 동작합니다.
4. WebGL 미지원·컨텍스트 유실 시 화면 안내 문구가 표시됩니다.

파일 구성:

```
index.html        실행 진입점 (상대 경로만 사용)
styles.css        심해 지도 테마 레이아웃 (좌 보드 / 우 HUD, 모바일 1열)
src/engine.js     순수 게임 엔진 (격자, 흔적, flood fill, 적, 목숨, 스테이지)
src/renderer.js   WebGL 렌더러 (셰이더 + 버퍼)
src/main.js       입력·게임 루프·HUD·시작/일시정지/재시작 흐름
test/engine.test.js  node --test 단위 테스트
```

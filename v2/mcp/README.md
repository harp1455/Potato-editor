# Pote 로컬 MCP

PC에서 실행 중인 포테 스튜디오 2.0 작업을 AI에 연결합니다. 이 브랜치에서 빌드한 앱이 필요합니다. 기존 설치판과 HTML판은 작업 보관 위치가 다를 수 있습니다. 먼저 작업 백업 ZIP을 만들어 두세요.

## 시작

1. Node.js 24 LTS와 Python 3을 설치합니다. 저장소의 `v2`에서 `npm ci`, `npm run build`를 실행합니다. `dist/v2/index.html`을 PC 브라우저로 엽니다.
2. `v2/mcp`에서 `npm ci --ignore-scripts`를 한 번 실행합니다. stdio 설정은 아래 두 명령 중 사용하는 쪽만 등록합니다. 실제 경로로 바꾸세요.

```powershell
codex mcp add pote -- node "C:\Potato-editor\v2\mcp\server.mjs"
claude mcp add --scope user --transport stdio pote -- node "C:\Potato-editor\v2\mcp\server.mjs"
```

3. AI 클라이언트를 다시 열고 “pote_connect를 호출해서 일회용 코드를 보여줘”라고 요청합니다. 설정(Ctrl+,) → AI 연결(MCP)에 3분 안에 붙여넣습니다.
4. “현재 보관함을 보고 그림 세 장으로 2초씩 영상을 만들어 줘. 첫 장면에는 줌인을 넣고 1초 지점을 보여줘.”처럼 요청합니다. 앱에서 작업마다 확인합니다. 작업 창을 전면에 두세요.

## 도구

- `pote_get_project`, `pote_list_assets`, `pote_get_canvas`, `pote_timeline`은 현재 작업과 대상 ID를 조회합니다. 목록은 offset과 limit으로 나눕니다.
- `pote_adjust`로 그림판 전체 색을 조절하고 `pote_edit_layer`로 위치·표시·불투명도를 바꿉니다. 내장 보정 프리셋은 기존 전체 보정을 교체합니다.
- `pote_add_scenes`, `pote_camera`, `pote_add_text`는 정지 그림 추가, 장면 이동 효과, 글자 프리셋을 지원합니다. 카메라는 기본 화면 움직임만 지원합니다. 각 편집은 앱의 기존 실행 취소 기록에 남습니다.
- `pote_preview`, `pote_frame`은 승인한 그림판이나 영상 프레임을 최대 1024px JPEG로 보냅니다. 투명 부분은 검게 보일 수 있습니다.
- `pote_disconnect` 또는 앱 설정에서 끊습니다. 다시 연결할 때 새 코드가 필요합니다.

## 범위와 검사

MCP는 stdio이며 앱과 서버 사이에 127.0.0.1 포트 47831을 사용합니다. 한 앱당 AI 세션 하나만 사용하세요. 다른 AI로 옮길 때 먼저 끊습니다. 연결 중 작업 이름, 레이어, 보관함 이름, 영상 글자가 AI에 노출됩니다. 임의 경로 읽기, 덮어쓰기, 자동 검열, 렌더링 파일 저장, R2 업로드는 제공하지 않습니다. MCP 요청은 45초 뒤 만료됩니다. 시간 초과가 발생하면 작업 상태를 확인하세요.

`v2/mcp`에서 `npm test`로 MCP 연결, 인증 실패, 요청 중복, 연결 해제와 새 코드 발급을 확인합니다. 브라우저 통합 검사는 위 앱 빌드 후 같은 폴더에서 `npm install --no-save --package-lock=false playwright`, `npx playwright install chromium`, `node browser.cjs` 순서로 진행합니다. 기존 Chromium을 쓰려면 CHROMIUM 환경 변수에 실행 파일 경로를 지정할 수 있습니다.

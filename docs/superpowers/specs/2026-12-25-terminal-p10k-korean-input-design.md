# 터미널: powerlevel10k 아이콘과 한글 입력

## 의도

oh-my-zsh + powerlevel10k를 쓰는 서버에 접속하면 프롬프트 아이콘이 깨지고, 한글 입력이 정상적으로 되지 않는다(초성만 입력됨). 둘 다 사용자가 따로 설정하지 않아도 제대로 동작해야 한다.

## 목표 / 비목표

- 목표
  - Nerd Font를 설치하지 않은 사용자에게도 p10k 아이콘이 보인다.
  - macOS에서 한글(두벌식)을 치면 완성된 글자가 그대로 서버에 전달된다.
  - macOS에서 ⌥←/⌥→는 단어 단위로, ⌘←/⌘→는 줄의 처음/끝으로 커서를 옮긴다.
- 비목표
  - 글꼴 선택 설정 화면.
  - 본문 글꼴 변경. 지금의 `ui-monospace, "SF Mono", …`를 유지한다.
  - 서버 로케일(`LANG`) 전송. 한글 표시는 정상임을 사용자가 확인했다.
- 실패로 보는 경우
  - 영문 입력, 붙여넣기, Enter, 단축키, 일본어·중국어 IME가 달라진다.

## 현재 상태

- `src/domain/ssh/hooks/useTerminal.ts:69`: 글꼴 목록에 Nerd Font 글리프를 가진 글꼴이 없다. 앱에 내장된 글꼴도 없다.
- 입력 경로는 `terminal.onData` → `createInputQueue` → `writeTerminal` → Rust `sessions.write`이고, 한글을 가로채거나 자르는 코드는 없다.
- xterm.js 6.0.0의 `CompositionHelper`는 `compositionstart/update/end` 이벤트에 의존한다. WebKit에는 macOS에서 한글 조합 이벤트가 제대로 발생하지 않는다는 보고가 있다(WebKit Bug 274700). 이것이 원인이라는 것은 아직 추정이다.

## 접근

### 아이콘

| 방법 | 대가 | 결정 |
|---|---|---|
| A. `Symbols Nerd Font Mono` 내장, 글꼴 목록 맨 뒤에 추가 | 앱 약 2MB 증가 | **선택(사용자)** |
| B. `MesloLGS NF` 전체 내장 | 약 10MB, 본문 글자 모양이 바뀜 | 탈락 |
| C. 사용자가 설치한 Nerd Font + 글꼴 설정 | 미설치 사용자는 그대로 깨짐 | 탈락 |

### 한글 입력

| 방법 | 대가 | 결정 |
|---|---|---|
| A. 재현해서 원인을 확정한 뒤 `useTerminal`에서 보정 | 사용자가 한글을 직접 쳐 줘야 함 | **선택(사용자)** |
| B. xterm.js 버전 변경 | 의존성 변경, 고쳐졌다는 근거 없음 | 탈락 |
| C. 별도 입력창 | 사용감이 달라지고 작업량이 큼 | 탈락 |

## 설계

### 아이콘

- `SymbolsNerdFontMono-Regular.ttf`(MIT)를 `src/assets/fonts/`에 두고 라이선스 파일을 함께 둔다. (위치는 구현자의 판단)
- `src/app/globals.css`에 `@font-face`를 추가한다.
- `useTerminal.ts`의 `fontFamily` 끝, `monospace` 앞에 `"Symbols Nerd Font Mono"`를 넣는다.
- xterm은 글꼴이 로드되기 전에 글자 폭을 잰다. 터미널을 열기 전에 `document.fonts.load(...)`를 기다리거나, 로드된 뒤 다시 맞춘다.
- 적용 후 실제 p10k 서버에서 프롬프트 줄이 밀리면, 글자 폭 보정(`@xterm/addon-unicode11`)을 사용자에게 따로 승인받는다. 이번 범위에는 없다.

> **구현 중 변경 (2026-12-25):** `Symbols Nerd Font Mono`는 글리프 폭이 1em이라 0.6em인 터미널 한 칸에서 반이 가려졌다. powerlevel10k 권장 글꼴 `MesloLGS NF` Regular(폭 0.6em, 약 2.6MB)를 같은 자리(대체 글꼴)에 넣었다. 본문 글꼴은 그대로다. 사용자가 화면에서 확인했다.

### 한글 입력

> **확정된 원인 (2026-12-25):** macOS WebKit은 한글에 조합 이벤트를 보내지 않는다. 음절은 `input`의 `insertText`로 시작해 `insertReplacementText`로 제자리에서 바뀌는데, xterm.js는 뒤쪽을 무시한다. 보정은 한글 `input`만 가로채 바꿔치기를 "백스페이스 + 새 글자"로 보낸다(`src/utils/hangulInput.ts`). 줄 편집을 하지 않는 프로그램(vim 일반 모드)은 그 백스페이스를 키로 받는다.

1. 개발 빌드에서 xterm 입력창의 `keydown` / `composition*` / `beforeinput` / `input` 이벤트와 `onData`로 나가는 값을 임시로 기록한다. 사용자가 `한글 테스트`를 입력하고, 그 기록으로 원인을 확정한다. 임시 기록 코드는 커밋하지 않는다.
2. 원인에 맞는 보정을 순수 함수로 `src/utils/`에 두고(이벤트 순서 → 전송할 문자열), `useTerminal`에서 xterm 입력창에 연결한다.
3. 1에서 기록한 이벤트 순서를 그대로 `node:test` 입력으로 써서, `한글 테스트`가 한 번씩만 전송되는지 검증한다.
4. 기록 결과가 WebKit 조합 이벤트 문제가 아니면, 구현 전에 사용자에게 알리고 방향을 다시 정한다.

### macOS 커서 이동 키 (추가 요청)

- 현재: xterm.js 6은 ⌥←/→에 `ESC[1;3D` / `ESC[1;3C`를 보내는데 zsh·bash 기본 키맵은 이를 단어 이동으로 묶지 않는다. ⌘←/→는 아무것도 보내지 않는다.
- 변경: macOS에서만, 다른 조합키 없이 눌렀을 때 아래를 보낸다. 셸의 기본(emacs) 키맵이 그대로 알아듣는 값이라 서버 설정이 필요 없다. iTerm2의 "Natural Text Editing"과 같은 방식이다.

  | 키 | 전송 | 셸 동작 |
  |---|---|---|
  | ⌥← | `ESC b` | 한 단어 뒤로 |
  | ⌥→ | `ESC f` | 한 단어 앞으로 |
  | ⌘← | `Ctrl-A` (`\x01`) | 줄의 처음 |
  | ⌘→ | `Ctrl-E` (`\x05`) | 줄의 끝 |

- 방법: `term.attachCustomKeyEventHandler`에서 매핑된 키면 `term.input(...)`으로 보내고 xterm의 기본 처리를 막는다. 매핑은 `src/utils/terminalInput.ts`의 순수 함수로 둔다.
- 다른 방법과 탈락 이유: 서버의 `.zshrc`에 `bindkey`를 넣는 방법은 서버마다 설정해야 해서 탈락. 설정 화면에서 바꿀 수 있는 단축키로 만드는 방법은 요청에 없어 탈락.
- 알려진 한계(구현자의 판단): 셸이 아닌 프로그램도 같은 값을 받는다. vim 일반 모드에서 ⌥←는 `b`(단어 뒤로)로 동작하지만 ⌘←의 `Ctrl-A`는 숫자 증가다. iTerm2도 같다.
- 사용자가 설정에서 같은 키를 앱 단축키로 지정하면 앱 단축키가 우선한다(`useShortcuts`가 먼저 가로챈다). Windows는 바꾸지 않는다.

## 검증

- `docs/agents/testing.md`의 다섯 가지 검사.
- 개발 빌드에서 직접 확인: p10k 서버의 아이콘, 한글·영문 입력, 붙여넣기, 라이트/다크.

## 구현자에게 남긴 것

- 글꼴 파일 위치와 `@font-face` 세부.
- 한글 보정의 구체적인 형태(1의 기록에 따라 정한다).

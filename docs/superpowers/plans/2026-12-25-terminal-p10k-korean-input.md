# 터미널 p10k 아이콘 · 한글 입력 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** powerlevel10k 프롬프트 아이콘이 Nerd Font 설치 없이 보이고, macOS에서 한글 입력이 완성된 글자로 서버에 전달되며, ⌥/⌘+좌우 방향키로 단어·줄 단위 커서 이동이 된다.

**Architecture:** 아이콘 전용 글꼴 한 개를 앱에 내장해 터미널 글꼴 목록의 마지막 대체 글꼴로 쓴다. 한글 입력은 개발 빌드에서 실제 이벤트를 기록해 원인을 확정한 뒤, 순수 함수 보정을 `useTerminal`에서 xterm 입력창에 연결한다.

**Tech Stack:** `@xterm/xterm` 6.0.0, Tailwind 4 `globals.css`, Vite, `node:test`. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-25-terminal-p10k-korean-input-design.md`

> **실행 기록 (2026-12-25):** Task 1의 글꼴은 `MesloLGS NF` Regular로 바뀌었고, 로드 후 다시 맞추는 Step 4는 효과가 없어 제거했다. Task 3의 함수는 `createHangulInput`이다. 이유는 설계 문서의 "구현 중 변경"과 "확정된 원인"에 있다.

## Global Constraints

- `package.json` / `Cargo.toml` 의존성을 바꾸지 않는다. `@xterm/addon-unicode11`이 필요해 보이면 멈추고 사용자에게 묻는다.
- 본문 글꼴 목록 `ui-monospace, "SF Mono", Menlo, "Cascadia Mono", Consolas`는 순서 그대로 둔다.
- 글꼴 설정 UI, `LANG` 전송은 만들지 않는다.
- 코드 식별자와 주석은 영어. 사용자에게 보이는 새 문구는 없다.
- `node`/`yarn`은 mise로 실행한다. 앱 실행은 `yarn dotenv -e .env.development.local -- yarn tauri dev`.
- 커밋 메시지는 `<prefix>: <subject>`.

## Review Focus

1. 글꼴 로드가 실패하거나 늦을 때: 터미널은 그대로 열리고 입력이 막히지 않아야 한다. (Task 1 Step 4)
2. 한글 조합 중 Enter: 조합 중인 글자가 먼저 전송되고 그 뒤에 `\r`이 한 번 전송된다. (Task 3 테스트)
3. 한글 조합 중 Backspace: 자모 하나만 지워지고 서버로 `DEL`이 잘못 나가지 않는다. (Task 3 테스트)
4. 한글 뒤에 바로 영문·숫자·공백: 글자가 중복되거나 빠지지 않는다. (Task 3 테스트)
5. 일본어·중국어 IME와 붙여넣기: 동작이 전과 같다. (Task 3 Step 6 수동 확인)

---

### Task 1: 아이콘 전용 글꼴 내장

**Files:**
- Create: `src/assets/fonts/SymbolsNerdFontMono-Regular.ttf`
- Create: `src/assets/fonts/LICENSE-NerdFonts.txt`
- Modify: `src/app/globals.css` (`@theme` 블록 앞에 `@font-face`)
- Modify: `src/domain/ssh/hooks/useTerminal.ts:66-81`

**Interfaces:**
- Produces: CSS 글꼴 이름 `"Symbols Nerd Font Mono"`.

- [ ] **Step 1: 글꼴 받기**

Nerd Fonts 최신 릴리스의 `NerdFontsSymbolsOnly.zip`(`github.com/ryanoasis/nerd-fonts/releases/latest`)을 scratchpad에 받아 `SymbolsNerdFontMono-Regular.ttf`와 `LICENSE`만 위 경로로 복사한다. 다른 파일은 넣지 않는다.

확인: `ls -la src/assets/fonts` → ttf 약 2MB, 라이선스 파일 1개.

- [ ] **Step 2: `@font-face` 추가**

```css
@font-face {
  font-family: 'Symbols Nerd Font Mono';
  src: url('../assets/fonts/SymbolsNerdFontMono-Regular.ttf') format('truetype');
  font-display: block;
}
```

- [ ] **Step 3: 글꼴 목록에 추가**

`useTerminal.ts`의 `fontFamily`를 다음으로 바꾼다.

```ts
fontFamily: 'ui-monospace, "SF Mono", Menlo, "Cascadia Mono", Consolas, "Symbols Nerd Font Mono", monospace',
```

- [ ] **Step 4: 로드 후 다시 맞추기**

xterm은 `open()` 때 글자 폭을 잰다. 같은 effect에서 `document.fonts.load('13px "Symbols Nerd Font Mono"')`가 끝나면(성공·실패 모두) `fit.fit()`을 한 번 더 부른다. effect 정리 후에는 부르지 않는다(기존 `frame` 패턴처럼 플래그로 막는다). 터미널을 여는 것은 로드를 기다리지 않는다.

- [ ] **Step 5: 화면 확인**

개발 빌드로 띄워 아무 서버에 접속한 뒤 실행:

```bash
printf '\ue0b0 \ue0b2 \uf115 \uf126 \uf313 \ue725\n'
```

기대: 네모(□)나 물음표 없이 6개 글리프가 각각 한 칸 폭으로 보인다. 라이트/다크 모두 확인.

- [ ] **Step 6: 검사 후 커밋**

Run: `yarn typecheck && yarn lint && yarn test` → 모두 통과.

```bash
git add src/assets/fonts src/app/globals.css src/domain/ssh/hooks/useTerminal.ts
git commit -m "feat: bundle a symbols font for prompt icons in the terminal"
```

---

### Task 2: 한글 입력 재현과 원인 확정 (사용자 참여)

**Files:**
- 임시 수정: `src/domain/ssh/hooks/useTerminal.ts` (커밋하지 않음)

**Interfaces:**
- Produces: 기록된 이벤트 순서(Task 3의 테스트 입력)와 확정된 원인.

- [ ] **Step 1: 임시 기록 코드**

첫 번째 effect에서 `term.textarea`에 `keydown`, `compositionstart`, `compositionupdate`, `compositionend`, `beforeinput`, `input` 리스너를 capture로 달고, 각 이벤트의 `type`, `keyCode`, `isComposing`, `inputType`, `data`, 그 시점의 `textarea.value`를 `console.log`로 남긴다. `terminal.onData`가 내보내는 문자열도 같은 형식으로 남긴다.

- [ ] **Step 2: 사용자가 입력**

개발 빌드를 띄우고 사용자에게 다음을 순서대로 입력해 달라고 한다: `한글 테스트` Enter, `가나` Backspace 한 번 `다` Enter, `한a1 ` Enter. 웹 인스펙터 콘솔의 기록을 받는다.

- [ ] **Step 3: 원인 확정**

기록에서 (a) 조합 이벤트가 발생하는지, (b) `onData`로 무엇이 나갔는지, (c) 기대 문자열과 어디서 달라지는지를 한 문단으로 정리한다.

- [ ] **Step 4: 관문**

- 원인이 "조합 이벤트 없이 `input`/`beforeinput`만 온다" 또는 "조합 이벤트 순서가 xterm의 가정과 다르다"이면 Task 3으로 간다.
- 그 밖의 원인(예: 서버 쪽, 다른 코드의 포커스 이동)이면 **멈추고** 사용자에게 기록과 함께 알린다.

- [ ] **Step 5: 임시 코드 제거**

Run: `git diff --stat` → 변경 없음.

---

### Task 3: 한글 조합 보정

**Files:**
- Create: `src/utils/imeInput.ts`
- Create: `src/utils/imeInput.test.ts`
- Modify: `src/domain/ssh/hooks/useTerminal.ts` (두 번째 effect의 `terminal.onData` 주변)

**Interfaces:**
- Consumes: Task 2의 이벤트 기록.
- Produces: `createImeInput(emit: (text: string) => void)` — xterm 입력창 이벤트를 받아 서버로 보낼 완성 문자열만 `emit`한다. 반환 객체의 메서드 이름과 인자는 Task 2에서 실제로 필요하다고 확인된 이벤트만 갖는다(예: `beforeInput(inputType, data)`, `keyDown(keyCode)`). DOM 타입에 의존하지 않고 원시 값만 받는다(`node --test`에서 돌아야 한다).

- [ ] **Step 1: 실패하는 테스트 작성**

Task 2에서 기록한 이벤트 순서를 그대로 배열로 옮겨 재생하고, `emit`된 문자열을 이어 붙여 검증한다.

```ts
test('sends each composed syllable once', () => { /* 기록: 한글 테스트 + Enter */ assert.equal(sent, '한글 테스트\r'); });
test('backspace removes one jamo and sends no DEL while composing', () => { /* 기록: 가나 ⌫ 다 + Enter */ assert.equal(sent, '가ㄴ다\r'); });
test('latin, digit and space after hangul are not duplicated or dropped', () => { /* 기록: 한a1␠ + Enter */ assert.equal(sent, '한a1 \r'); });
test('plain latin typing passes through unchanged', () => { assert.equal(sent, 'ls -al\r'); });
```

두 번째 테스트의 기대값은 macOS 두벌식의 실제 결과(Task 2 기록에서 화면에 남은 문자열)로 맞춘다.

- [ ] **Step 2: 실패 확인**

Run: `yarn test` → `imeInput.test.ts`가 "createImeInput is not a function"류로 실패.

- [ ] **Step 3: `createImeInput` 구현**

조합 중인 문자열을 내부에 들고 있다가 확정되는 시점(다음 음절 시작, 비조합 키, Enter)에만 `emit`한다. 확정 판단은 Task 2에서 확인한 이벤트에만 근거한다.

- [ ] **Step 4: 통과 확인**

Run: `yarn test` → 전부 통과.

- [ ] **Step 5: `useTerminal`에 연결**

xterm 입력창(`terminal.textarea`)에 필요한 리스너를 capture로 달아 `createImeInput`으로 넘기고, 보정이 처리한 이벤트는 xterm이 다시 처리하지 않게 한다. `emit`은 기존 `send`(`createInputQueue`)로 보내고 `typedAt`도 갱신한다. effect 정리 때 리스너를 뗀다. 붙여넣기(`term.paste`)와 `run` 경로는 건드리지 않는다.

- [ ] **Step 6: 직접 확인**

개발 빌드에서 사용자와 함께: `한글 테스트`, 조합 중 Enter, 조합 중 Backspace, 한글 뒤 영문·숫자, 영문만 입력, ⌘V 붙여넣기, 앱 단축키(패널 닫기 등), 가능하면 일본어 IME. 모두 화면과 서버 에코가 입력과 같다.

- [ ] **Step 7: 검사 후 커밋**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib && cargo fmt --manifest-path src-tauri/Cargo.toml --check && yarn test && yarn typecheck && yarn lint` → 모두 통과.

```bash
git add src/utils/imeInput.ts src/utils/imeInput.test.ts src/domain/ssh/hooks/useTerminal.ts
git commit -m "fix: send composed hangul from the terminal on macOS"
```

---

### Task 4: macOS 커서 이동 키

Task 2·3과 독립이다. Task 1 다음에 먼저 해도 된다.

**Files:**
- Modify: `src/utils/terminalInput.ts`
- Modify: `src/utils/terminalInput.test.ts` (없으면 만든다)
- Modify: `src/domain/ssh/hooks/useTerminal.ts` (첫 번째 effect, `term.open` 뒤)

**Interfaces:**
- Produces:

```ts
interface ArrowKey { key: string; altKey: boolean; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }
/** What macOS text fields do with ⌥/⌘ + ←/→, as the keys a shell understands by default. */
export function macArrowInput(e: ArrowKey): string | undefined;
```

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
const key = (key: string, mods: Partial<ArrowKey> = {}) => ({ key, altKey: false, metaKey: false, ctrlKey: false, shiftKey: false, ...mods });

test('option + arrows move by word', () => {
  assert.equal(macArrowInput(key('ArrowLeft', { altKey: true })), '\x1bb');
  assert.equal(macArrowInput(key('ArrowRight', { altKey: true })), '\x1bf');
});
test('command + arrows move to the line ends', () => {
  assert.equal(macArrowInput(key('ArrowLeft', { metaKey: true })), '\x01');
  assert.equal(macArrowInput(key('ArrowRight', { metaKey: true })), '\x05');
});
test('other keys and other modifier sets are left to the terminal', () => {
  assert.equal(macArrowInput(key('ArrowLeft')), undefined);
  assert.equal(macArrowInput(key('ArrowUp', { altKey: true })), undefined);
  assert.equal(macArrowInput(key('ArrowLeft', { altKey: true, shiftKey: true })), undefined);
  assert.equal(macArrowInput(key('ArrowLeft', { altKey: true, metaKey: true })), undefined);
  assert.equal(macArrowInput(key('ArrowRight', { metaKey: true, ctrlKey: true })), undefined);
});
```

- [ ] **Step 2: 실패 확인** — Run: `yarn test` → `macArrowInput` 없음으로 실패.

- [ ] **Step 3: `macArrowInput` 구현** (`src/utils/terminalInput.ts`)

- [ ] **Step 4: 통과 확인** — Run: `yarn test` → 전부 통과.

- [ ] **Step 5: `useTerminal`에 연결**

`isMac`(`@/utils/platform`)일 때만 `term.attachCustomKeyEventHandler`를 단다. `keydown`이고 `macArrowInput(e)`가 값을 주면 `e.preventDefault()` 후 `term.input(값)`을 부르고 `false`를 반환한다. 그 밖에는 `true`. `keyup`/`keypress`는 매핑된 키여도 아무것도 보내지 않고 `false`만 반환한다.

- [ ] **Step 6: 직접 확인**

개발 빌드에서 `echo one two three`를 친 뒤: ⌥←가 단어 단위로 뒤로, ⌥→가 앞으로, ⌘←가 줄 처음, ⌘→가 줄 끝으로 간다. 그냥 ←/→, ⇧⌥←, 앱 단축키(⌘K, ⌘[ 등)는 전과 같다.

- [ ] **Step 7: 검사 후 커밋**

Run: `yarn test && yarn typecheck && yarn lint` → 모두 통과.

```bash
git add src/utils/terminalInput.ts src/utils/terminalInput.test.ts src/domain/ssh/hooks/useTerminal.ts
git commit -m "feat: move by word and to line ends with option and command arrows on macOS"
```

---

### Task 5: 마무리

- [ ] **Step 1:** 실제 oh-my-zsh + powerlevel10k 서버에서 사용자가 프롬프트를 확인한다. 줄이 밀리거나 겹치면 스크린샷을 받고, `@xterm/addon-unicode11` 추가 여부를 사용자에게 묻는다(이 계획 범위 밖).
- [ ] **Step 2:** `AGENTS.md`의 "Before finishing a branch": UI 파일(`globals.css`)이 바뀌었으므로 `better-interface`를 터미널 화면에 한정해 실행하고 `HIGH`만 고친다.
- [ ] **Step 3:** 설계·계획 문서를 커밋한다: `git add docs/superpowers && git commit -m "docs: add the terminal icon and hangul input design and plan"`.

# Bobty

서버를 등록해 두고 골라서 접속하는 SSH 클라이언트다. macOS(Apple Silicon)와 Windows(x64)를 지원한다.

## 만들고 있는 기능

아직 개발 중이며 아래 기능은 단계별로 추가된다. 지금은 SSH 터미널과 SFTP까지 된다. 자세한 내용은 [설계 문서](docs/superpowers/specs/2026-12-23-bobty-design.md)에 있다.

- **SSH 터미널**: 서버·그룹·키·스니펫 관리, 탭, 화면 분할, 단축키 설정
- **SFTP**: 내 컴퓨터와 서버를 나란히 놓고 파일과 폴더를 전송. Finder·탐색기에서 끌어다 놓기
- **사이드바**: 파일, 포트 포워딩, 모니터링, Docker, 프로세스, 스니펫
- **동기화**: 서버 정보와 비밀번호, SSH 키를 암호화해 GitHub Gist로 동기화

## 빠른 시작

```bash
mise install
export GITHUB_NPM_AUTH_TOKEN=<GitHub PAT, read:packages>
yarn install
yarn dotenv -e .env.development.local -- yarn tauri dev
```

- [개발 환경 구성과 빌드](docs/development.md)
- [릴리스 절차](docs/release.md)
- [에이전트 가이드 (AGENTS.md)](AGENTS.md): 구조, 규칙, 워크플로
- [디자인](docs/design/): 모든 UI 작업 전에 본다

## GitHub 설정

- [ ] PR은 `main`을 향하게 한다([브랜치 규칙](docs/agents/workflow/branching.md)).
- [ ] Settings → Actions → General → Workflow permissions를 **Read and write**로 설정한다. `bump-version.yml`이 `main`에 push하려면 필요하다.
  - `main`에 브랜치 보호가 있으면 GitHub Actions가 push할 수 있도록 예외를 둔다.
- [ ] `@bob-park/*` 패키지를 받으려면 개발자마다 `GITHUB_NPM_AUTH_TOKEN`이 필요하다(`read:packages`).

## 라이선스

[Apache License 2.0](LICENSE)

Copyright 2026 Bob Park

---
name: release
description: Lingo Lens 새 버전을 릴리즈한다. 버전 올리기 → 테스트 → 태그·푸시 → zip 빌드 → GitHub Release → 내 Chrome 확장 새로고침 → Chrome 웹 스토어 심사 제출까지 한 번에 처리한다. 사용자가 /release 로 직접 실행한다.
argument-hint: "[patch|minor|major|x.y.z]"
disable-model-invocation: true
---

# release — Lingo Lens 릴리즈

태그 푸시, GitHub Release, 스토어 제출은 되돌리기 어렵다. 그래서 앞 단계가 실패하면 뒤 단계로 넘어가지 않고 멈춰서 보고한다.
스크립트는 이 스킬 폴더의 `scripts/`에 있다. 명령은 저장소 루트에서 실행한다.

## 1. 사전 점검

하나라도 어긋나면 릴리즈를 시작하지 말고 이유를 보고한다.

- 브랜치가 `main`이고 작업 트리가 깨끗하다(`git status --porcelain`이 비어 있음).
- `git fetch` 후 `origin/main`보다 뒤처지지 않았다.
- 마지막 태그(`git describe --tags --abbrev=0`) 이후 커밋이 있다. 없으면 릴리즈할 것이 없다.
- `.claude/skills/release/scripts/cws.sh status`로 스토어 상태를 본다.
  - 종료 코드 2(설정 파일 없음): 스토어 제출만 건너뛰기로 하고 계속한다. 마지막 보고에 "최초 1회 설정" 절을 안내한다.
  - `submitted.state`가 `PENDING_REVIEW`: 심사 중에 새로 제출하면 대기 순서가 초기화될 수 있다. 사용자에게 (a) 기존 제출을 취소하고 새 버전 제출, (b) 스토어 제출만 건너뛰기 중 무엇을 할지 묻는다.

## 2. 버전 정하기

인자가 `x.y.z`면 그대로, `patch|minor|major`면 그만큼 올린다.
인자가 없으면 마지막 태그 이후 커밋 제목으로 정한다: `feat:`이 하나라도 있으면 minor, 아니면 patch. 정한 버전과 근거를 한 줄로 알리고 진행한다(묻지 않는다).

## 3. 테스트

`npm test`가 `n/n passed`여야 한다. 하나라도 FAIL이면 멈춘다.

## 4. 버전 올리기 → 커밋 → 태그 → 푸시

버전은 세 파일에 있다. 스토어는 `manifest.json`의 버전이 이전보다 커야 업로드를 받는다.

```bash
npm version <버전> --no-git-tag-version     # package.json, package-lock.json
# manifest.json의 "version"을 같은 값으로 고친다 (Edit)
git commit -am "chore: 버전을 <버전>로 올리기"   # 조사는 기존 커밋처럼 자연스럽게(1.2.0으로 / 1.2.1로)
git tag v<버전>
git push origin main v<버전>
```

## 5. 빌드

```bash
npm run pack
unzip -p lingo-lens.zip manifest.json | jq -r .version   # <버전>과 같아야 한다
```

## 6. GitHub Release

릴리즈 노트는 한국어로, 사용자에게 보이는 변화 중심으로 쓴다. 직전 릴리즈(`gh release view <이전 태그>`)의 형식을 따른다:

```markdown
## <이번 릴리즈를 한마디로>

<한두 문장 요약>

- <사용자가 체감하는 변경>

### 알려진 한계        ← 있을 때만
- ...

`lingo-lens.zip`은 Chrome 웹 스토어 업로드용 패키지입니다.

**변경 내역**: https://github.com/khkim6040/lingo-lens/compare/<이전 태그>...v<버전>
```

`chore:`·`docs:`·테스트 전용 커밋은 노트에서 뺀다. 노트를 스크래치패드 파일에 쓰고:

```bash
gh release create v<버전> lingo-lens.zip --title v<버전> --notes-file <노트 파일>
```

## 7. 내 Chrome에 적용

```bash
.claude/skills/release/scripts/reload-chrome.sh
```

Chrome에 이 폴더가 압축해제 확장으로 로드돼 있다. 출력이 `reloaded`면 끝. `manual`이면 확장 프로그램 페이지를 열어 둔 상태이니 사용자에게 새로고침(⟳) 버튼을 눌러 달라고 알린다.
(자동 새로고침은 Chrome 메뉴 보기 → 개발자 정보 → "Apple Events의 JavaScript 허용"이 켜져 있을 때만 된다.)

## 8. 웹 스토어 제출

1단계에서 건너뛰기로 했으면 생략한다. 기존 제출을 취소하기로 했으면 먼저 `cws.sh cancel`.

```bash
.claude/skills/release/scripts/cws.sh submit lingo-lens.zip
```

업로드 후 심사 제출까지 한다. 실패하면 응답 본문을 그대로 보고한다(재시도는 원인을 본 뒤에).

API는 패키지만 올린다. 스토어 문구·이미지는 대시보드에서만 바꿀 수 있으므로 아래에 변경이 있으면 보고에 "대시보드에서 직접 반영 필요"로 적는다:

```bash
git diff --stat <이전 태그>..v<버전> -- store/listing.md store/privacy-practices.md store/screenshots.cjs store/demo
```

## 9. 보고

버전, 태그, Release URL, Chrome 적용 결과(reloaded/manual), 스토어 제출 상태(`cws.sh status`의 `submitted`), 건너뛴 단계와 수동으로 해야 할 일을 짧게 정리한다.

## 최초 1회 설정 (스토어 API)

사용자가 직접 해야 한다. 자격 증명은 저장소 밖 `~/.config/lingo-lens/cws.env`(chmod 600)에 둔다.

1. Google 계정 2단계 인증을 켠다(스토어 API 요구 사항).
2. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트를 만들고 "Chrome Web Store API"를 사용 설정한다.
3. OAuth 동의 화면: External, 앱 이름·이메일 입력, 테스트 사용자에 본인 계정 추가.
   테스트 상태에서는 refresh token이 7일 뒤 만료될 수 있다. 만료가 반복되면 동의 화면을 "프로덕션으로 게시"로 바꾼 뒤 5번을 다시 한다.
4. 사용자 인증 정보 → OAuth 클라이언트 ID 만들기 → 웹 애플리케이션, 승인된 리디렉션 URI에 `https://developers.google.com/oauthplayground` 추가.
5. [OAuth Playground](https://developers.google.com/oauthplayground) → 톱니바퀴 → "Use your own OAuth credentials"에 클라이언트 ID·시크릿 입력 → 스코프 `https://www.googleapis.com/auth/chromewebstore` → Authorize(스토어 항목 소유 계정) → "Exchange authorization code for tokens" → refresh token 복사.
6. 게시자 ID: [개발자 대시보드](https://chrome.google.com/webstore/devconsole) → 계정(Publisher) 설정.
7. 파일을 만든다:

```bash
mkdir -p ~/.config/lingo-lens && chmod 700 ~/.config/lingo-lens
cat > ~/.config/lingo-lens/cws.env <<'EOF'
CWS_PUBLISHER_ID=...
CWS_CLIENT_ID=...
CWS_CLIENT_SECRET=...
CWS_REFRESH_TOKEN=...
EOF
chmod 600 ~/.config/lingo-lens/cws.env
.claude/skills/release/scripts/cws.sh status   # 스토어 상태가 나오면 설정 완료
```

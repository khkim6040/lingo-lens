#!/bin/bash
# 내 Chrome에 로드된 압축해제 확장(이 저장소 폴더)을 새로고침한다.
# 출력: reloaded(자동 새로고침됨) | manual(확장 페이지를 열어 둠 — ⟳ 버튼을 눌러야 함)
ID="${LL_UNPACKED_ID:-edcalkkepipnkbaidfgmejjngkillgpc}"
osascript <<EOF
tell application "Google Chrome"
  if (count of windows) = 0 then make new window
  set t to make new tab at end of tabs of front window with properties {URL:"chrome://extensions/?id=$ID"}
  delay 1.5
  try
    execute t javascript "chrome.developerPrivate.reload('$ID', {failQuietly: true})"
    delay 1
    close t
    return "reloaded"
  on error
    activate
    return "manual"
  end try
end tell
EOF

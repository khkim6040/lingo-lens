#!/bin/bash
# Chrome Web Store API(v2): status | submit <zip> | cancel
# 자격 증명: ~/.config/lingo-lens/cws.env (SKILL.md "최초 1회 설정")
set -euo pipefail

CONF="${CWS_ENV:-$HOME/.config/lingo-lens/cws.env}"
[ -f "$CONF" ] || { echo "스토어 API 설정 파일이 없습니다: $CONF" >&2; exit 2; }
# shellcheck disable=SC1090
source "$CONF"

ITEM="${CWS_ITEM_ID:-mnehecopfkjmgigoifmmjdkffhaahndf}"
API=https://chromewebstore.googleapis.com
P="publishers/$CWS_PUBLISHER_ID/items/$ITEM"

TOKEN=$(curl -sS https://oauth2.googleapis.com/token \
  --data-urlencode "client_id=$CWS_CLIENT_ID" \
  --data-urlencode "client_secret=$CWS_CLIENT_SECRET" \
  --data-urlencode "refresh_token=$CWS_REFRESH_TOKEN" \
  --data-urlencode "grant_type=refresh_token" | jq -r '.access_token // empty')
[ -n "$TOKEN" ] || { echo "액세스 토큰 발급 실패. refresh token이 만료됐을 수 있습니다(SKILL.md 설정 3·5번)." >&2; exit 1; }

call() { curl -sS --fail-with-body -H "Authorization: Bearer $TOKEN" "$@"; }
status() { call "$API/v2/$P:fetchStatus"; }

case "${1:-}" in
  status)
    status | jq '{published: .publishedItemRevisionStatus, submitted: .submittedItemRevisionStatus, lastAsyncUploadState, takenDown, warned}'
    ;;
  submit)
    zip="${2:?사용법: cws.sh submit <zip>}"
    r=$(call -X POST -T "$zip" "$API/upload/v2/$P:upload")
    state=$(jq -r '.uploadState' <<<"$r")
    for _ in $(seq 20); do
      [ "$state" = IN_PROGRESS ] || break
      sleep 3
      state=$(status | jq -r '.lastAsyncUploadState')
    done
    [ "$state" = SUCCEEDED ] || { echo "업로드 실패($state): $r" >&2; exit 1; }
    echo "업로드 완료: $(jq -r '.crxVersion // "?"' <<<"$r")"
    call -X POST "$API/v2/$P:publish" | jq .
    ;;
  cancel)
    call -X POST "$API/v2/$P:cancelSubmission"
    echo "제출 취소됨"
    ;;
  *)
    echo "사용법: cws.sh status | submit <zip> | cancel" >&2; exit 64
    ;;
esac

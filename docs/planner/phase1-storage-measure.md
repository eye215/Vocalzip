# Phase 1 저장 공간 측정 (T1-03 ~ T1-06)

- 측정일: 2026-11-30 · 브랜치 `p1-storage` · 테스트 `tests/storage-measure.spec.cjs` (Playwright, Chromium)
- 데이터: **가짜 데이터만** 썼다. 곡 40, 레슨 60, 숙제 80, 연습 기록 약 1,500개로 만든 앱 기록이다.
- 크기 단위: 글자 수 × 2. `#/storage`가 localStorage를 세는 방식(`VZ.storageReport`)과 같다.
- 실기기 측정이 아니다. iPhone·iPad Safari의 localStorage 한도(약 5MB)는 Chromium(약 10MB)의 절반이다. 실기기 확인은 소유자 점검 항목이다(아래 §4).

## 1. 넣은 기기 상태 (옛 앱이 쓰던 그대로, localStorage에만)

| 항목 | 개수 | 크기 |
|---|---|---|
| 앱 기록 `vocal-zip_mvp_v1` | 1 | 1.14MB |
| `vzip_before_cloud_*` (기록 전체 사본) | 5 | 5.72MB |
| `vzip_before_import_*` | 2개 요청, **1개만 들어감** | 1.14MB |
| 곡 추천 캐시 `vzip_song_suggest_v2:*` | 150 | 0.23MB |
| 구간 인식 캐시 `vzip_song_segment_v1:*` | 150 | 0.22MB |
| 필기 복구 사본 `vzip_score_ink_v1:alice` (300획) | 1 | 0.78MB |

두 번째 `vzip_before_import_*`는 Chromium의 localStorage 한도를 넘어 들어가지 않았다. 측정 결과에 그대로 남겼다. iPad에서 "저장 공간 가득"이 난 것과 같은 상황이다.

## 2. 결과 — 시작할 때 한 번 하는 이동(`VzipDeviceStore.migrate`)의 전후

### localStorage (키 묶음별)

| 묶음 | 전: 개수 | 전: 크기 | 후: 개수 | 후: 크기 |
|---|---|---|---|---|
| 앱 기록 | 1 | 1.14MB | 1 | 1.14MB (내용 그대로, 테스트가 글자 단위로 비교) |
| before_cloud | 5 | 5.72MB | 0 | 0 |
| before_import | 1 | 1.14MB | 0 | 0 |
| suggest | 150 | 0.23MB | 0 | 0 |
| segment | 150 | 0.22MB | 0 | 0 |
| ink | 1 | 0.78MB | 0 | 0 |
| **합계** | | **9.25MB** | | **1.14MB** (예산 2.5MB 아래) |

### IndexedDB (store별, 저장한 글자 수 × 2의 합)

| DB / store | 전 | 후 |
|---|---|---|
| `vzip_device_backups_v1` / `cloud` | 0 | 2개 · 2.29MB (가장 최근 2개) |
| `vzip_device_backups_v1` / `import` | 0 | 1개 · 1.14MB |
| `vzip_device_backups_v1` / `ink` | 0 | 1개 · 0.78MB |
| `vzip_device_backups_v1` / `songAssign` | 0 | 0 (이 측정에서는 넣지 않음) |
| `vzip_text_cache_v1` / `suggest` | 0 | 150개 · 0.23MB |
| `vzip_text_cache_v1` / `segment` | 0 | 150개 · 0.22MB |

- `navigator.storage.estimate()`: 사용량 0.21MB → 0.56MB. 할당은 약 3.2GB다. Chromium은 IndexedDB 값을 압축하므로 위의 글자 수 합(4.66MB)보다 작게 나온다.
- 이동 시간: chromium-mobile 416ms, chromium-desktop 245ms. 앱이 쉬는 시간에 돌고 화면을 막지 않는다.
- 옮긴 수: cloud 5, import 1, ink 1, suggest 150, segment 150, 실패 0, 확보한 공간 8.1MB.
  - 옮긴 캐시는 모두 유료 전사처럼 보여 고정 상태로 남는다. 곡 확인 화면이 서버 목록을 읽어 확인하면 고정이 풀린다.
  - cloud 5개는 모두 복사하고 확인한 뒤 지웠다. 그다음 IndexedDB에서 가장 최근 2개만 남겼다(05 §7 "최근 2개").

## 3. 저장 공간이 부족할 때의 보호 (자동 테스트 `tests/device-store.spec.cjs`)

| 경우 | 확인한 것 |
|---|---|
| 가득 찬 localStorage에서 저장 (확인된 사본 있음) | IndexedDB에 복사·확인이 끝난 사본 목록(`vzip_device_moved_v1`)이 있으면, `VZ.change`가 그 사본만 **같은 호출 안에서** 지우고 바로 다시 쓴다. 결과는 `true`다. 확인한 뒤 내용이 바뀐 사본은 지우지 않는다. |
| 가득 찬 localStorage에서 저장 (확인된 사본 없음) | `false`와 기존 오류 안내가 한 번 나온다. 이동은 뒤에서 시작한다. 저장을 나중에 몰래 다시 하지 않는다. 다시 누르면 1건만 저장된다. 연습 기록 저장 시트와 레슨 일정 추가 화면에서 중복 0건을 확인했다. 기록 목록(개수·id), 지운 기록 목록, 설정, 녹음 id·바이트, 업로드 대기, 처리 기록은 그대로다. |
| 곡 추천·구간 캐시 LRU | 서버(`vocal_song_texts`) 저장이 확인되지 않은 유료 전사는 고정해 두고 지우지 않는다. 250개 중 60개를 고정했을 때 60개가 모두 남았다. 서버가 확인하면 고정을 풀고, 그 뒤에는 보통 순서대로 지운다. |
| (a) 아직 올리지 않은 편집 | 가득 찬 상태에서 한 번 거절된 편집을 이동 뒤 다시 저장했다. 그 편집과 그 전의 미동기 편집이 기록에 남는다. 다음 동기화 때 둘 다 클라우드 기록과 합쳐져 올라간다. |
| (b) 녹음 | 공간이 빠듯할 때 `vocalzip_media_v1/recordings`에 저장한 녹음(바이트·메타데이터·`pendingUpload`)과 처리 기록 항목이 이동 뒤에도 그대로다. 이동은 녹음 DB를 열지 않는다. |
| (c) IndexedDB 쓰기 실패 | 가짜 QuotaExceededError로 실패시켰다. 옛 localStorage 사본이 글자 하나 바뀌지 않고 모두 남는다. 기록도 그대로다. 기존 "가득 차서 저장하지 못했어요" 안내가 뜬다. 그 뒤 동기화 전 사본은 예전처럼 localStorage에 최대 5개를 둔다(정리를 쓰기 앞에 함). |
| (d) 이동 중 앱 종료 | 복사·확인은 끝났고 삭제 전에 멈춘 상태를 만들었다. 다시 시작하면 사본을 찾아 지우기만 한다. IndexedDB 행 수가 같아 중복이 없고, 필기 사본 내용도 같다. 한 번 더 돌려도 바뀌지 않는다. |
| 필기 복구, 재시작 후 | 앱 기록 저장이 실패할 때 필기 3획이 IndexedDB 사본에 남는다. 다시 시작하면 앱 기록으로 들어간다. 그 뒤 사본은 비워진다(모델 자체의 정리). |

## 4. 소유자가 실기기에서 확인할 것

1. 운영 배포 뒤 iPad에서 앱을 한 번 열고 10초쯤 둔다. `#/storage` › "앱 기록 공간"을 본다.
   - 합계가 2.5MB 아래로 줄었는지 본다.
   - "IndexedDB로 옮긴 사본: 동기화 전 사본 2개 …" 줄이 보이는지 본다.
2. 같은 화면에서 "아직 기기 기록 공간에 남은 것"이 없거나 곡 지정 사본 1개뿐인지 본다.
3. iPad에서 악보 필기 → 앱 완전 종료 → 다시 열기 → 필기가 그대로인지 본다.
4. 기록 불러오기를 1번 한 뒤 `#/storage`에 "불러오기 전 사본 1개"가 보이는지 본다.
5. 곡 확인 화면에서 예전에 인식한 곡 제안이 다시 보이는지 본다. 새 STT 비용이 들지 않아야 한다(서버 `vocal_song_texts`를 먼저 읽음).

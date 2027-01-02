# 기기 보관: 악보 필기·리포트를 localStorage 밖에 두기 (2027-01-02)

## 무슨 일이 있었나

2027-01-02 아이폰에서 "이 기기의 앱 저장 공간이 가득 차서 저장하지 못했어요 (5.0MB)"가 떴다.
앱 기록(`vocal-zip_mvp_v1`)은 localStorage에 글 하나로 들어가는데, iPhone/iPad Safari의 localStorage는 약 5MB까지다.
2026-11-30(T1-03)에 백업 사본과 곡 추천 캐시를 IndexedDB로 옮겼고, 2026-12-06에 줄 단위 저장소(row store)를 넣었지만
연습 기록만, 그것도 소유자가 "옮기기 마치기"를 눌러야 글에서 빠졌다. 악보 필기와 리포트는 글 안에 그대로 있었다.

## 바뀐 것

`app/rows-model.js`의 `LOCAL`에 든 종류는 이 기기의 row store(IndexedDB `vocalzip_rows_v1`)에 두고,
IndexedDB가 그 버전을 가진 것이 확인되면 localStorage 글에서 뺀다. 누르는 단계가 없다.

| 종류 | 내용 |
|---|---|
| `scoreAnnotations` | 악보 필기·메모·표기 |
| `monthlyGrowthReports` | 월간 기록 |
| `monthlyAiReports` | 월간 AI 리포트 |
| `overallAiReports` | AI 전체 종합 |
| `vocalPlanReports` | 계획 리포트 |

- **화면은 그대로다.** `VZ.db.<종류>`는 전과 같은 목록이다(row store의 줄 + 글에 남은 줄, id마다 하나, 삭제 표식 적용).
- **클라우드는 그대로다.** `vocal_data.payload`는 계속 모든 줄을 가진다. `vocal_rows`는 이 종류에 쓰지 않는다.
  `rowsMoved` 표식도, 앱 최소 버전(`appFloor`)도 건드리지 않는다. SQL 적용이 필요 없다.
- **연습 기록(`practices`)은 그대로다.** 저장 공간 화면의 3단계 옮기기를 계속 쓴다.

### 어떻게 지키나

- 줄은 IndexedDB가 **같은 버전을 가진 뒤에만** 글에서 빠진다(먼저 쓰고 나중에 지움). 저장 직후에는 글에 남아 있다.
- 글에 줄이 없다는 것은 삭제가 아니다. 삭제는 전처럼 `deleted[종류]` 표식으로만 일어난다.
  그래서 이 방식을 모르는 앱(옛 탭, 캐시된 옛 파일)이 글을 다시 써도 줄이 더해질 뿐 지워지지 않는다.
- 동기화(`cloud-sync.js`)는 기기 기록을 row store의 줄과 **합쳐서** 읽고(`VzipRows.joined`), 합친 결과를 저장할 때
  row store가 가진 줄은 빼고 쓴다(`VzipRows.localText`). 서버에서 온 큰 줄은 글에 쓰기 전에 row store에 먼저 넣는다
  (`VzipRows.absorb`). 새 기기가 5MB 넘는 기록을 받아도 저장할 수 있다.
- 글에서 줄을 뺀 기기는 `vzip_rows_spill_v1 = 1`을 적어 두고, 다음 실행 때 첫 화면이 row store를 기다린다(최대 8초).

### 되돌리기

`index.html`에서 앱 스크립트보다 먼저 `window.VZIP_ROWS_SPILL = false`를 두면, 줄은 계속 row store에서 읽되
다음 저장부터 모든 줄을 다시 글에 쓴다. (글이 5MB를 넘으면 그 저장은 전처럼 실패한다.)

## 알아 둘 것

- **row store를 열 수 없을 때**(사생활 보호 모드, 손상): 안내가 뜨고 필기·리포트 일부가 안 보일 수 있다. 지워지는 것은 없다.
  로그인 상태면 다음 동기화가 클라우드의 줄을 글로 다시 가져온다.
- **로그인하지 않은 기기**는 이 종류의 줄이 IndexedDB에만 있다. 전에는 localStorage에만 있었다. Safari는 둘을 함께 비운다.
- 다른 기기에서 지우지 않았는데 서버 기록에서만 줄이 사라지는 일(서버 기록을 손으로 되돌린 경우)이 있으면,
  이 기기의 줄이 다음 동기화 때 다시 올라간다. 지워지는 쪽이 아니라 남는 쪽으로 틀린다.
- 클라우드 병합 직전 사본(`vzip_before_cloud_*`)에는 그 동기화로 받은 이 종류의 새 줄이 함께 들어갈 수 있다.
- 저장 공간 화면의 "앱 기록" 크기는 localStorage 글만 센다. 이 종류는 거기서 0으로 보인다.

## 확인

| | 상태 |
|---|---|
| 코드 | `app/rows-model.js` `app/rows.js` `app/core.js` `cloud-sync.js` |
| 자동 테스트 | `tests/row-spill.spec.cjs`(7), `tests/rows-model.test.cjs`, 기존 `tests/row-practices.spec.cjs` |
| 운영 배포 | 아직 |
| 실제 iPhone | 아직. 아래 순서로 확인한다. |

### iPhone에서 확인하는 순서

1. 배포 후 앱을 완전히 닫았다가 연다.
2. 설정 › 저장 공간에서 "앱 기록" 크기가 크게 줄었는지 본다.
3. 악보를 열어 필기가 그대로인지, 성장 › 보관함에 월간 리포트가 그대로인지, AI 전체 종합이 열리는지 본다.
4. 곡 하나를 고쳐 저장한다. 빨간 안내가 다시 뜨지 않아야 한다.
5. 지금 동기화를 누르고, iPad에서 같은 필기·리포트가 보이는지 본다.

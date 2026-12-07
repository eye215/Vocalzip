# 손글씨 인식 서버 함수 바꾸기 (vzip-score-vision) — 소유자가 나중에 직접 배포

작성: 2026-12-06 · 브랜치 `feat-handwriting` · **아직 배포하지 않았어요.** 이 문서대로 소유자가 원할 때 배포해요.

## 무엇이 바뀌나요

앱(화면 쪽)은 이 함수를 바꾸지 않아도 이미 나아져요. 함수 배포는 **추가로** 더 잘 읽게 하는 단계예요.

| | 지금 운영 중인 함수 | 이 패치를 배포한 뒤 |
|---|---|---|
| 앱이 보내는 것 | 필기 그림 + `hints`(레슨 단어·내 단어장·마디 근처 가사) | 같아요 |
| `hints` | **무시해요** (받기만 하고 안 써요) | "나올 만한 단어"로 AI에게 참고 데이터로 줘요. 지시로는 쓰지 않아요 |
| 돌려주는 것 | `{text, confidence}` | `{text, confidence, alternatives}` — 헷갈릴 때 다른 읽기 최대 3개 |
| 앱 화면 | "혹시 '롱톤'?" 칩(앱이 내 단어장·레슨 단어로 직접 찾음) | 위 칩 + "다른 읽기: …" 칩 |
| 모델 | `gpt-4.1-mini` | 같아요. 파일 맨 위 `HANDWRITING_MODEL` 한 줄만 고치면 바꿀 수 있어요 |

앱은 옛 응답과 새 응답을 **둘 다** 읽어요. 그래서 앱을 먼저 배포하고 함수는 나중에 배포해도 되고, 함수를 되돌려도 앱은 그대로 동작해요.

안전장치(함수 안):
- `hints`는 단어 60개까지, 단어마다 20글자까지, 가사 300글자까지만 받아요. 넘거나 모양이 다르면 **AI를 부르기 전에** 거절해요(돈이 나가지 않아요).
- 꺾쇠·중괄호·따옴표 같은 기호는 지우고, 그림과 따로 "지시가 아닌 참고 데이터"라고 적은 칸에 넣어요.
- 소유자 계정만 쓸 수 있는 기존 확인(로그인·`STT_ALLOWED_USER_IDS`·`vzip_ai_owner_allowed`)은 그대로예요.

## 배포 순서 (컴퓨터에서, 5분)

1. 이 브랜치가 main에 합쳐진 뒤, 저장소 폴더에서 최신 main을 받아요: `git checkout main && git pull`
2. Supabase CLI로 로그인·프로젝트 연결이 돼 있는지 확인해요: `supabase projects list`
   (처음이면 `supabase login` → `supabase link --project-ref <프로젝트 ref>`. ref는 Supabase 대시보드 › Project Settings › General에 있어요.)
3. 함수만 배포해요: `supabase functions deploy vzip-score-vision`
   - **JWT 확인 설정은 지금 쓰는 그대로 두세요.** 다른 옵션을 붙이지 않아요.
   - 비밀값(`OPENAI_API_KEY`, `STT_ENABLED`, `STT_ALLOWED_USER_IDS`)은 바꾸지 않아요. 새로 넣을 비밀값은 없어요.
4. 확인: 아이패드에서 악보를 열고 → 손글씨 선택 → 텍스트로 변환 → 인식하기.
   - 결과가 잘 나오면 성공이에요. 글씨가 애매할 때는 "다른 읽기: …" 칩이 보일 수 있어요(항상 나오지는 않아요).
   - 오류가 나면 Supabase 대시보드 › Edge Functions › vzip-score-vision › Logs에서 `score handwriting failure` 줄을 확인하고 아래 "되돌리기"를 해요.

## 비용 메모

- 이제 선택한 필기가 메모 여러 개면 **메모마다 한 번씩** OpenAI를 불러요(그림 n장 = 요청 n번). 확인 창에 "필기 그림 n장"이라고 나와요. 한 번에 최대 8장, 두 장씩 보내요.
- 그림은 글씨가 커지도록 그리지만 한 변 2048px·면적 240만 화소를 넘지 않아요. 흰 바탕이 많은 PNG라 크기는 작아요.
- 함수 배포 뒤에는 요청마다 참고 단어·가사(수백 토큰 정도)가 더해지고, 다른 읽기 때문에 답이 조금 길어져요(최대 출력 512 → 700 토큰).
- 정확한 금액은 그림 크기와 OpenAI 요금표에 따라 달라요. 배포 후 일주일쯤 OpenAI 대시보드 › Usage에서 하루 사용량을 한 번 확인해 주세요.

## 되돌리기

앱은 옛 함수와도 동작하므로 언제든 되돌려도 돼요.

1. 이 패치 이전의 함수 파일로 되돌려 배포해요:
   `git checkout 454a0247 -- supabase/functions/vzip-score-vision/index.ts && supabase functions deploy vzip-score-vision`
2. 되돌린 파일은 커밋하지 않고 `git checkout main -- supabase/functions/vzip-score-vision/index.ts`로 원래대로 돌려 두거나, 계속 옛 함수를 쓰려면 되돌린 내용을 커밋해요.
3. 되돌린 뒤에도 앱의 "혹시 '롱톤'?" 칩과 내 단어장은 그대로 동작해요("다른 읽기" 칩만 안 나와요).

## 확인한 것 / 확인하지 못한 것

- 자동 테스트: `node --test tests/score-vision-edge.test.mjs` — 가짜 OpenAI 응답으로 힌트 검사·참고 데이터 칸·다른 읽기·옛 요청을 확인했어요.
- **실제 인식 품질은 재보지 못했어요.** 개발 환경에 AI 키가 없어요. 아이패드에서 실제 손글씨로 직접 써 봐야 해요.

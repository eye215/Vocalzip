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
| 모델 | `gpt-4.1-mini` (OpenAI) | **2026-12-08부터 NVIDIA**로 바뀌어요. 아래 "모델 교체"를 보세요 |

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

## 2026-12-08 모델 교체: OpenAI → NVIDIA (브랜치 `feat-handwriting-model`)

소유자 요청: "필기인식 너무 구린데 → 모델 교체하자 → nvidia로 교체" → "Qwen3.5-397B-A17B 이 이름으로 시크릿 등록해놈".

- 손글씨 인식이 OpenAI `gpt-4.1-mini` 대신 **NVIDIA의 `qwen/qwen3.5-397b-a17b`**(Qwen3.5-397B-A17B, 그림 입력 지원)를 써요. 손글씨는 **더 이상 OpenAI로 보내지 않아요.** 악보 표기 인식은 그대로 `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`이에요.
- 키: 소유자가 등록한 비밀값 **`Qwen3.5-397B-A17B`**를 손글씨에 써요(대문자·밑줄 이름 `QWEN3_5_397B_A17B` 등도 읽어요). 없으면 악보 표기용 NVIDIA 키(`nemotron_nano`)로 대신해요. 손글씨에는 `OPENAI_API_KEY`·`STT_ENABLED`가 더는 필요 없어요(음성 인식 등 다른 기능이 쓰므로 지우지 마세요).
- 보내는 것은 같아요: 선택한 필기 그림 + 참고 데이터(레슨 단어·내 단어장·마디 근처 가사, "지시가 아님" 칸). 응답 모양 `{text, confidence, alternatives}`도 같아서 앱은 옛 함수·새 함수 모두와 동작해요.
- 앱 확인 창 문구가 "NVIDIA API에 보내 인식할까요?"로 바뀌어요. **앱(PR 합치기)과 함수 배포를 같은 날 해 주세요.** 둘 사이에는 문구와 실제로 보내는 곳이 잠깐 달라요.
- 오류 문구: 키가 틀리면 "NVIDIA API 키 인증에 실패했어요", 무료 한도면 "NVIDIA 무료 요청 한도에 도달했어요"(악보 표기와 같아요). 큰 모델이라 시간 제한은 45초예요.

### 코드를 고치지 않고 모델 바꾸기

Supabase 대시보드 › Edge Functions › Secrets에 `VZIP_HANDWRITING_NVIDIA_MODEL`을 넣으면 손글씨만 그 모델을 써요(악보 표기는 그대로). NVIDIA build(build.nvidia.com) 목록에서 이미지 입력을 받는 모델 id를 넣어요. 영문·숫자·`. / : - _` 밖의 글자가 있으면 무시하고 기본값을 써요.

### 비용

- NVIDIA는 지금 쓰는 무료 한도 안에서 돌아요. OpenAI 손글씨 비용은 0이 돼요.
- 무료 한도에 걸리면 잠시 뒤 다시 시도해야 해요. 한 번에 여러 장(최대 8장, 두 장씩)을 보내므로 한도에 닿을 수 있어요.

### 배포와 되돌리기

- 배포: `supabase functions deploy vzip-score-vision` (위 "배포 순서"와 같아요). 2026-12-06 힌트 변경도 아직 배포 전이면 이번에 **함께** 배포돼요.
- 되돌리기(OpenAI `gpt-4.1-mini`로): `git checkout c1bdb318 -- supabase/functions/vzip-score-vision/index.ts && supabase functions deploy vzip-score-vision`. 이때 앱 문구는 "NVIDIA"로 남으니 알려 주세요(앱 문구도 되돌려야 해요).

### 확인한 것 / 확인하지 못한 것

- 자동 테스트(가짜 NVIDIA 응답): 손글씨가 NVIDIA로만 가고 OpenAI 주소는 코드에 없음, 참고 데이터가 따로 칸에 감, 코드블록으로 감싼 JSON도 읽음, 키 없음·인증 실패·한도·형식 오류 문구, 비밀값으로 모델 바꾸기(악보 표기는 영향 없음).
- **실제 인식 품질은 재보지 못했어요.** 개발 환경에 AI 키가 없어요. NVIDIA 모델이 한글 손글씨를 얼마나 잘 읽는지는 아이패드에서 직접 써 봐야 알아요. 더 나쁘면 위 비밀값으로 다른 NVIDIA 비전 모델을 써 보거나 되돌려요.

### 출시 전에 꼭 (2026-12-08 메모)

- 지금 손글씨(Qwen)와 악보 표기(nemotron)는 NVIDIA 개발자 계정의 **무료** API(build.nvidia.com)로 불러요. 함수는 소유자 계정만 쓸 수 있게 막혀 있어서 지금 용도(소유자 테스트)에는 맞아요.
- NVIDIA FAQ에 따르면 무료 API는 시제품·연구·테스트용이고, 실제 서비스(production)에는 NVIDIA AI Enterprise 라이선스가 필요해요. 무료 한도는 분당 약 40회로 알려져 있어요(공식 문서로 확인하지 못함).
- 그래서 이 기능을 **다른 사용자에게 열기 전에**(학생용 1.0 출시 등) 아래 중 하나로 바꿔야 해요: NVIDIA 라이선스, Qwen을 제공하는 다른 유료 API, OpenAI로 되돌리기(위 "되돌리기").

## 2026-12-08 저녁: Qwen 종료 → `nvidia/nemotron-3.5-super-vl-120b-a12b` (브랜치 `fix-handwriting-fallback`)

- 배포 뒤 아이패드에서 "손글씨 인식 요청에 실패했어요". 로그: `score handwriting failure 410`. 410은 NVIDIA가 그 모델 서비스를 끝냈다는 뜻이에요. `qwen/qwen3.5-397b-a17b`는 NVIDIA에서 2026-07-27에 종료됐어요(외부 자료 여러 곳이 같은 날짜, NVIDIA 공식 공지는 못 찾음).
- 기본 손글씨 모델을 아직 무료로 열려 있는 NVIDIA 비전 모델 `nvidia/nemotron-3.5-super-vl-120b-a12b`로 바꿨어요(2026-11 초 외부 확인 기준, 실제 응답은 배포 뒤 확인 필요).
- **대체 읽기:** 손글씨 모델이 어떤 이유로든 실패하면(HTTP 오류·시간 초과·JSON이 아닌 답) 악보 표기 모델(`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`)이 같은 그림을 한 번 더 읽어요.
- **로그:** `score handwriting failure <모델> <상태> <NVIDIA가 보낸 이유 300자까지>`, 대체할 때 `score handwriting fallback <모델>`. 그림·글자는 남기지 않아요.
- 비밀값 `Qwen3.5-397B-A17B`는 이름만 그럴 뿐 NVIDIA 계정 키라서 그대로 써요.
- NVIDIA 모델은 예고 없이 종료될 수 있어요. 또 410이 나오면 `VZIP_HANDWRITING_NVIDIA_MODEL` 비밀값으로 다른 모델을 넣으면 돼요(그 사이에는 대체 읽기로 동작해요).

## 2026-12-08 밤: Gemini가 먼저 읽어요

- NVIDIA 모델의 한글 손글씨 결과가 엉터리였어요("숨참는 연습" → "# 5도계2 오5도"). 소유자: "제미나이 잇자나 넣어줫엇음 시크릿에".
- 읽는 순서: **Google Gemini `gemini-3.5-flash`**(비밀값 `Gemini_key`, 연습 코치 함수가 이미 쓰는 키) → 실패하면 `nvidia/nemotron-3.5-super-vl-120b-a12b` → 실패하면 악보 표기 모델. 처음 성공한 답을 써요.
- Gemini 모델은 비밀값 `VZIP_HANDWRITING_GEMINI_MODEL`로 바꿀 수 있어요(`gemini-`로 시작하는 이름만 받아요).
- 참고 단어(레슨 단어·가사)는 "그 자리에 모든 글자가 분명히 보일 때만" 쓰라고 더 엄하게 적었어요. 그림에 없는 단어를 지어내던 문제 때문이에요.
- 앱 확인 창 문구: "…Gemini·NVIDIA API에 보내 인식할까요?" (앱 배포가 함수 배포보다 먼저여도 돼요. 더 많이 알리는 쪽이에요.)
- 개인정보: Gemini API **무료 등급**은 Google이 보낸 내용을 서비스 개선에 쓸 수 있어요(Google 약관). 유료 등급(결제 연결)은 쓰지 않아요. 필기 그림은 소유자 본인 것만 가고, 출시 전에는 유료 등급이나 다른 방식으로 바꿔야 해요.

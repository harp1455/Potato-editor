# Training Studio (학습 데이터 제작 모드) — 현재 구조 분석과 단계별 구현 계획

대상: 감자 편집기 2.0 (`v2/`), 캐릭터 작업실의 '캐릭터 움직이기'(리깅).
목표: YOLO·SAM·DWPose 계열 모델이 NAI 일러스트에서 틀리는 곳을 사용자가 직접 고친 정답으로 모으고(수집·교정·검수·저장),
표준 형식으로 내보내고(COCO·COCO-WholeBody·YOLO-Seg), 따로 학습한 ONNX를 기존 모델 자리에 골라 끼우고 되돌릴 수 있게 해요.
원칙: ① 처음에는 자동 학습보다 정답 데이터 수집·교정·검수·내보내기가 먼저예요. ② 리깅 엔진의 구조적 오류는 학습이 아니라 코드로 고쳐요.
③ 사용자가 '확정'하지 않은 데이터는 학습·벤치마크에 절대 들어가지 않아요. ④ 추정값(가려진 곳의 짐작, AI가 메운 곳)은 정답으로 저장하지 않아요.

표기: `src/rig.js:NNN` = 8.x 원본 줄 번호(진짜 소스), `rig.gen:NNN` = `v2/src/legacy/rig.gen.js`의 줄 번호(빌드가 만드는 파일, 고치지 않음).

---

## 0. 코드 배치와 고치는 곳

| 무엇 | 어디 | 고칠 때 |
|---|---|---|
| 리깅 엔진 전체(23만 자) | `src/rig.js` (8.x) | 8.x와 같이 쓰는 동작만. 2.0 전용 기능은 여기 넣지 않아요 |
| 2.0 전용 덧붙임 | `v2/tools/legacy.mjs`의 `patch(find, to, what)` | 찾을 글이 정확히 1번 있어야 해요(아니면 빌드가 멈춰요). 표정·겹친 다리·눌러서 고르기가 이미 이렇게 들어가 있어요 |
| 생성물 | `v2/src/legacy/rig.gen.js`, `rig.gen.css` | 절대 직접 고치지 않아요 (`node build.mjs`가 매번 새로 만들어요) |
| 바깥 함수 잇기 | `v2/src/legacy/shim.js` (`makeRig(deps)`; `czLoad=aiLoad`, `czCall=aiCall`, `idb`=`potato2.blobs`의 `kv:` 키) | 새 deps·내보낼 함수 추가 |
| 내보내는 함수 목록 | `legacy.mjs` 끝의 템플릿 `return { rgOpen, dpFill };` | Training Studio가 쓸 함수를 여기에 더해요 |
| 캐릭터 작업실 | `v2/src/rooms/character.js` (안내 단계 + 레이어 목록 → `rigOpen` → 8.x 창) | 진입 단추 |
| ONNX 실행 | `v2/src/core/ai.js` (일꾼 하나, 차례대로, `aiLoad(key)`가 `packBytes(fileIdOf(key))` 또는 `modelSource.mine(key)`) | 모델 교체 일반화 |
| 모델 목록 | `v2/packs.json` (팩 파일 id `czM_*`, sha256은 .gz 파일 기준), 원본 출처는 `tools/make_packs.py`, `v2/tools/make_*_pack.py` | |
| 선례 | `v2/src/ui/czlearn.js`, `v2/tools/czkit/*`, `v2/tests/czlearn.py` | 내보내기 ZIP·내 모델 자리·비교하기를 일반화해 재사용 |

빌드: `cd v2 && node build.mjs` (legacy.mjs 실행 → esbuild, `.py/.bat/.ipynb/.txt`는 글로 묶임). 시험: `python3 -I v2/tests/<이름>.py` (Playwright, `dist/v2/index.html`).

---

## 1. 현재 구조 분석

### 1.1 흐름 한눈에

```
character.js rigLayer/rigCanvas ─▶ shim.openRig ─▶ rgOpen(src/rig.js:1208)
   └ 보관본 있으면 rgRestore, 없으면 rgPrepare(src,W,H,tk) ─▶ rgWindow(①뼈대 ②부위 ③움직임)
rgPrepare (src/rig.js:844, rig.gen:989)
   1 작업 그림 c: 긴 쪽 ≤ RG_MAX(2048), 흰 바탕 합성           (좌표계 = 이후 모든 좌표)
   2 aiMask(c) [isnet] → rgPolish(선에 맞춰 가장자리 다듬기) = A0 (0~255)
   3 rgYolo('person') [czM_person] → 상자 거르기(점수≥0.4, 면적>1.2%, 마스크 안 20%+, NMS 0.55, 최대 4명)
   4a 2명 이상: 사람마다 rgPoseRun [czM_pose] → rgInstances [samE/samD] → 사람별 A
   4b 1명: 가장 큰 덩어리 → rgPoseRun → rgBodyOnly [SAM] (침대·베개 덜어내기, 12~80%일 때만 적용)
   5 배경 메우기(rgSmoothFill 또는 dpFill [LaMa]) → sh.bg
   6 앞뒤 순서: 상자 아래 끝이 아래일수록 앞 (휴리스틱)
   7 사람마다 rgCutTex → (여럿이면) rgFillBehind [LaMa, 가려진 몸 메우기 → L.fillM]
        → rgSkeleton(K) → rgFindEyes [czM_eye] → rgFindMouth(휴리스틱) → rgNewChar
   8 가슴 x로 '캐릭터 1, 2…' 이름, rgAutoParts(겹친 팔 떼기 [SAM]) → rgBuildLayer(층마다 그물·가중치)
```

### 1.2 함수별 분석

**rgPoseRun** — `src/rig.js:58`, `rig.gen:166`. 모델 `pose` = `czM_pose` = DWPose-l `dw-ll_ucoco_384.onnx`(fp16 가중치 저장).
- 입력: 원본 캔버스 `src`, `W,H`, 사람 상자 `box{x,y,w,h}`(작업 그림 px). 상자를 1.25배 키우고 288:384 비율로 맞춰 검정 바탕 288×384로 그려요. 정규화 ImageNet RGB(mean 123.675/116.28/103.53, std 58.395/57.12/57.375), NCHW, feed 이름 `input` [1,3,384,288].
- 출력 이름 `simcc_x` [1,133,576], `simcc_y` [1,133,768] (split ratio 2). 축마다 argmax → `bin/2`를 그림 좌표로 되돌림. 점수 = `min(maxX, maxY)`(정규화 안 된 SimCC 최댓값).
- 결과: `[[x, y, score] × 133]`, 작업 그림 px, 차례 = COCO-WholeBody(0–16 몸, 17–22 발, 23–90 얼굴 68, 91–111 왼손, 112–132 오른손). 왼쪽 = 캐릭터 기준(COCO 규칙).
- 저장: 없음. `people[i].K`로 rgPrepare 안에서만 쓰고 버려요(**AI 초기값이 남지 않음 → 기록 장치 필요**).

**rgSkeleton** — `src/rig.js:97`, `rig.gen:205`. 모델 없음(엔진).
- 입력 `K`(133점), 상자. 문턱 `T = 0.3`, 그림 밖 5% 넘으면 무시.
- 실제로 쓰는 점: 0–4(머리 중심 → `neck`, `head` 외삽), 5·6(어깨, **둘 중 하나라도 없으면 `rgSkeletonGuess`로 바뀌고 `stdOff`**), 7–10(팔꿈치·손목), 11–16(골반·무릎·발목), 17·18 / 20·21(엄지·새끼 발가락 → `aToe`/`bToe`), 손 91+{5,8,9,12,13,16,17}·112+같은 것(평균 → `aHand`/`bHand`). 안 쓰는 점: 19·22(뒤꿈치), 얼굴 23–90 전부, 손의 나머지 28점.
- 파생 관절: `root`(11·12 중점 또는 어깨에서 외삽, 화면 밖이면 `cut`=waist/spine/chest), `waist/spine/chest/neck/head`(보간), `aHand/bHand`, `aToe/bToe`. 이들은 DWPose 점과 1:1이 아니에요.
- 이름 규칙: `a*` = 캐릭터의 왼쪽 = COCO left(5,7,9,11,13,15), `b*` = 오른쪽(6,8,…).
- 출력 `{ joints: {id:{x,y,on}} (RG_STD 22개), conf(5–12 점수 평균), auto, cut }` → `rig.joints`. **보관됨**(`rgStore`, IDB `potato2/blobs`의 `kv:rig:<projectId>:m<mediaId>` 또는 `:c<canvasId>`, v2 레코드).

**rgInstances** — `src/rig.js:712`, `rig.gen:857`. 모델 MobileSAM(`samE` 인코더 + `samD` 다중 마스크 디코더; 설정 '정밀하게'면 같은 이름으로 SAM 2.1, `fileIdOf`).
- 입력: `sh`, `A0`(isnet 알파), `people[{box, K}]`. SAM 입력은 긴 쪽 1024(`rgSamEnc`, 키 `rig:<uid>`로 한 번만 인코딩).
- 프롬프트: 자기 몸 점 `[0,5,6,11,12,7,8]` 중 점수 ≥0.4이고 상자 안 → 양성, 다른 사람의 `[0,5,6,11,12]` 중 ≥0.5이고 내 상자 안 → 음성, 사람 상자. 후보 점수 = iou − (상자 넘침 1.25배면 1) − (너무 작으면 0.5).
- 픽셀 배정: SAM 해상도에서 A0>90인 칸마다 로짓이 가장 큰 사람, 아무도 없으면 BFS로 가까운 사람. 0.4% 미만인 사람은 버려요. `rgUpMask`로 W×H(0~255), `A = A0·up`.
- 출력 `[{A, K, box}]` → 사람마다 `rgCutTex` 텍스처. 사람별 마스크 자체는 저장 안 되고 `layers[base].tex`의 알파로만 남아요(**메운 곳 `fillM`이 섞여 있음**).

**rgAutoTwo** — `src/rig.js:750`, `rig.gen:895`. 모델 SAM. rgPrepare가 아니라 리깅 창 ② 부위 나누기의 '붙은 캐릭터 자동 나누기'(`act === 'autotwo'`, `src/rig.js:~1584`)에서만 불려요.
- 입력: 지금 캐릭터 `rig`(바탕 층 알파). 몸 안쪽 깊은 곳에서 서로 떨어진 시드 ≤14개 → 시드마다 SAM 단일 점 질의 → 후보(iou≥0.55, 면적 14~86%) → 같은/반대 덩어리 지지 수, 경계 선 세기(`rgEdge` ≥0.18), 양쪽 색 차이로 점수 → 서로 다른 후보 ≤4개를 다수결로 다듬음 → 눈이 든 쪽을 남기도록 뒤집음.
- 출력 `[{M(0~255), votes, edge, tone}]`, 창 상태 `st.two`(일시). 사용자가 붓으로 고친 뒤 '새 캐릭터로 떼기'를 누르면 `rig.more`에 새 캐릭터가 생겨요. 어느 후보를 받아들였는지는 남지 않아요.

**rgPrepare** — `src/rig.js:844`, `rig.gen:989`. 위 1.1의 지휘자. 오류는 `soft()`로 삼켜 기본값으로 진행(실패가 조용히 '틀린 결과'로 바뀜 → 교정 대상). `window.__potato.rigLast = { main, cut }`(시험용)만 남기고 중간 결과(A0, 상자 원본, K, SAM 결과)는 모두 사라져요.

**rgBuildLayer** — `src/rig.js:185`, `rig.gen:293`. 모델 없음(순수 엔진).
- 입력: `rig`(W,H, 격자 `gw×gh` = 긴 쪽 약 120칸, joints, chains, layers), 층 `L.tex`(알파>40인 칸이 '안쪽').
- 처리: 칸 거리 변환 → 관절마다 뼈 위 칸을 시드로 **알파로 이어진 칸만 지나는 측지 거리**(`rgGeo`) → `w = 1/(0.18 + d/R)^4` 정규화 → 이웃 평균 3회 → (단단하게: 심 0.92 이상 고정 + SOR 260회, 2.0 패치 `stiff` 거듭제곱) → 꼭짓점마다 상위 4관절(JI/JW) → 삼각형, `rgSortTris`(앞뒤), `rgPinWeights`.
- 바탕 층은 `cover > 0.25`인 관절만, 다른 층이 `bind`로 가져간 관절은 빼요. 뼈가 없는 조각은 가장 가까운 관절에 `stuck`.
- 출력 `L.mesh`(일시, 보관 안 함. 열 때마다 다시 계산).

**곁가지(교정 대상과 관련)**: `rgBodyOnly`(`src/rig.js:683`, SAM으로 몸만 남기기), `rgAutoParts`(`:631`, 몸 앞 팔 자동 떼기, 붓 경로 + `rgSamRefine`), `rgAutoLegs`(2.0 패치, 단추로만), `rgFindEyes`(`:901`, `czM_eye` YOLOv8n 단일 클래스, 머리 상자 안에서 ≤2개), `rgFindMouth`(`:814`, 색 휴리스틱, 못 찾으면 `est: true`), `rgFillBehind`(`:801`, LaMa로 가려진 몸 메움 → `L.fillM`), `rgYolo`(`:80`, 입력 긴 쪽 640·32배수·회색 114 바탕·0~1, `run`으로 첫 입력/첫 출력, 출력 [1,5,A] 단일 클래스만 해석, 점수<0.25 버림, ≤6개).

### 1.3 저장 위치 정리

| 데이터 | 형식 | 남는가 |
|---|---|---|
| 작업 그림 `main.src` | 캔버스 ≤2048, 흰 바탕 | `rgStore`에 WebP 0.95(손실) |
| isnet A0, person 상자 원본, 133점 K, SAM 로짓, rgAutoTwo 후보 | 배열 | **안 남음** |
| 사람별 마스크 | `layers[base].tex` 알파(+`fillM` 메운 곳 섞임) | PNG로 남음, 하지만 보이는 곳/메운 곳이 한 알파에 섞여요 |
| 부위 | 층 `{name(자유 글), z, bind, follow, hide, tex}` | 남음. 부위 이름이 정해진 분류가 아니에요 |
| 관절 | 22개 `joints`, `chains`(내 뼈), `zs`(팔다리 앞뒤), `cz`(캐릭터 앞뒤) | 남음 |
| 눈·입 | 상자 `{x,y,w,h,on}`, 입은 `est` | 남음 |
| 그물·가중치 | `L.mesh` | 안 남음(다시 계산) |

프로젝트 JSON(`potato2/projects`)에는 리깅 데이터가 없고, 영상 장면만 `rig: { key, src }`로 가리켜요(`rooms/video.js:1582`).

### 1.4 오류 분류

| 코드 | 단계 | 증상 | 원인 위치 | 학습으로 고치나 |
|---|---|---|---|---|
| `det.person.miss/merge/extra` | 인식 | 사람 수 틀림, 둘을 하나로, 물건을 사람으로 | `czM_person` + rgPrepare 문턱(0.4, NMS 0.55, ≤4) | **예**(person 탐지 미세조정). 문턱은 코드 |
| `pose.point` | 인식 | 관절 자리 틀림(긴 머리·치마·데포르메) | DWPose | **예**(클라우드) |
| `pose.lr_swap` | 인식 | 좌우가 바뀜(뒷모습·옆모습) | DWPose | **예**. 단, 엔진의 좌우 이름(`rgSideName`)은 코드 |
| `pose.low_conf` | 인식 | 점수<0.3이라 팔다리 꺼짐, 어깨 없어 기본 뼈대 | DWPose 점수 + `rgSkeleton` 문턱 | 모델은 예, 문턱은 코드 |
| `det.eye` | 인식 | 눈 놓침·엉뚱한 곳 | `czM_eye` | **예**(로컬 가능) |
| `seg.fg` | 분할 | 침대·베개·소품이 캐릭터로 | isnet(+ rgBodyOnly 휴리스틱) | **예**(isnet, 클라우드). rgBodyOnly 비율 문턱은 코드 |
| `seg.instance` | 분할 | 사람 A 머리카락이 B로, 경계 번짐 | rgInstances(SAM 프롬프트·배정 규칙) | 일부(SAM 디코더·RTMDet-ins·새 YOLO-seg). 프롬프트·배정 규칙은 코드 |
| `seg.part` | 분할 | 팔·다리 떼기 윤곽 틀림 | rgSamRefine/rgAutoParts | 일부(SAM 디코더). 붓 경로·채택 조건은 코드 |
| `seg.amodal` | 분할(추정) | 가려진 몸 메움이 어색 | rgFillBehind(LaMa) | **아니오**(정답이 아니라 생성). 정답 저장 금지 |
| `rig.map` | 리깅 | 133점→22관절 변환 틀림(목·머리 끝·손끝·발끝·골반 외삽, `cut`) | `rgSkeleton` | **아니오**(코드) |
| `rig.weight` | 리깅 | 팔을 움직이면 몸통이 딸려감, 찢어짐 | `rgBuildLayer`(측지 거리가 붙은 픽셀로 번짐, cover 0.25, 알파 40, 격자 120) | **아니오**. 부위가 제대로 나뉘면(분할 정답) 줄어요 |
| `rig.order` | 리깅 | 앞뒤가 틀림(캐릭터·팔다리·부위) | rgPrepare 6번 휴리스틱, `RG_J` 기본 z, `zs` | 현재 모델이 없어요. 정답은 모아 두되 학습 대상 아님 |
| `rig.mouth` | 리깅 | 입 자리 | `rgFindMouth` 휴리스틱 | 아니오(얼굴 점 68개로 대체 가능성 → 코드 개선 과제) |

연쇄 오류가 흔해요: `seg.fg`(침대 포함) → 상자가 커짐 → `pose.point` → `rig.map`. 그래서 샘플마다 **원인 단계**를 남겨요(2.4의 `errors`). `rig.*`는 학습 자료에서 빼고 '엔진 고칠 목록'으로만 내보내요.

---

## 2. 데이터 모델

### 2.1 저장소

- 새 IndexedDB **`potato2-train`**(v1)을 따로 열어요. 이유: `potato2`는 v1에서 스토어를 더하려면 판 올리기가 필요하고, `store.js:533`의 정리(`OWNED`)와 작업 삭제에 휘말리지 않게 하려고요. 프로젝트를 지워도 학습 데이터는 남아요(`origin`으로 출처만 가리킴).
- 스토어: `samples`(id → 샘플 JSON, 마스크는 RLE 글), `images`(id → PNG Blob), `thumbs`(id → 256px WebP), `meta`(키: `bench:<id>`, `exports:<stamp>`, `taxonomy`, `settings`).
- 그림: rgPrepare의 작업 그림 `c`(긴 쪽 ≤2048, 흰 바탕, AI가 실제로 본 그림)를 **PNG로 다시 구워** 저장해요(무손실 + NAI 글자 칸·숨은 끝 비트가 사라짐, czlearn과 같은 원칙). `image.scale` = 원본 대비 배율. 2048 PNG 약 3~6MB → 500장 ≈ 2.5GB. `navigator.storage.persist()` 요청, 목록 화면에 `estimate()` 표시.
- 마스크: **COCO 압축 RLE**(pycocotools `counts` 글, 열 우선 column-major, `size:[h,w]`). JS로 encode/decode(약 60줄, `rleFrString/rleToString` 이식). 2048 그림 한 장의 사람 마스크 ≈ 1~4KB. 편집 중에는 지금 샘플만 `Uint8Array`(W×H)로 풀어요.
- 해시: `sha256` = crypto.subtle로 RGBA 화소의 SHA-256(같은 그림 판정), `dhash` = 9×8 회색 차이 해시 64비트(16진 16자), `ahash` 64비트 보조.

### 2.2 고정 분류

**키포인트**: COCO-WholeBody 133 차례 그대로(DWPose 출력과 동일). 그룹: `body` 0–16, `foot` 17–22, `face` 23–90, `lhand` 91–111, `rhand` 112–132. 이름·뼈대 선·좌우 짝은 `v2/src/core/kp133.js` 하나에 두고 내보내기·벤치·학습 도구(`kp133.json`로 같이 내보냄)가 같이 써요.
좌우 짝(뒤집기·좌우 바꾸기): 몸 (1,2)(3,4)(5,6)(7,8)(9,10)(11,12)(13,14)(15,16), 발 (17,20)(18,21)(19,22), 손 91+i ↔ 112+i (i=0..20), 얼굴(iBUG 68, 0부터, 실제 번호는 +23): 턱 i↔16−i(i=0..7, 8 가운데), 눈썹 17↔26, 18↔25, 19↔24, 20↔23, 21↔22, 코 31↔35, 32↔34(27–30·33 가운데), 눈 36↔45, 37↔44, 38↔43, 39↔42, 40↔47, 41↔46, 입 48↔54, 49↔53, 50↔52, 55↔59, 56↔58, 60↔64, 61↔63, 65↔67(51·57·62·66 가운데).
리깅 관절과 1:1인 점: aSho5 aElb7 aWri9 aHip11 aKnee13 aAnk15 / bSho6 bElb8 bWri10 bHip12 bKnee14 bAnk16. 나머지 관절은 파생이라 133점 정답으로 되돌리지 않아요.

**부위(`parts-v1`, 20가지, 한 사람의 보이는 마스크를 빈틈·겹침 없이 나눔)**: 0 hair, 1 head(얼굴·귀, 머리카락 제외), 2 neck, 3 torso, 4 upper_arm_l, 5 lower_arm_l, 6 hand_l, 7 upper_arm_r, 8 lower_arm_r, 9 hand_r, 10 thigh_l, 11 shin_l, 12 foot_l, 13 thigh_r, 14 shin_r, 15 foot_r, 16 loose_cloth(치마·망토처럼 따로 흔들리는 옷), 17 tail, 18 wings, 19 prop(든 물건·몸에 붙은 소품). `_l` = 캐릭터의 왼쪽(= COCO left = 리깅 `a`). 분류를 바꾸면 `parts-v2`로 새로 만들고 옛 샘플은 변환표로 옮겨요(번호 재사용 금지). See-through 19부위(`potato_parts_server.py`)는 옷 중심이라 그대로 쓰지 않고, 부위 서버 결과는 '자동 채우기 후보'로만 써요.

### 2.3 상태 값

- 검수 `review.status`: `unreviewed`(미검수, AI 결과만) → `in_review`(검수중, 하나라도 고침) → `confirmed`(확정) | `excluded`(제외, 까닭 필수). 확정 샘플을 고치면 자동으로 `in_review`로 내려가고 `revision`이 올라가요. 내보내기·벤치는 `confirmed`만.
- 키포인트 가시성 `v`(COCO 규칙): 0 = 정답 없음(없음·화면 밖·모름), 1 = 가려졌지만 자리를 확실히 앎, 2 = 보임. 그리고 **`est`(추정) 표시**: 1이면 자리를 짐작한 것. **내보낼 때 `est=1`이거나 그 그룹이 '다 봤어요' 전이면 무조건 `v=0, x=y=0`**으로 나가요(저장은 하되 정답으로 쓰지 않음).
- 키포인트 출처 `src`: 0 = AI 값 그대로(안 봄), 1 = 사용자가 옮김, 2 = 사용자가 보고 그대로 둠(그룹 확인 때 0→2).
- 마스크: `visible`(보이는 픽셀, 정답)과 `amodal`(가려진 곳 포함 전체 모양)을 따로 둬요. `amodal`은 사용자가 직접 칠하고 `amodalSure: true`일 때만 정답. rgFillBehind가 메운 곳은 AI 기록(`ai.fillBehind`)에만 남고 절대 `visible`에 들어가지 않아요.

### 2.4 샘플 JSON (`potato-ts/1`)

```jsonc
{
  "schema": "potato-ts/1", "id": "ts_lq3k2a9xk1",           // uid('ts_')
  "created": 1765080000000, "updated": 1765080300000, "revision": 3,
  "review": { "status": "confirmed", "at": 1765080300000, "note": "", "excludeWhy": null },
  "split": { "set": "train", "locked": true, "by": "hash" },   // hash | user
  "dup": { "group": "ts_lq3k2a9xk1", "exact": [], "near": ["ts_…"] },
  "image": { "key": "ts_lq3k2a9xk1", "w": 1344, "h": 2048, "scale": 0.8, "sha256": "…", "dhash": "f0e1…", "ahash": "…",
             "origin": { "name": "abc.png", "projectId": "p…", "mediaId": "m…", "canvasId": null, "rigKey": "p…:m…" } },
  "models": {                                                // AI 초기값을 만든 모델 (1.3의 fileIdOf 기준)
    "isnet":  { "file": "czM_isnet",  "sha256": "7cfa…", "mine": null },
    "person": { "file": "czM_person", "sha256": "…",     "mine": { "name": "내-사람.onnx", "sha256": "…", "ver": 2 } },
    "pose":   { "file": "czM_pose",   "sha256": "…", "mine": null },
    "samE": { "file": "czM_samE", "sha256": "…" }, "samD": { "file": "czM_samD", "sha256": "…" }, "eye": { "file": "czM_eye", "sha256": "…" }
  },
  "pipeline": { "app": "2.0.0-alpha.35", "rgMax": 2048, "personThr": 0.4, "skelThr": 0.3, "samBig": false },
  "ai": {                                                    // 한 번 쓰고 다시 안 바꿔요. 'AI 다시 보기'는 ai2, ai3…로 따로
    "fg": "<RLE A0>0.5", "fgPolished": "<RLE>",              // isnet 날것(>127)과 rgPolish 뒤
    "personBoxes": [[x, y, w, h, score], …],                 // 거르기 전 원본
    "keptBoxes": [[x, y, w, h, score], …],
    "bodyOnlyCut": 0.18, "autoTwo": [{ "rle": "…", "votes": 4, "edge": 0.31, "picked": false }]
  },
  "persons": [{
    "pid": "p1", "name": "캐릭터 1", "order": 0,               // order: 0 = 맨 앞
    "ai": { "box": [x, y, w, h], "mask": "<RLE 사람별 보이는 곳>", "fillBehind": "<RLE 메운 곳, 정답 아님>",
            "kp": [[x, y, score], … ×133], "eyes": [[x, y, w, h, s]], "parts": [{ "name": "왼쪽 팔", "rle": "…", "from": "autoParts" }] },
    "gt": {
      "mask": { "visible": "<RLE>", "amodal": null, "amodalSure": false },
      "parts": { "hair": { "visible": "<RLE>" }, "upper_arm_l": { "visible": "<RLE>", "amodal": "<RLE>", "amodalSure": true } },
      "partOrder": ["hair", "hand_r", "head", "torso", "…"],   // 앞 → 뒤
      "kp": { "x": [133], "y": [133], "v": [133], "est": [133], "src": [133] },
      "kpGroups": { "body": "checked", "foot": "checked", "face": "todo", "lhand": "na", "rhand": "checked" }, // todo | checked | na(안 보임)
      "eyes": [{ "side": "l", "box": [x, y, w, h], "v": 2 }, { "side": "r", "box": [x, y, w, h], "v": 1 }]
    }
  }],
  "depth": { "personOrder": ["p2", "p1"] },
  "errors": [{ "code": "pose.lr_swap", "stage": "pose", "pid": "p1", "auto": true },
             { "code": "rig.weight", "stage": "rig", "pid": "p1", "auto": false, "note": "팔 들면 옆구리가 딸려와요" }]
}
```

- 좌표는 모두 `image`의 px(작업 그림 = AI 입력과 같은 좌표). 원본 크기로 가려면 `/scale`.
- `gt`가 없는 사람(새로 만든 샘플)은 '아직 안 고침'. 처음 고칠 때 `ai`를 복사해 `gt`를 만들고(`src=0`, `v` = 점수≥0.3이면 2 아니면 0, `est=0`, 모든 그룹 `todo`), 이후 `ai`는 읽기 전용.
- `errors[].auto`: AI↔정답 차이로 자동으로 붙임(예: 같은 사람에서 좌우 짝을 바꾸면 거리가 줄면 `pose.lr_swap`, 정답 사람 수 ≠ `keptBoxes` 수면 `det.person.*`). `stage: 'rig'`는 사용자가 고르는 것만, 학습 내보내기에서 빠져요.
- 프로젝트와의 관계: 샘플은 작업과 독립. `origin`은 출처 표시용. 같은 그림을 다시 넣으면 `sha256`로 알아보고 '이미 있는 샘플을 열까요?'를 물어요.

### 2.5 AI 초기값 잡기 (엔진은 그대로)

`legacy.mjs`에 패치 두 개만 더해요(8.x 파일은 그대로).
1. rgPrepare 안 기록: `rgPolish(await aiMask(c, W, H, tk), px, W, H)` → 날것 A0를 따로 받아 `sh.trace = { c, A0raw, A0, boxesRaw, kept, people: [{box, K}], bodyOnly, autoParts }`에 넣고, 끝(`return main;` 바로 앞)에서 `main.trace = sh.trace`. `rgStore`는 정해진 필드만 쓰므로 보관본 크기는 그대로예요.
2. 템플릿 끝 `return { rgOpen, dpFill }` → `return { rgOpen, dpFill, rgPrepare, rgAutoTwo, rgPoseRun, rgYolo, rgSkeleton, rgFindEyes, rgRestore }`. Training Studio는 창 없이 `rgPrepare`를 불러 같은 결과를 얻어요(같은 코드 경로 = 벤치 숫자의 기준).
3. (1단계 후반) 리깅 창 ② 줄에 '학습 데이터로 보내기' 단추 패치 → `deps.toTrain(main)`. 리깅 창에서 고친 것은 **후보**로만 넘어가요: 12개 1:1 관절 → `gt.kp`(`src=1`, 그룹 `todo`), 캐릭터별 `base.tex 알파>128 && fillM<128` → `visible` 후보, 층 이름은 부위 분류로 사용자가 짝지어요. 검수 없이 확정되지 않아요.

---

## 3. UI 계획 (캐릭터 작업실)

### 3.1 들어가는 곳

`rooms/character.js`의 단계 목록 아래에 4번 '**AI 정답 고치기 (학습 데이터)**'를 더해요. 레이어 줄마다 '정답 고치기' 단추, 그리고 '학습 데이터 모음…' 단추. 안내 글 예: "AI가 틀린 곳을 직접 고쳐 두면, 나중에 내 그림에 맞게 AI를 더 가르칠 수 있어요. 그림과 정답은 이 컴퓨터에만 저장돼요."

### 3.2 정답 고치기 창 (`ui/tstudio.js`, 2.0 DOM `h()` + Canvas 2D)

- 왼쪽 무대(그림 + 덮개), 오른쪽 탭: **사람 / 부위 / 관절 / 앞뒤 / 검수**. 위 줄: 보기 `AI 처음 값 | 고친 값 | 차이`(차이 = AI에만 있는 곳 빨강, 정답에만 있는 곳 초록), 되돌리기/다시 하기, 화면 맞춤.
- **사람 탭**: 사람 목록(색·이름·ID), 더하기·지우기·합치기. 도구: 붓 B / 지우개 E(Alt = 반대), 크기 `[` `]`, **눌러서 고르기** C(MobileSAM 점 질의, Alt-클릭 = 빼기; `samMask`/`samState` 재사용, 샘플마다 인코딩 1번), '가려진 부분 칠하기'(별도 층, 빗금 표시, '모양을 확실히 알아요' 체크 = `amodalSure`). 한 픽셀은 한 사람만(칠하면 다른 사람에서 빠짐 — 겹침은 amodal 층에서만).
- **부위 탭**: 부위 20가지 단추(좌우 묶음, 키 0–9 + Shift), 같은 붓·지우개·눌러서 고르기. 칠한 곳은 고른 사람의 보이는 마스크 안으로 잘라요. '빈 곳 보기'(아직 부위 없는 픽셀 강조). '리깅 부위 가져오기'(리깅 창에서 뗀 층 → 이름 짝짓기 창).
- **관절 탭**: 그룹 단추(몸 17 / 발 6 / 얼굴 68 / 왼손 21 / 오른손 21, 켜고 끄기). 점 끌기, Tab/Shift+Tab 다음·이전 점, 점 이름 말풍선. **V** = 가시성 돌리기(보임 → 가려짐·자리 확실 → 가려짐·짐작 → 정답 없음), **X** = 고른 그룹 좌우 바꾸기, **Shift+X** = 사람 전체 좌우 바꾸기(2.2의 짝 표), 그룹마다 '다 봤어요'(Enter 아님, 단추 + **G**). 왼쪽 파랑·오른쪽 주황, 추정 점은 속 빈 원, 정답 없음은 회색 ×. 눈 상자도 여기서(좌우 지정).
- **앞뒤 탭**: 사람 순서(끌어서, 위 = 앞), 고른 사람의 부위 순서(끌어서). 엔진의 `cz`/`zs`와 같은 뜻이지만 정답 기록일 뿐 엔진을 바꾸지 않아요.
- **검수 탭**: 상태 단추, 오류 표시(자동으로 붙은 것 + 고를 수 있는 `rig.*`, 메모), 체크 목록("사람 수가 맞아요 / 몸 관절을 다 봤어요 / 부위 빈 곳이 없어요(선택)") — 체크 안 된 항목이 있으면 확정할 때 "얼굴 점은 안 보신 것 같아요. 안 본 그룹은 정답 없이 나가요. 그래도 확정할까요?"처럼 물어요.
- 단축키(한글 자판도 글쇠 자리로 `baseKey`): B E C [ ] V X G H(덮개 숨기기) D(차이 보기) 1–5(탭) Ctrl+Z / Ctrl+Shift+Z, **Ctrl+Enter = 확정 후 다음**, Shift+Del = 제외, PgUp/PgDn = 이전·다음 샘플, Space 끌기 = 화면 이동, 휠 = 확대.
- 되돌리기: 샘플 안에서만(RLE 스냅샷 ≤60개). 저장은 바꿀 때마다 1초 뒤 자동(IDB), 창을 닫을 때 한 번 더.

### 3.3 GTX 1650 4GB / RAM 64GB

- 학습 없음. AI는 샘플을 처음 만들 때 rgPrepare 한 번 + 눌러서 고르기(MobileSAM 기본, 설정이 '정밀하게'여도 정답 고치기에서는 작은 모델을 권함) + 'AI 다시 보기'뿐이에요. 기존 일꾼·`aiFree`(90초 쉬면 내려놓기) 그대로.
- 무대는 WebGL 없이 Canvas 2D(리깅 창과 동시에 띄우지 않음). 덮개는 1/2 크기 캔버스로 그리고 확대 시에만 원래 크기.
- 메모리: 지금 샘플만 풀어 둠(사람 ≤4 × (보임·가림) + 부위 20 ≈ W×H×28바이트 ≈ 2048²에서 120MB 이내). 목록은 썸네일만.

---

## 4. 내보내기

### 4.1 넣는 것

`review.status === 'confirmed'`인 샘플만. 정답만: `gt.mask.visible`, `gt.parts.*.visible`, `kp`는 그룹 `checked`이고 `est=0`인 점만(나머지 `0,0,0`), amodal은 `amodalSure`만(별도 파일). `ai.*`와 `errors[stage=rig]`는 학습 자료에 안 들어가고, `meta/`(선택)와 `engine-issues.json`으로만 나가요.

### 4.2 ZIP 구조 (czlearn과 같은 '폴더에 넣기' 지원)

```
감자리깅학습/
  학습하기.bat, train.py, colab.ipynb, bench.py, 읽어보기.txt   (3단계 키트, 덮어씀)
  data-YYYYMMDD-HHMMSS/
    images/{train,val,test}/<id>.png
    coco/instances_{split}.json         COCO Instance Seg, category 1 = person, segmentation = 압축 RLE
    coco/parts_{split}.json             COCO Instance Seg, category 1..20 = parts-v1 (사람마다·부위마다 1개)
    coco/amodal_{split}.json            (있을 때만) amodalSure 마스크
    coco/person_keypoints_{split}.json  COCO Keypoints 17점 (keypoints 51개, num_keypoints, skeleton)
    coco/coco_wholebody_{split}.json    COCO-WholeBody 133점 (mmpose CocoWholeBodyDataset 형식)
    yolo-seg/person/{images,labels}/{split}, data.yaml (nc 1)
    yolo-seg/parts/{images,labels}/{split}, data.yaml (nc 20, 이름 차례 고정)
    yolo-det/{person,head,hand,eye}/…   기존 deepghs 탐지 모델 다시 가르치기용 상자 (아래)
    kp133.json, parts-v1.json, info.json, engine-issues.json
```

- **COCO-WholeBody 주석**: `keypoints`(17×3), `foot_kpts`(6×3), `face_kpts`(68×3), `lefthand_kpts`/`righthand_kpts`(21×3), `face_box`/`lefthand_box`/`righthand_box`(정답 점의 최소·최대 + 10% 여유, 없으면 `[0,0,0,0]`), `face_valid`/`lefthand_valid`/`righthand_valid`/`foot_valid`(그 그룹에 내보낸 점이 있으면 true), `bbox`(보이는 마스크 상자), `area`, `segmentation`(RLE), `iscrowd: 0`, `num_keypoints`(몸 17 중 v>0 개수). 133 차례는 DWPose와 같아서 그대로 미세조정 자료가 돼요.
- **YOLO-Seg**: 줄마다 `cls x1 y1 …`(0~1). 마스크 → 덩어리(8방향) → 바깥 윤곽(무어) → 더글러스-포이커(ε = 긴 쪽/800, czlearn과 같은 함수). 한 사람이 여러 덩어리면 Ultralytics `merge_multi_segment`처럼 폭 0 다리로 이어 한 줄로(별개 물체로 세지 않게). 구멍은 표현 못 해요(형식 한계, readme에 적음).
- **YOLO-Det(파생)**: person = 보이는 마스크 상자, head = hair+head 부위 합의 상자(부위가 없으면 그 사람 제외), hand = hand_l/hand_r 부위 상자(없으면 확인된 손 점 상자 + 15%), eye = `gt.eyes`(v=2만). 클래스는 각각 1개(기존 모델과 같은 이름 `person`/`head`/`hand`/`eye`).
- `czlearn.js`의 `blobs/trace/simplify`는 `v2/src/core/poly.js`로 옮겨 두 곳이 같이 써요(czlearn 동작 불변, `tests/czlearn.py`로 확인).

### 4.3 중복

- 같은 그림: `sha256` 같으면 '같은 그림'(새로 만들 때 막고, 이미 있으면 그 샘플을 열어요).
- 비슷한 그림: `dhash` 해밍 거리 ≤ 6이면 '비슷한 그림 후보', ≤ 2면 '거의 같음'. union-find로 묶어 `dup.group` = 가장 먼저 만든 샘플 id. 목록에서 묶음을 보여 주고 사용자가 '다른 그림이에요'로 풀 수 있어요(`dup.notDup` 기록).
- 내보내기 기본값: '거의 같음' 묶음은 가장 최근 확정 하나만, '후보' 묶음은 모두 넣되 **같은 묶음은 반드시 같은 split**(유출 방지).

### 4.4 학습·검증·시험 나누기

- `split.set` = `fnv1a('ts-split-v1:' + dup.group) % 100` → `<70 train`, `<85 val`, 나머지 `test`. **확정하는 순간 정해서 `locked`** 해요(나중에 자료가 늘어도 시험 묶음이 안 흔들림). 사용자가 바꾸면 `by: 'user'`.
- 묶음 안에서 잠긴 split이 서로 다르면 내보내기 요약에 경고하고, 나중에 확정된 쪽을 이번 내보내기에서 빼요.
- `info.json`: 앱 판, 스키마, 분류 판, 샘플 수(split별·부위별·그룹별 점 수), 데이터셋 지문 `datasetHash = sha256(정렬된 "id:revision" 목록)`, 만든 모델 목록(`models`의 합집합), 라이선스 안내 글.

---

## 5. 학습 키트 (`v2/tools/rigkit/`)

### 5.1 모델별 현실성

| 앱 키 / 팩 id | 원래 모델 | 바탕 가중치 | 틀 | 라이선스 | 필요한 VRAM(추정) | 판단 |
|---|---|---|---|---|---|---|
| `person` / czM_person | deepghs person_detect_v1.1_n (YOLOv8n, 1클래스) | HF `deepghs/anime_person_detection/person_detect_v1.1_n/model.pt` 있음 | Ultralytics | MIT(가중치), 도구 AGPL-3.0 | 640, batch 8: 약 2.5GB | **로컬(GTX 1650) 가능**, 1순위 |
| `eye` / czM_eye | anime_eye_detection v1.0_n (YOLOv8n) | `eye_detect_v1.0_n/model.pt` 있음 | Ultralytics | **OpenRAIL** + AGPL | 약 2.5GB | 로컬 가능 |
| `detP/detH/detN` | person v1.3_s, head v2.0_s, hand v1.0_s | 각 `model.pt` 있음 | Ultralytics | MIT / MIT / **OpenRAIL** + AGPL | s, batch 4~8: 3~4GB | 로컬 가능(빠듯), 코랩 권장 |
| `pose` / czM_pose | DWPose-l 384×288 (RTMPose-l 증류) | HF `yzd-v/DWPose/dw-ll_ucoco_384.pth`, 설정 `rtmpose-l_8xb32-270e_coco-ubody-wholebody-384x288.py`(DWPose 저장소) | MMPose 1.x(mmcv·mmengine) | Apache-2.0 | 학습 batch 32: 16GB+, batch 8 + fp16: 8GB 안팎 | **클라우드만**(코랩 T4/L4). 4GB는 백본 얼림 + batch 2도 불안정 |
| `isnet` / czM_isnet | skytnt anime-seg ISNet | `skytnt/anime-seg/isnetis.ckpt` | skytnt/anime-segmentation(PyTorch Lightning) | Apache-2.0 | 1024 입력: 8GB+ | 클라우드만 |
| `people` / czM_people | CartoonSegmentation RTMDet-Ins-L | `dreMaz/AnimeInstanceSegmentation/rtmdetl_e60.ckpt` | MMDetection 3.x | MIT | 12GB+ | 클라우드만, ONNX는 `make_people_pack.py` 경로 재사용 |
| `samD` / czM_samD | MobileSAM 디코더(다중 마스크) | MobileSAM `mobile_sam.pt` | segment_anything 코드 | Apache-2.0(ONNX 변환 Acly MIT) | 인코더 임베딩을 미리 뽑으면 디코더만: 2GB | 로컬 가능하지만 **실험**(효과 불확실, 3단계 끝) |
| (새) 사람 YOLO-seg | 없음 → deepghs person .pt에서 백본 이어 받기 | 위 | Ultralytics | AGPL | 3GB | 앱에 새 로더가 필요(4단계 후보). 지금은 내보내기만 |

### 5.2 구성

```
v2/tools/rigkit/
  train.py        czkit/train.py 구조 재사용(venv 자동, 고정 판, 이어서 하기, 결과-요약.txt)
                  --task person|eye|head|hand|pose|people|bg|samdec  --dry-run(자료 변환만, 시험용)
  train.bat       로컬은 person/eye/head/hand만 메뉴에 보여요(나머지는 "코랩에서 하세요")
  colab.ipynb     드라이브에 올린 감자리깅학습 폴더 → 모든 task. 첫 칸에 "그림이 구글로 올라가요" 확인
  bench.py        같은 시험 묶음으로 기본/내 모델 비교 (6.2)
  export_onnx.py  task별 ONNX 내보내기 + 앱 판정과 같은 검사(self-check)
  readme.txt      한글 안내 (czkit/readme.txt 문체)
```

- 자료 합치기: `data-*` 폴더를 모두 합치고 같은 id는 최근 것만(czkit과 같은 규칙). test split은 학습에 절대 안 써요(검증은 val).
- 학습 기본값: YOLO는 원래 `imgsz=640`, 원래 이름표, `epochs` 60~80, `patience`, AMP 검사(GTX 16xx에서 실패하면 Ultralytics가 끔). DWPose는 원래 설정에서 `load_from=dw-ll_ucoco_384.pth`, lr 1/10, 30~50 epoch, `CocoWholeBodyDataset`이 `coco_wholebody_{split}.json`을 그대로 읽음.

### 5.3 ONNX 내보내기 = 앱 로더와 정확히 같게

| 자리 | 입력 | 출력 | 내보내기 |
|---|---|---|---|
| person, eye (`rgYolo`, `t:'run'`) | 첫 입력, [1,3,h32,w32] 0~1 RGB, **크기 바뀜** | 첫 출력 [1, 5, A] (cx,cy,w,h,score), NMS 없음 | `model.export(format='onnx', dynamic=True, nms=False, simplify=True, opset=원래와 같게)`, nc=1 |
| detP/H/N (`detectBoxes`) | `images` | `output0` [1,5,A] 또는 [1,N,6] | 같음 |
| pose (`rgPoseRun`) | `input` [1,3,384,288] float32 | `simcc_x` [1,133,576], `simcc_y` [1,133,768] | mmdeploy 또는 `torch.onnx.export`(head가 SimCC 두 갈래를 내는 래퍼), opset 17, 고정 크기, 전처리는 앱이 해요(모델 안에 넣지 않음) |
| isnet (`aiMask`/`charMask`) | [1,3,1024,1024] 0~1 | 첫 출력 [1,1,1024,1024] 0~1(시그모이드 뒤) | 원래 `isnetis.onnx`와 같은 래퍼 |
| people (`peopleMasks`) | `image` [1,3,640,640] **BGR**, mean/std | `scores`, `boxes`, `kernels`(169), `mask_feat`[1,8,80,80] | `make_people_pack.py`의 내보내기 코드 재사용 |
| samD (`rgSamAsk`) | `image_embeddings, point_coords, point_labels, mask_input, has_mask_input, orig_im_size` | `masks`, `iou_predictions` | segment_anything `SamOnnxModel(return_single_mask=False)` |

모두 입출력 float32(가중치 fp16 저장은 괜찮음), ort-web 1.31.1이 여는 opset(≤20 권장). `export_onnx.py`가 onnxruntime으로 앱의 판정(6.1)과 같은 검사를 돌려 통과한 파일만 `결과/`에 둬요. ONNX `metadata_props`에 `potato_slot`, `names`, `imgsz`, `dataset_hash`, `base_sha256`, `trained_at`를 적어요(앱이 `onnxMeta`로 읽음).

---

## 6. 모델 교체·되돌리기·벤치마크

### 6.1 '내 모델' 자리 일반화 (`core/mymodels.js`)

지금: `czlearn.js`가 `modelSource.mine = key => …`를 혼자 차지하고, 자리 3개(det/segN/segM), 파일은 `potato2/blobs`의 `czmine:<slot>`, 설정 `czMine`, 판정 `judge()`(검열 모델 전용), 되돌리기는 '기본/내 모델' 전환뿐이에요.

바꿈:
- `registerSlots(group, [{ id, label, keys: ['pose'], probe: [[1,3,384,288]], judge(probeResult, meta) }])`. czlearn은 자기 자리 3개를 등록만 해요(키·설정 이름 그대로, 옮김 없음 → 기존 사용자 데이터 유지).
- 새 리깅 자리: `pose`, `person`, `eye`, `detP`, `detH`, `detN`, `isnet`, `people`, (실험) `samD`. 판정 예: pose는 출력 `simcc_x`/`simcc_y`가 있고 두 번째 차원이 133, 세 번째가 576/768이어야 해요. person/eye는 `[1,5,ANCH]`(ANCH = 40·52+20·26+10·13, 입력 [1,3,320,416])이고 `names`가 1개(`person`/`eye`). people은 출력 이름 4개와 `kernels` 마지막 차원 169.
- `aiProbe`는 지금 첫 입력 하나만 채워요 → `feeds`를 받을 수 있게 넓혀요(samD 판정용).
- **판(버전)과 되돌리기**: 파일 `potato2/blobs`의 `mymodel:<slot>:<ver>`, 설정 `myModels[slot] = { on, cur, hist: [{ ver, name, size, sha256, at, meta, bench }] }`, 자리마다 최근 3판. '기본 모델'(on=false), '이전 판으로'(cur 바꾸기), '지우기'. 바꿀 때마다 `aiReset()`(czlearn과 같음), AI 일이 도는 중이면 막아요.
- **모델팩**: `.potatomodel`(ZIP) = `manifest.json { format: 'potato-modelpack/1', slots: { pose: 'pose.onnx', person: 'person.onnx' }, dataset_hash, base: { pose: 'sha…' }, license: '…' }` + ONNX들. 넣을 때 모든 파일을 판정하고 **전부 통과해야** 한 번에 새 판으로 켜요. 팩 단위 기록(`myModels.__packs`)으로 '팩 넣기 전으로 되돌리기' 한 번에.
- `ai.js` aiLoad의 오류 글 '내 검열 모델을 올리지 못했어요'를 자리 이름으로 바꿔요(`modelSource.label(key)`).
- 설정 > AI 팩에 '내 리깅 모델' 칸(`minePane` 일반화). 샘플 `models.*.mine`에 `{name, sha256, ver}`를 적어 어느 모델이 초기값을 만들었는지 남겨요.

### 6.2 벤치마크

- 같은 자료: `confirmed && split.set === 'test'`, 실행마다 `datasetHash`를 기록(달라지면 결과끼리 비교하지 않음).
- 앱 안(기준): czlearn의 `flip` 방식을 일반화한 `withVariant(slot, 'base'|'mine', fn)`로 같은 그림을 두 번 돌려요. 모델 단위와 흐름 단위 둘 다:
  - person/detP: 상자 AP50, 재현율·정밀도(정답 = 보이는 마스크 상자), 사람 수 정확도.
  - eye/detH/detN: AP50.
  - isnet: 전경 IoU(정답 = 사람 보이는 마스크 합), 경계 F(3px).
  - 사람별 분할(rgPrepare 전체): 헝가리안 짝짓기 후 평균 마스크 IoU, 놓친/남은 사람 수.
  - pose: OKS 기반 AP(COCO-WholeBody 시그마 133개는 mmpose `configs/_base_/datasets/coco_wholebody.py` 고정 판에서 복사해 `kp133.js`·`kp133.json`에 둠), 그룹별 PCK@0.05(상자 대각선), **좌우 바뀜 비율**(짝을 바꾸면 더 가까운 비율), 정답 v=1(가려짐) 점의 오차 따로.
  - 리깅 영향(참고만): `rgSkeleton` 결과의 1:1 관절 12개 PCK, `autoSk=false` 비율.
  - 결과: 표 + `potato2-train/meta`의 `bench:<stamp>` `{ datasetHash, slot, base: {file, sha256}, mine: {sha256, ver}, metrics, perSample }`, CSV로 내보내기, 샘플별로 '가장 나빠진 10장' 바로 열기.
- 파이썬(`rigkit/bench.py`): 같은 전처리·후처리를 옮긴 것(rgPoseRun·rgYolo·charMask), pycocotools(segm AP), xtcocotools(WholeBody AP)로 코랩에서 앱에 넣기 전에 비교. 앱과 숫자가 다르면 **앱이 기준**이에요(readme에 명시).
- GTX 1650: 벤치는 한 모델씩 차례로, 끝나면 `aiFree`. 100장 기준 pose 두 번 + person 두 번이면 WebGPU로 수 분, CPU로 10~20분.

---

## 7. 라이선스 검토

| 구성 요소 | 가중치 라이선스 | 원래 학습 데이터 | 학습 도구 | 미세조정 결과를 남에게 줄 때 |
|---|---|---|---|---|
| DWPose dw-ll_ucoco_384 | Apache-2.0 (yzd-v/DWPose) | COCO-WholeBody(COCO 주석 CC BY 4.0, 이미지 Flickr 약관) + UBody(배포 약관 별도, 확인 필요) | MMPose Apache-2.0 | Apache-2.0 고지·변경 표시 유지하면 가능. UBody 약관 확인 전에는 '개인용' 권장 |
| deepghs person v1.1_n / v1.3_s, head v2.0_s | MIT | deepghs 데이터셋(웹 일러스트 출처, 그림 저작권은 별개) | Ultralytics **AGPL-3.0** | Ultralytics는 자기 도구로 학습한 모델에 AGPL이 미친다고 봐요 → **개인용만**(czkit과 같은 안내) |
| deepghs eye v1.0_n, hand v1.0_s | **OpenRAIL** | 같음 | Ultralytics AGPL | 사용 제한 조항이 파생 모델에도 따라가요(같은 제한을 붙여야 함). 개인용만 |
| skytnt anime-seg isnetis | Apache-2.0 | anime-segmentation 데이터셋(출처 혼합, 확인 필요) | anime-segmentation Apache-2.0 | 고지 유지 시 가능, 데이터 출처 확인 전에는 개인용 |
| CartoonSegmentation RTMDet-L | MIT | AnimeInstanceSegmentation 데이터 | MMDetection Apache-2.0 | 가능(MIT 고지) |
| MobileSAM (+ Acly ONNX) | Apache-2.0 (+MIT) | SA-1B(SAM 데이터 약관) | segment_anything Apache-2.0 | 가능(고지) |
| SAM 2.1 base+ | Apache-2.0 | SA-V | — | 교체 대상 아님 |
| See-through l2d_sam_iter2(부위 서버) | Apache-2.0 | — | — | 자동 채우기 후보로만 사용 |
| **사용자 데이터(NAI 그림)** | — | — | — | 생성물 권리는 NovelAI 약관에 따르지만, 원작 캐릭터 저작권·초상·성인 묘사는 별개. 데이터셋 ZIP은 **공개 배포 금지 권장**. NAI 정보(프롬프트)는 다시 구워 지워요 |

정책(앱·키트에 그대로 적용):
- 그림은 이 컴퓨터에만. 코랩은 사용자가 직접 드라이브에 올릴 때만, 노트 첫 칸에서 한 번 더 확인해요("그림이 구글 드라이브와 코랩으로 올라가요. 괜찮을 때만 계속해요.").
- 모델팩 `manifest.license`에 바탕 모델 라이선스를 자동으로 적고, OpenRAIL/AGPL 바탕이면 넣을 때 "혼자 쓰는 모델이에요. 남에게 나눠 주지 마세요."를 보여요.
- (3단계에 더함) **키트·내보낸 ONNX의 라이선스 한눈에**:

| 키트가 하는 일 | 쓰는 것 | 라이선스 | 결과(.onnx·.potatomodel)를 어떻게 |
|---|---|---|---|
| 사람·큰 사람·머리 찾기 다시 가르치기 | deepghs .pt(MIT) + Ultralytics 8.4 | MIT + **AGPL-3.0** | 혼자 쓰기. 남에게 주면 AGPL 의무(소스 공개 등)가 따라와요 |
| 눈·손 찾기 다시 가르치기 | deepghs .pt(**OpenRAIL**) + Ultralytics | OpenRAIL 사용 제한 + AGPL-3.0 | 혼자 쓰기. 나눌 때는 같은 사용 제한을 붙여야 해요 |
| 관절 점(DWPose) 다시 가르치기 | dw-ll_ucoco_384.pth(Apache-2.0) + `potato_pose.py`(감자 편집기가 PyTorch만으로 다시 짠 RTMPose 몸통, MMPose 코드 안 씀) | Apache-2.0, 원래 학습 자료 COCO-WholeBody·UBody 약관 | UBody 약관을 확인하기 전에는 혼자 쓰기 |
| ONNX 내보내기·검사 | PyTorch(BSD-3), onnx·onnxruntime(Apache-2.0/MIT), onnxslim(MIT) | 결과에 영향 없음 | — |
| 인물 윤곽·인물별 나누기·윤곽 따기(SAM) | 키트에서 학습하지 않음(판정만) | 5.1 표 그대로 | — |

  앱은 이 학습 도구를 담지 않아요(키트가 사용자 컴퓨터·코랩에서 받아요). 키트의 `읽어보기-학습도구.txt` 맨 끝과 `NOTICE.md`·`tools/notice.txt`의 '리깅 학습 도구' 항목에 같은 내용을 한국어로 적었어요. 모델팩 `manifest.license`는 `train.py`가 자리마다 바탕 라이선스를 이어 붙여 '혼자 쓰는 모델이에요. 남에게 나눠 주지 마세요.'로 시작해요.
- `NOTICE.md`, `tools/notice.txt`에 키트가 받는 바탕 가중치(DWPose .pth, deepghs .pt, MobileSAM .pt)와 학습 도구(Ultralytics AGPL, MMPose/MMDet Apache)를 더해요. 앱 자체는 학습 도구를 담지 않아요(키트가 사용자 PC에서 받음).

---

## 8. 단계별 구현 계획

공통: 사용자에게 보이는 글은 모두 '~해요'체. 새 시험은 팩 없이 `__potato.ai.aiFake`로 돌아가게(czlearn.py 방식) 만들고, 진짜 모델 시험은 `tests/rig.py`처럼 팩 폴더를 받는 것으로 따로 둬요. 단계마다 `node build.mjs` + 기존 시험(`npm test` 목록, 특히 `czlearn.py`, 그리고 팩이 있으면 `rig.py`, `legs.py`)이 통과해야 다음 단계로 가요. `package.json`의 test 목록은 단계마다 A 묶음만 고쳐요.

### Phase 1 — 수집·교정·검수·저장

산출물: AI 초기값 기록, `potato2-train` 저장소, 정답 고치기 창(사람·부위·관절·앞뒤·검수), 캐릭터 작업실 진입.

**WP1-A 데이터 층** (가진 파일)
- `v2/tools/legacy.mjs` — 2.5의 패치 1·2(trace 기록, 내보내는 함수 목록).
- `v2/src/legacy/shim.js` — `prepareForTrain(src, W, H, tk) → { main, trace }`, `autoTwo`, 모델 지문(`fileIdOf` + `MAN.files[].sha256` + `mymodels` 상태).
- 새 `v2/src/core/kp133.js` — 이름·그룹·좌우 짝·뼈대 선·12개 리깅 대응·시그마 자리.
- 새 `v2/src/core/rle.js` — COCO 압축 RLE encode/decode, 면적·상자, 행↔열 우선 변환.
- 새 `v2/src/core/tsdata.js` — DB 열기, CRUD, 스키마 검사·이주, `fromTrace()`(trace → `ai` 블록), `ensureGt()`, 상태 전이 규칙(확정 후 고치면 검수중), 해시(sha256·dHash·aHash), 썸네일, 저장 공간 추정.
- `v2/package.json` — test 목록에 `tsdata.py`, `tstudio.py`.
- 시험 새 `v2/tests/tsdata.py`: 흉내 AI로 `prepareForTrain` → 샘플 생성 → 다시 열기(새로 고침 후에도) 같음, `ai` 블록은 고쳐도 안 바뀜, RLE 왕복(무작위 마스크, 파이썬 쪽 디코더로 교차 확인), 같은 그림 두 번 → 막힘, 확정 뒤 수정 → 검수중·revision+1, NAI 글자 칸이 저장 그림에 없음.

**WP1-B 정답 고치기 UI** (가진 파일)
- 새 `v2/src/ui/tstudio.js` — 3.2의 창 전체(WP1-A의 함수는 아래 약속대로 부르고, 먼저 작은 흉내로 개발).
- `v2/src/rooms/character.js` — 4번 단계, 레이어별 '정답 고치기', '학습 데이터 모음…'(2단계 전까지는 간단한 목록).
- `v2/src/style.css` — `.ts-*` 규칙.
- 시험 새 `v2/tests/tstudio.py`: 창 열기 → 붓으로 사람 마스크 고침 → 관절 끌기 → V로 가려짐·짐작 → X로 좌우 바꾸기(짝 표 검사) → 그룹 '다 봤어요' → Ctrl+Enter 확정 → 닫고 다시 열기, 단축키(한글 자판), 되돌리기.

WP 사이 약속(먼저 정해 두는 함수 모양): `tsdata.create(trace, origin) → id`, `get(id)`, `put(sample)`, `list({status, split})`, `img(id) → ImageBitmap`, `setStatus(id, status, why)`, `rle.encode(Uint8Array, w, h) → {size, counts}`, `rle.decode(r) → Uint8Array`, `kp133.FLIP`, `kp133.GROUPS`.

**Phase 1 후반(선택, WP1-A가 맡음)**: 리깅 창 '학습 데이터로 보내기' 패치(2.5의 3), `fillM` 빼기 규칙 시험을 `tsdata.py`에 더함.

### Phase 2 — 내보내기·중복·나누기

**WP2-A 내보내기 엔진**
- 새 `v2/src/core/poly.js`(czlearn의 `blobs/trace/simplify` 옮김) + `v2/src/ui/czlearn.js`는 import만 바꿈.
- 새 `v2/src/core/tsexport.js` — COCO instances/parts/amodal, COCO Keypoints 17, COCO-WholeBody 133, YOLO-seg(person·parts, 여러 덩어리 잇기), YOLO-det(person·head·hand·eye), `info.json`, `engine-issues.json`, split 계산·잠금, 중복 묶기(union-find), `datasetHash`.
- `v2/package.json` — `tsexport.py`, `czlearn.py`(회귀) 확인.
- 시험 새 `v2/tests/tsexport.py`: 확정만 나감, 추정 점·안 본 그룹 = `0,0,0`, amodal은 확실할 때만, RLE를 파이썬으로 풀어 원래 마스크와 같음, WholeBody 필드·`*_valid`·`*_box`, YOLO 줄 형식(0~1, 짝수 개), split 결정성(두 번 내보내도 같음, 자료를 더해도 잠긴 것 안 움직임), 비슷한 그림 묶음 = 같은 split, `pycocotools`가 있으면 `COCO(json)`으로 읽힘.

**WP2-B 모음·검수 화면**
- 새 `v2/src/ui/tslist.js` — 학습 데이터 모음: 썸네일 격자, 상태·split·오류 코드로 거르기, 비슷한 그림 묶음 보기·'다른 그림이에요', 한꺼번에 제외, 저장 공간, 내보내기 창(ZIP / 폴더에 넣기 — czlearn의 `pickDir`·`writeInto`·`makeZip` 재사용), 결과 안내 토스트.
- `v2/src/rooms/character.js` — 모음 단추를 `tslist`로.
- `v2/src/style.css` — `.tsl-*`.
- 시험 새 `v2/tests/tslist.py`: 거르기, 묶음 풀기, 제외 까닭 필수, 내보내기 창 → ZIP 이름·폴더 구조.

### Phase 3 — 학습 키트·모델 교체·벤치마크

**WP3-A 학습 키트(파이썬 쪽)**
- 새 `v2/tools/rigkit/{train.py, train.bat, colab.ipynb, bench.py, export_onnx.py, readme.txt}` (5장).
- `v2/src/core/tsexport.js` — 키트 파일을 ZIP 맨 위에 넣기(czlearn `kitFiles` 방식, .bat CRLF·readme BOM).
- `NOTICE.md`, `tools/notice.txt` — 7장의 추가 고지.
- 시험 새 `v2/tests/rigkit.py`: 파이썬만(토치 없이) `train.py --dry-run`으로 내보낸 ZIP → Ultralytics 자료 폴더·mmpose용 json 변환 확인, `export_onnx.py --check`가 흉내 ONNX(czlearn.py의 `onnx()` 도우미 방식)로 판정 규칙을 앱과 똑같이 적용하는지. 진짜 학습은 수동 확인 목록(코랩 T4에서 person 1회, pose 1회)으로 남겨요.

**WP3-B 앱 쪽 교체·벤치**
- 새 `v2/src/core/mymodels.js`(6.1), `v2/src/core/ai.js`(`aiProbe` feeds, 오류 글), `v2/src/ui/czlearn.js`(자리 등록으로 바꿈, 동작 동일), `v2/src/ui/aitools.js`(설정 칸 '내 리깅 모델'·모델팩 넣기), 새 `v2/src/ui/tsbench.js`(6.2, 결과 표·CSV·나빠진 샘플 열기), `v2/package.json`.
- 시험 새 `v2/tests/tsmodels.py`: 자리별 판정(맞는/틀린 흉내 ONNX: pose 133 아님, YOLO 2클래스, end2end), 넣기 → 켜짐 → `aiReset`, 판 3개 쌓기·이전 판으로·기본으로·지우기, 모델팩 하나라도 틀리면 아무것도 안 바뀜, 팩 단위 되돌리기, 기존 `czmine:` 사용자 데이터가 그대로 보임. `tests/czlearn.py` 전부 통과(회귀).
- 시험 새 `v2/tests/tsbench.py`: 알려진 값으로 지표 검사(같은 마스크 IoU=1, 반쯤 겹침 IoU 값, 한 점 좌우 바꿈 → 좌우 바뀜 비율, OKS 손계산 값), 흉내 AI로 기본/내 모델 결과가 달라지게 해 표·`bench:` 기록·`datasetHash` 확인.

### 이후(이번 계획 밖, 기록만)

- `rig.*` 오류 모음(`engine-issues.json`)으로 `rgSkeleton` 대응 규칙·`rgBuildLayer` 번짐 고치기(학습 아님, 8.x와 함께).
- 사람 YOLO-seg 새 로더(사람 상자 + rgInstances를 한 모델로), 부위 분할 모델(parts-v1), 얼굴 68점으로 입 찾기 바꾸기.

---

## 9. 위험과 정할 것

- **좌우 정의**: 앱 전체가 '캐릭터 기준 왼쪽 = COCO left'를 지켜야 해요. UI에는 "캐릭터의 왼손(그림에서는 보통 오른쪽)"처럼 늘 두 가지로 적어요.
- **추정값 새는 길**: rgFillBehind 알파, 리깅 층 알파, AI 점 그대로 확정 — 세 군데 모두 내보내기 단계에서 한 번 더 걸러요(`tsexport` 시험에 고정).
- **저장 공간**: 2048 PNG가 크면 사용자가 '그림 크기 줄여 저장(긴 쪽 1536)'을 고를 수 있게(좌표는 배율로 같이 바꿈). 기본은 원래 작업 그림.
- **AI 다시 보기**: 모델을 바꾼 뒤 옛 샘플의 `ai`는 그대로 두고 `ai2`로 더해요(벤치가 아닌 비교 보기용).
- **8.x 쪽 변경**: rgPrepare 글자가 바뀌면 legacy.mjs 패치가 빌드에서 멈춰요(의도한 안전장치). 패치는 찾을 글을 짧고 안정된 줄로 골라요.

---

## 1단계 구현 메모 (계획과 달라진 곳·다음 단계가 알 것)

- **패치(legacy.mjs)**: 2.5의 패치 1·2를 그대로 넣었어요(엔진 동작은 그대로, `sh.trace`에 적기만). trace = `{ c, W, H, scale, A0raw, A0, boxesRaw, kept, people[{ cz, cid, name, box, K, A, fillM, eyes }], autoParts[{ cid, name, tex }], bodyOnly, trim }`. 몸만 남기기 비율은 엔진이 이미 두는 `sh.cutTried`를 읽어요. `rgFindEyes`가 점수를 버려서 눈 점수는 `null`이에요. 보통 '캐릭터 움직이기'에서도 `main.trace`가 붙지만 대부분 이미 있는 배열을 가리키는 것이라 늘어나는 메모리는 W×H 한 장(A0raw) 정도예요.
- **shim.js**: `prepareForTrain(src, W, H, tk) → { main, trace, models }`, `trainPacksReady()`, `trainProgress(title)`, `autoTwo(rig, tk)`, `modelPrints()`, `pipelineInfo()`. 내 모델 정보는 `modelSource.about(key)`가 있으면 그 값을 적어요(3단계 `mymodels.js`가 채울 자리, 지금은 늘 `null`).
- **스키마 더한 것**: `review.checks`(검수 탭 체크 `{ count, body, parts }`), 사람의 `removed: true`(AI가 찾은 사람을 지워도 AI 기록은 남겨야 해서 목록에서 빼지 않고 표시만 해요. 새로 더한 사람은 그냥 지워요), `ai.trim`. `revision`은 1부터, '확정 → 고침'일 때만 올라가요. `ai.autoTwo`는 아직 늘 `[]`(정답 고치기 창에 '붙은 캐릭터 자동 나누기'를 넣지 않았어요).
- **나누기 잠금은 1단계에서 이미 해요**: 확정하는 순간 `split = { set: splitOf(dup.group), locked: true, by: 'hash' }`. 지금은 `dup.group` = 자기 id예요. 2단계에서 비슷한 그림 묶기를 넣을 때 **확정 전** 샘플의 `dup.group`만 바꾸고, 이미 잠긴 것은 4.4대로 경고·제외해요.
- **자동 오류**: `det.person.miss/extra`는 '사람 수가 맞아요'를 체크한 뒤에만, `pose.lr_swap`·`pose.point`는 '다 봤어요'인 묶음의 짐작 아닌 점만으로 붙여요(저장할 때마다 다시 계산, 손으로 고른 `rig.*`는 그대로).
- **단축키**: 숫자 1–5 = 탭인데, 부위 탭에서는 숫자가 부위(1–9, 0 / Shift+숫자)라서 이 탭에서만 탭 바꾸기가 Alt+숫자예요. 나머지는 3.2 그대로(한글 자판은 `baseKey`).
- **화면**: 덮개는 확대 0.75배 미만이면 1/2 크기, 넘으면 원래 크기로 다시 그려요. 되돌리기는 RLE 글 스냅샷(≤60)이고 바뀐 층만 다시 담아요. 부위는 사람마다 부위 번호 지도(W×H 한 장)로 풀어 두고 `rle.encodeLabels`로 한 번에 담아요.
- **1단계에 안 넣은 것**: 부위의 가려진 모양(amodal) 칠하기 UI(스키마는 받아요), '리깅 부위 가져오기' 이름 짝짓기 창(대신 AI가 뗀 부위를 고른 부위로 가져오는 단추), 리깅 창의 '학습 데이터로 보내기'(1단계 후반·선택), 'AI 다시 보기'(ai2), 그림 크기 줄여 저장. 얼굴·손 시그마는 `kp133.SIGMAS`에 `null`로 자리만 있어요(3단계에서 mmpose 고정 판에서 옮겨요).
- **kp133**: 얼굴 점의 좌우(`SIDE`)는 iBUG 차례로 정했어요. 짝의 앞 번호가 캐릭터의 오른쪽인데, 아랫입술(55·56·65)만 반대예요.
- **시험**: `tests/tsfake.py`(흉내 AI·그림·팩 넣은 척, 두 시험이 같이 씀), `tests/tsdata.py`, `tests/tstudio.py`. 진짜 팩으로는 손으로만 확인했어요(그림은 올리지 않음).

---

## 2단계 구현 메모 (계획과 달라진 곳·3단계가 알 것)

### 만든 것
- `v2/src/core/poly.js` — czlearn의 `blobs/trace/simplify`를 그대로 옮기고(czlearn은 import만 바꿈, `tests/czlearn.py` 통과), `maskPolys(M, W, H, minA)`(덩어리마다 다각형, 화소 가운데 좌표, ε = 긴 쪽/800)와 `mergeSegments(segs)`(Ultralytics `merge_multi_segment`와 같은 결과, `tests/tsexport.py`가 진짜 함수와 견줘요)를 더했어요.
- `v2/src/core/tsexport.js` — `plan(all)`(무엇이 들어가고 빠지는지 + 문제 목록, 이미지 안 읽음), `build(all, { fmt: 'png'|'jpg', yoloImages, stamp }, say, job)` → `{ dir, files: [{ name, blob }], count, problems, skipped, info }`, `kpOut(p, W, H)`(내보낼 점 규칙 하나), `datasetHash(items)`, `ROOT = '감자리깅학습'`, `SPLITS`, `FORMAT = 'potato-ts-export/1'`.
- `v2/src/ui/tslist.js` — 학습 데이터 모음(`openTrainList`), 내보내기 창(`exportDialog`), `runExport(all, o, 'zip'|'dir')`, `stats(all)`. tstudio.js의 임시 목록은 지웠어요. AI 메뉴에 '학습 데이터 내보내기 (COCO·YOLO)…'(`char.trainExport`).
- `files.js`에 `pickFolder(id, title)`(czlearn의 pickDir를 옮겨 같이 씀).
- 시험 `tests/tsexport.py`, `tests/tslist.py` (package.json·release-v2.yml 등록, CI에 `pip install pycocotools`). tsexport.py는 pycocotools `COCO()`로 15개 파일을 읽어 마스크를 풀고, Ultralytics가 있으면 `check_det_dataset`·`verify_image_label`로 YOLO 폴더 6개를 검사해요(없으면 그 부분만 건너뜀, CI에는 Ultralytics를 깔지 않아요 — 무거워서).

### 계획과 달라진 곳
- **중복 묶음**: `dup.group`을 확정 여부와 상관없이 모든 샘플에서 다시 계산해요(union-find, 묶음 이름 = 가장 먼저 만든 샘플). 잠긴 나누기는 안 바뀌어요. 대신 **확정할 때 같은 묶음에 이미 잠긴 샘플이 있으면 그 나누기를 따라가요**(`split.by: 'group'`, 새 값). 그래서 앞으로 확정하는 비슷한 그림은 늘 같은 나누기예요. 그래도 어긋나면(손으로 바꾼 `setSplit` → `by: 'user'`, 또는 1단계에서 이미 잠긴 것) 내보낼 때 먼저 확정한 쪽을 따르고 나중 것을 빼며 경고해요(4.4 그대로).
- 묶음 계산은 `potato2-train/meta`의 `dupidx` 색인(`{ id: { d: dhash, c: created, nd: notDup, g, n } }`)으로 해요. 만들 때·지울 때·'다른 그림이에요'(`markNotDup(a, b)` → 두 샘플의 `dup.notDup`)·모음을 열 때(`refreshDups()`) 맞춰요. `dup`은 저장소가 관리해서 `put()`은 저장된 `dup`을 유지해요(열린 창의 옛 값이 덮지 않게). 이어짐은 이행적이에요(A~B, B~C면 A·C가 '다른 그림'이어도 한 묶음).
- **'거의 같음'(≤2)**: 같은 묶음 안에서 거리 ≤ 2로 이어진 것끼리 가장 최근에 확정(`review.at`)한 하나만 내보내요.
- **가려진 모양 파일** `coco/amodal_{split}.json`: 확실한(`amodalSure`) 것이 하나라도 있으면 세 나누기 모두 만들어요. category 1 = person, 2..21 = 부위(부위 번호 + 2). 각 주석에 `visible_id`(보이는 곳 주석 id).
- **덧붙인 필드**(COCO 도구는 무시함): image `potato_id`, `potato_revision`; 사람 주석 `potato_pid`, `depth_order`(내보내는 사람끼리 0 = 맨 앞); 부위 주석 `person_id`(instances의 id), `part_order`(내보내는 부위끼리 0 = 맨 앞, partOrder에 없으면 null). 사람 주석 id는 instances·person_keypoints·coco_wholebody에서 같아요. image id는 내보내는 샘플을 id 차례로 1부터(자료가 늘면 바뀌니 `potato_id`로 이어요).
- WholeBody `face_box/lefthand_box/righthand_box` = 내보낸 점의 최소·최대에서 양쪽으로 10%씩. `*_valid` = 그 묶음에 내보낸 점이 있으면 true. 몸 category의 `keypoints`는 133개 이름, `person_keypoints`는 17개 + COCO 뼈대 19줄(1부터).
- YOLO-det 손: 손 부위가 없으면 '다 봤어요'인 손 점(2개 이상)의 상자 + 양쪽 7.5%(= 15%). 눈은 `gt.eyes`의 `v === 2`만 — 눈 상자는 ensureGt가 AI 값으로 만들고 따로 '다 봤어요'가 없어서, 확정이 곧 검수예요(3단계에서 눈 확인 체크를 더할지 정해요).
- 내보낼 사람이 없는 확정 샘플(사람을 모두 지운 것, 빈 마스크)은 빈 정답(빈 글 파일)으로 나가요(찾지 말아야 할 그림). 보이는 곳이 빈 사람은 그 사람만 빼요.
- 그림: 저장한 PNG(만들 때 다시 구운 것, IHDR·IDAT·IEND만)를 그대로, JPG를 고르면 흰 바탕에 0.95로 다시 구워요. **YOLO 폴더마다 그림 사본**(`yoloImages`, 기본 켬)을 넣어요. 끄면 `data.yaml`에 '그림을 옮겨 쓰라'는 줄이 붙고 YOLO 폴더에는 labels만 있어요 → 3단계 train.py가 `images/{split}`에서 링크·복사해 주면 좋아요.
- YOLO `data.yaml`: 검증용이 0장이면 `val: images/train`(주석으로 알림), 시험용이 0장이면 `test:` 줄을 빼요(Ultralytics가 없는 폴더에서 멈추지 않게).
- 데이터 폴더에 `읽어보기.txt`(BOM·CRLF)를 넣었어요. 키트 파일은 아직 없어요(3단계).
- 내보낼 때마다 `meta`에 `exports:<stamp>` = `{ dir, at, datasetHash, count, how }`.
- 문제 알림 단계: `err`(막힘: 확정 0개), `warn`(그림 밖 점, 빈 마스크, '사람 수가 맞아요' 안 함, 나누기 어긋남, 거의 같은 그림, 검증용 0개), `info`(확정 안 한 샘플 수, 제외 수, 안 본 묶음, 짐작한 점, 시험용 0개). 모음의 '문제로 거르기 > 내보내기 문제가 있는 것'은 warn 이상만.
- 엔진 오류(`engine-issues.json`)는 제외한 것만 빼고 상태와 상관없이 모든 샘플의 `stage: 'rig'`를 모아요(`{ id, name, status, pid, person, code, text, note }`).

### 3단계가 쓸 것
- **ZIP/폴더 모양**: `감자리깅학습/data-YYYYMMDD-HHMMSS/` 아래 4.2 그대로 — `images/{train,val,test}/<id>.png|jpg`, `coco/{instances,parts,person_keypoints,coco_wholebody}_{split}.json`(+ `amodal_{split}.json`), `yolo-seg/{person,parts}/`, `yolo-det/{person,head,hand,eye}/` (각 `images|labels/{split}/<id>.*`, `data.yaml`: `train/val/test` 상대 경로, `path` 없음 → yaml 폴더 기준), `kp133.json`, `parts-v1.json`, `info.json`, `engine-issues.json`, `읽어보기.txt`. ZIP 이름 `리깅학습자료-<stamp>.zip`. 키트는 `tslist.runExport`에서 czlearn처럼 `ROOT/` 맨 위에 덮어쓰기로 더하면 돼요(`build` 결과의 이름은 ROOT 아래 상대 경로).
- COCO `file_name` = `<id>.<ext>`이고 그림 폴더는 `images/{split}/`. mmpose: `CocoWholeBodyDataset(ann_file='coco/coco_wholebody_train.json', data_prefix=dict(img='images/train/'))`. Ultralytics: `data='yolo-seg/person/data.yaml'`.
- 같은 id가 여러 data- 폴더에 있으면 최근 폴더 것만(czkit 규칙). `info.json.samples[]` = `{ id, file, split, splitBy, revision, group, w, h, scale, persons }`로 합칠 때 판(revision)을 견줘요.
- **벤치 자료**: 앱 안에서는 `T.list({ status: 'confirmed' })` → `X.plan(all).items.filter(it => it.split === 'test')`(중복·나누기 어긋남이 빠진 같은 목록), 지문은 `X.datasetHash(그 items)`(정렬한 `id:revision`의 SHA-256). 정답 점은 `X.kpOut(p, W, H)`(내보내기와 같은 규칙), 마스크는 `p.gt.mask.visible`(RLE, `rle.decode`). 파이썬 쪽은 `coco/*_test.json`이 같은 자료예요(`info.json.datasetHash`는 내보낸 전체의 지문이라, 시험용만의 지문은 bench.py가 test 샘플의 `id:revision`으로 다시 계산해야 해요).
- `kp133.SIGMAS`의 얼굴·손은 아직 `null`(1단계 메모 그대로) → `kp133.json`에도 null로 나가요.

---

## 3단계 구현 메모 (계획과 달라진 곳·4단계가 알 것)

### 만든 것
- **`v2/tools/rigkit/`** (내보낸 ZIP의 `감자리깅학습/` 맨 위에 덮어써요 — 이름: `학습하기.bat`, `train.py`, `potato_pose.py`, `export_onnx.py`, `bench.py`, `코랩에서-학습하기.ipynb`, `읽어보기-학습도구.txt`(BOM·CRLF). 데이터 폴더의 `읽어보기.txt`와 이름이 겹치지 않게 했어요)
  - `train.py`: czkit 구조 그대로(.venv 자동, torch 2.7.1+cu126·ultralytics 8.4.228 고정, 이어서 하기 = `자료서명`, 결과-요약.txt BOM·CRLF). `--task person|eye|head|hand|person-s|pose`, 묶음 `rig`(사람→눈), `detect`(머리·손·큰 사람), `all-local`. `isnet|people|samdec`은 안내 글만 내고 끝나요. `--dry-run`은 torch 없이 자료만 합쳐 `작업/자료-<종류>/`와 `작업/자료-요약.json`을 만들어요(시험용). `--data-root`, `--epochs`, `--batch`, `--pose-part auto|head|full`, `--lr`.
  - YOLO: GTX 16xx에서 AMP 끔(NaN 방지), 메모리 모자라면 batch 반으로 다시, `freeze=10`, AdamW lr0 5e-4, 가르치기 전·후 mAP50(검증용). 내보낸 뒤 `export_onnx.check` 통과한 것만 `결과/`에.
  - 관절 점: **MMPose 없이** `potato_pose.py`(CSPNeXt-L + RTMPose 머리, `dw-ll_ucoco_384.pth`를 그대로 읽어요, SimCC KL 손실, 데이터 증강은 cv2 아핀·좌우 뒤집기(133점 짝 바꿈)). 앱의 rgPoseRun과 같은 잘라내기(정답 상자 ×1.25, 3:4)를 1px 안쪽으로 맞춰 확인했어요. `auto`는 CPU이거나 그래픽카드 7.5GB 미만이면 **머리 부분만**(실험), 넘으면 전체. 앞으로 BN은 평가 모드 고정, warmup + cosine, 검증 OKS AP가 안 오르면 일찍 멈춤. opset 17, 고정 384×288, 여러 장(batch 축) 허용.
  - `export_onnx.py`: `check(path, slot)`이 앱 `judgeRig`와 같은 규칙(아래), `export_yolo`, `export_pose`, `add_meta`/`meta_of`(`potato_slot`, `names`, `imgsz`, `dataset_hash`, `base_sha256`, `base_model`, `trained_at`, `license`). 원래 모델 7개가 모두 `check`를 통과해요.
  - `bench.py`: 앱 `tsbench.js`와 같은 지표·같은 시험 묶음(가장 최근 data- 폴더의 test, 지문 = test 샘플 `id:revision` SHA-256 앞 12자리)·같은 전처리(rgYolo 레터박스 416, rgPoseRun 아핀, isnet 1024). 결과는 `결과/견주기-<자리>-<때>.json`(표는 화면에).
  - 학습 끝에 `결과/내-리깅-모델.potatomodel`(가르친 자리를 모두 담은 모델팩)을 만들어요.
  - `코랩에서-학습하기.ipynb`: 첫 칸이 '그림이 구글 드라이브·코랩으로 올라가요' 확인(`네`를 적어야 `UPLOAD_OK = True`, 올리는 칸이 `assert UPLOAD_OK`), 설치 → ZIP 올리기 → `--dry-run`으로 자료 확인 → TASK 칸(`rig` 기본, `pose` 권장) → 결과 받기 → 코랩에서 지우기. 고급 칸은 인물 윤곽·인물별 나누기가 왜 키트에 없는지 안내만.
- **`v2/src/core/mymodels.js`**: 자리 그룹 등록(`registerSource({ mine, about, label })` — czlearn이 검열 3자리를 원래 저장소(`czMine`, `czmine:<slot>`) 그대로 등록), 리깅 자리 `person, eye, detP, detH, detN, pose, isnet, people, samD`(samD는 큰 SAM을 쓸 때 꺼져요). 설정 `myModels[slot] = { on, cur, hist: [{ ver, name, size, sha256, at, meta, pack? }], next }`, 파일 `mymodel:<slot>:<ver>`, 최근 3판(`KEEP`). `addVersion/setOn/useVersion/rollback/dropVersion/dropSlot`, 바꿀 때마다 `aiReset()`, AI 일이 도는 중이면 막아요(`aiBusy`). `judgeRig(u8, slot)`(한국어 오류 글), `importPack`(모두 통과해야 한 번에, `myModels.__packs` 최근 5개) / `undoPack` / `exportPack`, `withVariant(slot, 'base'|'mine', fn)`(견주기용, 설정은 안 바꿔요).
- **`v2/src/core/ai.js`**: `t:'probe'`가 `{ 이름: { dims, data } }` feeds도 받아요(samD 판정). 오류 글은 `modelSource.label(key)`로 자리 이름(기본 '내 검열 모델' 그대로). `modelSource = { mine, about, label }`.
- **`v2/src/ui/rigmodels.js`**: 설정 > AI 팩 '내 리깅 모델' 칸(자리마다 기본/내 모델, 판 고르기, 이전 판으로, 넣기…, 지우기 + 모델팩 넣기…/만들기/팩 넣기 전으로/견주기…), 명령 `ai.rigBench`, `ai.rigPackIn`.
- **`v2/src/ui/tsbench.js`**: 6.2 지표(AP50 101점 보간, 문턱 위 재현율·정밀도·사람 수, OKS·OKS AP·묶음별 PCK@0.05·좌우 바뀜·v=1 오차, 마스크 IoU·경계 F 3px), `runBench(slot)` → `meta`의 `bench:<stamp>:<slot>`(`potato-bench/1`), 결과 창(표, CSV, 가장 나빠진 10장 열기). 문턱: person .4, eye .25, detP .25, detH .35, detN .33(앱 기본값과 같게).
- **눈 상자 확인**: `gt.eyeCheck = 'todo'|'checked'|'na'`(새 필드, 옛 샘플은 `todo`로 채움). 정답 고치기 창 눈 칸에 '다 봤어요'/'안 보여요', 확정할 때 `todo`면 알림. 내보내기: 사람 하나라도 `todo`인 그림은 `yolo-det/eye`에서 **빼요**(정답 글 파일 없음 = 그 종류의 정답 없음), `na`는 빈 정답. `count.eyeImages/eyeSkipped`.
- **YOLO 그림 한 곳**: `yoloImages` 기본 끔(설정 이름 `tsExport3`로 바꿔 옛 기본값을 덮지 않게). `train.py`가 `images/<split>`에서 정답 글이 있는 그림만 하드링크(안 되면 복사)해 `작업/자료-<종류>/`를 만들어요. 옛 자료(YOLO 폴더 안 그림 사본)도 읽어요.
- `kp133.SIGMAS` 133개 모두 채움(COCO-WholeBody, mmpose 판과 같은 값) → `kp133.json`도.
- `legacy/shim.js`에 `rigYolo`, `rigPose`(벤치가 앱과 같은 코드로 돌게). `*.gen.js`는 건드리지 않았어요.
- 도움말: '캐릭터 학습 데이터' 항목 갱신 + 눈 상자 다 봤어요, 가르치기(내 컴퓨터/코랩), 가르친 모델 넣기, 되돌리기, 견주기, 라이선스, '새로 바뀐 것'.
- 시험: `tests/rigkit.py`(진짜 앱 내보내기 → `--dry-run` 합치기·판 높은 것 이기기·시험용 빠짐·눈 안 본 그림 빠짐·하드링크·Ultralytics 검사, `export_onnx.check` 규칙·오류 글, `make_pack` → 앱이 그 팩을 넣음, torch가 있으면 SimCC·손실·ONNX 내보내기. onnx·torch·ultralytics가 없으면 그 부분만 건너뛰어요 — CI), `tests/tsmodels.py`, `tests/tsbench.py`(지표를 bench.py 함수와 같은 입력으로 견줘요). package.json·release-v2.yml 등록.

### 계획과 달라진 곳
- **DWPose를 MMPose 없이**: mmcv 빌드가 윈도·GTX 1650에서 너무 자주 깨져서 `potato_pose.py`로 다시 짰어요. 원래 가중치가 그대로 들어가고(키 이름 같음), 원래 모델을 자기 예측에 견주면 OKS AP 1.0이에요. 그래서 **4GB 로컬에서도 '머리 부분만' 가르치기**가 돼요(실험, 효과는 자료 양에 따라). 계획의 '클라우드만'은 '코랩 권장, 4GB는 머리 부분만'으로 바뀌었어요.
- **isnet·people·samD는 학습을 넣지 않았어요**: 앱에서 판정(`judgeRig`)·넣기·되돌리기·견주기(isnet)는 되지만, 키트는 안내만 해요. people은 MMDetection 12GB+, isnet은 1024 입력 8GB+라서 코랩 무료(T4 15GB)에서도 빠듯하고, samD(MobileSAM 디코더)는 효과가 불확실해 계속 **실험** 표시예요. 사람이 다른 방법으로 만든 ONNX도 같은 규칙만 맞으면 넣을 수 있어요.
- 판정 규칙(앱 `judgeRig` = `export_onnx.check`): person/eye = 첫 출력 `[1, 4+n, 2730]`(입력 [1,3,320,416]으로 돌려 봄), 크기 고정·NMS 넣은 모델은 거절, `names`가 있으면 자리 이름과 같아야 해요. detP/H/N = 입력 `images`, 출력 `output0` `[1,5,A]` 또는 `[1,N,6]`. pose = 입력 `input`, `simcc_x [1,133,576]`, `simcc_y [1,133,768]`. isnet = `[1,1,1024,1024]`. people = 입력 `image`, `scores/boxes/kernels(…×169)/mask_feat [1,8,80,80]`. samD = 6개 입력 feeds로 돌려 `masks [1,4,…]`, `iou_predictions [1,4]`.
- 모델팩은 `.potatomodel` 그대로지만 `manifest.base`는 바탕 모델 SHA-256, 각 ONNX의 `metadata_props`에 `dataset_hash`가 있어 견주기 결과에 '어느 자료로 가르쳤는지'가 남아요. 견주기 자료 지문과 학습 자료 지문은 서로 다른 것(시험용 vs 학습·검증용)이라 같을 필요는 없어요.
- 계획의 '사람별 분할 흐름 견주기'(rgPrepare 전체, 헝가리안)와 '리깅 영향(rgSkeleton PCK)'은 넣지 않았어요(4단계 후보). 견주기는 모델 단위만이에요.
- 샘플 `models.*.mine` 기록은 하지 않았어요(AI 초기값은 `ai.*`에 이미 있고, 어느 판이 켜져 있었는지는 견주기 기록·설정 기록으로 충분해서).

### 확인한 것 (손으로, 그림은 올리지 않음)
- 앱 내보내기(흉내 AI 24장) → `train.py --dry-run` → Ultralytics `check_det_dataset` 통과, CPU로 `--task person --epochs 1`(합성 자료 mAP50 0 → 54.5, 12초) → ONNX 검사 통과 → 모델팩. `--task pose --epochs 1`(CPU, 머리 부분만) → 내보내기·검사 통과.
- 진짜 onnxruntime-web으로 앱에서: 사람 찾기 넣기, 엉뚱한 자리(관절 모델을 사람 자리에)는 한국어 오류로 거절, 모델팩(사람 2판 + 관절) 넣기 → 관절 결과가 기본과 최대 6.8px 달라짐, 견주기 person·pose, 결과 창, 팩 넣기 전으로 — 오류 없음.
- **앱 ↔ 파이썬 숫자 차이**(같은 진짜 그림, 같은 원래 모델): 사람 상자 5px 안쪽, 관절 점 중앙값 1.5~2.7px, 90번째 백분위 상자 대각선의 0.5~1.3%. 그림 줄이는 방법(브라우저 캔버스 vs cv2) 차이예요. 그래서 bench.py 숫자는 앱과 소수점까지 같지는 않아요 → **앱이 기준**(readme에도 적음). 무작위 사각형 같은 이상한 그림에서는 관절 OKS가 몇 점까지 벌어질 수 있어요(6.1 vs 7.1).
- 지표 정의 자체는 `tests/tsbench.py`가 같은 입력으로 bench.py 함수와 앱 함수를 견줘 같은지 확인해요.

### 한계·4단계가 알 것
- GTX 1650에서 진짜 학습(GPU)은 이 저장소 환경에 그래픽카드가 없어 손으로 못 돌렸어요(CPU로 끝까지 흐름만). AMP 끔·batch 반으로 줄이기는 코드로만 있어요 → 사용자가 처음 돌릴 때 결과-요약.txt를 받아 보면 좋아요.
- 관절 점 머리 부분만 가르치기는 **실험**이에요. 확정 샘플이 수십 장이면 오히려 나빠질 수 있어서, 견주기로 확인하고 아니면 '기본 모델로'.
- 코랩 노트는 구조·첫 칸 확인만 시험했고(JSON), 진짜 코랩에서 돌려 보지는 않았어요.
- 새 YOLO-seg 사람 모델(5.1 마지막 줄), 흐름 단위 견주기, people/isnet 학습은 4단계 후보예요.


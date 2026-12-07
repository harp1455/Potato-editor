# 구성 요소와 라이선스

```
감자 편집기 — 함께 쓰는 구성 요소
- onnxruntime-web 1.31.1 : Copyright (c) Microsoft Corporation, MIT License (https://github.com/microsoft/onnxruntime)
- deepghs/anime_censor_detection censor_detect_v1.0_s, v1.0_n : MIT License (https://huggingface.co/deepghs/anime_censor_detection)
    바꾼 점: 가중치를 16비트로 줄여 저장, 계산은 32비트
- 01miku/anime-nsfw-segm-yolo26 nano, medium : MIT License (https://huggingface.co/01miku/anime-nsfw-segm-yolo26)
    바꾼 점: 16비트 가중치 그대로 두고 계산만 32비트로 바꿔 저장
- MobileSAM : Apache License 2.0 (https://github.com/ChaoningZhang/MobileSAM, 전문 https://www.apache.org/licenses/LICENSE-2.0)
    ONNX 변환: Acly/MobileSAM, MIT License (https://huggingface.co/Acly/MobileSAM)
    바꾼 점: 가중치를 16비트로 줄여 저장
- skytnt/anime-seg isnetis : Apache License 2.0 (https://huggingface.co/skytnt/anime-seg)  ※ 설치판 AI 팩
    바꾼 점: 가중치를 16비트로 줄여 저장
- Real-ESRGAN RealESRGAN_x4plus_anime_6B, 4B32F : BSD-3-Clause, Copyright (c) 2021 Xintao Wang (https://github.com/xinntao/Real-ESRGAN)
    ONNX 변환: deepghs/imgutils-models, MIT License. 바꾼 점: 가중치를 16비트로 줄여 저장  ※ 설치판 AI 팩
- LaMa (big-lama) : Apache License 2.0 (https://github.com/advimman/lama)  ※ 설치판 AI 지우개 팩
    ONNX 변환: Carve/LaMa-ONNX, Apache License 2.0 (https://huggingface.co/Carve/LaMa-ONNX)
    가중치: dreMaz/AnimeMangaInpainting (애니·만화용으로 다시 학습한 LaMa), MIT License (https://huggingface.co/dreMaz/AnimeMangaInpainting)
    바꾼 점: ONNX 그래프에 애니·만화용 가중치를 넣고(정규화 층은 합성곱에 합쳐서) 가중치를 16비트로 줄여 저장
- DWPose (dw-ll_ucoco_384, 온몸 뼈대 찾기) : Apache License 2.0 (https://github.com/IDEA-Research/DWPose, https://huggingface.co/yzd-v/DWPose)  ※ 설치판 AI 캐릭터 뼈대 팩
    바꾼 점: 가중치를 16비트로 줄여 저장
- deepghs/anime_eye_detection v1.0_n (애니 눈 찾기) : OpenRAIL (https://huggingface.co/deepghs/anime_eye_detection)  ※ 설치판 AI 캐릭터 뼈대 팩
    바꾼 점: 가중치를 16비트로 줄여 저장. Ultralytics YOLO 계열 구조
- deepghs/anime_person_detection v1.1_n (애니 사람 찾기) : MIT License (https://huggingface.co/deepghs/anime_person_detection)  ※ 설치판 AI 캐릭터 뼈대 팩
    바꾼 점: 가중치를 16비트로 줄여 저장. Ultralytics YOLO 계열 구조
- informative-drawings (선화 모델, ControlNet 'lineart' 주석기) : MIT License, Copyright (c) 2022 Caroline Chan (https://github.com/carolineec/informative-drawings)
    ONNX 변환: deepghs/imgutils-models, MIT License. 바꾼 점: 가중치를 16비트로 줄여 저장  ※ 설치판 AI 선화 추출 팩
- mp4-muxer 5.2.2 : Copyright (c) 2023 Vanilagy, MIT License (https://github.com/Vanilagy/mp4-muxer)  ※ 움짤 MP4 저장
- Mediabunny 1.66.0 : Copyright (c) 2026-present Vanilagy and contributors, Mozilla Public License 2.0 (https://github.com/Vanilagy/mediabunny, 전문 https://mozilla.org/MPL/2.0/)  ※ 영상 자막 번역의 '자막 입힌 영상 저장'. 고치지 않고 그대로 넣었어요
- Animate.css 4.1.1 : Copyright (c) 2020 Daniel Eden, MIT License (https://github.com/animate-css/animate.css)  ※ 움짤 글자 움직임
    바꾼 점: @keyframes를 숫자 데이터로 옮겨 캔버스에서 계산
- gl-transitions : Copyright (c) 2017-present gl-transitions contributors, MIT License (https://github.com/gl-transitions/gl-transitions)
    MIT로 공개된 장면 넘김 196가지 (지은이는 각 넘김에 적힌 대로)  ※ 움짤 특수 장면 넘김
- 리깅 학습 도구(감자리깅학습, 학습 자료 ZIP에 함께 넣는 파이썬 파일): 이 프로그램에는 학습 도구와 바탕 가중치가 들어 있지 않고, 사용자 PC(또는 코랩)에서 처음 켤 때 받아요.
    받는 것: PyTorch (BSD-3-Clause), Ultralytics YOLO 8.4 (AGPL-3.0, https://github.com/ultralytics/ultralytics), onnx (Apache-2.0),
    바탕 가중치 deepghs person v1.1_n·v1.3_s·head v2.0_s (MIT), eye v1.0_n·hand v1.0_s (OpenRAIL, 사용 제한이 가르친 모델에도 따라가요),
    DWPose dw-ll_ucoco_384.pth (Apache-2.0, 원래 학습 자료 COCO-WholeBody·UBody 약관이 따로 있어요).
    potato_pose.py는 DWPose(RTMPose, MMPose Apache-2.0)의 구조를 PyTorch로 다시 쓴 거예요. 바꾼 점: MMPose 없이 읽고 가르치고 ONNX로 내보내요.
    가르친 모델은 혼자 쓰는 용도로만 쓰세요 (Ultralytics AGPL-3.0, OpenRAIL 사용 제한). 사용자 그림(NovelAI 그림 포함)은 사용자 PC에만 둬요.
참고: 두 찾기 모델은 Ultralytics YOLO 계열 구조예요. Ultralytics는 자기 도구로 학습한 모델에 AGPL-3.0이 적용된다고 보고 있어서,
      이 프로그램을 팔거나 상업 제품에 넣으려면 따로 확인이 필요해요.

MIT License (위에서 MIT로 적힌 구성 요소마다, 각 저작권자)
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files
(the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge,
publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:
The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR
ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH
THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

설치판 껍데기는 Tauri(MIT 또는 Apache-2.0)로 만들었어요.

# 에셋 목록 파일 규격 (pote-manifest.json) — 검토안 v1

배포할 때 '목록 파일도 올리기'를 켜면 대상 폴더에 `pote-manifest.json`이 함께 올라가요.
NAIP와 포테 스튜디오가 서로를 부르지 않고도 같은 에셋 묶음을 알아볼 수 있게 하려는 단순한 JSON이에요.
**키·비밀 값은 넣지 않아요.**

```json
{
  "schema": "pote-r2-manifest",
  "version": 1,
  "generatedAt": "2026-12-12T13:57:00.000Z",
  "generator": "Pote Studio",
  "bucket": "assets",
  "prefix": "DH2/",
  "source": { "bucket": "assets", "prefix": "DH/" },
  "preset": "DH 갱신",
  "count": 2,
  "items": [
    {
      "path": "01.webp",
      "file": "01.webp",
      "code": "01",
      "size": 48213,
      "etag": "9b2cf535f27731c974343645a3985328",
      "sha256": "…64글자…",
      "processed": true,
      "source": { "key": "DH/01.webp", "etag": "…" }
    },
    {
      "path": "sub/a.png", "file": "a.png", "code": "a", "size": 1024, "etag": "…",
      "processed": false, "source": { "key": "DH/sub/a.png", "etag": "…" }
    }
  ]
}
```

| 칸 | 뜻 |
| --- | --- |
| `schema`, `version` | 규격 이름과 판. 읽는 쪽은 모르는 칸을 무시하고, `version`이 더 크면 읽기만 해요 |
| `bucket`, `prefix` | 이 목록이 설명하는 폴더 |
| `source` | 어느 폴더에서 만들어졌는지 |
| `items[].path` | `prefix` 뒤의 상대 경로 (하위 폴더 포함) |
| `items[].code` | 확장자를 뺀 파일 이름 = 이미지 코드(상황코드). 이름을 바꾸지 않으므로 원본과 같아요 |
| `items[].etag` | R2가 준 ETag. '그대로인지' 견줄 때만 써요. 내용 지문(MD5)이라고 믿지 않아요 |
| `items[].sha256` | 처리본의 내용 지문 (포테 스튜디오가 올린 처리본에만 있어요) |
| `items[].processed` | 처리본이면 true, 원본을 그대로 복사한 것이면 false |
| `items[].source` | 원본의 경로와 그때의 ETag |

- 태그(`tags`)는 v1에서는 비워 뒀어요. NAIP가 그림마다 태그를 어디에 두는지(파일 안, R2의 덧붙인 값, 따로 둔 목록)를 확인한 뒤 `items[].tags: string[]`로 넣을 수 있어요.
- R2에 붙어 있던 덧붙인 값(`x-amz-meta-*`)과 Cache-Control은 목록 파일과 상관없이 처리본에도 그대로 옮겨 붙여요.
- 에셋 수를 세거나 맞춰 볼 때 `pote-manifest.json` 자신과 `_pote_backup/` 아래는 빼요.
- NAIP 쪽에서 이 파일을 읽을지, NAIP가 같은 모양의 파일을 쓸지는 아직 정하지 않았어요 (NAIP 코드를 보지 못했어요).

"""시험용 견본 파일을 그 자리에서 만들어요. 따로 받은 견본 폴더가 없어도 빌드 기계(CI)에서 똑같이 돌아요.
쓰는 법: spec = importlib.util.spec_from_file_location('samples', HERE / 'samples.py') … 처럼 불러요 (python3 -I라서 같은 폴더를 바로 import하지 못해요)."""
import io
import json
import math
import struct
import wave
from PIL import Image, ImageDraw, PngImagePlugin

CHAR_NAME = 'char_A_01.png'
LONG_NAME = '웹툰_긴그림_800x18000.png'
PROMPT = 'muscular adult man, short black hair, beard, tank top'


def char_png():
    """832×1216 그림: 파란 바탕, 살색 타원, 어두운 띠, 가운데 아래(416, 1140) 둘레에 분홍(255,0,140) 둥근 네모 약 2만 8천 화소.
    NAI가 만든 그림처럼 Software·Source·Description·Comment 글 조각이 들어 있어요."""
    im = Image.new('RGB', (832, 1216), (70, 90, 130)); d = ImageDraw.Draw(im)
    d.ellipse((216, 160, 616, 1000), fill=(205, 150, 110))
    d.rectangle((300, 420, 532, 520), fill=(40, 45, 70))
    d.rounded_rectangle((296, 1080, 536, 1200), radius=30, fill=(255, 0, 140))
    info = PngImagePlugin.PngInfo()
    meta = {'prompt': PROMPT, 'steps': 28, 'seed': 1000, 'sampler': 'k_euler_ancestral'}
    for k, v in (('Software', 'NovelAI'), ('Source', 'NovelAI Diffusion V4.5 4BDE2A90'), ('Description', PROMPT), ('Comment', json.dumps(meta))):
        info.add_text(k, v)
    b = io.BytesIO(); im.save(b, 'PNG', pnginfo=info); return b.getvalue()


def long_png():
    """800×18000 웹툰 그림 (WebP 한 변 한도 16383px보다 길어요): 밝은 회색 바탕에 1500px마다 검은 테두리 6px 컷 12개, 컷마다 조금씩 다른 색."""
    im = Image.new('RGB', (800, 18000), (245, 245, 245)); d = ImageDraw.Draw(im)
    for k in range(12):
        y = 60 + 1500 * k
        d.rectangle((40, y, 760, y + 1340), fill=(220, 225, 235 - 8 * k), outline=(0, 0, 0), width=6)
    b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()


def sound_wav(sec=2.0, rate=22050):
    """짧은 소리 파일 (440Hz 사인파, 모노 16비트 WAV)."""
    b = io.BytesIO()
    with wave.open(b, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b''.join(struct.pack('<h', int(8000 * math.sin(2 * math.pi * 440 * i / rate))) for i in range(int(sec * rate))))
    return b.getvalue()

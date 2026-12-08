# -*- coding: utf-8 -*-
# 포테 스튜디오 리깅 학습 도구: 온몸 뼈대 찾기 모델(DWPose-l 384×288, RTMPose 구조)을 MMPose 없이 PyTorch만으로 만들어요.
#   - 원래 가중치(yzd-v/DWPose의 dw-ll_ucoco_384.pth, Apache-2.0)를 그대로 읽어요 (키 이름이 MMPose와 같아요)
#   - 구조: CSPNeXt-P5(깊이 1.0, 너비 1.0, 채널 주의) + RTMCC 머리(GAU), 출력 simcc_x [N,133,576], simcc_y [N,133,768]
#   - MMPose 1.3.2의 cspnext.py, csp_layer.py, rtmcc_block.py, rtmcc_head.py, KLDiscretLoss, SimCCLabel과 같은 계산이에요 (Apache-2.0)
# MMPose(mmcv)는 윈도우·새 파이썬에 설치하기가 아주 어려워서, 학습·내보내기에 꼭 필요한 부분만 옮겼어요.
import math
import pickle
import types

import torch
import torch.nn as nn
import torch.nn.functional as F

IN_W, IN_H, K, SPLIT = 288, 384, 133, 2.0
MEAN = (123.675, 116.28, 103.53)
STD = (58.395, 57.12, 57.375)
SIGMA = (6.0, 6.93)   # SimCC 정답 분포의 폭 (원래 설정과 같아요, 칸 단위)


class ConvModule(nn.Module):
    def __init__(self, cin, cout, k, stride=1, padding=0, groups=1, eps=1e-5):
        super().__init__()
        self.conv = nn.Conv2d(cin, cout, k, stride, padding, groups=groups, bias=False)
        self.bn = nn.BatchNorm2d(cout, eps=eps)
        self.activate = nn.SiLU(inplace=True)

    def forward(self, x):
        return self.activate(self.bn(self.conv(x)))


class DWConv(nn.Module):   # DepthwiseSeparableConvModule
    def __init__(self, cin, cout, k, stride=1, padding=0):
        super().__init__()
        self.depthwise_conv = ConvModule(cin, cin, k, stride, padding, groups=cin)
        self.pointwise_conv = ConvModule(cin, cout, 1)

    def forward(self, x):
        return self.pointwise_conv(self.depthwise_conv(x))


class ChannelAttention(nn.Module):
    def __init__(self, c):
        super().__init__()
        self.global_avgpool = nn.AdaptiveAvgPool2d(1)
        self.fc = nn.Conv2d(c, c, 1, 1, 0, bias=True)
        self.act = nn.Hardsigmoid()

    def forward(self, x):
        return x * self.act(self.fc(self.global_avgpool(x)))


class CSPNeXtBlock(nn.Module):
    def __init__(self, cin, cout, add_identity):
        super().__init__()
        self.conv1 = ConvModule(cin, cout, 3, 1, 1)
        self.conv2 = DWConv(cout, cout, 5, 1, 2)
        self.add_identity = add_identity and cin == cout

    def forward(self, x):
        y = self.conv2(self.conv1(x))
        return y + x if self.add_identity else y


class CSPLayer(nn.Module):
    def __init__(self, cin, cout, n, add_identity):
        super().__init__()
        mid = int(cout * 0.5)
        self.main_conv = ConvModule(cin, mid, 1)
        self.short_conv = ConvModule(cin, mid, 1)
        self.final_conv = ConvModule(2 * mid, cout, 1)
        self.blocks = nn.Sequential(*[CSPNeXtBlock(mid, mid, add_identity) for _ in range(n)])
        self.attention = ChannelAttention(2 * mid)

    def forward(self, x):
        y = torch.cat((self.blocks(self.main_conv(x)), self.short_conv(x)), 1)
        return self.final_conv(self.attention(y))


class SPPBottleneck(nn.Module):
    def __init__(self, cin, cout, ks=(5, 9, 13)):
        super().__init__()
        mid = cin // 2
        self.conv1 = ConvModule(cin, mid, 1)
        self.poolings = nn.ModuleList([nn.MaxPool2d(k, 1, k // 2) for k in ks])
        self.conv2 = ConvModule(mid * (len(ks) + 1), cout, 1)

    def forward(self, x):
        x = self.conv1(x)
        return self.conv2(torch.cat([x] + [p(x) for p in self.poolings], 1))


class CSPNeXt(nn.Module):
    ARCH = [[64, 128, 3, True, False], [128, 256, 6, True, False], [256, 512, 6, True, False], [512, 1024, 3, False, True]]

    def __init__(self):
        super().__init__()
        self.stem = nn.Sequential(ConvModule(3, 32, 3, 2, 1), ConvModule(32, 32, 3, 1, 1), ConvModule(32, 64, 3, 1, 1))
        for i, (cin, cout, n, add, spp) in enumerate(self.ARCH):
            st = [ConvModule(cin, cout, 3, 2, 1)]
            if spp:
                st.append(SPPBottleneck(cout, cout))
            st.append(CSPLayer(cout, cout, n, add))
            self.add_module(f'stage{i + 1}', nn.Sequential(*st))

    def forward(self, x):
        x = self.stem(x)
        for i in range(4):
            x = getattr(self, f'stage{i + 1}')(x)
        return x


class ScaleNorm(nn.Module):
    def __init__(self, dim, eps=1e-5):
        super().__init__()
        self.scale = dim ** -0.5
        self.eps = eps
        self.g = nn.Parameter(torch.ones(1))

    def forward(self, x):
        n = torch.linalg.norm(x, dim=-1, keepdim=True) * self.scale
        return x / n.clamp(min=self.eps) * self.g


class Scale(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.scale = nn.Parameter(torch.ones(dim))

    def forward(self, x):
        return x * self.scale


class RTMCCBlock(nn.Module):   # self-attn, use_rel_bias=False, pos_enc=False, SiLU
    def __init__(self, dims=256, s=128, expansion=2):
        super().__init__()
        self.s, self.e = s, int(dims * expansion)
        self.o = nn.Linear(self.e, dims, bias=False)
        self.uv = nn.Linear(dims, 2 * self.e + s, bias=False)
        self.gamma = nn.Parameter(torch.rand((2, s)))
        self.beta = nn.Parameter(torch.rand((2, s)))
        self.ln = ScaleNorm(dims)
        self.res_scale = Scale(dims)
        self.sqrt_s = math.sqrt(s)

    def forward(self, x):
        y = F.silu(self.uv(self.ln(x)))
        u, v, base = torch.split(y, [self.e, self.e, self.s], dim=2)
        base = base.unsqueeze(2) * self.gamma[None, None, :] + self.beta
        q, k = torch.unbind(base, dim=2)
        kernel = torch.square(F.relu(torch.bmm(q, k.permute(0, 2, 1)) / self.sqrt_s))
        return self.res_scale(x) + self.o(u * torch.bmm(kernel, v))


class RTMCCHead(nn.Module):
    def __init__(self, cin=1024, k=K, fmap=(IN_W // 32, IN_H // 32)):
        super().__init__()
        flat = fmap[0] * fmap[1]
        self.final_layer = nn.Conv2d(cin, k, 7, 1, 3)
        self.mlp = nn.Sequential(ScaleNorm(flat), nn.Linear(flat, 256, bias=False))
        self.gau = RTMCCBlock()
        self.cls_x = nn.Linear(256, int(IN_W * SPLIT), bias=False)
        self.cls_y = nn.Linear(256, int(IN_H * SPLIT), bias=False)

    def forward(self, f):
        f = self.gau(self.mlp(torch.flatten(self.final_layer(f), 2)))
        return self.cls_x(f), self.cls_y(f)


class DWPose(nn.Module):
    """입력 'input' [N,3,384,288] (ImageNet 평균·표준편차로 고른 RGB) → (simcc_x [N,133,576], simcc_y [N,133,768]). 포테 스튜디오의 rgPoseRun과 같은 약속"""

    def __init__(self):
        super().__init__()
        self.backbone = CSPNeXt()
        self.head = RTMCCHead()

    def forward(self, x):
        return self.head(self.backbone(x))


# ---- 원래 가중치 읽기: MMPose 없이 .pth를 열어요 (안의 MMEngine 기록은 빈 껍데기로 읽고 버려요) ----
class _Stub:
    def __init__(self, *a, **k):
        pass

    def __setstate__(self, s):
        self.__dict__['_state'] = s


class _Unpickler(pickle.Unpickler):
    def find_class(self, mod, name):
        if mod.split('.')[0] in ('mmengine', 'mmcv', 'mmpose', 'mmdet'):
            return type(name, (_Stub,), {})
        return super().find_class(mod, name)


_pm = types.ModuleType('potato_pickle')
_pm.Unpickler = _Unpickler
_pm.load = pickle.load
_pm.__name__ = 'pickle'


def read_state(path):
    """MMPose 체크포인트(state_dict; 원래 ONNX와 같은 값이에요) 또는 우리가 저장한 .pt → state_dict"""
    ck = torch.load(str(path), map_location='cpu', pickle_module=_pm, weights_only=False)
    if isinstance(ck, dict) and 'state_dict' in ck:
        sd = ck['state_dict']
    else:
        sd = ck
    return {k: v for k, v in sd.items() if k.split('.')[0] in ('backbone', 'head')}


def load(path):
    m = DWPose()
    sd = read_state(path)
    missing, extra = m.load_state_dict(sd, strict=False)
    missing = [k for k in missing if not k.endswith('num_batches_tracked')]
    if missing or extra:
        raise RuntimeError(f'가중치가 구조와 맞지 않아요 (없음 {missing[:5]}, 남음 {list(extra)[:5]})')
    return m


# ---- 학습: SimCC 정답 만들기, KL 손실 (MMPose와 같은 계산) ----
def simcc_targets(kp, vis):
    """kp [N,K,2] (입력 그림 px), vis [N,K] (0/1) → (tx [N,K,576], ty [N,K,768], w [N,K])"""
    W, H = int(IN_W * SPLIT), int(IN_H * SPLIT)
    mu = torch.round(kp * SPLIT)
    x = torch.arange(W, dtype=torch.float32, device=kp.device)
    y = torch.arange(H, dtype=torch.float32, device=kp.device)
    tx = torch.exp(-((x[None, None] - mu[..., :1]) ** 2) / (2 * SIGMA[0] ** 2))
    ty = torch.exp(-((y[None, None] - mu[..., 1:]) ** 2) / (2 * SIGMA[1] ** 2))
    r = torch.tensor([SIGMA[0] * 3, SIGMA[1] * 3], device=kp.device)
    lo, hi = mu - r, mu + r + 1
    inside = (lo[..., 0] < W) & (lo[..., 1] < H) & (hi[..., 0] >= 0) & (hi[..., 1] >= 0)
    w = (vis > 0.5).float() * inside.float()
    return tx * w[..., None], ty * w[..., None], w


def kl_loss(px, py, tx, ty, w, beta=10.0, label_beta=10.0):
    N, Kk, _ = px.shape
    loss = 0
    for p, t in ((px, tx), (py, ty)):
        p = p.reshape(-1, p.size(-1))
        t = F.softmax(t.reshape(-1, t.size(-1)) * label_beta, dim=1)
        loss = loss + (torch.mean(F.kl_div(F.log_softmax(p * beta, dim=1), t, reduction='none'), dim=1) * w.reshape(-1)).sum()
    return loss / Kk


def decode(sx, sy):
    """→ (점 [N,K,2] 입력 그림 px, 점수 [N,K]) — 포테 스튜디오와 같아요 (칸 / 2, 점수 = 두 최댓값 중 작은 것)"""
    vx, ix = sx.max(-1)
    vy, iy = sy.max(-1)
    return torch.stack([ix.float() / SPLIT, iy.float() / SPLIT], -1), torch.minimum(vx, vy)

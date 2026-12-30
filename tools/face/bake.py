"""얼굴 콘텐츠의 그림 굽기 (docs/content/face.md "그림 굽기").

정면 사진 한 장에서 색(빛을 뺀 것)·잔굴곡·구역 그림을 만들고, 줄마다 머리의 왼쪽·오른쪽 끝을 잰다.
  python tools/face/bake.py <정면 사진> <결과 폴더>
결과: albedo.jpg, detail.png (R·G 잔굴곡 기울기, B 윤곽), masks.png (R 피부 아님, G 입술), outline.json
"""
import json, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SHAPE = json.load(open(os.path.join(HERE, '../../src/content/face/shape.json'), encoding='utf-8'))
N = SHAPE['size']


def blur(a, s):
    """가우시안 흐림 (가장자리는 늘인다)"""
    r = int(3 * s) + 1
    k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * s * s))
    k /= k.sum()
    size = N + 4 * r
    f = np.fft.rfft(k, size)
    for axis in (0, 1):
        m = np.moveaxis(a, axis, -1)
        p = np.concatenate([np.repeat(m[..., :1], r, -1), m, np.repeat(m[..., -1:], r, -1)], -1)
        c = np.fft.irfft(np.fft.rfft(p, size) * f, size)
        a = np.moveaxis(c[..., 2 * r:2 * r + N], -1, axis)
    return a


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def depth_field():
    """shape.json의 점을 지나는 얇은 판 (src/content/face/shape.ts와 같은 식), 4픽셀 격자로 재고 늘린다"""
    cx = SHAPE['center'][0]
    pts = [(cx, y, z) for y, z in SHAPE['middle']]
    for d, y, z in SHAPE['sides']:
        pts += [(cx - d, y, z), (cx + d, y, z)]
    p = np.array(pts) / 100
    phi = lambda r2: np.where(r2 > 0, 0.5 * r2 * np.log(np.maximum(r2, 1e-12)), 0)
    n = len(p)
    r2 = ((p[:, None, :2] - p[None, :, :2]) ** 2).sum(-1)
    m = np.zeros((n + 3, n + 3))
    m[:n, :n] = phi(r2) + np.eye(n) * SHAPE['smooth'] / 100
    m[:n, n] = m[n, :n] = 1
    m[:n, n + 1:] = p[:, :2]
    m[n + 1:, :n] = p[:, :2].T
    w = np.linalg.solve(m, np.concatenate([p[:, 2], [0, 0, 0]]))
    g = np.linspace(0, N - 1, 256) / 100
    out = np.zeros((256, 256))
    for j, y in enumerate(g):
        r2 = (g[:, None] - p[None, :, 0]) ** 2 + (y - p[None, :, 1]) ** 2
        out[j] = phi(r2) @ w[:n] + w[n] + w[n + 1] * g + w[n + 2] * y
    return np.asarray(Image.fromarray((out * 100).astype('f4')).resize((N, N), Image.BICUBIC), 'f8')


def main(src, out):
    os.makedirs(out, exist_ok=True)
    img = Image.open(src).convert('RGB')
    assert img.size == (N, N), f'{N}x{N} 사진이어야 한다: {img.size}'
    srgb = np.asarray(img, 'f8') / 255
    yy, xx = np.mgrid[0:N, 0:N].astype('f8')

    # 윤곽: 네 귀퉁이 배경에 맞춘 이차 곡면과 다른 만큼
    bg = np.zeros_like(srgb)
    known = ((yy < 60) | ((yy < 600) & ((xx < 250) | (xx > 780))))
    u, v = xx / N - .5, yy / N - .5
    basis = np.stack([np.ones_like(u), u, v, u * u, u * v, v * v], -1)
    for c in range(3):
        k, *_ = np.linalg.lstsq(basis[known][::7], srgb[..., c][known][::7], rcond=None)
        bg[..., c] = basis @ k
    diff = np.abs(srgb - bg).max(-1)
    solid = blur((diff > .1).astype('f8'), 2.5) > .5
    rows = []
    cx = int(SHAPE['center'][0])
    for y in range(0, N):
        # 가운데에서 바깥으로 이어진 끝 (작은 틈은 건넌다. 옷은 배경과 비슷한 무늬가 있어 넓게)
        ends = []
        for d in (-1, 1):
            x = last = cx
            while 0 <= x < N and abs(x - last) < (90 if y > 740 else 20):
                if solid[y, x]:
                    last = x
                x += d
            ends.append(last)
        rows.append([y, *ends] if solid[y, cx - 15:cx + 15].any() else None)
    rows = [r for r in rows if r]
    arr = np.array(rows, 'f8')
    left = np.interp(np.arange(N), arr[:, 0], arr[:, 1], left=cx, right=arr[-1, 1])
    right = np.interp(np.arange(N), arr[:, 0], arr[:, 2], left=cx, right=arr[-1, 2])
    inside = np.minimum(xx - left[:, None], right[:, None] - xx)
    inside[: int(arr[0, 0])] = -99
    inside = np.minimum(inside, yy - arr[0, 0])
    alpha = np.maximum(step(.05, .22, diff) * step(-16, -2, inside), step(4, 9, inside))
    # 턱·목 옆은 수염 자국이 배경과 비슷해 얼룩지므로 잰 끝선으로 자른다
    jaw = step(505, 540, yy) * step(690, 676, yy)
    ends = np.stack([np.convolve(np.pad(e, 4, 'edge'), np.ones(9) / 9, 'valid') for e in (left, right)], 1)
    side = np.minimum(xx - ends[:, :1], ends[:, 1:] - xx)
    alpha = alpha * (1 - jaw) + step(0, 3.5, side) * jaw
    json.dump([[int(a) for a in r] for r in rows[::8]], open(os.path.join(out, 'outline.json'), 'w'))

    lin = np.where(srgb <= .04045, srgb / 12.92, ((srgb + .055) / 1.055) ** 2.4)
    lum = lin @ [.2126, .7152, .0722]
    # 피부: 붉은 기가 뚜렷한 곳
    sat = (srgb[..., 0] - srgb[..., 2]) / np.maximum(srgb[..., 0], .05)
    skin = blur(step(.13, .27, sat) * step(.25, .39, srgb[..., 0]) * alpha, 2.5)
    hair_zone = (yy < 150)
    skin[hair_zone] = 0

    # 빛 빼기: 모양의 법선에 9개짜리 구면 조화 빛을 맞추고 나눈다
    z = blur(depth_field(), 4)
    gy, gx = np.gradient(z)
    ln = np.sqrt(gx * gx + gy * gy + 1)
    nx, ny, nz = -gx / ln, gy / ln, 1 / ln
    sh = np.stack([np.ones_like(nx), nx, ny, nz, nx * ny, ny * nz, nx * nz, nx * nx - ny * ny, 3 * nz * nz - 1], -1)
    face = (skin > .85) & (yy < 690) & (yy > 190) & (nz > .35)
    k, *_ = np.linalg.lstsq(sh[face][::5], lum[face][::5], rcond=None)
    shade = np.clip(sh @ k, .12, 1)
    mean = shade[face].mean()
    gain = np.clip(mean / shade, .6, 1.9) ** .75
    gain = blur(1 + (gain - 1) * np.clip(skin, 0, 1) * step(720, 660, yy), 5)
    alb = lin * gain[..., None]
    # 번들거림 빼기: 둘레보다 밝고 붉은 기가 옅은 만큼
    al = alb @ [.2126, .7152, .0722]
    w = np.clip(skin, 0, 1)
    base = blur(al * w, 22) / np.maximum(blur(w, 22), .02)
    over = np.maximum(al - base * 1.08, 0) * w
    # 셋에서 같은 만큼 빼면 짙은 주황이 되므로 파랑의 일부까지만
    over = np.minimum(over * .7, alb[..., 2] * .3)
    alb = alb - over[..., None]
    # 윤곽 밖은 안쪽 색으로 채운다 (잿빛 배경이 가장자리에 묻지 않게)
    core = step(10, 16, inside)
    fill, wt = np.zeros_like(alb), np.zeros((N, N))
    for s in (4, 9, 20):
        ws = blur(core, s) + 1e-9
        f = np.stack([blur(alb[..., c] * core, s) for c in range(3)], -1) / ws[..., None]
        t = step(.002, .03, ws) * (1 - wt)
        fill += f * t[..., None]
        wt += t
    fill /= np.maximum(wt, 1e-6)[..., None]
    keep = np.clip(alpha, 0, 1) ** 2
    keep = np.maximum(keep * step(-4, 6, inside), core)[..., None]
    alb = alb * keep + fill * (1 - keep)
    enc = np.where(alb <= .0031308, alb * 12.92, 1.055 * np.maximum(alb, 1e-9) ** (1 / 2.4) - .055)
    Image.fromarray((np.clip(enc, 0, 1) * 255 + .5).astype('u1')).save(os.path.join(out, 'albedo.jpg'), quality=95, subsampling=0)

    # 잔굴곡: 밝기의 잔 부분을 높이로 본다 (주름은 어둡다)
    logl = np.log(np.maximum(lum, .01))
    high = blur(logl, .8) - blur(logl, 7)
    high = np.clip(high, -.5, .3) * step(3, 14, inside)
    gy, gx = np.gradient(high)
    d = np.stack([gx, gy], -1) * 2.0
    det = np.concatenate([np.clip(d * .5 + .5, 0, 1), alpha[..., None]], -1)
    Image.fromarray((det * 255 + .5).astype('u1')).save(os.path.join(out, 'detail.png'), optimize=True)

    lips = blur(((abs(xx - cx) < 74) & (yy > 568) & (yy < 611 - ((xx - cx) / 74) ** 2 * 24) & (yy > 572 + ((xx - cx) / 74) ** 2 * 9)).astype('f8'), 2.5)
    masks = np.stack([1 - np.clip(skin * 1.15, 0, 1), lips, np.zeros((N, N))], -1)
    Image.fromarray((np.clip(masks, 0, 1) * 255 + .5).astype('u1')).save(os.path.join(out, 'masks.png'), optimize=True)
    print('skin mean albedo', alb[face].mean(0).round(3), 'SH', k.round(3), 'rows', len(rows))


main(sys.argv[1], sys.argv[2])

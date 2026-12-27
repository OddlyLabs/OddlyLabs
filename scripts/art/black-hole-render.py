import io
import struct
import sys
import time
from math import pi

import cv2 as cv
import numpy as np
from PIL import Image

cv.setNumThreads(5)
start = time.time()


def log(*s):
    print(round(time.time() - start, 2), *s, flush=True)


def clamp(x):
    return x.clip(0, 1)


def smooth(x):
    t = clamp(x)
    return t * t * (3 - 2 * t)


def blur(a, s):
    if s <= 3:
        return cv.GaussianBlur(a, (0, 0), s)
    n = max(1, int(s / 2))
    h, w = a.shape[:2]
    b = cv.resize(a, (w // n, h // n), interpolation=cv.INTER_AREA)
    return cv.resize(
        cv.GaussianBlur(b, (0, 0), s / n), (w, h), interpolation=cv.INTER_LINEAR
    )


def vec(*args):
    return np.array(args, "f")


def resize(a, w, h):
    return cv.resize(a, (w, h), interpolation=cv.INTER_AREA)


# units Schwarzschild radius. Integrate from the observer, indexing by impact parameter.
def rays(R):
    # Leapfrog integration of d²u/dφ² = 1.5 u² − u for u = Rs/r.
    b = np.linspace(0.01, 23, 24576)
    u = b * 0 + 1 / R
    v = np.sqrt(np.maximum(0, 1 / b**2 - (1 - 1 / R) / R**2))
    phi = np.zeros_like(u)
    step = pi / 512
    tab = np.zeros((512 * 3 + 1, len(b)), "f")
    tab[0] = u
    for k in range(1, len(tab)):
        v += step * 0.5 * u * (1.5 * u - 1)
        u += step * v
        free = (u < 0) & (phi == 0) & (v < 0)
        phi[free] = k * step - u[free] / v[free]
        u = u.clip(0, 1.1)
        v += step * 0.5 * u * (1.5 * u - 1)
        tab[k] = u
    # Clamp unresolved near-critical rays at the last sampled escape angle.
    ok = phi > 0
    phi = np.interp(b, b[ok], phi[ok])
    return tab, phi.astype("f")[None, :]


def noise(n, m, sy, sx, rng):
    v = rng.standard_normal((sy, sx), dtype="f")
    v = np.pad(v, ((0, 0), (2, 2)), mode="wrap")
    return cv.resize(v, (m + 4 * (m // sx), n), interpolation=cv.INTER_CUBIC)[
        :, 2 * (m // sx) : -2 * (m // sx)
    ]


def clouds():
    n, m = 1536, 2048
    rng = np.random.default_rng(151226)

    def fbm(ys, xs, weights):
        return sum(noise(n, m, y, x, rng) * a for y, x, a in zip(ys, xs, weights))

    Y, X = np.indices((n, m), dtype="f")
    w = fbm([34, 93, 236, 512], [16, 32, 128, 256], [1.25, 0.54, 0.22, 0.095])
    u = X + 14 * fbm([26, 82, 300], [16, 32, 128], [1, 0.32, 0.10])
    v = Y + 5.3 * w + 6.2 * np.sin(X * (4 * pi / 2048) + Y * 0.038 + w * 0.18)
    fine = fbm(
        [42, 94, 188, 320, 750, 1360],
        [4, 8, 16, 32, 64, 128],
        [0.30, 0.33, 0.33, 0.36, 0.29, 0.23],
    )
    swirls = fbm(
        [52, 126, 265, 590, 1280],
        [32, 64, 128, 512, 1024],
        [0.24, 0.19, 0.17, 0.13, 0.09],
    )
    a = cv.remap(
        fine + swirls + 0.36 * fbm([14, 37], [8, 16], [0.95, 0.6]),
        u,
        v,
        cv.INTER_LINEAR,
        borderMode=cv.BORDER_WRAP,
    )
    return np.exp(a * 1.21 - 0.32).clip(0.05, 5)


ROT, LAT, LON = -0.42, 0.026, -1240


def camera(w, h, R=16, inc=25, roll=4.1):
    global tab, angles
    y, x = np.indices((h, w), dtype="f")
    x = (x + 0.5 - w * 0.50) / h
    y = (h * 0.518 - y - 0.5) / h
    a = np.deg2rad(roll).item()
    c, s = float(np.cos(a)), float(np.sin(a))
    x, y = c * x + s * y, c * y - s * x
    d = np.hypot(x, y)
    dx = x / d
    dy = y / d
    f = R / (1 - 1 / R) ** 0.5
    focal = 0.188 * ((f / 2.59807621) ** 2 - 1) ** 0.5
    b = f * d / np.hypot(focal, d)
    bx = (b - 0.01) * ((tab.shape[1] - 1) / 22.99)
    angle = (
        cv.remap(
            angles,
            bx,
            np.zeros_like(bx),
            cv.INTER_LINEAR,
            borderMode=cv.BORDER_REPLICATE,
        )
        - pi
    )
    z = np.cos(angle)
    xx = -dx * np.sin(angle)
    yy = -dy * np.sin(angle)
    # Galactic orientation, telescope roll and pointing
    a = ROT
    X = xx * np.cos(a).item() - yy * np.sin(a).item()
    Y = xx * np.sin(a).item() + yy * np.cos(a).item()
    a = LAT
    Z = z * np.cos(a).item() - Y * np.sin(a).item()
    Y = Y * np.cos(a).item() + z * np.sin(a).item()
    sx = (8192 + LON + np.arctan2(X, Z) * (8192 / pi)) % 16384
    sy = 4096 - np.arcsin(Y.clip(-1, 1)) * (8192 / pi)
    sky = (
        cv.remap(stars, sx, sy, cv.INTER_LINEAR, borderMode=cv.BORDER_WRAP).astype("f")
        / 255
    )
    sky *= sky
    sky[b < 2.59807621] = 0
    # Thin equatorial plane intersects each ray every half-turn.
    si, ci = float(np.sin(inc * pi / 180)), float(np.cos(inc * pi / 180))
    phi = np.arctan2(si, -dy * ci)
    az = np.arctan2(np.sin(phi) * dx, np.cos(phi) * ci - np.sin(phi) * dy * si)
    layers = []
    for j in range(3):
        u = cv.remap(
            tab,
            bx,
            phi * (512 / pi) + 512 * j,
            cv.INTER_LINEAR,
            borderMode=cv.BORDER_REPLICATE,
        )
        use = (u > 1 / 19) & (u < 1 / 2.91)
        idx = np.flatnonzero(use)
        r = 1 / u[use]
        t = az[use] + pi * j
        shift = (1 - 1.5 / r) ** 0.5 / (1 + dx[use] * b[use] * ci / (2 * r**3) ** 0.5)
        layers.append((idx, r, t, shift))
    return sky, layers, d


def arrange(w, h, scale):
    sky, layers, d = camera(w, h)
    log("rays", w, h, [len(z[0]) for z in layers])
    # Separate the unresolved galactic light from point sources for tone mapping.
    base = blur(sky, 1.17 * scale)
    color = vec(0.45, 0.72, 1.62)
    points = np.maximum(0, sky - base * 1.9 - 0.009)
    gal = (base * 0.65 + sky * 0.35) * color
    bg = gal * 3.55 + points * 9.6 + blur(points, 0.52 * scale) * 2.3
    del base, gal, sky
    bg = bg * (1 - 0.47 * smooth((d - 0.46) / 0.95))[:, :, None]
    bg += vec(0.00055, 0.0011, 0.0034) * smooth((d - 0.185) / 0.05)[:, :, None]
    bg = bg.reshape(-1, 3)
    parts = []
    through = np.ones(h * w, "f")
    for j, (idx, r, az, g) in enumerate(layers):
        t = np.log(r / 2.91)
        edge = smooth((r - 2.91) / 0.38) * smooth((19 - r) / 7)
        tau = edge * (2.0 + 0.55 * np.exp(-t * 3))
        opacity = 1 - np.exp(-tau)
        luminance = (
            (r / 3.5) ** -2.48
            * (0.66 + 0.34 * np.exp(-(((r - 3.45) / 0.65) ** 2)))
            * g**1.36
        )
        hot = clamp((g - 0.4) * 0.85 + 0.48 - 0.54 * t)
        col = np.stack([r * 0 + 1, 0.23 + 0.51 * hot, 0.066 + 0.43 * hot**2], -1)
        striae = (
            0.88
            + 0.115 * np.sin(45 * t)
            + 0.10 * np.sin(99 * t + 0.6)
            + 0.069 * np.sin(251 * t + 1)
            + 0.05 * np.sin(506 * t)
        )
        bright = col * (6.7 * luminance * striae * opacity * through[idx])[:, None]
        through[idx] *= 1 - opacity
        U = (az * 0.15915494) * 2048 + 580 * t
        V = 24 + t * 786
        speed = 2048 * 0.48 * (3 / r) ** 1.5
        parts.append((idx, bright, U, V, speed))
    bg *= through[:, None]
    return bg, parts


def disk(t, shape, parts):
    # Crossfade two offset orbital phases to make differential rotation periodic.
    light = np.zeros(shape, "f").reshape(-1, 3)
    for idx, c, u, v, speed in parts:

        def sample(time):
            p = (time + 0.5) % 1 - 0.5
            xx = u - speed * p
            yy = v - 3.5 * p
            n = len(xx)
            k = (-n) % 1024
            a = cv.remap(
                tex,
                np.pad(xx, (0, k)).reshape(-1, 1024),
                np.pad(yy, (0, k)).reshape(-1, 1024),
                cv.INTER_LINEAR,
                borderMode=cv.BORDER_WRAP,
            )
            return a.ravel()[:n]

        m = (1 + np.cos(t * (2 * pi)).item()) / 2
        val = m * sample(t) + (1 - m) * sample(t + 0.5)
        light[idx] += c * (0.16 + 0.84 * val)[:, None]
    return light.reshape(shape)


def bloom(a, k):
    return (
        0.13 * blur(a, k * 1.2)
        + 0.121 * blur(a, k * 3.4)
        + 0.102 * blur(a, k * 10)
        + 0.093 * blur(a, k * 28)
        + 0.094 * blur(a, k * 62)
    )


def finish(x):
    return np.uint8(np.clip(255.0 * (1 - np.exp(-1.15 * x)) ** 0.55 + 0.5, 0, 255))


def setup(W, H, ss):
    global tab, angles, stars, tex
    stars = np.load("sky.npy", "r")
    tab, angles = rays(16)
    tex = clouds()
    log("precompute")
    w, h = W * ss, H * ss
    k = H / 382
    bg, parts = arrange(w, h, k * ss)
    bg = resize(bg.reshape(h, w, 3), W, H)
    bg += bloom(bg, k) * 0.57
    y, x = np.indices((H, W), dtype="f")
    dx = np.maximum(abs(x + 0.5 - W * 0.5) - (W * 0.5 - 20 * k), 0)
    dy = np.maximum(abs(y + 0.5 - H * 0.5) - (H * 0.5 - 20 * k), 0)
    mask = np.uint8(255 * clamp(20 * k + 0.5 - np.hypot(dx, dy)))
    zone = np.zeros((w * h,), np.uint8)
    for idx, c, *_ in parts:
        zone[idx] = np.maximum(zone[idx], np.uint8(clamp(c[:, 0] * 100) * 255))
    zone = resize(zone.reshape(h, w), W, H)
    zone = cv.dilate(zone, np.ones((9, 9), np.uint8)) > 16
    zone = (zone & (mask == 255)).astype(np.uint8) * 255

    def frame(t):
        li = resize(disk(t, (h, w, 3), parts), W, H)
        glow = bloom(li, k)
        rgb = finish(
            bg
            + li
            + glow
            * vec(0.95, 0.78, 0.59)
            * (
                0.023
                + 0.977
                * smooth(
                    (np.hypot(x + 0.5 - W / 2, y + 0.5 - H * 0.518) / H - 0.16) / 0.063
                )
            )[:, :, None]
        )
        return Image.fromarray(np.dstack([rgb, mask]))

    return frame, zone


def le(n):
    return int(n).to_bytes(3, "little")


def chunk(tag, data):
    return tag + struct.pack("<I", len(data)) + data + b"\0" * (len(data) % 2)


def framebytes(im, x, y, ms, q, key):
    # Composite disk-only frames over the original sky to avoid WebP block flicker.
    f = io.BytesIO()
    im.save(f, "WEBP", quality=q, method=4, exact=key)
    src = f.getvalue()
    pos = 12
    data = b""
    while pos < len(src):
        n = int.from_bytes(src[pos + 4 : pos + 8], "little")
        end = pos + 8 + n + (n % 2)
        if src[pos : pos + 4] in [b"ALPH", b"VP8 ", b"VP8L"]:
            data += src[pos:end]
        pos = end
    info = (
        le(x // 2)
        + le(y // 2)
        + le(im.width - 1)
        + le(im.height - 1)
        + le(ms)
        + bytes([2 if key else 0])
    )
    return chunk(b"ANMF", info + data)


def encode(W, H, ss, count, ms, q, limit=0):
    frame, zone = setup(W, H, ss)
    stream = bytearray(
        b"WEBP"
        + chunk(b"VP8X", bytes([18, 0, 0, 0]) + le(W - 1) + le(H - 1))
        + chunk(b"ANIM", bytes(6))
    )
    mask = Image.fromarray(zone)
    x, y, r, b = mask.getbbox()
    x -= x % 2
    y -= y % 2
    crop = (x, y, r, b)
    mask = mask.crop(crop)
    for i in range(limit or count):
        im = frame(i / count)
        if i == 0:
            im.save("sample.png")
            im.save("black-hole-still.webp", quality=97, method=6)
            stream.extend(framebytes(im, 0, 0, ms, 96, True))
        else:
            im = im.crop(crop)
            im.putalpha(mask)
            stream.extend(framebytes(im, x, y, ms, q, False))
        if i % 24 == 0:
            log("frame", i, len(stream))
    log(
        "bytes", len(stream), "projected", round(len(stream) * count / (limit or count))
    )
    open("sample.webp" if limit else "black-hole.webp", "wb").write(
        b"RIFF" + struct.pack("<I", len(stream)) + stream
    )


if __name__ == "__main__":
    encode(1260, 478, 3, 160, 50, 87)

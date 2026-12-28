"""Render the README footer offline with NumPy, OpenCV and Pillow."""
import time
from math import pi
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

from avif_loop import AvifLoop
from webp_frames import WebPAnimation

ASSETS = Path(__file__).resolve().parents[2] / "assets"
OBSERVER = 28  # Schwarzschild radii
SHADOW = 0.213  # fraction of frame height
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
    step = pi / 512
    tab = np.zeros((512 * 3 + 1, len(b)), "f")
    tab[0] = u
    for k in range(1, len(tab)):
        v += step * 0.5 * u * (1.5 * u - 1)
        u += step * v
        u = u.clip(0, 1.1)
        v += step * 0.5 * u * (1.5 * u - 1)
        tab[k] = u
    return tab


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
    u = X + 17 * fbm([26, 82, 300], [16, 32, 128], [1, 0.32, 0.10])
    v = Y + 8.3 * w + 8.2 * np.sin(X * (4 * pi / 2048) + Y * 0.038 + w * 0.18)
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
        0.7 * fine + 1.12 * swirls + 0.36 * fbm([14, 37], [8, 16], [0.95, 0.6]),
        u,
        v,
        cv.INTER_LINEAR,
        borderMode=cv.BORDER_WRAP,
    )
    # Suppress sub-frame detail in fast inner orbits before projection.
    texture = np.exp(a * 1.29 - 0.38).clip(0.05, 4.8)
    padded = np.pad(texture, ((0, 0), (6, 6)), mode="wrap")
    return cv.GaussianBlur(padded, (13, 1), 1.85)[:, 6:-6]


def camera(w, h, R=OBSERVER, inc=4.1, roll=6.5):
    y, x = np.indices((h, w), dtype="f")
    x = (x + 0.5 - w * 0.50) / h
    y = (h * 0.51 - y - 0.5) / h
    a = np.deg2rad(roll).item()
    c, s = float(np.cos(a)), float(np.sin(a))
    x, y = c * x + s * y, c * y - s * x
    d = np.hypot(x, y)
    dx = x / d
    dy = y / d
    f = R / (1 - 1 / R) ** 0.5
    focal = SHADOW * ((f / 2.59807621) ** 2 - 1) ** 0.5
    b = f * d / np.hypot(focal, d)
    bx = (b - 0.01) * ((tab.shape[1] - 1) / 22.99)
    # Faint stationary background sources. Keep the shadow free of stars.
    rng = np.random.default_rng(20261227)
    sky = np.zeros((h, w), "f")
    for _ in range(510):
        x0, y0 = rng.integers([w, h])
        if b[y0, x0] > 2.65:
            sky[y0, x0] = rng.random() ** 5 * (h / 478) ** 2 * 0.38
    sky = blur(sky, h / 890)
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
        use = (u > 1 / 19) & (u < 1 / 3.0)
        idx = np.flatnonzero(use)
        r = 1 / u[use]
        t = az[use] + pi * j
        shift = (1 - 1.5 / r) ** 0.5 / (1 + dx[use] * b[use] * ci / (2 * r**3) ** 0.5)
        layers.append((idx, r, t, shift))
    return sky, layers, d


def arrange(w, h, scale):
    sky, layers, d = camera(w, h)
    log("rays", w, h, [len(z[0]) for z in layers])
    bg = sky[:, :, None] * vec(0.84, 0.91, 1.0)
    bg += vec(0.00022, 0.00039, 0.00105) * smooth((d - 0.21) / 0.08)[:, :, None]
    # Unresolved higher-order images cluster at the critical impact parameter.
    rim = np.exp(-0.5 * ((d - SHADOW) * h / (0.52 * scale)) ** 2)
    bg += rim[:, :, None] * vec(1.9, 0.99, 0.39)
    bg = bg.reshape(-1, 3)
    parts = []
    through = np.ones(h * w, "f")
    for j, (idx, r, az, g) in enumerate(layers):
        t = np.log(r / 3.0)
        edge = smooth((r - 3.0) / 0.38) * smooth((19 - r) / 7)
        tau = edge * (2.0 + 0.55 * np.exp(-t * 3))
        opacity = 1 - np.exp(-tau)
        luminance = (
            (r / 3.5) ** -2.48
            * (0.60 + 0.40 * np.exp(-(((r - 3.45) / 0.65) ** 2)))
            * g**1.80
        )
        hot = clamp((g - 0.4) * 0.85 + 0.48 - 0.54 * t)
        col = np.stack([r * 0 + 1, 0.23 + 0.55 * hot, 0.066 + 0.48 * hot**2], -1)
        striae = (
            0.88
            + 0.055 * np.sin(45 * t)
            + 0.045 * np.sin(99 * t + 0.6)
            + 0.030 * np.sin(251 * t + 1)
            + 0.022 * np.sin(506 * t)
        )
        flux = (5.5 if j == 0 else 7.1) * luminance * striae * opacity * through[idx]
        bright = col * flux[:, None]
        through[idx] *= 1 - opacity
        U = (az * 0.15915494) * 2048 + 395 * t
        V = 24 + t * 786
        speed = 2048 * 0.48 * (3 / r) ** 1.5
        parts.append((idx, bright, U, V, speed))
    bg *= through[:, None]
    return bg, parts


def disk(t, shape, parts):
    # Crossfade two offset orbital phases to make differential rotation periodic.
    light = np.zeros(shape, "f").reshape(-1, 3)
    for idx, c, u, v, speed in parts:

        def sample(time, phase):
            p = (time + 0.5) % 1 - 0.5
            xx = u - speed * p + phase
            # Increasing the sampled radius moves filaments inward.
            yy = v + 3.5 * p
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
        val = m * sample(t, 0) + (1 - m) * sample(t + 0.5, 911)
        light[idx] += c * (0.19 + 0.81 * val)[:, None]
    return light.reshape(shape)


def bloom(a, k):
    return (
        0.13 * blur(a, k * 1.2)
        + 0.121 * blur(a, k * 3.4)
        + 0.086 * blur(a, k * 10)
        + 0.074 * blur(a, k * 28)
        + 0.064 * blur(a, k * 62)
    )


def finish(x):
    return np.uint8(np.clip(255.0 * (1 - np.exp(-1.15 * x)) ** 0.55 + 0.5, 0, 255))


def setup(W, H, ss):
    global tab, tex
    tab = rays(OBSERVER)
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
                0.052
                + 0.948
                * smooth(
                    (np.hypot(x + 0.5 - W / 2, y + 0.5 - H * 0.51) / H - 0.185) / 0.060
                )
            )[:, :, None]
        )
        return Image.fromarray(np.dstack([rgb, mask]))

    return frame, zone


def encode(W, H, ss, count, ms, q):
    frame, zone = setup(W, H, ss)
    stream = WebPAnimation(W, H)
    mask = Image.fromarray(zone)
    x, y, r, b = mask.getbbox()
    x -= x % 2
    y -= y % 2
    crop = (x, y, r, b)
    mask = mask.crop(crop)
    for i in range(count):
        im = frame(i / count)
        if i == 0:
            stream.add(im, 0, 0, ms, q, True)
        else:
            im = im.crop(crop)
            im.putalpha(mask)
            stream.add(im, x, y, ms, q, False)
        if i % 40 == 0:
            log("frame", i)
    stream.save(ASSETS / "black-hole.webp")


def render_hd():
    # Keep the original 3240 x 1230 ray grid, with 2x supersampling per axis.
    size = (1620, 615)
    frame, _ = setup(*size, 2)
    count = 7 * 60
    movie = AvifLoop(size, count, 7000, quality=86)
    for i in range(count):
        image = frame(i / count)
        if i == 0:
            image.save(ASSETS / "black-hole-still.webp", quality=98, method=6)
        movie.add(image)
        if i % 60 == 0:
            log("HD frame", i)
    movie.save(ASSETS / "black-hole.avif")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--webp", action="store_true", help="Rebuild the legacy fallback")
    if parser.parse_args().webp:
        encode(1080, 410, 3, 280, 25, 78)
    else:
        render_hd()

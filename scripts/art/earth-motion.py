"""Interpolate the native-size Earth loop for 60 fps playback."""
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

from avif_loop import AvifLoop

ASSETS = Path(__file__).resolve().parents[2] / "assets"


def render(source, dest):
    cv.setNumThreads(4)
    size = (1200, 385)
    x, y, right, bottom = crop = (650, 20, 1190, 365)
    with Image.open(source) as original:
        if original.size != size:
            raise ValueError("Update the Earth crop to match the artwork")
        base = original.convert("RGB")
        frames = []
        for i in range(original.n_frames):
            original.seek(i)
            original.load()
            if original.info.get("duration") != 60:
                raise ValueError("Expected frames spaced 60 ms apart")
            frames.append(np.asarray(original.crop(crop).convert("RGB")))

    v, u = np.indices((bottom - y, right - x), dtype="f")
    planet = np.clip((161 - np.hypot(u + x - 920, v + y - 192.5)) / 3, 0, 1)

    def orbit(i):
        phase = 2 * np.pi * i / len(frames)
        c, s = float(np.cos(phase)), float(np.sin(phase))
        return 920 + 237 * c - 39 * s - x, 191 - 55 * c + 89 * s - y

    flow = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_MEDIUM)
    duration = 60 * len(frames)
    count = round(duration * 60 / 1000)
    movie = AvifLoop(size, count, duration, quality=85)
    index = 0
    for i, current in enumerate(frames):
        following = frames[(i + 1) % len(frames)]
        a = cv.cvtColor(current, cv.COLOR_RGB2GRAY)
        b = cv.cvtColor(following, cv.COLOR_RGB2GRAY)
        forward = np.clip(flow.calc(a, b, None), -6.25, 6.25) * planet[:, :, None]
        backward = np.clip(flow.calc(b, a, None), -6.25, 6.25) * planet[:, :, None]
        sx, sy = orbit(i)
        nx, ny = orbit(i + 1)
        # Follow the core as it crosses the dark side of the planet.
        if i < 68 or i > 175:
            w0 = np.clip((20 - np.hypot(u - sx, v - sy)) / 12.5, 0, 1)[:, :, None]
            w1 = np.clip((20 - np.hypot(u - nx, v - ny)) / 12.5, 0, 1)[:, :, None]
            delta = np.array([nx - sx, ny - sy], dtype="f")
            forward = forward * (1 - w0) + delta * w0
            backward = backward * (1 - w1) - delta * w1

        while index < count and index * len(frames) < (i + 1) * count:
            t = index * len(frames) / count - i
            if not t:
                rgb = current
            else:
                left = cv.remap(current, u - t * forward[:, :, 0],
                                v - t * forward[:, :, 1], cv.INTER_CUBIC)
                right = cv.remap(following, u - (1 - t) * backward[:, :, 0],
                                 v - (1 - t) * backward[:, :, 1], cv.INTER_CUBIC)
                rgb = cv.addWeighted(left, 1 - t, right, t, 0)
            base.paste(Image.fromarray(rgb), (x, y))
            movie.add(base)
            index += 1
        if i % 48 == 0:
            print(f"Interpolated {i} of {len(frames)} source frames", flush=True)
    movie.save(dest)


if __name__ == "__main__":
    render(ASSETS / "earth.webp", ASSETS / "earth.avif")

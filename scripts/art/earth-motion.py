"""Interpolate the source Earth loop at 50 fps, keeping the stars and type still."""
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

from webp_frames import WebPAnimation

ASSETS = Path(__file__).resolve().parents[2] / "assets"


def render(source, dest):
    cv.setNumThreads(4)
    with Image.open(source) as original:
        base = original.convert("RGBA")
        width, height = 960, 308
        if base.size != (1200, 385):
            raise ValueError("Update the Earth crop to match the artwork")
        crop = (650, 20, 1190, 365)
        x, y, right, bottom = (n * 4 // 5 for n in crop)
        size = (right - x, bottom - y)
        base = base.resize((width, height), Image.Resampling.LANCZOS)
        frames = []
        for i in range(original.n_frames):
            original.seek(i)
            original.load()
            if original.info.get("duration") != 60:
                raise ValueError("Expected frames spaced 60 ms apart")
            area = original.crop(crop).convert("RGB")
            frames.append(np.asarray(area.resize(size, Image.Resampling.LANCZOS)))

    v, u = np.indices(frames[0].shape[:2], dtype="f")
    r = np.hypot(u + x - 736, v + y - 154)
    planet = r < 127

    # Fit the satellite's ellipse in the source artwork. Refresh only the
    # region around the passing star and its tail, including the prior position.
    def orbit(t):
        phase = 2 * np.pi * t / len(frames)
        c, s = float(np.cos(phase)), float(np.sin(phase))
        return (920 + 237 * c - 39 * s) * 0.8 - x, (191 - 55 * c + 89 * s) * 0.8 - y

    flow = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_FAST)
    movie = WebPAnimation(width, height)
    movie.add(base, 0, 0, 20, 92, key=True)

    for i, current in enumerate(frames):
        following = frames[(i + 1) % len(frames)]
        a = cv.cvtColor(current, cv.COLOR_RGB2GRAY)
        b = cv.cvtColor(following, cv.COLOR_RGB2GRAY)
        forward = flow.calc(a, b, None)
        backward = flow.calc(b, a, None)
        forward = np.clip(forward, -5, 5) * planet[:, :, None]
        backward = np.clip(backward, -5, 5) * planet[:, :, None]
        sx, sy = orbit(i)
        nx, ny = orbit(i + 1)
        near = np.hypot(u - sx, v - sy)
        # Track the bright core separately where it crosses the dark side.
        if i < 68 or i > 175:
            weight = np.clip((16 - near) / 10, 0, 1)[:, :, None]
            delta = np.array([nx - sx, ny - sy], dtype="f")
            forward = forward * (1 - weight) + delta * weight
            backward = backward * (1 - weight) - delta * weight
        alpha = np.uint8(planet | ((abs(u - sx) < 40) & (abs(v - sy) < 24))) * 255
        for step in range(3):
            if i == 0 and step == 0:
                continue
            t = step / 3
            if step == 0:
                rgb = current
            else:
                left = cv.remap(current, u - t * forward[:, :, 0],
                                v - t * forward[:, :, 1], cv.INTER_LINEAR)
                right = cv.remap(following, u - (1 - t) * backward[:, :, 0],
                                 v - (1 - t) * backward[:, :, 1], cv.INTER_LINEAR)
                rgb = cv.addWeighted(left, 1 - t, right, t, 0)
            patch = Image.fromarray(np.dstack([rgb, alpha]))
            movie.add(patch, x, y, 20, 73)
        if i % 48 == 0:
            print(f"Interpolated {i} of {len(frames)} source frames", flush=True)
    movie.save(dest)


if __name__ == "__main__":
    render(ASSETS / "earth.webp", ASSETS / "earth-smooth.webp")

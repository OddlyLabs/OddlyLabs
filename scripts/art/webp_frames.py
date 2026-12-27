"""Encode cropped WebP patches over the first frame using Pillow."""
import io
import struct


def le(n):
    return int(n).to_bytes(3, "little")


def chunk(tag, data):
    return tag + struct.pack("<I", len(data)) + data + b"\0" * (len(data) % 2)


def framebytes(im, x, y, ms, q, key):
    # Composite partial frames over a static background to avoid WebP block flicker.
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


class WebPAnimation:
    def __init__(self, width, height):
        self.stream = bytearray(
            b"WEBP"
            + chunk(b"VP8X", bytes([18, 0, 0, 0]) + le(width - 1) + le(height - 1))
            + chunk(b"ANIM", bytes(6))
        )

    def add(self, image, x, y, duration, quality, key=False):
        if x % 2 or y % 2:
            raise ValueError("WebP offsets must be even")
        self.stream.extend(framebytes(image, x, y, duration, quality, key))

    def save(self, path):
        path.write_bytes(b"RIFF" + struct.pack("<I", len(self.stream)) + self.stream)

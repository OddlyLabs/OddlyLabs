"""Bounded-memory animated AVIF writer for offline artwork (Pillow 12.3.0)."""
from PIL import _avif


class AvifLoop:
    def __init__(self, size, count, duration_ms, quality):
        self.size = size
        self.count = count
        self.duration = duration_ms
        self.index = 0
        # Use Pillow's streaming libavif binding. A save_all list would retain
        # several GiB of uncompressed frames for either of these loops.
        self.encoder = _avif.AvifEncoder(
            size, "4:2:0", quality, 6, 4, "aom", "full", 0, 0, False, True,
            b"", b"", 0, b"", None,
        )

    def add(self, image):
        if image.size != self.size or image.mode not in ("RGBA", "RGB"):
            raise ValueError("Unexpected frame dimensions or color mode")
        # Round absolute timestamps so 16/17 ms intervals never accumulate drift.
        i = self.index
        step = self.duration / self.count
        delay = round((i + 1) * step) - round(i * step)
        self.encoder.add(image.tobytes(), delay, self.size, image.mode, False)
        self.index += 1

    def save(self, path):
        if self.index != self.count:
            raise ValueError(f"Expected {self.count} frames, got {self.index}")
        path.write_bytes(self.encoder.finish())

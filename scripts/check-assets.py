from base64 import b64encode
from pathlib import Path
import re
import struct
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
SVG = "{http://www.w3.org/2000/svg}svg"


def check_animation(name, count, duration):
    data = (ROOT / "assets" / name).read_bytes()
    if (data[:4] != b"RIFF" or data[8:12] != b"WEBP"
            or int.from_bytes(data[4:8], "little") != len(data) - 8):
        raise ValueError(f"Invalid or incomplete WebP: {name}")
    pos = 12
    times = []
    while pos < len(data):
        tag = data[pos:pos + 4]
        size = int.from_bytes(data[pos + 4:pos + 8], "little")
        if tag == b"ANMF":
            times.append(int.from_bytes(data[pos + 20:pos + 23], "little"))
        pos += 8 + size + size % 2
    if pos != len(data) or times != [duration] * count:
        raise ValueError(f"Expected {count} frames at {duration} ms in {name}")
    return data


def check_avif(name, size, count, duration):
    """Check the libavif sequence and millisecond timeline without a CI decoder."""
    data = (ROOT / "assets" / name).read_bytes()
    pos = 0
    while pos + 8 <= len(data):
        length = int.from_bytes(data[pos:pos + 4], "big")
        if length < 8:
            raise ValueError(f"Invalid AVIF box in {name}")
        pos += length
    if pos != len(data) or data[4:12] != b"ftypavis" or b"mdat" not in data:
        raise ValueError(f"Invalid or incomplete AVIF: {name}")
    if struct.unpack_from(">II", data, data.index(b"ispe") + 8) != size:
        raise ValueError(f"Expected {size} in {name}")
    start = data.index(b"mdhd")
    if data[start + 4] != 1 or struct.unpack_from(">IQ", data, start + 24) != (1000, duration):
        raise ValueError(f"Unexpected timescale or duration in {name}")
    start = data.index(b"stts")
    runs, = struct.unpack_from(">I", data, start + 8)
    entries = data[start + 12:start + 12 + runs * 8]
    frames = elapsed = 0
    for n, delay in struct.iter_unpack(">II", entries):
        if delay not in (16, 17):
            raise ValueError(f"Unexpected frame interval in {name}")
        frames += n
        elapsed += n * delay
    if (frames, elapsed) != (count, duration):
        raise ValueError(f"Expected {count} frames in {duration} ms in {name}")
    return data


def validate():
    hd = check_avif("earth.avif", (1200, 385), 778, 12960)
    check_avif("black-hole.avif", (1620, 615), 420, 7000)
    if b"data:image/avif;base64," + b64encode(hd) not in (ROOT / "assets/orbit-hd.svg").read_bytes():
        raise ValueError("Rebuild the HD banner with node scripts/build.mjs --orbit")
    earth = check_animation("earth-smooth.webp", 648, 20)
    check_animation("black-hole.webp", 280, 25)
    banner = (ROOT / "assets/orbit.svg").read_bytes()
    if b"data:image/webp;base64," + b64encode(earth) not in banner:
        raise ValueError("The banner needs to be rebuilt with the current Earth loop")
    paths = set((ROOT / "assets").rglob("*.svg"))
    for readme in ("README.md", "README.en.md"):
        text = (ROOT / readme).read_text(encoding="utf-8")
        images = re.findall(r'\b(?:src|srcset)="(\./assets/[^"\s]+)"', text)
        for still, motion, fallback in [("header.svg", "orbit-hd.svg", "orbit.svg"),
                                       ("black-hole-still.webp", "black-hole.avif", "black-hole.webp")]:
            group = [f"./assets/{file}" for file in (still, motion, fallback)]
            if not any(images[i:i + 3] == group for i in range(len(images))):
                raise ValueError(f"Check {motion} and fallback order in {readme}")
        for src in images:
            asset = ROOT / src
            if not asset.is_file():
                raise ValueError(f"{readme} references a missing image: {src}")
    for path in sorted(paths):
        try:
            if ET.parse(path).getroot().tag != SVG:
                raise ValueError("missing SVG root element")
        except (ET.ParseError, ValueError) as exc:
            raise SystemExit(f"{path.relative_to(ROOT)}: {exc}") from exc
    print(f"Validated {len(paths)} SVGs, AVIF and WebP loops and both READMEs' image paths")


if __name__ == "__main__":
    validate()

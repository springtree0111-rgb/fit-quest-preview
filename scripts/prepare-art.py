"""Run locally with Pillow. Reviewed rectangles, not filenames, authorize publication."""
import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 25_000_000
FORMATS = {".png", ".jpg", ".jpeg", ".webp"}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def signature(image):
    thumb = image.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    pixels = list(thumb.getdata())
    return sum((pixels[y * 9 + x] > pixels[y * 9 + x + 1]) << (y * 8 + x)
               for y in range(8) for x in range(8))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--plan", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    plan = json.loads(args.plan.read_text()) if args.plan else {}
    ledger = []
    earlier = []
    adopted = set()
    for path in sorted(args.source.rglob("*")):
        if path.suffix.lower() not in FORMATS or not path.is_file():
            continue
        try:
            if path.stat().st_size > 32 * 1024 * 1024:
                raise ValueError("oversized input")
            sha = digest(path.read_bytes())
            with Image.open(path) as opened:
                if opened.width * opened.height > Image.MAX_IMAGE_PIXELS:
                    raise ValueError("oversized image")
                original = ImageOps.exif_transpose(opened)
                original.load()
        except (ValueError, OSError, Image.DecompressionBombError):
            ledger.append({"status": "review", "reason": "invalid or oversized source"})
            continue
        perceptual = signature(original)
        similar = [key for key, phash in earlier if (phash ^ perceptual).bit_count() <= 5]
        earlier.append((sha, perceptual))
        entries = plan.get(sha, [])
        if not entries:
            ledger.append({"source": sha, "status": "review", "similar": similar})
        for spec in entries:
            key = spec["id"]
            if not key or any(c not in "abcdefghijklmnopqrstuvwxyz0123456789-" for c in key) or key in adopted:
                raise ValueError("invalid or duplicate public asset ID")
            x, y, right, bottom = spec["box"]
            if not (0 <= x < right <= original.width and 0 <= y < bottom <= original.height):
                raise ValueError("crop outside source")
            if spec.get("approved") is not True or sha in similar:
                ledger.append({"source": sha, "id": key, "status": "duplicate" if sha in similar else "review"})
                continue
            crop = original.crop((x, y, right, bottom)).convert("RGBA")
            for patch in spec.get("patches", []):
                sx, sy, width, height, dx, dy = patch
                if min(sx, sy, dx, dy) < 0 or min(width, height) < 1 or max(sx, dx) + width > crop.width or max(sy, dy) + height > crop.height:
                    raise ValueError("patch outside crop")
                crop.paste(crop.crop((sx, sy, sx + width, sy + height)), (dx, dy))
            crop.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
            # Rebuild pixel data to drop EXIF, comments and embedded thumbnails.
            clean = Image.frombytes(crop.mode, crop.size, crop.tobytes())
            filename = key + ".webp"
            target = args.output / filename
            clean.save(target, "WEBP", quality=94, method=6)
            adopted.add(key)
            ledger.append({"id": key, "source": sha, "file": filename, "status": "adopted",
                           "size": list(clean.size), "bytes": target.stat().st_size,
                           "alpha": clean.getchannel("A").getextrema()[0] < 255,
                           "category": spec["category"], "reference": spec["reference"],
                           "crop": spec["box"], "patches": spec.get("patches", []), "confidence": "reviewed"})
    (args.output / "ledger.json").write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()

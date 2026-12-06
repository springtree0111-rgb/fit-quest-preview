"""Local FIT QUEST asset intake. Repository files require an explicit reviewed batch."""
import argparse
import hashlib
import io
import json
import os
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

REPO = Path(__file__).resolve().parents[1]
STOCK = "90_加工済み・登録済み/Preview収録"
WORK = "90_加工済み・登録済み/加工候補"
ROLLBACK = "90_加工済み・登録済み/復元用"
MANAGEMENT = "99_管理台帳"
INBOX = "00_未分類・新規素材"
MEDIA = re.compile(r"content/(?:avatar/official|trainer|cast|backgrounds|forms|exercise-icons|expedition|collection|shots)/[a-z0-9-]+\.(?:webp|png)")
EXT = {".png", ".jpg", ".jpeg", ".webp"}
GROUPS = {
    "avatar": ("主人公", "主人公アバター", ["ホーム", "身体とアバター", "冒険"]),
    "trainer": ("trainer", "キャラクターイラスト", ["交流", "筋トレ前"]),
    "cast": ("", "キャラクターイラスト", ["交流", "冒険"]),
    "backgrounds": ("", "背景", ["ホーム", "交流"]),
    "forms": ("主人公", "フォーム解説", ["詳細・フォーム"]),
    "exercise-icons": ("主人公", "種目カード", ["筋トレ"]),
    "shots": ("", "サービスショット", ["サービスショット", "ホーム"]),
    "expedition": ("", "冒険イラスト", ["冒険", "戦闘", "報酬"]),
    "collection": ("", "コレクション", ["着せ替え", "報酬", "コレクション"]),
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def inside(root, name):
    target = (root / name).resolve()
    if not target.is_relative_to(root):
        raise ValueError(f"path outside root: {name}")
    return target


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def stock_ids():
    code = """
    import fs from 'node:fs'; import {fileURLToPath} from 'node:url';
    import {bundledArt} from './js/bundled-art.mjs';
    import path from 'node:path';
    const sources = fs.readdirSync('content').filter(x=>x.endsWith('.json'));
    const rows = sources.flatMap(s=>JSON.parse(fs.readFileSync('content/'+s,'utf8')).entries??[]);
    console.log(JSON.stringify(rows.flatMap(e=>{const u=bundledArt(e); return u?[[path.relative(process.cwd(),fileURLToPath(u)).replaceAll('\\\\','/'),
      {id:e.id,character:e.data.character,role:e.data.art?.role,view:e.data.art?.view}]]:[]})));
    """
    data = subprocess.check_output(["node", "--input-type=module", "-e", code], cwd=REPO)
    by_path = {}
    for path, record in json.loads(data):
        by_path.setdefault(path, []).append(record)
    return by_path


def identify(image):
    rgba = image.convert("RGBA")
    transparent = rgba.getchannel("A").getextrema()[0] < 255
    preview = rgba.resize((9, 8), Image.Resampling.LANCZOS)
    gray = Image.new("RGB", (9, 8), "#5c6370")
    gray.paste(preview, mask=preview.getchannel("A"))
    raw = list(gray.convert("L").tobytes())
    perceptual = sum((raw[y * 9 + x] > raw[y * 9 + x + 1]) << (y * 8 + x) for y in range(8) for x in range(8))
    return transparent, f"{perceptual:016x}"


def read_image(data):
    with Image.open(io.BytesIO(data)) as image:
        if image.format not in {"PNG", "JPEG", "WEBP"} or getattr(image, "is_animated", False):
            raise ValueError("unsupported image")
        clean = ImageOps.exif_transpose(image).convert("RGBA")
        clean.info.clear()
        return clean


def ingest(root, ledger):
    ids = stock_ids()
    paths = subprocess.check_output(["git", "ls-tree", "-r", "--name-only", "HEAD"], cwd=REPO, text=True).splitlines()
    for path in filter(MEDIA.fullmatch, paths):
        data = subprocess.check_output(["git", "show", "HEAD:" + path], cwd=REPO)
        key = digest(data)
        destination = inside(root, STOCK + "/" + path)
        if destination.exists() and digest(destination.read_bytes()) != key:
            destination = destination.with_name(destination.stem + "-" + key[:12] + destination.suffix)
        if not destination.exists():
            write(destination, data)
        short = Path(path).stem
        group = path.split("/")[1]
        person, usage, screens = GROUPS[group]
        references = ids.get(path, [])
        meta = references[0] if references else {}
        row = ledger.setdefault(key, {"history": [{"at": now(), "action": "既収録を確認"}]})
        row.update({
            "id": meta.get("id", short), "linkedIds": [reference["id"] for reference in references],
            "sha256": key, "file": destination.relative_to(root).as_posix(),
            "character": meta.get("character", person), "usage": meta.get("role", usage), "screens": screens,
            "view": meta.get("view") or next((view for view in ("front", "side", "back") if "-" + view in short), ""),
            "status": "Preview収録", "source": "Preview Git " + path, "repositoryPath": path,
        })
        img = read_image(data)
        row["alpha"], row["visualHash"] = identify(img)
        row["width"], row["height"] = img.size


def scan(root, ledger, process):
    current = inside(root, INBOX)
    for file in sorted(current.rglob("*")):
        if not file.is_file() or file.suffix.lower() not in EXT or not file.resolve().is_relative_to(current):
            continue
        data = file.read_bytes()
        key = digest(data)
        row = ledger.setdefault(key, {
            "id": "asset-" + key[:20], "sha256": key, "status": "確認待ち", "source": "投入元の確認待ち",
            "character": "", "usage": "", "view": "", "screens": [],
            "file": file.relative_to(root).as_posix(), "history": [{"at": now(), "action": "原本を検出"}],
        })
        if row["file"] != file.relative_to(root).as_posix():
            locations = row.setdefault("duplicates", [])
            if file.relative_to(root).as_posix() not in locations:
                locations.append(file.relative_to(root).as_posix())
        try:
            img = read_image(data)
            alpha, similarity = identify(img)
        except (ValueError, UnidentifiedImageError, OSError, Image.DecompressionBombError):
            row["status"] = "読込エラー"
            continue
        row["alpha"], row["visualHash"] = alpha, similarity
        row["width"], row["height"] = img.size
        if row["status"] == "Preview収録":
            continue
        row["suggestedKind"] = "人物・装備の切り抜き候補" if alpha else ("背景・イベント候補" if img.width >= img.height * 1.25 else "未判定")
        row["visualMatches"] = [other["id"] for h, other in ledger.items() if h != key and other.get("visualHash") and
                                (int(other["visualHash"], 16) ^ int(similarity, 16)).bit_count() <= 4]
        if process:
            destination = inside(root, WORK + "/" + row["id"] + ".webp")
            img.thumbnail((1536, 1536), Image.Resampling.LANCZOS)
            result = io.BytesIO()
            img.save(result, "WEBP", quality=86, method=5)
            write(destination, result.getvalue())
            row["prepared"] = destination.relative_to(root).as_posix()


def reviewed_batch(root, ledger, plan, restore=False):
    if not isinstance(plan, list) or not plan:
        raise ValueError("a non-empty reviewed batch is required")
    aliases = {row["id"]: row for row in ledger.values()}
    actions = []
    for change in plan:
        path = change["destination"]
        if not MEDIA.fullmatch(path) or change.get("approved") is not True:
            raise ValueError("destination must be a reviewed Preview illustration path")
        dest = inside(REPO, path)
        if any(dest == item[0] for item in actions):
            raise ValueError("duplicate destination in batch")
        backup = inside(root, ROLLBACK + "/" + path + ".original")
        active = next((row for row in ledger.values() if row.get("candidatePath") == path), None)
        if restore:
            marker = backup.with_suffix(".new")
            if not backup.is_file() and not marker.is_file():
                raise ValueError("rollback point is missing")
            if not active or not dest.is_file() or digest(dest.read_bytes()) != active.get("candidateSha256"):
                raise ValueError("destination was modified after review")
            actions.append((dest, backup.read_bytes() if backup.is_file() else None, backup, None))
            continue
        if active:
            raise ValueError("restore the previous candidate before replacing its destination")
        row = aliases[change["id"]]
        if row.get("status") != "確認待ち" or change.get("originKind") not in {"generated-illustration", "licensed-illustration"}:
            raise ValueError("only reviewed illustration candidates can be linked")
        if not change.get("source") or not change.get("usage") or not change.get("screens"):
            raise ValueError("review receipt requires source, usage and screens")
        raw = inside(root, row["file"]).read_bytes()
        if digest(raw) != row["sha256"] or row["sha256"] != change.get("sha256"):
            raise ValueError("source changed after approval")
        img = read_image(raw)
        limit = 768 if path.startswith("content/exercise-icons/") else 1536
        img.thumbnail((limit, limit), Image.Resampling.LANCZOS)
        encoded = io.BytesIO()
        img.save(encoded, "PNG" if path.endswith(".png") else "WEBP", quality=86, method=5)
        actions.append((dest, encoded.getvalue(), backup, (row, change)))
    prior = {dest: dest.read_bytes() if dest.is_file() else None for dest, *_ in actions}
    completed = []
    try:
        for dest, data, backup, review in actions:
            if not restore and not backup.exists() and not backup.with_suffix(".new").exists():
                if prior[dest] is None:
                    write(backup.with_suffix(".new"), b"new\n")
                else:
                    write(backup, prior[dest])
            if data is None:
                dest.unlink(missing_ok=True)
            else:
                write(dest, data)
            completed.append(dest)
    except OSError:
        for dest in reversed(completed):
            if prior[dest] is None:
                dest.unlink(missing_ok=True)
            else:
                write(dest, prior[dest])
        raise
    for dest, encoded, _, review in actions:
        path = dest.relative_to(REPO).as_posix()
        if restore:
            for row in ledger.values():
                if row.get("candidatePath") == path:
                    row["status"] = "確認待ち"
                    row.pop("candidatePath")
                    row.pop("candidateSha256", None)
                    row["history"].append({"at": now(), "action": "原本へ復元", "destination": path})
        else:
            row, change = review
            row.update(status="Preview差分候補", candidatePath=path, source=change["source"], usage=change["usage"],
                       screens=change["screens"], character=change.get("character", ""), view=change.get("view", ""),
                       candidateSha256=digest(encoded))
            row["history"].append({"at": now(), "action": "差分候補へ反映", "destination": path})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["inventory", "prepare", "apply", "restore"])
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--plan", type=Path)
    args = parser.parse_args()
    root = args.root.resolve()
    if not root.is_dir() or not (root / INBOX).is_dir() or root.is_relative_to(REPO):
        parser.error("choose the existing fixed asset folder outside the Preview checkout")
    manifest = inside(root, MANAGEMENT + "/assets.json")
    ledger = json.loads(manifest.read_text(encoding="utf-8")) if manifest.exists() else {}
    if args.command in {"inventory", "prepare"}:
        ingest(root, ledger)
        scan(root, ledger, args.command == "prepare")
    elif args.plan:
        reviewed_batch(root, ledger, json.loads(args.plan.read_text(encoding="utf-8-sig")), args.command == "restore")
    else:
        parser.error("apply and restore require --plan")
    write(manifest, (json.dumps(ledger, ensure_ascii=False, indent=2) + "\n").encode())
    print(json.dumps({status: sum(row["status"] == status for row in ledger.values())
                      for status in sorted({row["status"] for row in ledger.values()})}, ensure_ascii=False))


if __name__ == "__main__":
    main()

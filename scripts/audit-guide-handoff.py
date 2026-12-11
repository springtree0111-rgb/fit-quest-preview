"""Audit a supplied ZIP without extracting files or changing an approved guide."""
import argparse
from datetime import date
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import zipfile

spec = spec_from_file_location('approved_guides', Path(__file__).with_name('approved-guides.py'))
registry = module_from_spec(spec)
spec.loader.exec_module(registry)

REQUIRED = {'README.md', 'guide.md', 'exercise.json', 'voice-script.txt', 'references.md', 'codex-instructions.md'}
SCREENS = {
    'start': {'selection', 'logging', 'detail.form'}, 'end': {'logging', 'detail.form'},
    'adjustment': {'detail.setup'}, 'grip': {'detail.setup'}, 'muscles': {'detail.muscles'},
}


def audit(package, exercise, names):
    require = registry.require
    with zipfile.ZipFile(package) as archive:
        entries = [entry for entry in archive.infolist() if not entry.is_dir()]
        require(0 < len(entries) <= 60 and sum(entry.file_size for entry in entries) <= 100_000_000,
                'Invalid ZIP size or file count')
        paths = [PurePosixPath(entry.filename) for entry in entries]
        require(all(not path.is_absolute() and '\\' not in entry.filename and ':' not in entry.filename and
                    '..' not in path.parts for path, entry in zip(paths, entries, strict=True)), 'Unsafe ZIP path')
        require(len(set(paths)) == len(paths), 'Duplicate ZIP entry')
        if not all(PurePosixPath(name) in paths for name in REQUIRED):
            roots = {path.parts[0] for path in paths}
            require(len(roots) == 1 and all(len(path.parts) > 1 for path in paths), 'Expected one package root')
            paths = [PurePosixPath(*path.parts[1:]) for path in paths]
        files = dict(zip(paths, entries, strict=True))
        require(all(PurePosixPath(name) in files for name in REQUIRED), 'Missing required handoff file')
        read = lambda name: archive.read(files[PurePosixPath(name)])
        read_text = lambda name: read(name).decode('utf-8-sig').replace('\r\n', '\n')

        data = registry.json_object(read_text('exercise.json'))
        require(data['schema_version'] == '1.0-handoff', 'Unsupported exercise.json schema')
        require(re.fullmatch(r'[a-z][a-z0-9-]*', data['handoff_key']), 'Invalid handoff key')
        require(0 <= exercise < len(names) and data['name_ja'] == names[exercise] and
                data.get('existing_exercise_id') in (None, exercise), 'Exercise ID or name conflicts with the catalog')
        require(data['approved_date'] == date.fromisoformat(data['approved_date']).isoformat(), 'Invalid approval date')
        tempo = data['tempo']['default_seconds']
        require(registry.tempo_valid(tempo) and data['tempo']['order'] == ['push', 'hold_end', 'return', 'hold_start'] and
                abs(sum(tempo) - data['tempo']['rep_seconds']) < .0001, 'Invalid tempo sequence or total')
        guide = read_text('guide.md')
        guide_images = set(re.findall(r'!\[[^\]]*\]\((images/[^)\s]+)\)', guide))
        seen = set()
        for img in data['images']:
            path, role = img['path'], img['role']
            require(role not in seen and re.fullmatch(r'images/[a-z0-9-]+\.png', path) and
                    img['approved'] is True and img['alt'].strip(), f'Unapproved or invalid image: {role}')
            seen.add(role)
            require(path in guide_images, f'Image is missing from guide.md: {path}')
            require(registry.digest(read(path)) == img['sha256'], f'Image checksum mismatch: {path}')
            screens = set(img['screens'])
            require(screens == SCREENS[role] if role in SCREENS else len(screens) == 1 and
                    re.fullmatch(r'detail\.[a-z][a-z0-9-]*', next(iter(screens))), f'Image destination mismatch: {role}')
        require({'start', 'end'} <= seen and guide_images == {image['path'] for image in data['images']},
                'Guide image list does not match exercise.json')
        approved_paths = {PurePosixPath(name) for name in REQUIRED | guide_images}
        require(set(files) == approved_paths, 'Unexpected package files; keep private material out of the ZIP')

        voice = data['voice']
        raw_script = read_text('voice-script.txt')
        sections = dict(re.findall(r'(?ms)^\[([a-z_0-9]+)\]\n(.*?)(?=^\[|\Z)', raw_script))
        expected = {'preparation': voice['preparation'], 'push': voice['phase_cues'][0],
                    'hold_optional': voice['phase_cues'][1], 'return': voice['phase_cues'][2],
                    'finish': voice['finish'], **{f'countdown_{n}': n for n in voice['countdown']}}
        require(voice['speaker'] == '玄野武宏' and voice['style'] in raw_script.split('\n\n', 1)[0] and
                voice['countdown'] == ['3', '2', '1'] and voice['phase_cues'][1] == voice['phase_cues'][3] and
                set(sections) == set(expected), 'Voice script headers or speaker conflict')
        for key, text in expected.items():
            actual = sections[key].strip()
            if key == 'finish':
                actual = actual.split('\n\n', 1)[0]
            require(actual == text, f'Voice text conflicts with exercise.json: {key}')
        ids = set(re.findall(r'^## (R[0-9]+)\b', read_text('references.md'), re.M))
        require(ids and ids == set(data['reference_ids']), 'Reference IDs conflict')
        return {'exerciseId': exercise, 'approvalDateFromHandoff': data['approved_date'],
                'sourceSha256': registry.digest(package.read_bytes()),
                'textAndImageSha256': {str(path): registry.digest(read(str(path))) for path in sorted(approved_paths)},
                'imageRoles': sorted(seen), 'references': sorted(ids)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('zip', type=Path)
    parser.add_argument('--id', required=True, type=int)
    args = parser.parse_args()
    try:
        names = json.loads(subprocess.check_output(['node', '--input-type=module', '-e',
            'import {catalog} from "./js/catalog.mjs";process.stdout.write(JSON.stringify(catalog.map(item=>item.name)))'],
            cwd=Path(__file__).resolve().parents[1]))
        print(json.dumps(audit(args.zip, args.id, names), ensure_ascii=False, indent=2))
    except (OSError, ValueError, KeyError, TypeError, IndexError, zipfile.BadZipFile, subprocess.CalledProcessError) as error:
        parser.exit(1, f'Handoff validation stopped: {error}\n')

"""Validate and project the reviewed guide registry. Runs outside the app."""
import argparse
from collections import Counter
from datetime import date
import hashlib
import json
from pathlib import Path
import re
import shutil
import struct
import subprocess
from urllib.parse import urlsplit
import wave

REGISTRY = Path('content/approved-guides')
GENERATED = {'js/exercise-guides.mjs': 'exerciseGuides', 'js/guide-voice-timings.mjs': 'guideVoiceTimings'}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def json_object(data):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            require(key not in result, f'Duplicate JSON key: {key}')
            result[key] = value
        return result
    return json.loads(data, object_pairs_hook=unique)


def tempo_valid(tempo):
    return isinstance(tempo, list) and len(tempo) == 4 and all(
        type(value) in (int, float) and (.5 <= value <= 30 or i % 2 == 1 and value == 0)
        for i, value in enumerate(tempo)
    )


def image_locations(guide):
    placements = []
    tabs = set()
    for tab in guide['tabs']:
        key = tab['key']
        require(re.fullmatch(r'[a-z][a-z0-9-]*', key) and key not in tabs, f'Invalid or repeated tab: {key}')
        require(tab['label'] and tab['sections'], f'Empty tab: {key}')
        tabs.add(key)
        for section in tab['sections']:
            require(section['title'] and section['blocks'], f'Empty section: {key}')
            for block in section['blocks']:
                require(isinstance(block, list) and block, f'Invalid block in {key}')
                kind = block[0]
                if kind == 'poses':
                    require(block == ['poses'] and key == 'form', 'Pose comparison belongs in the form tab')
                    placements.extend((role, key) for role in ('start', 'end'))
                elif kind == 'image':
                    require(len(block) == 2 and block[1] not in ('start', 'end'), 'Use one poses block for start/end')
                    placements.append((block[1], key))
                elif kind in ('text', 'heading'):
                    require(len(block) == 2 and isinstance(block[1], str) and block[1].strip(), 'Missing guide text')
                elif kind in ('list', 'ordered'):
                    require(len(block) == 2 and block[1] and all(isinstance(item, str) for item in block[1]), 'Invalid list')
                elif kind == 'table':
                    require(len(block) == 2 and block[1] and block[1][0] and
                            all(len(row) == len(block[1][0]) and all(isinstance(cell, str) for cell in row)
                                for row in block[1]), 'Invalid table')
                else:
                    raise ValueError(f'Unknown content block: {kind}')
    require({'form', 'setup', 'muscles', 'safety'} <= tabs, 'Missing guide tabs')
    return placements


def validate_record(root, record, file, catalog):
    g = record['guide']
    exercise = record['exerciseId']
    version = record['version']
    require(record['schemaVersion'] == 1 and type(exercise) is int and type(version) is int and version > 0 and
            file == REGISTRY / str(exercise) / f'v{version}.json', 'Guide ID, version or path mismatch')
    require(0 <= exercise < len(catalog) and record['name']['ja'] == catalog[exercise], 'Catalog ID/name mismatch')
    require(record['status'] == 'approved', 'Only user-approved guides can enter the registry')
    approved_on = date.fromisoformat(record['approvedOn'])
    require(record['approvedOn'] == approved_on.isoformat(), 'Approval date must be YYYY-MM-DD')
    require(all(record['source'][key].strip() for key in ('package', 'approval')) and
            re.fullmatch('[a-f0-9]{64}', record['source']['sha256']), 'Missing approval or source fingerprint')
    require(record['history'].strip() and record['name']['en'].strip() and
            all(record['machine'][key].strip() for key in ('manufacturer', 'series', 'model', 'verification')),
            'Missing guide metadata')
    require(record['muscles']['primary'] and
            g['muscles'] == record['muscles']['primary'] + record['muscles']['support'], 'Muscle list mismatch')
    require(tempo_valid(g['tempo']), 'Invalid tempo')
    require(g['overview'] and all(len(block) == 2 and block[0] in ('text', 'heading') and
                                isinstance(block[1], str) and block[1].strip() for block in g['overview']),
            'The overview must contain prose, not additional illustrations')
    require(g['equipment'].strip() and g['quickWarning'].strip() and g['quick'] and
            all(item['title'].strip() and item['text'].strip() for item in g['quick']), 'Missing overview or quick guide')
    if 'memoFields' in g:
        fields = g['memoFields']
        require(isinstance(fields, list) and fields and len(fields) <= 6 and
                all(isinstance(field, str) and re.fullmatch(r'[^:：\r\n]{1,24}', field) and field == field.strip()
                    for field in fields) and len(set(fields)) == len(fields), 'Invalid equipment memo fields')
    require(all(re.fullmatch(r'#[a-fA-F0-9]{6}', item['color']) and item['muscles'] and item['role'].strip()
                for item in g['legend']), 'Invalid muscle legend')
    refs = g['references']['entries']
    require(refs and len({item['id'] for item in refs}) == len(refs) and
            all(item['urls'] and all(urlsplit(url).scheme == 'https' and urlsplit(url).hostname
                                    for url in item['urls']) for item in refs), 'Invalid references')
    placements = image_locations(g)
    require(Counter(role for role, _ in placements) == Counter(g['images'].keys()) and
            set(record['images']) == set(g['images']) and {'start', 'end'} <= set(g['images']),
            'Every approved image must appear once in detail')
    require(all(tab == expected for role, tab in placements if
                (expected := {'adjustment': 'setup', 'grip': 'setup', 'muscles': 'muscles'}.get(role))),
            'Image is assigned to the wrong tab')
    files = {}
    for role, img in g['images'].items():
        filename = img['filename']
        require(re.fullmatch(r'guide-[a-z0-9-]+\.png', filename) and img['alt'].strip(), 'Invalid image filename or alt text')
        path = Path('content/forms') / filename
        raw = (root / path).read_bytes()
        require(raw[:16] == b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR' and
                struct.unpack('>II', raw[16:24]) == (img['width'], img['height']),
                f'Image dimensions or format mismatch: {path}')
        require(digest(raw) == record['images'][role], f'Image checksum mismatch: {path}')
        files[path] = record['images'][role]

    voice = g['voice']
    pack = voice['pack']
    require(re.fullmatch(r'guide-[a-z0-9-]+', pack) and voice['speaker'] == '玄野武宏' and voice['style'].strip(),
            'Invalid voice pack or speaker')
    phase_keys = voice['phaseKeys']
    keys = voice['lines'].keys()
    require(len(phase_keys) == 4 and set(phase_keys) == set(keys) and
            all(re.fullmatch(r'[a-z][a-z0-9-]*', key) and key not in ('preparation', 'finish') for key in keys) and
            all(text.strip() for text in [voice['preparation'], voice['finish'], *voice['lines'].values()]) and
            voice['countdown'] == ['3', '2', '1'], 'Voice script or cue map mismatch')
    require(set(record['audio']) == set(keys) | {'preparation', 'finish', '1', '2', '3'}, 'Missing or extra voice clip')
    for key, track in record['audio'].items():
        path = Path('content/voice') / f'{pack}-{key}.wav'
        require(digest((root / path).read_bytes()) == track['sha256'], f'Audio checksum mismatch: {path}')
        with wave.open(str(root / path)) as clip:
            require(clip.getnframes() > 0 and abs(clip.getnframes() / clip.getframerate() - track['seconds']) < .0001,
                    f'Audio duration mismatch: {path}')
        files[path] = track['sha256']
    return files


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args], stderr=subprocess.PIPE)


def protect(root, base, records):
    if not base or set(base) == {'0'}:
        return
    paths = git(root, 'ls-tree', '-r', '--name-only', base, '--', str(REGISTRY.as_posix())).decode().splitlines()
    for path in paths:
        if not path.endswith('.json'):
            continue
        require(Path(path) in records, f'Previously approved guide removed: {path}')
        published = json_object(git(root, 'show', f'{base}:{path}'))
        require(json.dumps(published, sort_keys=True) == json.dumps(records[Path(path)], sort_keys=True),
                f'Previously approved revision was modified: {path}; register a new version')


def registry(root, base=None):
    # Catalog IDs are its existing array positions. Read through the actual module to catch name/ID drift.
    catalog = json.loads(subprocess.check_output(['node', '--input-type=module', '-e',
        'import {catalog} from "./js/catalog.mjs";process.stdout.write(JSON.stringify(catalog.map(item=>item.name)))'],
        cwd=root))
    active, records, files = {}, {}, {}
    for path in sorted((root / REGISTRY).glob('**/*.json')):
        file = path.relative_to(root)
        try:
            record = json_object(path.read_bytes())
            assets = validate_record(root, record, file, catalog)
            require(all(key not in files or files[key] == sha for key, sha in assets.items()),
                    'A previously used asset filename has different bytes')
            files.update(assets)
            records[file] = record
            prior = active.get(record['exerciseId'])
            if not prior or record['version'] > prior['version']:
                active[record['exerciseId']] = record
        except (KeyError, TypeError, ValueError, OSError, wave.Error, struct.error) as error:
            raise ValueError(f'{file}: {error}') from error
    require(active, 'The approved guide registry is empty')
    for exercise in active:
        revisions = sorted(record['version'] for record in records.values() if record['exerciseId'] == exercise)
        require(revisions == list(range(1, len(revisions) + 1)), f'Non-consecutive guide revisions: {exercise}')
        ordered = sorted((record['version'], record) for record in records.values() if record['exerciseId'] == exercise)
        seen_sources = set()
        previous_date = ''
        for version, record in ordered:
            fingerprint = record['source']['sha256']
            require(record['approvedOn'] >= previous_date and fingerprint not in seen_sources,
                    f'Missing new approval source for exercise {exercise} v{version}')
            seen_sources.add(fingerprint)
            previous_date = record['approvedOn']
    require(len({r['guide']['voice']['pack'] for r in active.values()}) == len(active), 'Duplicate active audio pack')
    protect(root, base, records)
    return active, records, files


def outputs(active):
    data = [{i: record['guide'] for i, record in sorted(active.items())},
            {record['guide']['voice']['pack']: {key: track['seconds'] for key, track in record['audio'].items()}
             for _, record in sorted(active.items())}]
    return {path: f'// Generated by python scripts/approved-guides.py build\nexport const {export} = ' +
            json.dumps(value, ensure_ascii=False, indent=2) + ';\n'
            for (path, export), value in zip(GENERATED.items(), data, strict=True)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=('build', 'check', 'export', 'verify-target'))
    parser.add_argument('--base', help='Git commit containing the previously accepted registry')
    parser.add_argument('--output', type=Path, help='New export directory or the target checkout to verify')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    try:
        active, records, files = registry(root, args.base)
        generated = outputs(active)
        if args.command == 'export':
            require(args.output and not args.output.exists(), 'Export requires a new --output directory')
            require((root / 'content').resolve() not in args.output.resolve().parents, 'Export outside served content')
            args.output.mkdir(parents=True)
            for file in [*records, *files]:
                dest = args.output / file
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(root / file, dest)
        if args.command == 'verify-target':
            require(args.output and args.output.is_dir(), 'Verify-target requires --output <target checkout>')
            target_paths = {path.relative_to(args.output) for path in (args.output / REGISTRY).glob('**/*.json')}
            require(target_paths == set(records), 'Target guide IDs or versions do not match the canonical registry')
            for file, record in records.items():
                require(json_object((args.output / file).read_bytes()) == record, f'Target guide differs: {file}')
            for file, checksum in files.items():
                require(digest((args.output / file).read_bytes()) == checksum, f'Target asset differs: {file}')
            worker = (args.output / 'sw.js').read_text(encoding='utf-8')
            shell = json.JSONDecoder().raw_decode(worker.split('const SHELL = ', 1)[1])[0]
            current_paths = [f'./content/forms/{image["filename"]}' for record in active.values()
                             for image in record['guide']['images'].values()]
            current_paths += [f'./content/voice/{record["guide"]["voice"]["pack"]}-{cue}.wav'
                              for record in active.values() for cue in record['audio']]
            require(set(current_paths) | {'./' + path for path in GENERATED} <= set(shell),
                    'The target offline cache is missing approved assets or modules')
        for file, content in generated.items():
            path = root / file
            if args.command in ('check', 'verify-target'):
                if args.command == 'verify-target':
                    path = args.output / file
                require(path.read_text(encoding='utf-8') == content, f'Stale generated output: {file}')
            else:
                if args.command == 'export':
                    path = args.output / file
                    path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding='utf-8', newline='\n')
        print('Approved guides: ' + ', '.join(f'{id} v{record["version"]}' for id, record in sorted(active.items())))
    except (ValueError, OSError, IndexError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'{error}\n')


if __name__ == '__main__':
    main()

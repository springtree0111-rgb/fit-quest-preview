from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('registry', ROOT / 'scripts/approved-guides.py')
guides = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guides)
REGISTERED = guides.REGISTRY / '0/v1.json'


class GuideRegistryTest(unittest.TestCase):
    def setUp(self):
        self.record = guides.json_object((ROOT / REGISTERED).read_bytes())

    def test_published_projection_and_offline_paths(self):
        active, _, _ = guides.registry(ROOT)
        guide = active[0]['guide']
        self.assertEqual(guide['tempo'], [2, 0, 2, 0])
        self.assertEqual(len(guide['images']), 5)
        self.assertEqual(len(active[0]['audio']), 8)
        for name, projection in guides.outputs(active).items():
            self.assertEqual((ROOT / name).read_text(encoding='utf-8'), projection)
        worker = (ROOT / 'sw.js').read_text(encoding='utf-8')
        for image in guide['images'].values():
            self.assertIn(f'./content/forms/{image["filename"]}', worker)
        for cue in active[0]['audio']:
            self.assertIn(f'./content/voice/{guide["voice"]["pack"]}-{cue}.wav', worker)

    def test_invalid_guide_is_rejected(self):
        catalog = ['チェストプレス']
        for modify in (
            lambda data: data.update(status='draft'),
            lambda data: data.update(version=2),
            lambda data: data['guide'].update(tempo=[0, 0, 2, 0]),
            lambda data: data['guide']['images']['start'].update(filename='guide-missing.png'),
            lambda data: data['images'].update(start='0' * 64),
            lambda data: data['audio'].pop('finish'),
            lambda data: data['guide']['tabs'][0]['sections'][0]['blocks'].append(['poses']),
            lambda data: data['guide']['overview'].append(['image', 'start']),
        ):
            with self.subTest(modify=modify):
                data = deepcopy(self.record)
                modify(data)
                with self.assertRaises((ValueError, OSError)):
                    guides.validate_record(ROOT, data, REGISTERED, catalog)

    def test_merge_protection_detects_downrev_and_same_version_edits(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            def git(*args):
                subprocess.run(['git', '-C', str(root), *args], check=True, capture_output=True)
            git('init', '-q')
            # Leave v1 available while making v2 the latest published revision.
            latest_path = REGISTERED.with_name('v2.json')
            latest = deepcopy(self.record)
            latest['version'] = 2
            (root / REGISTERED).parent.mkdir(parents=True)
            shutil.copyfile(ROOT / REGISTERED, root / REGISTERED)
            (root / latest_path).write_text(json.dumps(latest), encoding='utf8')
            git('add', 'content')
            git('-c', 'user.name=Guide Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Fixture')
            guides.protect(root, 'HEAD', {REGISTERED: self.record, latest_path: latest})
            with self.assertRaisesRegex(ValueError, 'removed'):
                guides.protect(root, 'HEAD', {REGISTERED: self.record})
            with self.assertRaisesRegex(ValueError, 'modified'):
                guides.protect(root, 'HEAD', {REGISTERED: self.record,
                    latest_path: {**latest, 'guide': {**latest['guide'], 'tempo': [3, 0, 2, 0]}}})


if __name__ == '__main__':
    unittest.main()

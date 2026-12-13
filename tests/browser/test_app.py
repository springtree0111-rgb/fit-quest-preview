import base64
import functools
import json
import os
import re
import socket
import struct
import zlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import unittest

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[2]
CONTENT_FILES = ('demo-v04.json', 'demo-v05.json', 'demo-v06.json', 'demo-v07.json', 'demo-v08.json',
                 'trainer-art.json', 'trainer-expressions.json', 'official-backgrounds.json', 'official-cast.json',
                 'official-relationships.json', 'official-expeditions.json', 'official-collection.json', 'official-usability.json', 'official-rc.json', 'official-shots.json')
CONTENT = {entry['id']: entry for file in CONTENT_FILES
           for entry in json.loads((ROOT / 'content' / file).read_text(encoding='utf-8'))['entries']}
CONTENT_COUNT = len(CONTENT)
TRAINER = CONTENT['demo-character']['name']
TRAINER_CHAT = [entry['data']['text'] for entry in CONTENT.values() if entry['type'] == 'dialogue'
                and entry['data']['character'] == 'demo-character'
                and set(entry['data'].get('contexts', ['rest'])) & {'rest', 'affinity', 'bond'}]
SAVE_KEY = "fitquest-preview:save"
PRODUCTION_KEYS = ["fitquest-public-demo-v02", "fitquest-v03"]
DUMMY_MEMO = "動作確認用メモ"


class StaticHandler(SimpleHTTPRequestHandler):
    # Keep connections reusable, as on Preview, while the worker preloads the shell.
    protocol_version = "HTTP/1.1"
    update_worker = False
    unavailable = False
    transient_shell_failure = False
    recovered_shell_requests = 0

    def do_GET(self):
        if self.unavailable:
            self.connection.shutdown(socket.SHUT_RDWR)
            self.close_connection = True
            return
        if self.path == f"/{ROOT.name}/content/trainer/back.webp":
            if StaticHandler.transient_shell_failure:
                StaticHandler.transient_shell_failure = False
                StaticHandler.recovered_shell_requests += 1
                self.send_error(503)
                return
        if self.update_worker and self.path == f"/{ROOT.name}/sw.js":
            source = (ROOT / "sw.js").read_text()
            revised = re.sub(r'const RELEASE = "([^"]+)"', r'const RELEASE = "\1-browser-test"', source).encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(revised)))
            self.end_headers()
            self.wfile.write(revised)
            return
        super().do_GET()

    def log_message(self, *_args):
        pass


class BrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = functools.partial(StaticHandler, directory=ROOT.parent)
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        cls.addClassCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.shutdown)
        cls.url = f"http://127.0.0.1:{server.server_port}/{ROOT.name}/"
        playwright = sync_playwright().start()
        cls.addClassCleanup(playwright.stop)
        cls.devices = playwright.devices
        engine = getattr(playwright, os.environ.get("FITQUEST_BROWSER", "chromium"))
        executable = os.environ.get("FITQUEST_BROWSER_EXECUTABLE")
        cls.browser = engine.launch(**({"executable_path": executable} if executable else {}))
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.context = self.browser.new_context()
        self.addCleanup(self.context.close)
        self.page = self.context.new_page()
        self.errors = []
        self.page.on("pageerror", lambda error: self.errors.append(error))
        self.page.goto(self.url)

    def tearDown(self):
        self.assertEqual(self.errors, [])

    def action(self, name, item=None, page=None):
        selector = f'[data-action="{name}"]'
        if item is not None:
            selector += f'[data-id="{item}"]'
        locator = (page or self.page).locator(selector)
        return locator.filter(visible=True) if name in ("exerciseGuide", "jumpExercise", "stop") else locator

    def navigate(self, name, page=None):
        page = page or self.page
        if name in ("ホーム", "筋トレ", "交流", "冒険", "コレクション"):
            page.locator(f'nav [data-action="go"][data-id="{name}"]').click()
        else:
            if name in ("コンテンツ管理", "RPG検証", "運営検証", "アバター検証"):
                panel = page.locator('details[data-detail="developer"]')
                if panel.count() and panel.get_attribute("open") is None:
                    panel.locator("summary").click()
            if name == "身体とアバター" and page.locator("#home-scene-settings").count():
                scene = page.locator("#home-scene-settings")
                if scene.get_attribute("open") is None:
                    scene.locator("summary").click()
            if name == "設定" and not self.action("go", name, page).first.is_visible():
                self.navigate("ホーム", page)
            self.action("go", name, page).first.click()

    def save(self):
        return self.page.evaluate("(key) => JSON.parse(localStorage.getItem(key))", SAVE_KEY)

    def start(self):
        self.navigate("筋トレ")
        self.action("start", "上半身").click()
        self.enter_workout(self.page)

    def enter_workout(self, page):
        page.locator('.workout-exercise[data-current] .workout-set input, [data-action="continueWorkout"]').first.wait_for()
        skip = page.get_by_role("button", name="演出をスキップ")
        if skip.count():
            skip.click()
        expect(page.locator('.workout-exercise[data-current] .workout-set input').first).to_be_visible()

    def record(self, weight, reps, count, item=0):
        self.page.locator(f"#w{item}").fill(weight)
        self.page.locator(f"#r{item}").fill(reps)
        self.action("record", item).click()
        expect(self.page.get_by_text(f"合計 {count}セット", exact=True)).to_be_visible()

    def finish(self):
        self.action("finish").click()
        expect(self.page.get_by_role("heading", name="未確認報酬")).to_be_visible()

    def assert_no_horizontal_overflow(self, page, screen):
        layout = page.evaluate("""() => ({
            width: innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            overflowing: Array.from(document.querySelectorAll('main *, nav *'))
                .filter(node => node.getBoundingClientRect().right > innerWidth + 1)
                .slice(0, 8).map(node => node.id || node.tagName)
        })""")
        self.assertLessEqual(layout["scrollWidth"], layout["width"], f"{screen}: {layout}")

    def test_rc4_home_quest_and_workout_receipt(self):
        home = self.page.locator('.home-layout')
        expect(home.get_by_label('最も成長した部位の進捗')).to_be_visible()
        home.get_by_role('button', name='クエストを確認').click()
        quests = self.page.locator('#guild-host')
        expect(quests.get_by_role('button', name='クエスト', exact=True)).to_have_attribute('aria-pressed', 'true')
        self.navigate('ホーム')
        expect(home.get_by_role('button', name='筋トレを始める')).to_have_count(0)
        self.navigate('筋トレ')
        self.action('start', '上半身').click()
        self.enter_workout(self.page)
        self.record('40', '10', 1)
        self.finish()
        receipt = self.page.locator('.workout-receipt')
        expect(receipt.get_by_role('heading', name='トレーニング完了')).to_be_visible()
        expect(receipt.locator('.receipt-metrics')).to_contain_text('1 セット')
        expect(receipt).to_contain_text('所要時間')
        expect(receipt).to_contain_text('身体EXP')
        receipt.get_by_role('button', name='本日の記録を見る').click()
        expect(self.page.get_by_role('heading', name='本日のトレーニング')).to_be_visible()
        self.navigate('コレクション')
        expect(receipt).to_have_count(0)
        self.assertEqual(len(self.save()['history']), 1)

    def test_rc42_reward_shortcuts_and_social_lobby(self):
        self.start()
        self.record('35', '10', 1)
        self.finish()
        self.action('openOperations', 'ショップ').click()
        operations = self.page.locator('#operations-host')
        expect(operations.get_by_role('button', name='ショップ', exact=True)).to_have_attribute('aria-pressed', 'true')
        expect(operations.get_by_text('所持PT', exact=False)).to_be_visible()
        self.navigate('交流')
        host = self.page.locator('#content-host')
        expect(host.get_by_role('progressbar', name=TRAINER + 'との親密度')).to_be_visible()
        host.get_by_role('button', name='エピソード', exact=True).click()
        expect(host.get_by_role('heading', name=CONTENT['bond-coach-trust']['name'], exact=True)).to_be_visible()
        host.get_by_role('button', name='思い出', exact=True).click()
        expect(host.get_by_role('heading', name='思い出', exact=True)).to_be_visible()

    def test_rc42_leaving_workout_stops_guide_and_preserves_draft(self):
        self.mock_local_voice()
        self.page.reload()
        self.start()
        self.page.locator('#w0').fill('42.5')
        self.action('tempo', 0).click()
        expect(self.page.locator('#guide-pause')).to_be_visible()
        expect(self.page.locator('#workout-guide')).to_be_visible()
        expect(self.page.locator('#nav')).to_be_hidden()
        self.page.keyboard.press('Escape')
        expect(self.page.locator('#workout-guide')).to_be_hidden()
        expect(self.page.locator('#clock')).to_have_text('停止')
        self.navigate('交流')
        self.navigate('筋トレ')
        expect(self.page.locator('#guide-pause')).to_be_hidden()
        expect(self.page.locator('#w0')).to_have_value('42.5')

    def test_v09_offline_launch_workout_and_preview_cache(self):
        page = self.page
        page.wait_for_function("navigator.serviceWorker.controller !== null")
        expect(page.locator("#offline-status")).to_contain_text("準備済み")
        names = page.evaluate("caches.keys()")
        self.assertTrue(any("fitquest-preview:" in name and self.url in name for name in names))
        StaticHandler.unavailable = True
        try:
            page.goto(self.url + "?offline-test=1")
            expect(page.get_by_role("heading", name="ホーム", exact=True)).to_be_visible()
            self.assertTrue(page.evaluate("""() => fetch('./distribution/index.json', { cache: 'no-store' })
                .then(() => false, () => true)"""))
            self.start()
            self.record("12", "8", 1)
            self.finish()
            result = self.save()
            self.assertEqual(result["history"][0]["sets"], 1)
            self.assertTrue(result["history"][0]["id"])
            self.assertEqual(result["pt"], 100)
            self.start()
            self.record("12", "8", 1)
            self.finish()
            self.assertEqual(self.save()["pt"], result["pt"])
            self.assertEqual(len(self.save()["history"]), 2)
        finally:
            StaticHandler.unavailable = False

    def test_preview_offline_preload_recovers_from_one_failed_asset(self):
        self.context.close()
        context = self.browser.new_context()
        self.addCleanup(context.close)
        page = context.new_page()
        failed = StaticHandler.recovered_shell_requests
        StaticHandler.transient_shell_failure = True
        try:
            page.goto(self.url)
            expect(page.locator('#offline-status')).to_contain_text('準備済み', timeout=20000)
            self.assertEqual(StaticHandler.recovered_shell_requests, failed + 1)
            StaticHandler.unavailable = True
            self.assertGreater(page.evaluate("async () => (await fetch('content/trainer/back.webp')).blob().then(b => b.size)"), 0)
        finally:
            StaticHandler.unavailable = False
            StaticHandler.transient_shell_failure = False

    def test_v09_app_update_waits_for_workout(self):
        page = self.page
        page.wait_for_function("navigator.serviceWorker.controller !== null")
        self.start()
        self.record("12", "8", 1)
        StaticHandler.update_worker = True
        try:
            page.evaluate("async () => (await navigator.serviceWorker.ready).update()")
            update = page.get_by_role("button", name="アプリ更新を適用")
            expect(update).to_be_visible(timeout=15000)
            update.click()
            expect(page.locator("#offline-status")).to_contain_text("筋トレ終了後")
            expect(page.locator("#w0")).to_be_visible()
            self.finish()
            expect(update).to_be_visible(timeout=8000)
            with page.expect_event("load"):
                update.click()
            expect(page.locator("#offline-status")).to_contain_text("準備済み")
            self.assertEqual(len(self.save()["history"]), 1)
        finally:
            StaticHandler.update_worker = False

    def test_rc_close_with_worker_update_waiting_keeps_session(self):
        page = self.page
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        self.start()
        self.record('14', '8', 1)
        before = self.save()['session']
        StaticHandler.update_worker = True
        try:
            page.evaluate('async () => (await navigator.serviceWorker.ready).update()')
            expect(page.get_by_role('button', name='アプリ更新を適用')).to_be_visible(timeout=15000)
            page.close()
            self.page = self.context.new_page()
            self.page.on('pageerror', lambda error: self.errors.append(error))
            self.page.goto(self.url)
            self.navigate('筋トレ')
            expect(self.page.locator('#exercise-0')).to_contain_text('1 / 3')
            self.assertEqual(self.save()['session'], before)
            self.finish()
            self.assertEqual(len(self.save()['history']), 1)
        finally:
            StaticHandler.update_worker = False

    def test_v09_transfer_file_integrity_and_new_device(self):
        self.start()
        self.record("12", "8", 1)
        self.finish()
        self.navigate("設定")
        expect(self.page.get_by_label("非公開の身体写真を含める")).not_to_be_checked()
        self.page.get_by_label("書き出し方式").select_option("plain")
        self.page.once("dialog", lambda dialog: dialog.accept())
        with self.page.expect_download() as export:
            self.page.get_by_role("button", name="移行ファイルを書き出す").click()
        file = export.value.path()
        payload = json.loads(file.read_text())
        self.assertEqual(payload["payload"]["studio"]["studio"]["photos"], [])
        other_context = self.browser.new_context(accept_downloads=True)
        self.addCleanup(other_context.close)
        other = other_context.new_page()
        other.goto(self.url)
        self.navigate("設定", other)
        other.get_by_label("移行ファイルを選ぶ").set_input_files(file)
        expect(other.get_by_text(re.compile(r"整合性確認済み"))).to_be_visible()
        other.once("dialog", lambda dialog: dialog.accept())
        other.get_by_role("button", name="プレイヤーを復元").click()
        expect(other.locator("#balance")).to_have_text("100 PT")
        self.assertEqual(other.evaluate("(k) => JSON.parse(localStorage.getItem(k)).history[0].id", SAVE_KEY),
                         self.save()["history"][0]["id"])
        payload["payload"]["player"]["pt"] = 101
        other.get_by_label("移行ファイルを選ぶ").set_input_files({
            "name": "broken.json", "mimeType": "application/json", "buffer": json.dumps(payload).encode()})
        expect(other.get_by_text(re.compile(r"整合性確認に失敗"))).to_be_visible()
        expect(other.locator("#balance")).to_have_text("100 PT")

    def test_v091_encrypted_backup_rejects_wrong_password_and_restores(self):
        password = "dummy-only-encryption-password"
        self.start()
        self.record("15", "8", 1)
        self.finish()
        self.navigate("設定")
        form = self.page.locator("#transfer-host")
        expect(form.get_by_label("書き出し方式")).to_have_value("encrypted")
        form.get_by_label("端末名").fill("ダミー端末")
        form.get_by_label("書き出し用パスワード", exact=True).fill(password)
        form.get_by_label("書き出し用パスワードの再入力", exact=True).fill(password)
        with self.page.expect_download() as export:
            form.get_by_role("button", name="移行ファイルを書き出す").click()
        file = export.value.path()
        self.assertTrue(file.read_bytes().startswith(b"FITQENC"))
        form.get_by_label("移行ファイルを選ぶ").set_input_files(file)
        form.get_by_label("復号用パスワード", exact=True).fill("dummy-wrong")
        form.get_by_role("button", name="復号して確認").click()
        expect(form.get_by_role("status").filter(has_text="復号できません。パスワード")).to_be_visible()
        expect(form.get_by_role("button", name="プレイヤーを復元")).to_have_count(0)
        self.assertEqual(self.save()["pt"], 100)
        form.get_by_label("復号用パスワード", exact=True).fill(password)
        form.get_by_role("button", name="復号して確認").click()
        expect(form.get_by_text(re.compile("比較結果 ・ 同一データ"))).to_be_visible()
        expect(form.get_by_text(re.compile("作成端末 ダミー端末"))).to_be_visible()
        self.page.once("dialog", lambda dialog: dialog.accept())
        form.get_by_role("button", name="プレイヤーを復元").click()
        expect(form.get_by_text("プレイヤーを復元しました。", exact=True)).to_be_visible()
        self.assertEqual(self.save()["pt"], 100)

    def test_v09_public_update_and_separate_media_cache(self):
        self.navigate("設定")
        panel = self.page.locator("#distribution-host")
        self.page.locator('details[data-detail="public-update"] summary').click()
        panel.get_by_role("button", name="公開コンテンツの更新を確認").click()
        expect(panel.get_by_text("更新候補 1件", exact=True)).to_be_visible()
        expect(panel.get_by_text("手動更新テスト完了", exact=True)).to_have_count(0)
        self.page.once("dialog", lambda dialog: dialog.accept())
        panel.get_by_role("button", name="検証して取り込む").click()
        expect(panel.get_by_text(re.compile("未取得"))).to_be_visible()
        panel.get_by_role("button", name="取得", exact=True).click()
        expect(panel.get_by_role("button", name="再取得")).to_be_visible()
        self.navigate("ホーム")
        self.navigate("運営メニュー")
        self.page.locator("#operations-host").get_by_role("button", name="お知らせ", exact=True).click()
        expect(self.page.locator("#operations-host img")).to_be_visible()
        self.navigate("設定")
        self.page.locator('details[data-detail="public-update"] summary').click()
        expect(panel.get_by_role("button", name="取得済み素材キャッシュを削除")).to_be_visible()
        self.page.once("dialog", lambda dialog: dialog.accept())
        panel.get_by_role("button", name="取得済み素材キャッシュを削除").click()
        expect(panel.get_by_role("button", name="取得", exact=True)).to_be_visible()
        self.navigate("ホーム")
        self.navigate("運営メニュー")
        self.page.locator("#operations-host").get_by_role("button", name="お知らせ", exact=True).click()
        expect(self.page.get_by_text("手動更新テスト完了", exact=True)).to_be_visible()

    def test_v08_purchase_reload_and_two_tabs(self):
        self.start()
        self.record("20", "10", 1)
        self.finish()
        self.navigate("運営メニュー")
        ops = self.page.locator("#operations-host")
        expect(ops.get_by_role("button", name="宝箱を開く")).to_have_count(1)
        self.page.reload()
        self.navigate("運営メニュー")
        expect(ops.get_by_role("button", name="宝箱を開く")).to_have_count(1)
        second = self.context.new_page()
        second.goto(self.url)
        self.navigate("運営メニュー", second)
        expect(second.get_by_role("button", name="宝箱を開く")).to_have_count(1)
        ops.get_by_role("button", name="宝箱を開く").click()
        expect(ops.get_by_text(re.compile("・ 獲得報酬"))).to_be_visible()
        expect(second.locator("#notice")).to_contain_text("別のタブ")
        second.get_by_role("button", name="宝箱を開く").click()
        self.assertEqual(len(self.save()["commerce"]["chests"]), 1)
        ops.get_by_role("button", name="ショップ", exact=True).click()
        expect(ops.get_by_text("隠し商品の識別テキスト")).to_have_count(0)
        card = ops.locator("article").filter(has_text="記念腕章")
        card.get_by_role("button", name="プレビュー").click()
        if card.get_by_text("所持済みです。").count():
            card = ops.locator("article").filter(has_text="森林テーマ")
            card.get_by_role("button", name="プレビュー").click()
        before = self.save()["pt"]
        card.get_by_role("button", name="購入確認").click()
        card.get_by_role("button", name="キャンセル").click()
        self.assertEqual(self.save()["pt"], before)
        card.get_by_role("button", name="購入確認").click()
        card.get_by_role("button", name="確定する").click()
        expect(card.get_by_text("所持済みです。")).to_be_visible()
        ops.get_by_role("button", name="PT履歴", exact=True).click()
        expect(ops.get_by_text(re.compile("ショップ購入 ・ -"))).to_be_visible()
        self.assertLess(self.save()["pt"], before)

    def test_v08_lab_events_notices_and_collection(self):
        self.navigate("設定")
        self.navigate("運営検証")
        ops = self.page.locator("#operations-host")
        expect(ops.get_by_role("heading", name="運営検証")).to_be_visible()
        before = self.save()
        ops.get_by_label("日本時間の検証日").fill("2026-12-02")
        ops.get_by_role("button", name="イベント", exact=True).click()
        winter = ops.locator("article").filter(has_text="検証イベント「冬の活動記録」").filter(has_not_text="復刻")
        winter.get_by_role("button", name="イベント詳細").click()
        winter.get_by_role("button", name="参加する").click()
        expect(winter.get_by_text("参加記念")).to_be_visible()
        ops.get_by_label("日本時間の検証日").fill("2027-01-02")
        winter.get_by_role("button", name="イベント報酬を受け取る").click()
        expect(winter.get_by_text("受領済み")).to_be_visible()
        ops.get_by_role("button", name="宝箱", exact=True).click()
        expect(ops.get_by_role("button", name="宝箱を開く")).to_have_count(1)
        ops.get_by_label("検証用レアリティ").select_option("UR")
        ops.get_by_role("button", name="検証用宝箱を取得").click()
        ops.get_by_role("button", name="すべて開封").click()
        expect(ops.get_by_role("heading", name=re.compile(r"^(N|R|SR|SSR|UR) ・ 獲得報酬$"))).to_have_count(2)
        expect(ops.get_by_role("heading", name="UR ・ 獲得報酬", exact=True).first).to_be_visible()
        expect(ops.get_by_role("button", name="宝箱を開く")).to_have_count(0)
        ops.get_by_role("button", name="所持品", exact=True).click()
        ops.get_by_label("所持状態").select_option("yes")
        expect(ops.get_by_text("検証称号「季節の記録係」", exact=True)).to_be_visible()
        ops.get_by_role("button", name="お知らせ", exact=True).click()
        expect(ops.get_by_text("非公開コンテンツの内部タイトル")).to_have_count(0)
        self.assertEqual(self.save(), before)

    def test_official_collection_season_replay_favorite_and_home(self):
        self.page.clock.set_fixed_time('2027-03-28T04:00:00Z')
        self.navigate('コレクション')
        self.navigate('運営メニュー')
        ops = self.page.locator('#operations-host')
        ops.get_by_role('button', name='イベント', exact=True).click()
        spring = ops.locator('article').filter(has=self.page.get_by_role('heading', name='春のお花見', exact=True))
        spring.get_by_role('button', name='イベント詳細').click()
        spring.get_by_role('button', name='参加する').click()
        spring.get_by_role('button', name='イベント報酬を受け取る').click()
        spring.get_by_role('button', name='シナリオを読む').click()
        ops.get_by_role('button', name='次へ', exact=True).click()
        ops.get_by_role('button', name='読み終える', exact=True).click()
        self.page.wait_for_function("key => JSON.parse(localStorage.getItem(key))?.social?.memories?.['collection-cg-spring']",
                                    arg=SAVE_KEY)
        self.navigate('コレクション')
        collection = self.page.locator('#content-host')
        card = collection.locator('article').filter(has=self.page.get_by_role('heading', name='春のお花見の風景', exact=True))
        card.get_by_role('button', name='お気に入り登録', exact=True).click()
        expect(card.get_by_role('button', name='お気に入り解除')).to_be_visible()
        collection.get_by_label('お気に入りのみ', exact=True).check()
        card.get_by_role('button', name='ホームに設定').click()
        expect(card.get_by_role('button', name='ホームに表示中')).to_be_disabled()
        self.navigate('ホーム')
        expect(self.page.locator('.home-event-picture img[src$="/content/collection/picnic.webp"]')).to_be_visible()

    def test_v08_manual_manifest_fixture(self):
        self.navigate("設定")
        self.navigate("コンテンツ管理")
        host = self.page.locator("#content-host")
        expect(host.get_by_text(f"登録 {CONTENT_COUNT}件", exact=True)).to_be_visible()
        host.get_by_label("JSONパッケージ").set_input_files(ROOT / "content" / "demo-v08-update.json")
        expect(host.get_by_role("status").filter(has_text="追加 2件、更新 0件")).to_be_visible()
        self.page.once("dialog", lambda dialog: dialog.accept())
        host.get_by_role("button", name="件数を確認して取り込む").click()
        expect(host.get_by_text(f"登録 {CONTENT_COUNT + 2}件", exact=True)).to_be_visible()
        host.get_by_text("コンテンツ更新情報", exact=True).click()
        expect(host.get_by_text(re.compile("素材 約 .*未取得 1件"))).to_be_visible()
        self.page.once("dialog", lambda dialog: dialog.accept())
        host.get_by_role("button", name="更新前の状態に復元").click()
        expect(host.get_by_text(f"登録 {CONTENT_COUNT}件", exact=True)).to_be_visible()

    def test_navigation_and_device_layouts(self):
        for device in ("iPhone 13", "iPad (gen 7)"):
            with self.subTest(device=device):
                context = self.browser.new_context(**self.devices[device])
                try:
                    page = context.new_page()
                    page.goto(self.url)
                    expect(page.get_by_text("テスト環境 · 記録はテスト専用に保存されます")).to_be_visible()
                    for tab, heading in (
                        ("筋トレ", "プログラム選択"), ("交流", "キャラクターと話す"),
                        ("冒険", "冒険に出る"), ("コレクション", "未確認報酬"),
                        ("設定", "設定"), ("ホーム", "ホーム"),
                    ):
                        self.navigate(tab, page)
                        expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()
                        expect(page.locator("#timerbar")).to_be_hidden()
                        self.assert_no_horizontal_overflow(page, tab)
                    self.navigate("運営メニュー", page)
                    panel = page.locator("#operations-host")
                    panel.get_by_role("button", name="ショップ", exact=True).tap()
                    expect(panel.get_by_role("heading", name="ショップ", exact=True)).to_be_visible()
                    self.assert_no_horizontal_overflow(page, "Ver.0.8 ショップ")
                    self.navigate("設定", page)
                    self.navigate("コンテンツ管理", page)
                    expect(page.get_by_text(f"登録 {CONTENT_COUNT}件", exact=True)).to_be_visible()
                    self.assert_no_horizontal_overflow(page, "コンテンツ管理")
                    self.navigate("筋トレ", page)
                    self.action("start", "上半身", page).click()
                    self.enter_workout(page)
                    expect(page.locator("#timerbar")).to_be_hidden()
                    self.assert_no_horizontal_overflow(page, "筋トレ実施中")
                    self.navigate("設定", page)
                    if page.locator("#rest-enabled").is_checked():
                        page.locator("#rest-enabled").uncheck()
                        page.wait_for_function("(key) => JSON.parse(localStorage.getItem(key))?.restTimer === false", arg=SAVE_KEY)
                    page.locator("#rest-enabled").check()
                    page.wait_for_function("(key) => JSON.parse(localStorage.getItem(key))?.restTimer", arg=SAVE_KEY)
                    self.navigate("筋トレ", page)
                    page.locator('[data-current] [data-action="rest"]').tap()
                    expect(page.locator('.mobile-rest-clock:visible')).to_contain_text("休憩")
                    self.navigate("交流", page)
                    story = page.locator("#content-host article").filter(has=page.get_by_role(
                        "heading", name="ダミーノベル 1", exact=True))
                    story.get_by_role("button", name="シナリオを読む").tap()
                    expect(page.get_by_role("button", name="台詞を進める")).to_be_visible()
                    self.assert_no_horizontal_overflow(page, "ビジュアルノベル")
                    self.navigate("ホーム", page)
                    self.navigate("身体とアバター", page)
                    expect(page.locator("#studio-host").get_by_role("heading", name="ゲーム内の部位別成長")).to_be_visible()
                    self.assert_no_horizontal_overflow(page, "身体とアバター")
                    page.locator("#studio-host").get_by_role("button", name="身体写真", exact=True).tap()
                    expect(page.get_by_label("身体写真ファイル")).to_be_visible()
                    self.navigate("冒険", page)
                    expect(page.get_by_role("heading", name="冒険者ギルド")).to_be_visible()
                    self.assert_no_horizontal_overflow(page, "冒険者ギルド")
                    page.locator("#guild-host").get_by_role("button", name="装備・持ち物").tap()
                    expect(page.get_by_role("heading", name="RPG装備")).to_be_visible()
                finally:
                    context.close()

    def test_workout_draft_survives_recording_another_exercise(self):
        self.start()
        self.page.locator('#w1').fill('17.5')
        self.page.locator('#r1').fill('13')
        self.record('12', '8', 1)
        expect(self.page.locator('#w1')).to_have_value('17.5')
        expect(self.page.locator('#r1')).to_have_value('13')
        self.navigate('ホーム')
        self.navigate('筋トレ')
        expect(self.page.locator('#w1')).to_have_value('17.5')
        expect(self.page.locator('#r1')).to_have_value('13')
        self.action('record', 1).press('Enter')
        expect(self.page.locator('[data-sets="1"] summary')).to_contain_text("17.5 kg × 13回")
        self.assertEqual(self.save()['session']['sets'][-1], {'i': 1, 'w': 17.5, 'r': 13})

    def test_previous_sets_1rm_and_extra_sets(self):
        self.start()
        exercise = self.page.locator("section").filter(has=self.page.locator("#w0")).last
        expect(exercise).to_contain_text("推定1RM最高：記録なし")
        self.record("20", "8", 1)
        expect(exercise).to_contain_text("推定1RM最高：24.00 kg")
        self.finish()
        self.start()
        expect(exercise).to_contain_text("0 / 3 セット")
        expect(self.page.locator("#w0")).to_have_value("20")
        expect(self.page.locator("#r0")).to_have_value("8")
        for count, (weight, reps) in enumerate((("20", "8"), ("25", "4"), ("22", "6"), ("20", "5")), 1):
            self.record(weight, reps, count)
        expect(exercise).to_contain_text("4 / 3 セット")
        expect(exercise).to_contain_text("推定1RM最高：27.50 kg")
        self.finish()
        self.start()
        self.record("20", "8", 1)
        expect(self.page.locator("#w0")).to_have_value("20")
        expect(self.page.locator("#r0")).to_have_value("8")
        expect(exercise).to_contain_text("25kg×4")

    def test_rc21_today_edit_delete_reload_and_next_set(self):
        self.start()
        self.record("50", "10", 1)
        expect(self.page.locator("#w0")).to_have_value("50")
        expect(self.page.locator("#r0")).to_have_value("10")
        self.record("52.5", "8", 2)
        expect(self.page.locator("#w0")).to_have_value("52.5")
        expect(self.page.locator("#r0")).to_have_value("8")
        self.page.locator("#w1").fill("32")
        self.page.reload()
        self.navigate("筋トレ")
        expect(self.page.locator("#w1")).to_have_value("32")
        expect(self.page.locator("#w0")).to_have_value("52.5")
        sets = self.page.locator('[data-sets="0"]')
        expect(sets).to_contain_text("第2セット · 52.5 kg × 8回")
        expect(sets.get_by_text("第2セット · 52.5 kg × 8回", exact=False)).to_be_visible()
        expect(self.page.locator("#timerbar")).to_be_hidden()
        sets.locator('[data-detail="set-0"] summary').click()
        self.page.locator("#edit-w-0").fill("51")
        self.action("editSet", 0).click()
        expect(sets).to_contain_text("51 kg × 10回")
        expect(sets).to_contain_text("総負荷量 930 kg")
        sets.locator('[data-detail="set-1"] summary').click()
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.action("deleteSet", 1).click()
        expect(sets).to_contain_text("総負荷量 510 kg")
        self.assertEqual(self.save()["pt"], 0)
        self.finish()
        self.start()
        self.record("55", "8", 1)
        self.finish()
        self.start()
        self.navigate("本日の筋トレ")
        expect(self.page.get_by_role("heading", name="本日のトレーニング")).to_be_visible()
        expect(self.page.get_by_text("合計 2セット 総負荷量 950 kg", exact=False)).to_be_visible()
        expect(self.page.get_by_text("1. 上半身 · 1セット", exact=False)).to_be_visible()
        expect(self.page.get_by_text("2. 上半身 · 1セット", exact=False)).to_be_visible()
        self.action("jumpExercise", 0).click()
        expect(self.page.locator("#w0")).to_have_value("55")

    def test_record_validation_memo_and_reload(self):
        self.start()
        for weight, reps in (("", "10"), ("-1", "10"), ("5", "2.5"), ("5", "0"), ("5", "")):
            with self.page.expect_event("dialog") as prompt:
                self.page.once("dialog", lambda dialog: dialog.accept())
                self.page.locator("#w0").fill(weight)
                self.page.locator("#r0").fill(reps)
                self.action("record", 0).click()
            self.assertIn("重量と回数", prompt.value.message)
            expect(self.page.get_by_text("合計 0セット")).to_be_visible()
        self.record("0", "10", 1)
        expect(self.page.get_by_text("推定1RM最高：0.00 kg")).to_be_visible()
        memo = self.page.locator("#m0")
        memo.fill(DUMMY_MEMO)
        self.action("memo", 0).click()
        self.page.wait_for_function("(key) => JSON.parse(localStorage.getItem(key)).memos[0]", arg=SAVE_KEY)
        expect(self.page.locator('#exercise-0 .equipment-memo')).to_contain_text(DUMMY_MEMO)
        self.page.reload()
        self.navigate("筋トレ")
        expect(memo).to_have_value(DUMMY_MEMO)
        expect(self.page.locator('#exercise-0 .equipment-memo')).to_contain_text(DUMMY_MEMO)
        expect(self.page.get_by_text("合計 1セット")).to_be_visible()
        expect(self.page.get_by_text("推定1RM最高：0.00 kg")).to_be_visible()

    def test_remove_cancel_keep_delete(self):
        self.start()
        self.record("10", "5", 1)
        self.record("11", "6", 2, item=1)
        for item, choice in ((0, "キャンセル"), (0, "実績を保持"), (1, "実績を削除")):
            more = self.page.locator(f'details[data-detail="more-{item}"]')
            if more.get_attribute("open") is None:
                more.locator("summary").click()
            self.action("remove", item).click()
            self.page.get_by_role("dialog").get_by_role("button", name=choice).click()
            if choice == "キャンセル":
                expect(self.page.locator("#w0")).to_be_visible()
                expect(self.page.get_by_text("合計 2セット", exact=True)).to_be_visible()
            else:
                expect(self.page.locator(f"#w{item}")).to_have_count(0)
        expect(self.page.get_by_text("外した種目の実績 1セットを含む")).to_be_visible()
        self.finish()
        self.assertEqual(self.save()["history"][0]["details"], [{"i": 0, "w": 10, "r": 5}])

    def test_rest_navigation_finish_and_rewards(self):
        self.page.clock.install()
        self.enable_manual_rest()
        self.start()
        self.record("10", "10", 1)
        expect(self.page.locator("#clock")).to_have_text("ガイド・休憩タイマー")
        self.action("rest", 0).click()
        self.navigate("交流")
        expect(self.page.locator("#timerbar")).to_be_hidden()
        self.page.clock.fast_forward(12000)
        self.navigate("筋トレ")
        remaining = int(self.page.locator(".mobile-rest-clock:visible").inner_text().split()[1].removesuffix("秒"))
        self.assertIn(remaining, range(75, 79))
        self.finish()
        expect(self.page.locator("#timerbar")).to_be_hidden()
        self.page.clock.fast_forward(60000)
        expect(self.page.locator("#clock")).to_have_text("ガイド・休憩タイマー")
        expect(self.page.locator("#balance")).to_have_text("100 PT")
        state = self.save()
        self.assertEqual((state["xp"]["胸"], state["aff"], state["visits"]), (10, 5, 1))
        self.assertEqual(len(state["rewards"]), 1)
        self.action("openReward", 0).dblclick()
        expect(self.action("openReward", 0)).to_have_count(0)
        after = 100 + state["rewards"][0]["bonus"]
        expect(self.page.locator("#balance")).to_have_text(f"{after} PT")
        self.page.reload()
        self.navigate("コレクション")
        expect(self.action("openReward", 0)).to_have_count(0)
        self.assertEqual(self.save()["pt"], after)

    def test_form_tabs_hide_rest_controls_without_interrupting_rest(self):
        page = self.page
        page.set_viewport_size({"width": 375, "height": 667})
        self.mock_local_voice()
        page.reload()
        page.clock.install()
        self.start()
        current = page.locator("#exercise-0")
        current.locator("#w0").fill("20")
        current.locator("#r0").fill("4")
        self.action("record", 0).click()
        clock = current.locator(".mobile-rest-clock")
        expect(clock).to_have_text("休憩 90秒")
        before = self.save()
        self.action("exerciseGuide", 0).click()
        form = page.locator(".compact-form")
        expect(page.locator("main > header")).to_be_hidden()
        expect(page.locator("#timerbar")).to_be_hidden()
        expect(page.get_by_role("button", name="休憩終了")).to_have_count(0)
        self.assertEqual(form.get_by_role("tab").all_text_contents(), ["フォーム", "器具調節", "筋肉", "注意点"])
        expect(form.get_by_role("tab", name="フォーム")).to_have_attribute("aria-selected", "true")
        for tab in form.get_by_role("tab").all():
            self.assertLess(tab.bounding_box()["y"] + tab.bounding_box()["height"], 230)
        form.get_by_role("tab", name="注意点").click()
        expect(form.get_by_role("tabpanel", name="注意点")).to_be_visible()
        expect(form.get_by_role("dialog", name="参考資料・科学的根拠")).to_be_hidden()
        page.clock.fast_forward(12000)
        self.action("backExercise").click()
        expect(clock).to_have_text(re.compile(r"休憩 7[78]秒"))
        expect(current.locator(".compact-progress")).to_contain_text("1 / 3")
        expect(current.locator("#w0")).to_have_value("20")
        self.assertEqual(self.save(), before)
        self.action("exerciseGuide", 0).click()
        page.clock.fast_forward(90000)
        expect(page.locator("#timerbar")).to_be_hidden()
        self.assertEqual(page.evaluate("speechLog.filter(line => line !== 'cancel')").count("休憩終了"), 1)
        self.action("backExercise").click()
        expect(clock).to_be_hidden()
        expect(current.locator("#r0")).to_have_value("4")
        self.assertEqual(self.save(), before)

    def test_stop_during_pending_set_save(self):
        self.enable_manual_rest()
        self.start()
        self.action("rest", 0).click()
        self.page.evaluate(
            """key => navigator.locks.request(key, () => new Promise(resolve => {
                window.releaseSaveLock = resolve;
            })) && true""",
            SAVE_KEY,
        )
        self.page.wait_for_function("typeof releaseSaveLock === 'function'")
        self.action("record", 0).click()
        self.action("stop").click()
        expect(self.page.locator("#clock")).to_have_text("停止")
        self.page.evaluate("releaseSaveLock()")
        expect(self.page.get_by_text("合計 1セット", exact=True)).to_be_visible()
        expect(self.page.locator("#clock")).to_have_text("停止")

    def enable_manual_rest(self):
        self.navigate("設定")
        self.page.locator("#rest-enabled").check()
        self.page.wait_for_function("(key) => JSON.parse(localStorage.getItem(key))?.restTimer", arg=SAVE_KEY)

    def test_backup_restore_and_production_isolation(self):
        originals = self.page.evaluate("""async keys => {
            const { fresh } = await import('./js/storage.mjs');
            const current = { ...fresh(), pt: 999 };
            const { schemaVersion, revision, tempo, voiceRate, ...legacy } = current;
            const originals = [JSON.stringify(legacy), JSON.stringify(current)];
            keys.forEach((key, index) => localStorage.setItem(key, originals[index]));
            return originals;
        }""", PRODUCTION_KEYS)
        self.page.reload()
        expect(self.page.locator("#balance")).to_have_text("0 PT")
        self.assertIsNone(self.save())
        self.start()
        self.record("10", "8", 1)
        self.finish()
        self.navigate("設定")
        with self.page.expect_download() as download:
            self.action("backup").click()
        backup = json.loads(download.value.path().read_text())
        self.assertEqual(backup, self.save())
        payload = {"name": "dummy.json", "mimeType": "application/json", "buffer": json.dumps(backup).encode()}
        self.page.locator('details[data-detail="developer"] summary').click()
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.action("reset").click()
        expect(self.page.locator("#balance")).to_have_text("0 PT")
        self.navigate("設定")
        self.page.once("dialog", lambda dialog: dialog.dismiss())
        self.page.locator("#restore").set_input_files(payload)
        expect(self.page.locator("#restore")).to_have_value("")
        expect(self.page.locator("#balance")).to_have_text("0 PT")
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.page.locator("#restore").set_input_files(payload)
        expect(self.page.locator("#notice")).to_contain_text("復元しました")
        expect(self.page.locator("#balance")).to_have_text("100 PT")
        self.assertEqual(self.save()["history"], backup["history"])
        self.assertEqual(
            self.page.evaluate("(keys) => keys.map(key => localStorage.getItem(key))", PRODUCTION_KEYS),
            originals,
        )

    def test_rc_reopen_active_session_and_block_compatibility_restore(self):
        self.start()
        self.page.locator('[data-detail="plan-0"] summary').press('Enter')
        self.page.locator('#planned-0').fill('5')
        self.action('savePlan', 0).press('Enter')
        expect(self.page.locator('#exercise-0')).to_contain_text('0 / 5')
        self.record('20', '8', 1)
        self.page.close()
        self.page = self.context.new_page()
        self.page.on('pageerror', lambda error: self.errors.append(error))
        self.page.goto(self.url)
        self.navigate('筋トレ')
        expect(self.page.locator('#exercise-0')).to_contain_text('1 / 5')
        self.assertEqual(self.save()['session']['sets'][0], {'i': 0, 'w': 20, 'r': 8})
        snapshot = self.save()
        self.navigate('設定')
        self.page.locator('#restore').set_input_files({'name': 'dummy.json', 'mimeType': 'application/json',
                                                          'buffer': json.dumps(snapshot).encode()})
        expect(self.page.locator('#notice')).to_contain_text('トレーニングを終了してから')
        self.assertEqual(self.save(), snapshot)
        self.page.get_by_text('診断情報', exact=True).press('Enter')
        with self.page.expect_download() as download:
            self.action('diagnostics').press('Enter')
        diagnostic = json.loads(download.value.path().read_text(encoding='utf-8'))
        self.assertEqual(diagnostic['screen'], '筋トレ')
        self.assertEqual(set(diagnostic), {'version', 'environment', 'screen', 'browser', 'platform', 'viewport',
                                            'online', 'standalone', 'offlineReady'})
        self.navigate('筋トレ')
        self.finish()
        self.navigate('筋トレ')
        self.action('start', '下半身').press('Enter')
        self.page.locator('#w9, [data-action="continueWorkout"]').first.wait_for()
        skip = self.page.get_by_role('button', name='演出をスキップ', exact=True)
        if skip.count():
            skip.press('Enter')
        self.record('17.5', '9', 1, item=9)
        self.finish()
        self.assertEqual([row['program'] for row in self.save()['history']], ['上半身', '下半身'])

    def test_tab_conflict_blocks_stale_completion(self):
        self.start()
        self.record("10", "8", 1)
        other = self.context.new_page()
        other.goto(self.url)
        self.navigate("筋トレ", other)
        self.finish()
        expect(other.locator("#notice")).to_contain_text("別のタブ")
        self.action("finish", page=other).click()
        state = self.save()
        self.assertEqual((state["pt"], state["visits"], len(state["rewards"])), (100, 1, 1))
        other.reload()
        expect(other.locator("#balance")).to_have_text("100 PT")

    def test_mobile_workout_settings_swipe_and_rest(self):
        self.page.set_viewport_size({'width': 375, 'height': 667})
        self.start()
        page = self.page
        current = page.locator('.workout-exercise[data-current]')
        expect(current).to_have_attribute('id', 'exercise-0')
        expect(page.locator('.workout-exercise:visible')).to_have_count(1)
        page.locator('#w0').fill('21.5')
        page.locator('#r0').fill('9')
        current.get_by_role('button', name='種目設定', exact=True).click()
        sheet = page.locator('#workout-sheet')
        expect(sheet).to_be_visible()
        expect(sheet.get_by_label('準備説明')).to_have_value('always')
        expect(sheet.get_by_label('姿勢を整える時間（秒）')).to_have_value('5')
        sheet.get_by_label('座面', exact=True).fill('8')
        sheet.get_by_role('button', name='閉じる').click()
        expect(page.locator('#w0')).to_have_value('21.5')
        self.assertNotIn('0', self.save()['memos'])
        current.get_by_role('button', name='種目設定', exact=True).click()
        sheet.get_by_label('座面', exact=True).fill('4')
        sheet.get_by_label('固定メモ').fill('肩を下げる')
        sheet.get_by_label('今回の予定セット数').fill('2')
        sheet.get_by_label('休憩時間（秒）').fill('60')
        sheet.get_by_role('button', name='保存する').click()
        expect(sheet).to_be_hidden()
        expect(current.locator('.compact-equipment')).to_contain_text('座面 4')
        self.assertEqual(self.save()['memos']['0'], '座面：4\n肩を下げる')
        current.get_by_role('button', name='次の種目', exact=True).click()
        expect(current).to_have_attribute('id', 'exercise-1')
        expect(current.locator('.compact-equipment')).to_contain_text('プーリー')
        current.locator('h3').evaluate("""el => {
          const touch = (type, x) => {
            const event = new Event(type, {bubbles:true});
            const finger = {clientX:x,clientY:200};
            Object.defineProperties(event,{touches:{value:type==='touchstart'?[finger]:[]},
              changedTouches:{value:[finger]}});
            el.dispatchEvent(event);
          };
          touch('touchstart', 110); touch('touchend', 192);
        }""")
        expect(current).to_have_attribute('id', 'exercise-0')
        expect(page.locator('#w0')).to_have_value('21.5')
        expect(page.locator('#r0')).to_have_value('9')
        current.get_by_role('button', name='種目一覧').click()
        expect(sheet.get_by_role('button', name=re.compile('チェストプレス'))).to_have_attribute('aria-current','true')
        sheet.get_by_role('button', name=re.compile('ケーブルフライ')).click()
        expect(current).to_have_attribute('id', 'exercise-1')
        current.get_by_role('button', name='前の種目').click()
        self.action('record',0).click()
        timer = current.locator('.mobile-rest-clock')
        expect(timer).to_have_text('休憩 60秒')
        current.get_by_role('button', name='＋15秒').click()
        expect(timer).to_have_text(re.compile('休憩 7[45]秒'))
        current.get_by_role('button', name='−15秒').click()
        current.get_by_role('button', name='次の種目', exact=True).click()
        expect(current).to_have_attribute('id', 'exercise-1')
        expect(timer).to_contain_text('休憩')
        current.get_by_role('button', name='前の種目').click()
        current.get_by_role('button', name='休憩終了').click()
        expect(page.locator('#w0')).to_have_value('21.5')
        self.action('record',0).click()
        expect(timer).to_be_hidden()
        expect(current.locator('.compact-progress')).to_contain_text('2 / 2')
        self.assertEqual(len(self.save()['session']['sets']), 2)
        self.assert_no_horizontal_overflow(page, 'mobile workout')

    def test_mobile_fullscreen_guide_returns_to_same_exercise_without_recording(self):
        self.mock_local_voice(preparation_seconds=5)
        self.page.reload()
        page = self.page
        page.set_viewport_size({'width':375,'height':667})
        self.start()
        current = page.locator('.workout-exercise[data-current]')
        current.get_by_role('button',name='次の種目',exact=True).click()
        current.get_by_role('button',name='種目設定',exact=True).click()
        sheet = page.locator('#workout-sheet')
        sheet.get_by_label('プーリー',exact=True).fill('12')
        sheet.get_by_label('固定メモ').fill('姿勢を確認')
        sheet.get_by_label('戻す（秒）').fill('2')
        sheet.get_by_label('休憩タイマーを使う').uncheck()
        sheet.get_by_role('button',name='保存する').click()
        expect(sheet).to_be_hidden()
        page.locator('#w1').fill('15')
        page.locator('#r1').fill('3')
        self.action('record',1).click()
        expect(current.locator('.compact-progress')).to_contain_text('1 / 3')
        page.locator('#w1').fill('17.5')
        page.locator('#r1').fill('1')
        before = self.save()
        page.clock.install(time='2026-12-13T00:00:00Z')
        page.clock.pause_at('2026-12-13T00:00:01Z')
        dialog = page.get_by_role('dialog',name='ケーブルフライ')
        instruction = page.locator('#guide-instruction')
        ring = page.locator('#guide-ring-fill')
        self.action('tempo',1).click()
        expect(dialog).to_be_visible()
        self.assertTrue(dialog.evaluate("(element) => element.matches(':modal')"))
        expect(page.locator('#nav')).to_be_hidden()
        expect(dialog.locator('#guide-set')).to_have_text('第2セット / 3')
        expect(dialog.locator('#guide-reps')).to_have_text('回数 0 / 1')
        expect(instruction).to_have_text('準備')
        expect(ring).to_be_visible()
        self.assertGreater(ring.bounding_box()['width'],300)
        self.assertGreaterEqual(page.locator('#guide-seconds').evaluate("e => parseFloat(getComputedStyle(e).fontSize)"),70)
        page.evaluate('lastUtterance.onend()')
        expect(instruction).to_have_text('姿勢を整えてください')
        expect(page.locator('#guide-seconds')).to_have_text('5')
        stroke = ring.evaluate('element => element.style.strokeDasharray')
        page.clock.run_for(2800)
        self.assertNotEqual(ring.evaluate('element => element.style.strokeDasharray'),stroke)
        dialog.get_by_role('button',name='ガイドを終了').click()
        page.clock.run_for(15000)
        expect(dialog).to_be_hidden()
        self.assertEqual(self.save(),before)
        self.assertEqual(page.evaluate("speechLog.filter(line => line !== 'cancel').length"),1)
        page.evaluate('speechLog.length = 0')
        self.action('tempo',1).click()
        expect(instruction).to_have_text('準備')
        page.evaluate('lastUtterance.onend()')
        page.clock.run_for(5024)
        expect(instruction).to_have_text('開始まで')
        page.clock.run_for(3008)
        expect(instruction).to_have_text('閉じて')
        expect(dialog.locator('#guide-reps')).to_have_text('回数 1 / 1')
        page.clock.run_for(3800)
        expect(instruction).to_have_text('開いて')
        page.clock.run_for(240)
        expect(instruction).to_have_text('セット終了')
        cues = page.evaluate("speechLog.filter(line => line !== 'cancel')")
        self.assertEqual(cues[1:-1],['3','2','1','閉じて','開いて'])
        self.assertIn('安全にハンドルを戻したら',cues[-1])
        page.evaluate('lastUtterance.onend()')
        expect(dialog).to_be_hidden()
        expect(page.locator('#nav')).to_be_visible()
        expect(current).to_have_attribute('id','exercise-1')
        expect(current.locator('.compact-progress')).to_contain_text('1 / 3')
        expect(current.locator('.compact-equipment')).to_contain_text('プーリー 12')
        expect(page.locator('#w1')).to_have_value('17.5')
        expect(page.locator('#r1')).to_have_value('1')
        self.assertEqual(self.save(),before)

    def test_mobile_training_header_and_migrated_briefing_each_set_offline(self):
        page = self.page
        page.set_viewport_size({"width": 375, "height": 667})
        page.wait_for_function("navigator.serviceWorker.controller !== null")
        self.mock_local_voice(preparation_seconds=None)
        prefs = 'fitquest-preview:trainer-voice:settings'
        page.evaluate("""key => localStorage.setItem(key, JSON.stringify({
          briefing: 'first', preparationSeconds: 5, restSeconds: 30, volume: .7, previous: 'trainer'
        }))""", prefs)
        StaticHandler.unavailable = True
        self.addCleanup(setattr, StaticHandler, "unavailable", False)
        page.reload()
        expect(page.locator("main > header")).to_be_visible()
        self.navigate("筋トレ")
        expect(page.locator("main > header")).to_be_hidden()
        self.start()
        expect(page.locator("main > header")).to_be_hidden()
        self.assertLess(page.locator(".workout-exercise[data-current]").bounding_box()["y"], 140)
        page.clock.install()
        before_prefs = page.evaluate("key => JSON.parse(localStorage.getItem(key))", prefs)
        self.assertEqual(before_prefs, {"briefing": "always", "briefingVersion": 1,
                                        "preparationSeconds": 5, "restSeconds": 30,
                                        "volume": .7, "previous": "trainer"})
        for number in range(1, 5):
            page.locator("#w0").fill("20")
            page.locator("#r0").fill("1")
            for attempt in range(2 if number == 2 else 1):
                page.evaluate("speechLog.length = 0")
                self.action("tempo", 0).click()
                expect(page.locator("#guide-set")).to_contain_text(f"第{number}セット")
                expect(page.locator("#guide-instruction")).to_have_text("準備")
                self.assertIn("グリップが胸の中央", page.evaluate("speechLog.filter(line => line !== 'cancel')[0]"))
                if number == 2 and attempt == 0:
                    self.action("stop").click()
                else:
                    page.evaluate("lastUtterance.onend()")
                    expect(page.locator("#guide-instruction")).to_have_text("姿勢を整えてください")
                    page.clock.run_for(11000)
                    expect(page.locator("#guide-instruction")).to_have_text("セット終了")
                    cues = page.evaluate("speechLog.filter(line => line !== 'cancel')")
                    self.assertEqual(cues[1:-1], ["3", "2", "1", "押して", "戻して"])
                    page.evaluate("lastUtterance.onend()")
                expect(page.locator("#workout-guide")).to_be_hidden()
                self.assertEqual(len(self.save()["session"]["sets"]), number - 1)
            self.action("record", 0).click()
            expect(page.locator("#exercise-0 .compact-progress")).to_have_text(f"{number} / 3 セット")
            stop_rest = page.get_by_role("button", name="休憩終了")
            if number < 3:
                expect(stop_rest).to_be_visible()
                stop_rest.click()
            expect(page.locator("#w0")).to_be_visible()
        page.reload()
        self.navigate("筋トレ")
        self.assertEqual(page.evaluate("key => JSON.parse(localStorage.getItem(key))", prefs), before_prefs)
        self.assertEqual(len(self.save()["session"]["sets"]), 4)
        self.action("tempo", 0).click()
        expect(page.locator("#guide-instruction")).to_have_text("準備")
        self.action("stop").click()

    def test_guide_preparation_frequency_and_saved_wait_options(self):
        self.mock_local_voice()
        self.page.reload()
        page = self.page
        self.start()
        self.record('20','2',1)
        self.action('tempo',0).click()
        expect(page.locator('#clock')).to_contain_text('グリップが胸の中央に来るように')
        self.action('stop').click()
        self.navigate('設定')
        page.locator('#voice-briefing').select_option('first')
        seconds = page.locator('#voice-preparation-seconds')
        seconds.fill('7')
        seconds.blur()
        self.navigate('筋トレ')
        self.action('tempo',0).click()
        expect(page.locator('#guide-instruction')).to_have_text('姿勢を整えてください')
        expect(page.locator('#guide-seconds')).to_have_text('7')
        self.action('stop').click()
        self.navigate('設定')
        page.locator('#voice-briefing').select_option('never')
        seconds.fill('0')
        seconds.blur()
        self.navigate('筋トレ')
        self.action('tempo',0).click()
        expect(page.locator('#guide-instruction')).to_have_text('開始まで')
        self.action('stop').click()
        prefs = page.evaluate("JSON.parse(localStorage.getItem('fitquest-preview:trainer-voice:settings'))")
        self.assertEqual((prefs['briefing'],prefs['preparationSeconds']),('never',0))
        self.assertEqual(len(self.save()['session']['sets']),1)

    def test_countdown_sequence_progress_and_stop(self):
        self.mock_local_voice()
        self.page.reload()
        self.page.clock.install()
        self.start()
        self.page.locator("#r6").fill("1")
        self.action("tempo", 6).click()
        clock = self.page.locator("#clock")
        tip = "上腕を体側に保ち、肘だけをゆっくり伸ばしましょう。"
        expect(clock).to_contain_text(tip)
        progress = self.page.locator("#guide-progress")
        expect(progress).to_be_hidden()
        self.page.clock.run_for(3500)
        expect(clock).to_contain_text(tip)
        self.page.evaluate("lastUtterance.onend()")
        self.action("pauseGuide").click()
        self.page.clock.run_for(9000)
        expect(clock).to_have_text("ガイド一時停止中")
        self.action("pauseGuide").click()
        self.page.clock.run_for(12000)
        expect(clock).to_contain_text("それでは始めます")
        self.page.evaluate("lastUtterance.onend()")
        expect(clock).to_have_text("開始まで 3 秒")
        self.page.clock.run_for(1000)
        expect(clock).to_have_text("開始まで 2 秒")
        self.page.clock.run_for(1000)
        expect(clock).to_have_text("開始まで 1 秒")
        self.page.clock.run_for(1520)
        expect(clock).to_have_text("1 / 1 レップ · 押して · 残り 3 秒")
        expect(progress).to_be_visible()
        expect(progress).to_have_attribute("max", "3000")
        self.page.clock.run_for(1100)
        expect(self.page.locator("#clock")).to_contain_text("残り 2 秒")
        self.assertGreater(progress.evaluate("(element) => element.value"), 1000)
        self.page.clock.run_for(10000)
        expect(self.page.locator("#clock")).to_contain_text("ガイド終了")
        expect(progress).to_be_hidden()
        calls = self.page.evaluate("speechLog")
        cues = [cue for cue in calls if cue != "cancel"]
        self.assertIn(tip, cues[0])
        self.assertEqual(cues[1:6], ["これを意識してください。それでは始めます。", "さん", "に", "いち", "スタート"])
        self.assertEqual(cues[6], "押して")
        self.assertIn("止めて", cues)
        self.assertIn("戻して", cues)
        self.assertEqual(cues[-1], "お疲れさまでした。")
        self.assertTrue(all(calls[index - 1] == "cancel" for index, cue in enumerate(calls) if cue != "cancel"))

        self.page.locator('[data-detail="tempo-6"] summary').click()
        self.page.locator("#tempo-6-0").fill("2.5")
        self.action("saveTempo", 6).click()
        self.page.wait_for_function("(key) => JSON.parse(localStorage.getItem(key)).tempo[6]?.[0] === 2.5", arg=SAVE_KEY)
        self.page.locator("#r6").fill("2")
        self.action("tempo", 6).click()
        self.action("skipGuide").click()
        self.page.clock.run_for(3520)
        expect(progress).to_have_attribute("max", "2500")
        self.page.clock.run_for(11000)
        expect(self.page.locator("#clock")).to_contain_text("2 / 2 レップ")
        self.action("stop").click()
        self.page.clock.run_for(12000)
        expect(self.page.locator("#clock")).to_have_text("停止")
        expect(progress).to_be_hidden()
        self.assertEqual(self.page.evaluate("speechLog.at(-1)"), "cancel")

    def test_rc61_circle_tempo_background_pause_and_zero_holds(self):
        self.mock_local_voice()
        self.page.reload()
        self.page.clock.install(time='2026-12-08T00:00:00Z')
        self.page.clock.pause_at('2026-12-08T00:00:01Z')
        self.page.set_viewport_size({'width': 650, 'height': 568})
        self.start()
        self.page.locator('[data-detail="tempo-4"] summary').click()
        for phase, seconds in enumerate(('2', '0', '3', '0')):
            self.page.locator(f'#tempo-4-{phase}').fill(seconds)
        self.action('saveTempo', 4).click()
        self.page.wait_for_function("(key) => JSON.parse(localStorage.getItem(key)).tempo[4]?.join(',') === '2,0,3,0'", arg=SAVE_KEY)
        before = self.save()
        self.page.locator('#w4').fill('12.5')
        self.page.locator('#r4').fill('8')
        self.action('tempo', 4).click()
        dialog = self.page.locator('#workout-guide')
        expect(dialog).to_be_visible()
        expect(self.page.locator('#nav')).to_be_hidden()
        expect(dialog.get_by_role('heading', name='サイドレイズ')).to_be_visible()
        expect(dialog).to_contain_text('12.5 kg')
        self.assertGreater(self.page.locator('.guide-dial').bounding_box()['width'], 285)
        self.action('skipGuide').click()
        self.page.clock.run_for(3520)
        expect(self.page.locator('#guide-instruction')).to_have_text('上げて')
        ring = self.page.locator('#guide-ring-fill')
        start = ring.evaluate('node => node.style.strokeDasharray')
        self.page.clock.run_for(264)
        self.assertNotEqual(ring.evaluate('node => node.style.strokeDasharray'), start)
        self.page.evaluate("""() => Object.defineProperty(document, 'hidden', {configurable:true, get: () => true})""")
        self.page.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))")
        expect(self.page.locator('#guide-instruction')).to_have_text('一時停止中')
        frozen = ring.evaluate('node => node.style.strokeDasharray')
        self.page.clock.run_for(32000)
        self.assertEqual(ring.evaluate('node => node.style.strokeDasharray'), frozen)
        self.page.evaluate("""() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }""")
        expect(self.page.locator('#guide-instruction')).to_have_text('一時停止中')
        self.action('pauseGuide').click()
        expect(self.page.locator('#guide-instruction')).to_have_text('上げて')
        for rep in range(1, 9):
            expect(self.page.locator('#guide-reps')).to_have_text(f'回数 {rep} / 8')
            self.page.clock.run_for(1800)
            expect(self.page.locator('#guide-instruction')).to_have_text('下ろして')
            if rep < 8:
                self.page.clock.run_for(3200)
                expect(self.page.locator('#guide-instruction')).to_have_text('上げて')
        self.page.clock.run_for(3000)
        expect(self.page.locator('#guide-instruction')).to_have_text('セット終了')
        self.page.clock.run_for(1300)
        expect(dialog).to_be_hidden()
        expect(self.page.locator('#w4')).to_have_value('12.5')
        expect(self.page.locator('#r4')).to_have_value('8')
        self.assertEqual(self.save(), before)
        cues = self.page.evaluate("speechLog.filter(line => line !== 'cancel')")
        self.assertNotIn('止めて', cues)
        self.assertEqual(cues.count('下ろして'), 8, cues)
        self.assertEqual(cues.count('上げて'), 9, cues)
        self.assertEqual(cues[-1], 'お疲れさまでした。')

    def mock_local_voice(self, preparation_seconds=0):
        if preparation_seconds is not None:
            self.page.add_init_script(
                "localStorage.setItem('fitquest-preview:trainer-voice:settings', JSON.stringify({preparationSeconds: "
                + str(preparation_seconds) + "}));")
        self.page.add_init_script(
            """localStorage.setItem('fitquest-preview:trainer-voice', 'local:test-ichiro');
            const fakeSpeech = new EventTarget();
            Object.defineProperty(window, 'speechSynthesis', {configurable: true, value: fakeSpeech});
            fakeSpeech.getVoices = () => [
                {localService: true, lang: 'ja-JP', name: 'Microsoft Haruka', voiceURI: 'test-haruka'},
                {localService: true, lang: 'ja-JP', name: 'Microsoft Ichiro', voiceURI: 'test-ichiro'}
            ];
            window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
            window.speechLog = [];
            fakeSpeech.speak = utterance => {
                window.lastUtterance = utterance;
                speechLog.push(utterance.text);
            };
            fakeSpeech.cancel = () => speechLog.push('cancel');"""
        )

    def test_offline_workout_can_finish_while_optional_content_stalls(self):
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        self.page.add_init_script("""const originalFetch = window.fetch.bind(window);
          window.delayedCollection = false;
          window.fetch = (input, options) => {
            if (String(input).endsWith('/official-shots.json')) {
              window.delayedCollection = true;
              return new Promise(() => {});
            }
            return originalFetch(input, options);
          };""")
        StaticHandler.unavailable = True
        self.addCleanup(setattr, StaticHandler, "unavailable", False)
        self.page.reload()
        self.page.wait_for_function("window.delayedCollection && navigator.serviceWorker.controller !== null")
        self.navigate('筋トレ')
        self.page.locator('[data-detail="program-下半身"] summary').click()
        self.action('exerciseGuide', 11).click()
        self.action('backExercise').first.click()
        self.action('start', '上半身').click()
        expect(self.page.locator('#w0')).to_be_visible()
        self.record('11', '3', 1)
        self.finish()
        saved = self.save()
        self.assertIsNone(saved['session'])
        self.assertEqual(saved['history'][-1]['details'], [{'i': 0, 'w': 11, 'r': 3}])

    def test_offline_approved_voice_keeps_speech_on_one_unlocked_player(self):
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        self.page.add_init_script("""window.webAudioSources = 0;
          window.AudioContext = class {
            state = 'running';
            addEventListener() {}
            decodeAudioData() { return Promise.resolve({}); }
            createBufferSource() { webAudioSources++; throw Error('AudioContext output route unavailable'); }
          };
          window.clipPlayback = [];
          window.Audio = class {
            constructor() {
              this.src = '';
              this.dataset = {};
              this.unlocked = false;
            }
            play() {
              if (this.src.startsWith('data:audio/wav')) {
                if (!navigator.userActivation || navigator.userActivation.isActive) {
                  this.unlocked = true;
                  clipPlayback.push('unlock');
                  return Promise.resolve();
                }
              } else if (this.unlocked && this.src.startsWith('blob:')) {
                clipPlayback.push(String(this.dataset.voiceCue));
                window.endClip = () => this.onended?.();
                return Promise.resolve();
              }
              clipPlayback.push('refused');
              return Promise.reject(new DOMException('Playback blocked', 'NotAllowedError'));
            }
            pause() {}
            load() {}
            removeAttribute() { this.src = ''; }
          };
          const originalFetch = window.fetch.bind(window);
          window.fetch = (input, options) => String(input).endsWith('/guide-cable-fly-preparation.wav') ?
            new Promise(resolve => {
              window.releasePreparation = () => resolve(originalFetch(input, options));
            }) : originalFetch(input, options);""")
        StaticHandler.unavailable = True
        self.addCleanup(setattr, StaticHandler, "unavailable", False)
        self.page.reload()
        self.start()
        self.page.locator('#r1').fill('1')
        before = self.save()
        self.action('tempo', 1).click()
        self.page.wait_for_function("window.releasePreparation && clipPlayback.includes('unlock')")
        self.action('stop').click()
        self.page.evaluate('window.releasePreparation();')
        expect(self.page.locator('#workout-guide')).to_be_hidden()
        self.assertEqual(self.page.evaluate('clipPlayback'), ['unlock'])
        self.action('tempo', 1).click()
        self.page.wait_for_function("clipPlayback.includes('preparation')")
        self.page.evaluate('window.endClip()')
        instruction = self.page.locator('#guide-instruction')
        expect(instruction).to_have_text('姿勢を整えてください')
        expect(instruction).to_have_text('閉じて', timeout=10000)
        expect(self.page.locator('#guide-instruction')).to_have_text('開いて')
        self.assertNotIn('finish', self.page.evaluate('clipPlayback'))
        self.page.wait_for_function("clipPlayback.includes('finish')")
        expect(self.page.locator('#guide-instruction')).to_have_text('セット終了')
        self.page.evaluate('window.endClip()')
        expect(self.page.locator('#workout-guide')).to_be_hidden()
        self.assertEqual(self.save(), before)
        once = ['preparation', '3', '2', '1', 'close', 'open', 'finish']
        self.assertEqual(self.page.evaluate('clipPlayback'), ['unlock', *once])
        self.action('tempo', 1).click()
        self.page.wait_for_function("clipPlayback.filter(key => key === 'preparation').length === 2")
        self.page.evaluate('window.endClip()')
        self.page.wait_for_function("clipPlayback.filter(key => key === 'finish').length === 2")
        self.page.evaluate('window.endClip()')
        expect(self.page.locator('#workout-guide')).to_be_hidden()
        self.assertEqual(self.page.evaluate('clipPlayback'), ['unlock', *once, *once])
        self.assertEqual(self.page.evaluate('webAudioSources'), 0)

    def test_offline_form_audio_draft_and_rest_survive_navigation(self):
        self.page.add_init_script("""window.voicePlayback = [];
          const play = HTMLMediaElement.prototype.play;
          const observed = new WeakSet();
          HTMLMediaElement.prototype.play = function () {
            if (this.dataset.voicePack) {
              voicePlayback.push(['requested', this.dataset.voicePack, this.currentTime, this.playbackRate]);
              if (!observed.has(this)) {
                observed.add(this);
                for (const type of ['playing', 'timeupdate', 'pause', 'error']) {
                  this.addEventListener(type, () =>
                    voicePlayback.push([type, this.dataset.voicePack, this.currentTime, this.playbackRate]));
                }
              }
            }
            return play.call(this);
          };""")
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        if self.url.startswith("http://127.0.0.1:"):
            # Close the real network connection, as in the other offline tests.
            # WebKit's Playwright offline switch blocks fetches before the worker can answer.
            StaticHandler.unavailable = True
            self.addCleanup(setattr, StaticHandler, "unavailable", False)
        else:
            self.context.set_offline(True)
            self.addCleanup(self.context.set_offline, False)
        self.page.reload()
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        response = self.page.evaluate("""async () => {
          const res = await fetch('./content/voice/rc21-trainer.mp3', { headers: { Range: 'bytes=0-1' } });
          const invalid = await fetch('./content/voice/rc21-trainer.mp3', { headers: { Range: 'bytes=999999999-' } });
          return [res.status, res.headers.get('Content-Range'), (await res.arrayBuffer()).byteLength, invalid.status];
        }""")
        self.assertEqual(response[0], 206)
        self.assertRegex(response[1], r'^bytes 0-1/\d+$')
        self.assertEqual(response[2:], [2, 416])
        self.navigate("設定")
        expect(self.page.locator("#trainer-voice")).to_have_value("trainer")
        self.page.locator("#voice-rate").fill("1.2")
        self.action("voiceRate").click()
        self.page.wait_for_function("(key) => JSON.parse(localStorage.getItem(key))?.voiceRate === 1.2", arg=SAVE_KEY)
        expect(self.page.locator("#voice-rate")).to_have_value("1.2")
        self.action("voiceSample").click()
        try:
            self.page.wait_for_function("""voicePlayback.some(([type, pack, time, rate]) =>
                type === 'timeupdate' && pack === 'trainer' && time > 4.1 && rate > 1.19)""", timeout=8000)
        except Exception as error:
            state = self.page.evaluate("""() => ({calls: voicePlayback,
              state: document.querySelector('#notice').textContent, rate: document.querySelector('#voice-rate').value})""")
            raise AssertionError(f"Offline narration did not start: {state}") from error
        self.action("stopPreview").click()
        self.page.wait_for_function("voicePlayback.some(([type, pack]) => type === 'pause' && pack === 'trainer')")
        self.navigate("筋トレ")
        self.page.locator('[data-detail="program-下半身"] summary').click()
        self.action("exerciseGuide", 11).click()
        expect(self.page.locator("#form-heading")).to_contain_text("ブルガリアンスクワット")
        expect(self.page.locator(".form-page [data-action=playSection]")).to_have_count(0)
        self.action("backExercise").first.click()
        expect(self.action("exerciseGuide", 11)).to_be_visible()
        self.action("start", "上半身").click()
        self.enter_workout(self.page)
        self.record("10", "8", 1)
        self.page.locator("#w0").fill("14.5")
        self.page.locator("#r0").fill("11")
        self.action("exerciseGuide", 0).click()
        expect(self.page.locator("#timerbar")).to_be_hidden()
        self.action("backExercise").first.click()
        expect(self.page.locator("#w0")).to_have_value("14.5")
        expect(self.page.locator("#r0")).to_have_value("11")
        self.assertEqual(self.save()["session"]["sets"], [{"i": 0, "w": 10, "r": 8}])
        self.action("tempo", 1).click()
        self.page.wait_for_function("""voicePlayback.some(([type, pack]) => type === 'playing' && pack === 'guide-cable-fly')""")
        self.action("pauseGuide").click()
        expect(self.page.locator("#clock")).to_have_text("ガイド一時停止中")
        self.action("pauseGuide").click()
        self.action("stop").click()
        expect(self.page.locator("#clock")).to_have_text("停止")

    def test_official_real_avatar_alpha_all_views(self):
        results = self.page.evaluate("""async () => {
          const { officialAvatar } = await import('./js/official-avatar.mjs');
          return await Promise.all(['front', 'side', 'back'].map(async view => {
            const image = new Image();
            image.src = officialAvatar(view, true);
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(image, 0, 0);
            return [ctx.getImageData(0, 0, 1, 1).data[3],
              ctx.getImageData(canvas.width / 2, canvas.height / 3, 1, 1).data[3]];
          }));
        }""")
        self.assertEqual(results, [[0, 255], [0, 255], [0, 255]])

    def test_rc21_legacy_official_real_views_and_own_art_are_independent(self):
        await_fixture = """async () => {
          const { openAvatarStore } = await import('./js/avatar-store.mjs');
          const { saveVisual } = await import('./js/avatar-visual.mjs');
          const { imageAsset } = await import('./js/avatar-files.mjs');
          const { officialAvatar } = await import('./js/official-avatar.mjs');
          const store = await openAvatarStore(indexedDB);
          const angles = ['front', 'side', 'back'];
          const copies = await Promise.all(angles.map(angle => fetch(angle === 'side'
            ? './content/avatar/official/official-self-side-legacy-cutout.webp' : officialAvatar(angle))
            .then(response => response.blob()).then(blob => imageAsset(blob, { preserve: angle === 'side' }))));
          const canvas = document.createElement('canvas');
          canvas.width = 400;
          canvas.height = 1280;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = 'rgb(10, 20, 30)';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          const own = await imageAsset(await new Promise(resolve => canvas.toBlob(resolve)));
          await store.commit((await store.read()).revision, studio => {
            angles.forEach((angle, index) => saveVisual(studio, angle, copies[index], 'legacy-' + angle));
            studio.assets['dummy-own-art'] = own;
            return studio;
          });
        }"""
        self.page.evaluate(await_fixture)
        host = self.studio()
        host.get_by_label("アバターモード").select_option("real")
        for angle in ("front", "side", "back"):
            host.get_by_label("アバターの視点").select_option(angle)
            target = host.get_by_alt_text("リアルの最新画像", exact=True)
            expect(target).to_have_attribute("src", re.compile(f"official-self-{angle}-cutout.webp$"))
        self.page.evaluate("""async () => {
          const { openAvatarStore } = await import('./js/avatar-store.mjs');
          const store = await openAvatarStore(indexedDB);
          await store.commit((await store.read()).revision, studio => {
            studio.visuals.slots.side = 'dummy-own-art';
            return studio;
          });
        }""")
        self.page.reload()
        host = self.studio()
        host.get_by_label("アバターモード").select_option("real")
        host.get_by_label("アバターの視点").select_option("side")
        expect(host.get_by_alt_text("リアルの最新画像", exact=True)).to_have_attribute("src", re.compile("^blob:"))
        self.assertEqual(self.page.evaluate("""async () => {
          const { openAvatarStore } = await import('./js/avatar-store.mjs');
          const studio = await (await openAvatarStore(indexedDB)).read();
          return [studio.visuals.slots.side, studio.assets['legacy-side'].width, studio.images.length];
        }"""), ["dummy-own-art", 400, 0])

    def test_rc21_public_release_information(self):
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        self.navigate("設定")
        self.page.get_by_role("button", name="最新版に更新する").click()
        self.page.locator('[data-detail="app-info"] summary').click()
        info = self.page.locator("#app-update-info")
        expect(info).to_contain_text("v1.0 RC7")
        expect(info).to_contain_text("最新版です")
        expect(info).to_contain_text("準備済み")
        expect(info).not_to_contain_text("未確認")

    def test_rc3_avatar_angles_and_guild_use_transparent_stock(self):
        expect(self.page.locator(".hero").get_by_role("button", name="身体の三面図")).to_have_count(0)
        self.navigate("身体とアバター")
        stage = self.page.locator("#studio-host")
        body = stage.get_by_role("button", name="身体の三面図")
        expect(body).to_be_visible()
        body.click()
        gallery = stage.locator(".avatar-angle-grid")
        gallery.get_by_alt_text("ゲーム・三面図 正面", exact=True).wait_for()
        self.assertGreaterEqual(gallery.locator("img").count(), 1)
        stage.get_by_role("button", name="3方向を並べる", exact=True).click()
        expect(gallery.locator("img")).to_have_count(3)
        for view in ("front", "side", "back"):
            expect(gallery.locator(f'[data-angle="{view}"] img')).to_have_attribute("src", re.compile(f"{view}-cutout.webp$"))
        self.page.set_viewport_size({"width": 320, "height": 568})
        stage.get_by_role("button", name="背面", exact=True).click()
        expect(gallery.locator("img")).to_have_count(1)
        expect(gallery.locator("img")).to_have_attribute("src", re.compile("back-cutout.webp$"))
        self.navigate("冒険")
        expect(self.page.get_by_alt_text("自分のアバター", exact=True)).to_have_attribute("src", re.compile("front-cutout.webp$"))

    def test_rc3_tempo_recommendation_zero_holds_and_no_automatic_rest(self):
        self.start()
        self.page.locator('[data-detail="tempo-0"] summary').click()
        expect(self.page.locator("#tempo-0-1")).to_have_value("0")
        expect(self.page.locator("#tempo-0-2")).to_have_value("2")
        self.page.locator("#tempo-0-1").fill("1")
        self.action("saveTempo", 0).click()
        self.page.wait_for_function("(key) => JSON.parse(localStorage.getItem(key)).tempo[0]?.join(',') === '2,1,2,0'", arg=SAVE_KEY)
        self.page.reload()
        self.navigate("筋トレ")
        self.page.locator('[data-detail="tempo-0"] summary').click()
        expect(self.page.locator("#tempo-0-1")).to_have_value("1")
        self.action("recommendTempo", 0).click()
        expect(self.page.locator("#tempo-0-1")).to_have_value("0")
        self.assertEqual(self.save()["tempo"]["0"], [2, 0, 2, 0])
        self.assertNotIn("1", self.save()["tempo"])
        self.record("40", "8", 1)
        expect(self.page.locator('[data-sets="0"] summary').first).to_contain_text("40 kg × 8回")
        expect(self.page.locator("#timerbar")).to_be_hidden()
        expect(self.page.locator("#w0")).to_have_value("40")

    def test_rc3_offline_exercise_cards_and_start_from_selected_exercise(self):
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        self.page.set_viewport_size({"width": 320, "height": 568})
        StaticHandler.unavailable = True
        self.addCleanup(setattr, StaticHandler, "unavailable", False)
        self.navigate("筋トレ")
        for program, count in (("上半身", 6), ("下半身", 5)):
            panel = self.page.locator(f'[data-detail="program-{program}"]')
            panel.locator("summary").click()
            expect(panel.locator(".exercise-choice img")).to_have_count(count)
            panel.locator(".exercise-choice img").evaluate_all(
                """async images => await Promise.all(images.map(image => { image.loading = 'eager'; return image.decode(); }))""")
        edge = self.page.locator(".exercise-choice-actions button").evaluate_all(
            """buttons => Math.max(...buttons.map(button => button.getBoundingClientRect().right))"""
        )
        self.assertLessEqual(edge, 320)
        self.action("startWith", 3).click()
        self.enter_workout(self.page)
        self.assertEqual(self.save()["session"]["ids"][:3], [3, 0, 1])
        expect(self.page.locator(".workout-exercise").first).to_have_attribute("id", "exercise-3")

    def test_rc51_all_form_pages_review_and_zoom_offline(self):
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        StaticHandler.unavailable = True
        self.addCleanup(setattr, StaticHandler, "unavailable", False)
        self.page.set_viewport_size({"width": 320, "height": 568})
        self.navigate('筋トレ')
        paired = {0, 1, 2, 3, 4, 8, 10, 11, 12, 13, 15, 16, 17}
        rc52_illustrated = {
            2: 'lat-pulldown', 3: 'seated-row', 8: 'abdominal',
            10: 'horizontal-leg-press', 12: 'seated-leg-curl', 15: 'leg-extension', 16: 'shoulder-press',
        }
        for group, ids in (('program-上半身', range(9)), ('program-下半身', range(9, 16)),
                           ('supplemental-machines', range(16, 18))):
            panel = self.page.locator(f'[data-detail="{group}"]')
            for exercise_id in ids:
                if panel.get_attribute("open") is None:
                    panel.locator('summary').click()
                if exercise_id == 0:
                    card = self.action('exerciseGuide', exercise_id).locator('xpath=ancestor::li')
                    expect(card.locator('img')).to_have_count(1)
                    expect(card.locator('img')).to_have_attribute('src', './content/forms/guide-chest-press-start.png')
                    expect(card).to_contain_text('大胸筋・三角筋前部・上腕三頭筋')
                    expect(card).not_to_contain_text('主人公イラストあり')
                if exercise_id == 1:
                    card = self.action('exerciseGuide', exercise_id).locator('xpath=ancestor::li')
                    expect(card.locator('img')).to_have_attribute('src', './content/forms/guide-cable-fly-start.png')
                    expect(card).to_contain_text('大胸筋・三角筋前部・前鋸筋')
                if exercise_id in rc52_illustrated:
                    card = self.action('exerciseGuide', exercise_id).locator('xpath=ancestor::li')
                    slug = rc52_illustrated[exercise_id]
                    expect(card.locator('img')).to_have_attribute('src', f'./content/forms/rc52-{slug}-end.webp')
                self.action('exerciseGuide', exercise_id).press('Enter')
                form = self.page.locator(f'.form-page[data-exercise-id="{exercise_id}"]')
                expect(form.get_by_role('heading', name='開始姿勢' if exercise_id in (0, 1) else '正しいフォーム', exact=True)).to_be_visible()
                expect(form.get_by_role('heading', name='動作テンポ')).to_be_visible()
                expect(form.locator('.form-illustrations img')).to_have_count(2 if exercise_id in paired else 0)
                if exercise_id in paired:
                    for phase in ('start', 'end'):
                        approved = {0: 'chest-press', 1: 'cable-fly'}.get(exercise_id)
                        asset = f'guide-{approved}-{phase}.png' if approved else f'rc51-{exercise_id}-{phase}'
                        picture = form.locator(f'[data-form-asset="{asset}"] img')
                        if exercise_id in rc52_illustrated:
                            expect(picture).to_have_attribute('src', f'./content/forms/rc52-{slug}-{phase}.webp')
                        picture.evaluate("img => { img.loading = 'eager'; return img.decode(); }")
                self.assert_no_horizontal_overflow(self.page, f'フォーム {exercise_id}')
                self.action('backExercise').first.press('Enter')
        self.page.goto(self.url + 'forms.html')
        expect(self.page.locator('#review-guides .form-page')).to_have_count(18)
        expect(self.page.locator('#review-list a[href="#review-0"]')).to_have_text('チェストプレス')
        chest = self.page.locator('.form-page[data-exercise-id="0"]')
        expect(chest.locator('img')).to_have_count(5)
        expect(chest).not_to_contain_text('DSL0404')
        chest.get_by_role('tab', name='筋肉').click()
        expect(chest.get_by_alt_text('対象筋肉の図解', exact=True)).to_have_attribute(
            'src', './content/forms/guide-chest-press-muscles.png')
        form = self.page.locator('.form-page[data-exercise-id="10"]')
        poses = form.locator('.form-illustrations img')
        for i, phase in enumerate(('start', 'end')):
            expect(poses.nth(i)).to_have_attribute('src', f'./content/forms/rc52-horizontal-leg-press-{phase}.webp')
            poses.nth(i).evaluate("img => { img.loading = 'eager'; return img.decode(); }")
        form.locator('.form-mechanics summary').click()
        schematics = form.locator('.form-mechanics img')
        expect(schematics).to_have_count(2)
        for diagram in schematics.all():
            diagram.evaluate("img => { img.loading = 'eager'; return img.decode(); }")
        form.get_by_role('button', name='レッグプレスの開始姿勢を拡大').click()
        dialog = self.page.get_by_role('dialog')
        expect(dialog).to_be_visible()
        dialog.locator('img').evaluate('img => img.decode()')
        dialog.get_by_role('button', name='閉じる').click()
        expect(dialog).to_be_hidden()
        form.get_by_text('対象筋肉の図解', exact=True).click()
        expect(form.locator('[data-form-asset="rc51-10-muscles"] img')).to_be_visible()

    def test_approved_chest_press_guide_tabs_zoom_and_preserves_workout(self):
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        StaticHandler.unavailable = True
        self.addCleanup(setattr, StaticHandler, "unavailable", False)
        self.page.set_viewport_size({'width': 650, 'height': 568})
        self.start()
        logging_assets = self.page.locator('#exercise-0 .guide-workout-poses img')
        expect(logging_assets).to_have_count(2)
        for image, role in zip(logging_assets.all(), ('start', 'end'), strict=True):
            expect(image).to_have_attribute('src', f'./content/forms/guide-chest-press-{role}.png')
            bounds = image.bounding_box()
            self.assertAlmostEqual(bounds['width'] / bounds['height'], 4 / 3, delta=.02)
        lower_weight = self.page.locator('#w0')
        memo_panel = self.page.locator('[data-detail="memo-0"]')
        expect(memo_panel).to_have_attribute('open', '')
        expect(memo_panel).to_contain_text('未入力')
        memo = '座面：調整位置 A\n背もたれ：調整位置 B\n以前のメモ'
        self.page.locator('#m0').fill(memo)
        self.action('memo', 0).click()
        expect(memo_panel).to_contain_text('調整位置 A')
        expect(memo_panel).to_contain_text('調整位置 B')
        expect(self.page.locator('[data-detail="quick-guide-0"]')).not_to_have_attribute('open', '')
        self.page.locator('[data-detail="quick-guide-0"] summary').click()
        expect(self.page.locator('[data-detail="quick-guide-0"] li')).to_have_count(5)
        self.record('24', '8', 1)
        lower_weight.fill('25.5')
        self.page.locator('#r0').fill('9')
        self.action('exerciseGuide', 0).click()
        form = self.page.locator('.approved-guide')
        expect(form).to_contain_text('VSL001BP')
        expect(form).not_to_contain_text(re.compile('DSL0404|足台|フットアシスト|銘板|設定番号は未確認|主人公イラストあり'))
        assets = form.locator('img')
        expect(assets).to_have_count(5)
        self.assertCountEqual(
            assets.evaluate_all("images => images.map(image => image.getAttribute('src'))"),
            [f'./content/forms/guide-chest-press-{role}.png' for role in
             ('start', 'end', 'adjustment', 'grip', 'muscles')],
        )
        self.page.set_viewport_size({'width': 320, 'height': 568})
        pictures = form.locator('.form-illustrations figure')
        self.assertLess(pictures.nth(0).bounding_box()['y'], pictures.nth(1).bounding_box()['y'])
        self.page.set_viewport_size({'width': 1024, 'height': 768})
        self.assertAlmostEqual(pictures.nth(0).bounding_box()['y'], pictures.nth(1).bounding_box()['y'], delta=1)
        self.page.set_viewport_size({'width': 320, 'height': 568})
        pictures.first.get_by_role('button').click()
        dialog = self.page.get_by_role('dialog')
        dialog.get_by_role('button', name='次の姿勢').click()
        expect(dialog.locator('img')).to_have_attribute('alt', '終了姿勢')
        dialog.get_by_role('button', name='画像を拡大').click()
        self.assertGreater(dialog.locator('img').bounding_box()['width'],
                           dialog.locator('.guide-image-viewport').bounding_box()['width'])
        dialog.get_by_role('button', name='閉じる').click()
        expect(pictures.first.get_by_role('button')).to_be_focused()
        for tab, roles in [('器具調節', ('adjustment', 'grip')), ('筋肉', ('muscles',)), ('注意点', ())]:
            form.get_by_role('tab', name=tab).click()
            panel = form.get_by_role('tabpanel', name=tab)
            expect(panel.locator('figure')).to_have_count(len(roles))
            if tab == '器具調節':
                expect(panel.locator('figure + p').first).to_contain_text('画像は調整箇所の案内図です。')
            for image, role in zip(panel.locator('img').all(), roles, strict=True):
                expect(image).to_have_attribute('src', f'./content/forms/guide-chest-press-{role}.png')
                self.assertEqual(image.evaluate("async img => { img.loading = 'eager'; await img.decode(); return img.naturalWidth; }"), 1448)
                bounds = image.bounding_box()
                self.assertAlmostEqual(bounds['width'] / bounds['height'], 4 / 3, delta=.02)
                image.locator('..').click()
                expect(dialog).to_be_visible()
                dialog.get_by_role('button', name='閉じる').click()
            self.assert_no_horizontal_overflow(self.page, tab)
        expect(form.get_by_text('画像は調整箇所の案内図です。', exact=False)).to_have_count(1)
        references = form.get_by_role('dialog', name='参考資料・科学的根拠')
        expect(references).to_be_hidden()
        form.get_by_role('button', name='参考資料', exact=True).click()
        expect(references).to_be_visible()
        expect(references.locator('a', has_text=re.compile(r'R0[1-6] 参考資料'))).to_have_count(7)
        references.get_by_role('button', name='閉じる').click()
        self.page.set_viewport_size({'width': 650, 'height': 568})
        self.action('backExercise').first.click()
        expect(lower_weight).to_have_value('25.5')
        expect(self.page.locator('#r0')).to_have_value('9')
        expect(self.page.locator('#m0')).to_have_value(memo)
        self.assertEqual(self.save()['session']['sets'], [{'i': 0, 'w': 24, 'r': 8}])

    def test_approved_chest_press_countdown_40_seconds_and_cues(self):
        self.mock_local_voice()
        self.page.reload()
        self.page.clock.install(time='2026-12-08T00:00:00Z')
        self.page.clock.pause_at('2026-12-08T00:00:01Z')
        self.start()
        self.page.locator('#r0').fill('10')
        before = self.save()
        self.action('tempo', 0).click()
        self.page.clock.run_for(15008)
        self.page.evaluate("lastUtterance.onend()")
        self.page.clock.run_for(3008)
        instruction = self.page.locator('#guide-instruction')
        expect(instruction).to_have_text('押して')
        self.page.clock.run_for(39952)
        expect(instruction).to_have_text('戻して')
        expect(self.page.locator('#guide-reps')).to_have_text('回数 10 / 10')
        self.page.clock.run_for(64)
        expect(instruction).to_have_text('セット終了')
        self.page.evaluate("lastUtterance.onend()")
        expect(self.page.locator('#workout-guide')).to_be_hidden()
        cues = self.page.evaluate("speechLog.filter(line => line !== 'cancel')")
        self.assertTrue(cues[0].endswith('それでは始めます。'))
        self.assertEqual(cues[1:4], ['3', '2', '1'])
        self.assertEqual(cues[4:-1], ['押して', '戻して'] * 10)
        self.assertEqual(cues[-1], 'お疲れさまでした。ゆっくりグリップを離して、休憩しましょう。')
        self.assertEqual(self.save(), before)
        expect(self.page.locator('#r0')).to_have_value('10')


    def test_approved_cable_fly_tabs_zoom_and_preserves_saved_values(self):
        self.page.set_viewport_size({'width': 650, 'height': 568})
        self.navigate('筋トレ')
        self.page.locator('[data-detail="program-上半身"] summary').click()
        self.action('startWith', 1).click()
        self.enter_workout(self.page)
        exercise = self.page.locator('#exercise-1')
        expect(self.page.locator('[data-detail="tempo-1"]')).to_contain_text('現在 2 / 0 / 3 / 0 秒')
        memo = 'プーリー：左右12\n重量：左右15\n片足を前へ'
        exercise.locator('#m1').fill(memo)
        self.action('memo', 1).click()
        expect(exercise.locator('.guide-equipment-memo')).not_to_contain_text(re.compile('座面|背もたれ'))
        expect(exercise.locator('.guide-equipment-memo')).to_contain_text('左右12')
        expect(exercise.locator('.guide-equipment-memo')).to_contain_text('左右15')
        self.page.locator('[data-detail="tempo-1"] summary').click()
        self.page.locator('#tempo-1-1').fill('1.5')
        self.action('saveTempo', 1).click()
        expect(self.page.locator('[data-detail="tempo-1"]')).to_contain_text('現在 2 / 1.5 / 3 / 0 秒')
        self.record('15', '12', 1, 1)
        self.assertEqual(self.save()['session']['sets'], [{'i': 1, 'w': 15, 'r': 12}])
        self.finish()
        self.start()
        expect(exercise.locator('.workout-previous')).to_contain_text('15kg×12')
        self.page.locator('#w1').fill('16.25')
        self.page.locator('#r1').fill('13')
        before = self.save()
        self.assertEqual(before['tempo']['1'], [2, 1.5, 3, 0])
        figures = exercise.locator('.guide-workout-poses figure')
        expect(figures).to_have_count(2)
        figures.first.get_by_role('button').click()
        dialog = self.page.get_by_role('dialog')
        dialog.get_by_role('button', name='次の姿勢').click()
        expect(dialog.locator('img')).to_have_attribute('alt', '終了姿勢')
        dialog.get_by_role('button', name='画像を拡大').click()
        dialog.get_by_role('button', name='閉じる').click()
        self.action('exerciseGuide', 1).click()
        article = self.page.locator('.approved-guide[data-exercise-id="1"]')
        expect(article).to_contain_text('PRECOR Icarian FTS Glide')
        expect(article).not_to_contain_text(re.compile('座面|背もたれ|模式図|主人公イラストあり'))
        self.assertCountEqual(
            article.locator('img').evaluate_all("imgs => imgs.map(img => img.getAttribute('src'))"),
            [f'./content/forms/guide-cable-fly-{role}.png' for role in ('start','end','adjustment','grip','muscles')])
        expect(article.locator('.form-illustrations + p')).to_contain_text('動作の概要を示したイラスト')
        self.page.set_viewport_size({'width': 320, 'height': 568})
        for name in ('器具調節', '筋肉', '注意点', 'フォーム'):
            article.get_by_role('tab', name=name, exact=True).click()
            panel = article.get_by_role('tabpanel', name=name, exact=True)
            for picture in panel.locator('img').all():
                width, height = picture.evaluate("async img => { img.loading = 'eager'; await img.decode(); return [img.naturalWidth, img.naturalHeight]; }")
                self.assertEqual(width * 3, height * 4)
            self.assert_no_horizontal_overflow(self.page, name)
        self.page.set_viewport_size({'width': 1280, 'height': 800})
        images = article.locator('.form-illustrations figure')
        self.assertEqual(images.nth(0).bounding_box()['y'], images.nth(1).bounding_box()['y'])
        self.action('backExercise').first.click()
        expect(self.page.locator('#w1')).to_have_value('16.25')
        expect(self.page.locator('#r1')).to_have_value('13')
        expect(exercise.locator('#m1')).to_have_value(memo)
        self.assertEqual(self.save(), before)

    def test_approved_cable_fly_60_seconds_custom_holds_and_rest(self):
        self.mock_local_voice()
        self.page.add_init_script("""localStorage.setItem('fitquest-preview:trainer-voice:settings',
            JSON.stringify({briefing:'never',preparationSeconds:0}));""")
        self.page.reload()
        self.navigate('設定')
        expect(self.page.locator('#trainer-voice')).to_have_value('local:test-ichiro')
        expect(self.page.locator('#trainer-voice option[value="local:test-ichiro"]')).to_contain_text('Microsoft Ichiro')
        expect(self.page.locator('#voice-briefing')).to_have_value('never')
        self.page.locator('#rest-enabled').check()
        self.page.wait_for_function("(key) => JSON.parse(localStorage.getItem(key))?.restTimer === true", arg=SAVE_KEY)
        self.page.clock.install(time='2026-12-13T00:00:00Z')
        self.page.clock.pause_at('2026-12-13T00:00:01Z')
        self.start()
        self.page.locator('#r1').fill('12')
        before = self.save()
        self.action('tempo', 1).click()
        self.page.clock.run_for(3008)
        instruction = self.page.locator('#guide-instruction')
        expect(instruction).to_have_text('閉じて')
        self.page.clock.run_for(59952)
        expect(instruction).to_have_text('開いて')
        expect(self.page.locator('#guide-reps')).to_have_text('回数 12 / 12')
        self.page.clock.run_for(64)
        expect(instruction).to_have_text('セット終了')
        cues = self.page.evaluate("speechLog.filter(line => line !== 'cancel')")
        self.assertEqual(cues[:3], ['3','2','1'])
        self.assertEqual(cues[3:-1], ['閉じて','開いて'] * 12)
        self.assertIn('安全にハンドルを戻したら', cues[-1])
        self.page.evaluate('lastUtterance.onend()')
        expect(self.page.locator('#workout-guide')).to_be_hidden()
        self.assertEqual(self.save(), before)
        self.action('rest', 1).click()
        expect(self.page.locator('.mobile-rest-clock:visible')).to_have_text('休憩 90秒')
        self.action('stop').click()
        self.page.locator('[data-detail="tempo-1"] summary').click()
        self.page.locator('#tempo-1-1').fill('1')
        self.page.locator('#tempo-1-3').fill('1')
        self.action('saveTempo', 1).click()
        expect(self.page.locator('[data-detail="tempo-1"]')).to_contain_text('現在 2 / 1 / 3 / 1 秒')
        self.page.locator('#r1').fill('1')
        self.action('tempo', 1).click()
        self.page.clock.run_for(5024)
        expect(instruction).to_have_text('止めて')
        self.action('pauseGuide').click()
        self.page.clock.run_for(2000)
        expect(self.page.locator('#clock')).to_have_text('ガイド一時停止中')
        self.action('pauseGuide').click()
        self.page.clock.run_for(4000)
        expect(instruction).to_have_text('止めて')
        self.action('stop').click()
        self.page.clock.run_for(10000)
        expect(self.page.locator('#workout-guide')).to_be_hidden()
        self.navigate('設定')
        self.page.locator('#trainer-voice').select_option('off')
        self.navigate('筋トレ')
        self.page.locator('#r1').fill('1')
        self.page.evaluate('speechLog.length = 0')
        self.action('tempo', 1).click()
        self.page.clock.run_for(10048)
        expect(instruction).to_have_text('セット終了')
        self.assertEqual(self.page.evaluate("speechLog.filter(line => line !== 'cancel')"), [])

    def test_rc52_workout_illustration_zoom_keeps_draft_and_sets(self):
        self.start()
        self.record('45', '8', 1, 4)
        self.page.locator('#w4').fill('47.5')
        self.page.locator('#r4').fill('9')
        exercise = self.page.locator('#exercise-4')
        exercise.get_by_text('姿勢イラストを見る', exact=True).click()
        pictures = exercise.locator('.workout-form-preview img')
        expect(pictures).to_have_count(2)
        exercise.get_by_role('button', name='サイドレイズの開始姿勢を拡大').click()
        dialog = self.page.get_by_role('dialog')
        expect(dialog).to_be_visible()
        dialog.locator('img').evaluate('img => img.decode()')
        dialog.get_by_role('button', name='閉じる').click()
        expect(self.page.locator('#w4')).to_have_value('47.5')
        expect(self.page.locator('#r4')).to_have_value('9')
        self.assertEqual(self.save()['session']['sets'], [{'i': 4, 'w': 45, 'r': 8}])

    def test_rc3_service_shots_reward_gallery_and_privacy(self):
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        self.navigate("コレクション")
        opening = self.page.get_by_text("サービスショット", exact=True)
        opening.click()
        gallery = self.page.locator(".service-shots")
        expect(gallery).to_contain_text("閲覧できるサービスショットはありません。")
        expect(self.page.get_by_label("ショットのキャラクター").locator("option")).to_have_count(1)
        self.start()
        self.record("20", "8", 1)
        self.finish()
        self.navigate("コレクション")
        self.page.get_by_text("サービスショット", exact=True).click()
        card = gallery.get_by_role("article").filter(has_text="最初の達成")
        expect(card).to_contain_text("新規獲得")
        self.assertEqual(self.save()["commerce"]["claims"]["shot-reward-self:once"], 1)
        available = self.page.get_by_label("ショットのキャラクター").locator("option").evaluate_all(
            "options => options.map(option => option.value)")
        self.assertIn("self", available)
        for owner in available:
            if owner.startswith("sample-gym-"):
                self.assertTrue(self.save()["social"]["people"][owner]["met"])
        if self.url.startswith("http://127.0.0.1:"):
            StaticHandler.unavailable = True
            self.addCleanup(setattr, StaticHandler, "unavailable", False)
        else:
            self.context.set_offline(True)
            self.addCleanup(self.context.set_offline, False)
        card.get_by_role("button", name="拡大する").click()
        dialog = self.page.get_by_role("dialog", name="サービスショット拡大")
        expect(dialog.get_by_alt_text("最初の達成")).to_be_visible()
        dialog.get_by_alt_text("最初の達成").evaluate("image => image.decode()")
        dialog.get_by_role("button", name="閉じる").click()
        expect(card).not_to_contain_text("新規獲得")
        card.get_by_role("button", name="お気に入り登録").click()
        self.page.get_by_label("ショットのお気に入りのみ").check()
        expect(card).to_be_visible()
        card.get_by_role("button", name="ホームに設定").click()
        expect(card.get_by_role("button", name="ホームに表示中")).to_be_disabled()
        self.navigate("ホーム")
        image = self.page.locator(".home-event-picture img")
        expect(image).to_have_attribute("src", re.compile(r"/shots/self\.webp$"))
        self.navigate("設定")
        self.action("privacy").click()
        expect(self.page.get_by_role("button", name="プライバシーモードを解除")).to_be_visible()
        self.navigate("コレクション")
        expect(self.page.get_by_text("サービスショット", exact=True)).to_have_count(0)
        self.navigate("ホーム")
        expect(self.page.locator(".home-event-picture img")).to_have_count(0)
        self.assertEqual(self.save()["commerce"]["claims"]["shot-reward-self:once"], 1)

    def test_precor_guides_and_supplemental_exercises_preserve_workout(self):
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        self.navigate("筋トレ")
        upper = self.page.locator('[data-detail="program-上半身"]')
        lower = self.page.locator('[data-detail="program-下半身"]')
        supplemental = self.page.locator('[data-detail="supplemental-machines"]')
        lower.locator("summary").click()
        self.action("exerciseGuide", 12).click()
        expect(self.page.locator("#form-heading")).to_contain_text("レッグカール")
        illustrations = self.page.locator(".form-illustrations img")
        expect(illustrations).to_have_count(2)
        illustrations.evaluate_all(
            """async images => await Promise.all(images.map(image => { image.loading = 'eager'; return image.decode(); }))""")
        expect(self.page.locator(".form-page")).to_contain_text("下腿後面")
        self.action("backExercise").first.click()
        expect(upper.locator("summary")).to_be_visible()
        supplemental.locator("summary").click()
        expect(supplemental).to_contain_text("インナーサイ")
        self.action("startWith", 16).click()
        self.enter_workout(self.page)
        self.assertEqual(self.save()["session"]["ids"], [16, 0, 1, 2, 3, 4, 5, 6, 7, 8])
        self.record("12.5", "10", 1, 16)
        self.page.locator("#add").select_option("17")
        self.action("add").click()
        expect(self.page.locator("#exercise-17")).to_contain_text("インナーサイ")
        self.page.reload()
        self.navigate("筋トレ")
        expect(self.page.locator('[data-sets="16"] summary')).to_contain_text("12.5 kg × 10回")
        expect(self.page.locator("#exercise-17")).to_contain_text("インナーサイ")

    def test_rc3_update_button_preserves_player_and_defers_active_workout(self):
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        self.start()
        self.record("31", "8", 1)
        self.navigate("設定")
        StaticHandler.update_worker = True
        self.addCleanup(setattr, StaticHandler, "update_worker", False)
        update = self.page.get_by_role("button", name="最新版に更新する")
        update.click()
        expect(self.page.locator("#app-update-message")).to_contain_text("筋トレ終了後に更新してください")
        self.navigate("筋トレ")
        expect(self.page.locator("#w0")).to_have_value("31")
        self.finish()
        saved = self.save()
        self.navigate("設定")
        with self.page.expect_navigation():
            update.click()
        expect(self.page.locator("#app-release")).to_have_text("v1.0 RC7")
        self.assertEqual(self.save(), saved)

    def test_real_avatar_cutout_preserves_private_original_and_history(self):
        fixture = self.page.evaluate("""async () => {
            const { openAvatarStore } = await import('./js/avatar-store.mjs');
            const { imageAsset } = await import('./js/avatar-files.mjs');
            const { approveImage, generationRequest } = await import('./js/avatar-model.mjs');
            const { fresh } = await import('./js/storage.mjs');
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 24;
            const ctx = canvas.getContext('2d');
            ctx.fillRect(0, 0, 24, 24);
            const original = await imageAsset(await new Promise(resolve => canvas.toBlob(resolve)));
            const store = await openAvatarStore(indexedDB);
            const date = '2026-12-04';
            await store.commit((await store.read()).revision, studio => {
                studio.assets['dummy-real'] = original;
                const request = generationRequest(studio, fresh(), 'real', 'front', date, 'dummy-request', true);
                studio.requests.push({ ...request, status: 'generated', asset: 'dummy-real' });
                approveImage(studio, request.id, date);
                return studio;
            });
            const opaque = canvas.toDataURL('image/png').split(',')[1];
            ctx.clearRect(0, 0, 12, 24);
            return [opaque, canvas.toDataURL('image/png').split(',')[1]];
        }""")
        host = self.studio()
        host.get_by_label("アバターモード").select_option("real")
        host.get_by_text("現実型の透過差分", exact=True).click()
        for encoded in fixture:
            host.get_by_label("透過画像ファイル").set_input_files({
                "name": "dummy.png", "mimeType": "image/png", "buffer": base64.b64decode(encoded),
            })
            host.get_by_role("button", name="透過差分を確認").click()
            if encoded == fixture[0]:
                expect(host.get_by_role("status")).to_contain_text("透明部分と人物")
        expect(host.get_by_alt_text("透過差分のプレビュー")).to_be_visible()
        host.get_by_role("button", name="この透過差分を適用").click()
        expect(host.get_by_role("status")).to_contain_text("透過差分を保存")
        self.page.reload()
        host = self.studio()
        host.get_by_label("アバターモード").select_option("real")
        self.assertEqual(self.page.evaluate("""async () => {
            const { openAvatarStore } = await import('./js/avatar-store.mjs');
            const studio = await (await openAvatarStore(indexedDB)).read();
            const cutout = studio.visuals.cutouts['dummy-real'];
            return [studio.images.length, studio.images[0].asset,
                studio.assets['dummy-real'].width, studio.assets[cutout].width];
        }"""), [1, "dummy-real", 24, 24])
        host.get_by_text("現実型の透過差分", exact=True).click()
        host.get_by_role("button", name="この方向の原本に戻す").click()
        expect(host.get_by_role("status")).to_contain_text("表示を原本に戻しました")

    def test_stop_during_guide_preparation(self):
        self.mock_local_voice()
        self.page.reload()
        self.page.clock.install()
        self.start()
        clock = self.page.locator("#clock")
        for during_countdown in (False, True):
            self.action("tempo", 0).click()
            if during_countdown:
                self.action("skipGuide").click()
                expect(clock).to_have_text("開始まで 3 秒")
            self.action("stop").click()
            self.page.evaluate("lastUtterance.onend()")
            self.page.clock.run_for(30000)
            expect(clock).to_have_text("停止")
            expect(self.page.locator("#guide-progress")).to_be_hidden()

    def test_guide_falls_back_when_speech_does_not_finish(self):
        self.mock_local_voice()
        self.page.reload()
        self.page.clock.install()
        self.start()
        self.action("tempo", 0).click()
        self.page.clock.run_for(4000)
        expect(self.page.locator("#clock")).to_contain_text("グリップが胸の中央に来るように")
        self.page.clock.run_for(24000)
        expect(self.page.locator("#guide-progress")).to_be_visible()

    def manager(self, page=None):
        page = page or self.page
        self.navigate("設定", page)
        self.navigate("コンテンツ管理", page)
        expect(page.get_by_text(f"登録 {CONTENT_COUNT}件", exact=True)).to_be_visible()

    def import_content(self, entries, version="1.0.0", page=None):
        page = page or self.page
        payload = {
            "format": "fitquest-content", "schemaVersion": 1, "id": "browser-dummy",
            "version": version, "app": {"min": "0.4.0", "max": "0.4.0"}, "entries": entries,
        }
        page.get_by_label("JSONパッケージ").set_input_files({
            "name": "dummy-content.json", "mimeType": "application/json", "buffer": json.dumps(payload).encode(),
        })

    def test_content_management_crud_and_spoiler_mode(self):
        self.manager()
        host = self.page.locator("#content-host")
        expect(host.get_by_text(TRAINER)).to_have_count(0)
        self.page.get_by_role("button", name="全体を検証").click()
        expect(host.get_by_role("status")).to_contain_text("検証成功")
        self.page.get_by_role("button", name="新規作成").click()
        editor = self.page.get_by_label("コンテンツJSON")
        entry = json.loads(editor.input_value())
        entry["name"] = "<img src=x> 回帰用固有項目"
        editor.fill(json.dumps(entry))
        host.get_by_role("button", name="保存", exact=True).click()
        expect(host.get_by_text(f"登録 {CONTENT_COUNT + 1}件", exact=True)).to_be_visible()
        expect(host.get_by_text(entry["name"], exact=True)).to_have_count(0)
        self.page.once("dialog", lambda dialog: dialog.accept())
        host.get_by_role("button", name="ネタバレ防止を解除").click()
        self.page.get_by_label("検索").fill("回帰用固有項目")
        card = host.locator("article")
        expect(card).to_have_count(1)
        expect(card.locator("img")).to_have_count(0)
        card.get_by_role("button", name="編集", exact=True).click()
        entry["name"] = "回帰用固有項目 編集済み"
        editor.fill(json.dumps(entry))
        host.get_by_role("button", name="保存", exact=True).click()
        expect(card.get_by_role("heading")).to_have_text(entry["name"])
        card.get_by_role("button", name="プレビュー").click()
        expect(host.get_by_role("heading", name=entry["name"])).to_have_count(2)
        card.get_by_role("button", name="複製").click()
        copy = json.loads(editor.input_value())
        self.assertNotEqual(copy["id"], entry["id"])
        host.get_by_role("button", name="保存", exact=True).click()
        expect(card).to_have_count(2)
        edited = card.filter(has=self.page.get_by_role("heading", name=entry["name"], exact=True))
        edited.get_by_role("button", name="無効化").click()
        expect(edited).to_contain_text("無効")
        self.page.once("dialog", lambda dialog: dialog.accept())
        edited.get_by_role("button", name="削除", exact=True).click()
        expect(edited).to_contain_text("削除済み")
        self.page.once("dialog", lambda dialog: dialog.accept())
        host.get_by_role("button", name="更新前の状態に復元").click()
        expect(host.get_by_role("status")).to_contain_text("コンテンツを復元しました")
        expect(edited).to_contain_text("無効")
        expect(edited.get_by_text("削除済み")).to_have_count(0)
        expect(self.page.locator("#balance")).to_have_text("0 PT")
        self.assertIsNone(self.save())

    def test_content_import_export_and_atomic_failure(self):
        self.manager()
        host = self.page.locator("#content-host")
        fixture = [{
            "id": "browser-item", "type": "item", "name": "ダミーパッケージ項目",
            "enabled": True, "visibility": "hidden", "data": {},
        }]
        self.import_content(fixture)
        expect(host.get_by_role("status")).to_contain_text("追加 1件、更新 0件")
        expect(host.get_by_text(fixture[0]["name"])).to_have_count(0)
        self.page.once("dialog", lambda dialog: dialog.accept())
        host.get_by_role("button", name="件数を確認して取り込む").click()
        expect(host.get_by_text(f"登録 {CONTENT_COUNT + 1}件", exact=True)).to_be_visible()
        self.import_content(fixture)
        expect(host.get_by_role("status")).to_contain_text("登録済み")
        self.import_content([{**fixture[0], "data": {"asset": "missing-asset"}}], "1.0.1")
        expect(host.get_by_role("status")).to_contain_text("参照先")

        self.page.evaluate("""() => {
            window.originalPut = IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put = function(value, key) {
                if (key === 'current') throw new DOMException('書き込み失敗テスト', 'QuotaExceededError');
                return window.originalPut.call(this, value, key);
            };
        }""")
        self.import_content([{**fixture[0], "name": "更新されないダミー"}], "1.0.1")
        expect(host.get_by_role("status")).to_contain_text("追加 0件、更新 1件")
        self.page.once("dialog", lambda dialog: dialog.accept())
        host.get_by_role("button", name="件数を確認して取り込む").click()
        expect(host.get_by_role("status")).to_contain_text("書き込み失敗テスト")
        self.page.evaluate("() => { IDBObjectStore.prototype.put = window.originalPut; }")
        self.page.once("dialog", lambda dialog: dialog.accept())
        with self.page.expect_download() as download:
            host.get_by_role("button", name="パッケージを出力").click()
        exported = json.loads(download.value.path().read_text())
        self.assertIn(fixture[0], exported["entries"])
        self.page.once("dialog", lambda dialog: dialog.accept())
        host.get_by_role("button", name="更新前の状態に復元").click()
        expect(host.get_by_text(f"登録 {CONTENT_COUNT}件", exact=True)).to_be_visible()
        self.assertIsNone(self.save())

    def test_content_play_and_updated_unlock_retention(self):
        self.navigate("交流")
        host = self.page.locator("#content-host")
        expect(host.get_by_role("heading", name="交流の広場", exact=True)).to_be_visible()
        expect(host.get_by_role("heading", name=TRAINER, exact=True)).to_be_visible()
        expect(host.get_by_text(CONTENT['sample-gym-b']['name'], exact=True)).to_have_count(0)
        self.start()
        self.record("10", "8", 1)
        self.finish()
        self.navigate("交流")
        host.get_by_role("button", name="新しいコンテンツを探す").click()
        expect(host.locator('article').get_by_role("heading", name=TRAINER, exact=True)).to_be_visible()
        trainer = host.locator("article").filter(has=self.page.get_by_role("heading", name=TRAINER, exact=True))
        finish = host.get_by_alt_text("trainer-art-finish", exact=True)
        expect(finish).to_have_js_property("naturalWidth", 1094)
        profile = trainer.get_by_alt_text("trainer-art-profile", exact=True)
        expect(profile).to_have_attribute("src", re.compile(r"/trainer/profile\.webp$"))
        expect(profile).to_have_js_property("naturalWidth", 512)
        trainer.get_by_role("button", name="プロフィール・交流履歴").click()
        for label, view in (("側面", "side"), ("背面", "back")):
            trainer.get_by_text(label + "の画像", exact=True).click()
            expect(trainer.get_by_alt_text("trainer-art-" + view)).to_have_attribute("src", re.compile(rf"/trainer/{view}\.webp$"))
        trainer.get_by_text("表情差分", exact=True).click()
        gallery = trainer.locator("details").filter(has=self.page.get_by_text("表情差分", exact=True))
        expect(gallery.locator("img")).to_have_count(10)
        expect(gallery.get_by_alt_text("笑顔", exact=True)).to_have_attribute("src", re.compile(r"/trainer/smile\.webp$"))
        readings = []
        for index in range(2):
            host.get_by_role("button", name="会話する", exact=True).click()
            line = host.get_by_text(re.compile("^(?:" + "|".join(map(re.escape, TRAINER_CHAT)) + ")$"))
            expect(line).to_have_count(1)
            if index:
                expect(line).not_to_have_text(readings[-1])
            readings.append(line.inner_text())
        host.locator('article').filter(has=self.page.get_by_role('heading', name='テストシナリオ', exact=True)).get_by_role(
            "button", name="シナリオを読む").click()
        expect(host.get_by_text("これは動作確認用の第1シーンです。")).to_be_visible()
        host.get_by_role("button", name="次へ").click()
        expect(host.get_by_text("第2シーンで確認を終了します。")).to_be_visible()
        host.get_by_role("button", name="読み終える").click()
        expect(host.get_by_role("status")).to_contain_text("読み終えました")
        host.get_by_role("button", name="新しいコンテンツを探す").click()
        outfit = host.locator("article").filter(has=self.page.get_by_role("heading", name="テスト衣装"))
        outfit.get_by_role("button", name="受け取る").click()
        expect(outfit.get_by_text("所持済み")).to_be_visible()
        self.manager()
        self.import_content([{
            "id": "demo-outfit", "type": "outfit", "name": "更新されたテスト衣装", "enabled": True,
            "visibility": "hidden", "unlock": {"op": "visits", "min": 99}, "data": {},
        }])
        expect(host.get_by_role("status")).to_contain_text("追加 0件、更新 1件")
        self.page.once("dialog", lambda dialog: dialog.accept())
        host.get_by_role("button", name="件数を確認して取り込む").click()
        expect(host.get_by_role("status")).to_contain_text("保存しました")
        self.page.reload()
        self.navigate("交流")
        updated = host.locator("article").filter(has=self.page.get_by_role("heading", name="更新されたテスト衣装"))
        expect(updated.get_by_text("所持済み")).to_be_visible()
        self.assertIn("demo-story", self.save()["contentProgress"]["read"])

    def test_encounter_novel_memories_partner_and_privacy(self):
        self.navigate("交流")
        host = self.page.locator("#content-host")
        trainer = host.locator("article").filter(has=self.page.get_by_role("heading", name=TRAINER, exact=True))
        expect(trainer).to_be_visible()
        expect(host.get_by_text(CONTENT['sample-gym-b']['name'], exact=True)).to_have_count(0)
        expect(trainer.get_by_text("パートナー未解放")).to_be_visible()
        self.navigate("筋トレ")
        self.action("start", "上半身").click()
        expect(self.page.get_by_role("heading", name="初対面")).to_be_visible()
        expect(self.page.locator("#w0")).to_have_count(0)
        encounter = self.save()["session"]["encounter"]
        self.page.reload()
        self.navigate("筋トレ")
        expect(self.page.get_by_text(CONTENT['sample-first-0']['data']['text'])).to_be_visible()
        self.assertEqual(self.save()["session"]["encounter"], encounter)
        self.enter_workout(self.page)
        self.record("10", "8", 1)
        self.finish()
        self.navigate("交流")
        story = host.locator("article").filter(has=self.page.get_by_role("heading", name="ダミーノベル 1", exact=True))
        story.get_by_role("button", name="シナリオを読む").click()
        expect(host.get_by_role("heading", name="ダミーノベル 1")).to_be_visible()
        self.page.get_by_label("文字表示速度").select_option("0")
        self.page.wait_for_function("(key) => JSON.parse(localStorage.getItem(key)).social.speed === 0", arg=SAVE_KEY)
        line = host.get_by_role("button", name="台詞を進める")
        expect(line).to_have_text("動作確認の短いノベルです。")
        line.click()
        expect(line).to_have_text("今日はここまで。休養も大切に。")
        host.get_by_text("バックログ", exact=True).click()
        expect(host.get_by_text("動作確認の短いノベルです。", exact=False)).to_be_visible()
        self.page.reload()
        self.navigate("交流")
        story.get_by_role("button", name="続きを読む").click()
        expect(line).to_have_text("今日はここまで。休養も大切に。")
        host.get_by_role("button", name="読み終える").click()
        expect(host.get_by_role("status")).to_contain_text("読み終えました")
        award = self.save()["pt"]
        self.assertIn("sample-story-reward-0", self.save()["contentProgress"]["owned"])
        trainer.get_by_role("button", name="パートナーに選択").click()
        expect(trainer.get_by_role("button", name="パートナーを解除")).to_be_visible()
        self.navigate("コレクション")
        story.get_by_role("button", name="読み返す").click()
        host.get_by_role("button", name="スキップ", exact=True).click()
        host.get_by_role("button", name="読み終える").click()
        expect(story).to_be_visible()
        self.assertEqual(self.save()["pt"], award)
        self.navigate("ホーム")
        self.page.locator("#home-scene-settings summary").click()
        self.page.get_by_label("ホームの表示").select_option("pair")
        expect(host.get_by_role("heading", name="ツーショット")).to_be_visible()
        expect(host.get_by_text(TRAINER, exact=True)).to_be_visible()
        self.navigate("設定")
        self.action("privacy").click()
        expect(self.page.get_by_role("button", name="プライバシーモードを解除")).to_be_visible()
        self.navigate("ホーム")
        expect(self.page.get_by_text(TRAINER, exact=True)).to_have_count(0)
        self.navigate("交流")
        expect(self.page.get_by_text("プライバシーモードが有効です。")).to_be_visible()
        expect(self.page.locator("#content-host")).to_have_count(0)
        self.start()
        self.assertIsNone(self.save()["session"]["encounter"])
        self.record("10", "8", 1)
        self.finish()
        self.navigate("設定")
        with self.page.expect_download() as exported:
            self.action("backup").click()
        backup = exported.value.path().read_bytes()
        self.assertEqual(json.loads(backup)["social"]["home"], "pair")
        self.assertTrue(json.loads(backup)["social"]["privacy"])
        self.action("privacy").click()
        expect(self.page.get_by_role("button", name="プライバシーモードを有効にする")).to_be_visible()
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.page.locator("#restore").set_input_files({
            "name": "dummy-save.json", "mimeType": "application/json", "buffer": backup,
        })
        expect(self.page.locator("#notice")).to_contain_text("復元しました")
        expect(self.page.get_by_role("button", name="プライバシーモードを解除")).to_be_visible()

    def test_official_story_is_hidden_until_its_character_and_affinity_are_unlocked(self):
        profile = CONTENT['sample-gym-b']['name']
        title = CONTENT['official-b-story']['name']
        self.navigate('交流')
        host = self.page.locator('#content-host')
        expect(host.get_by_role('heading', name=TRAINER, exact=True).first).to_be_visible()
        expect(host.get_by_text(profile, exact=True)).to_have_count(0)
        expect(host.get_by_text(title, exact=True)).to_have_count(0)
        self.page.evaluate('''async key => {
            const {fresh} = await import('./js/storage.mjs');
            const {writableSocial, newPerson} = await import('./js/social-state.mjs');
            const state = fresh();
            writableSocial(state).people['sample-gym-b'] = {...newPerson(), met: true, affinity: 12};
            localStorage.setItem(key, JSON.stringify(state));
        }''', SAVE_KEY)
        self.page.reload()
        self.navigate('交流')
        expect(host.get_by_role('heading', name=profile, exact=True)).to_be_visible()
        expect(host.get_by_alt_text('プロフィール画像', exact=True)).to_have_js_property('naturalWidth', 384)
        host.get_by_role('button', name='新しいコンテンツを探す').click()
        scene = host.locator('article').filter(has=self.page.get_by_role('heading', name=title, exact=True))
        scene.get_by_role('button', name='シナリオを読む').click()
        host.get_by_role('button', name='次へ').click()
        host.get_by_role('button', name='次へ').click()
        expect(host.locator('img.novel-background')).to_have_attribute('src', re.compile(r'/cast/cast-b-event\.webp$'))
        host.get_by_role('button', name='読み終える').click()
        expect(host.get_by_role('status')).to_contain_text('読み終えました')
        self.assertIn('official-b-event', self.save()['social']['memories'])

    def test_v04_catalog_and_player_upgrade_preserves_edits_and_progress(self):
        self.manager()
        original = json.loads((ROOT / "content" / "demo-v04.json").read_text())
        original["entries"][0]["name"] = "既存セーブのダミートレーナー"
        self.page.evaluate("""async ({ key, pkg }) => {
            const { fresh } = await import('./js/storage.mjs');
            const state = { ...fresh(), aff: 15, visits: 2, pt: 123, owned: [0] };
            localStorage.setItem(key, JSON.stringify(state));
            await new Promise((resolve, reject) => {
                const request = indexedDB.open('fitquest-preview:content', 1);
                request.onsuccess = () => {
                    const db = request.result;
                    const tx = db.transaction('library', 'readwrite');
                    tx.objectStore('library').put({schemaVersion: 1, revision: 8, entries: pkg.entries,
                        packages: {[pkg.id]: pkg.version}}, 'current');
                    tx.oncomplete = () => { db.close(); resolve(); };
                    tx.onabort = () => reject(tx.error);
                };
            });
        }""", {"key": SAVE_KEY, "pkg": original})
        self.page.reload()
        self.navigate("交流")
        card = self.page.locator("#content-host article").filter(has=self.page.get_by_role(
            "heading", name="既存セーブのダミートレーナー", exact=True))
        card.get_by_role("button", name="プロフィール・交流履歴").click()
        expect(card.get_by_text("親密度 15 / 100 · 絆レベル 2 · 絆EXP 200")).to_be_visible()
        expect(self.page.locator("#balance")).to_have_text("123 PT")
        self.assertEqual(self.save()["owned"], [0])
        self.manager()

    def studio(self, lab=False):
        if lab:
            self.navigate("設定")
            self.navigate("アバター検証")
        else:
            self.navigate("ホーム")
            # Home figures can load while the control moves. Exercise its keyboard activation.
            self.page.locator("#home-scene-settings summary").click()
            self.action("go", "身体とアバター").press("Enter")
        host = self.page.locator("#studio-host")
        expect(host.get_by_role("heading", name="ゲーム内の部位別成長")).to_be_visible()
        return host

    def confirm_next(self):
        self.page.once("dialog", lambda dialog: dialog.accept())

    def dummy_image(self):
        return {"name": "dummy.png", "mimeType": "image/png",
                "buffer": (ROOT / "content" / "avatar" / "front.png").read_bytes()}

    def test_v10a_private_sheet_crop_home_and_encrypted_transfer(self):
        def chunk(kind, data):
            return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

        pixels = (b"\x00" + b"\x80\x99\xb0" * 1280) * 853
        png = (b"\x89PNG\r\n\x1a\n" +
               chunk(b"IHDR", struct.pack(">IIBBBBB", 1280, 853, 8, 2, 0, 0, 0)) +
               chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b""))
        host = self.studio()
        host.get_by_role("button", name="設定・バックアップ").click()
        host.get_by_label("本人デザイン資料（1280×853）").set_input_files({
            "name": "dummy-sheet.png", "mimeType": "image/png", "buffer": png})
        with self.page.expect_download() as download:
            host.get_by_role("button", name="端末内で切り出してパッケージ作成").click()
        package = download.value.path()
        invalid = json.loads(package.read_text())
        self.assertEqual(base64.b64decode(invalid["assets"]["reference"].split(",", 1)[1]), png)
        invalid["assets"]["front"] = "https://example.invalid/private.png"
        host.get_by_label("非公開アバターパッケージJSON").set_input_files({
            "name": "dummy-invalid.json", "mimeType": "application/json", "buffer": json.dumps(invalid).encode()})
        host.get_by_role("button", name="非公開パッケージを検証・登録").click()
        expect(host.get_by_role("status")).to_contain_text("画像バックアップの形式")
        self.confirm_next()
        host.get_by_label("非公開アバターパッケージJSON").set_input_files(package)
        host.get_by_role("button", name="非公開パッケージを検証・登録").click()
        expect(host.get_by_role("status")).to_contain_text("初期画像を登録しました")
        host.get_by_text("顔アイコンと表情", exact=True).click()
        expect(host.get_by_alt_text("意欲")).to_be_visible()

        self.navigate("ホーム")
        front = self.page.get_by_alt_text("ゲームアバター 正面", exact=True)
        expect(front).to_be_visible()
        front.evaluate("(image) => image.decode()")
        self.assertEqual(front.evaluate("(image) => [image.naturalWidth, image.naturalHeight]"), [224, 745])
        for width, height in ((390, 844), (820, 1180)):
            self.page.set_viewport_size({"width": width, "height": height})
            self.assert_no_horizontal_overflow(self.page, str(width))
            self.assertLessEqual(front.bounding_box()["height"], self.page.locator(".home-stage").bounding_box()["height"])

        host = self.studio()
        for view, label in (("side", "側面"), ("back", "背面")):
            host.get_by_label("アバターの視点").select_option(view)
            image = host.get_by_alt_text("ゲームの最新画像", exact=True)
            image.evaluate("(image) => image.decode()")
            self.assertEqual(image.evaluate("(image) => image.src.startsWith('blob:')"), True)
            self.assertEqual(image.evaluate("(image) => image.naturalWidth"), 224)
        host.get_by_label("アバターモード").select_option("real")
        expect(host.get_by_alt_text("リアルの最新画像", exact=True)).to_be_visible()

        self.navigate("設定")
        panel = self.page.locator("#transfer-host")
        panel.get_by_label("アバター画像を含める").check()
        password = "dummy-only-avatar-password"
        panel.get_by_label("書き出し用パスワード", exact=True).fill(password)
        panel.get_by_label("書き出し用パスワードの再入力", exact=True).fill(password)
        with self.page.expect_download() as archive:
            panel.get_by_role("button", name="移行ファイルを書き出す").click()
        other_context = self.browser.new_context(accept_downloads=True)
        self.addCleanup(other_context.close)
        other = other_context.new_page()
        other.goto(self.url)
        self.navigate("設定", other)
        backup = other.locator("#transfer-host")
        backup.get_by_label("移行ファイルを選ぶ").set_input_files(archive.value.path())
        backup.get_by_label("復号用パスワード", exact=True).fill(password)
        backup.get_by_role("button", name="復号して確認").click()
        expect(backup.get_by_role("status")).to_contain_text("整合性確認済み")
        other.once("dialog", lambda dialog: dialog.accept())
        backup.get_by_role("button", name="測定・アバターを復元").click()
        expect(backup.get_by_role("status")).to_contain_text("測定・アバターを復元しました")
        self.navigate("ホーム", other)
        expect(other.get_by_alt_text("ゲームアバター 正面", exact=True)).to_have_attribute("src", re.compile("^blob:"))

        self.action("privacy").click()
        self.navigate("ホーム")
        expect(self.page.get_by_alt_text("ゲームアバター 正面", exact=True)).to_have_count(0)

    def test_official_home_backgrounds_are_selectable(self):
        host = self.studio()
        host.get_by_role("button", name="着せ替え").click()
        host.get_by_text("背景・画角・位置", exact=True).click()
        picker = host.get_by_label("ホーム背景")
        for key in ("gym", "room", "locker", "cafe", "guild"):
            expect(picker.locator(f'option[value="official-background-{key}"]')).to_have_count(1)
        picker.select_option("official-background-gym")
        expect(host.locator(".wardrobe-backdrop")).to_have_attribute("src", re.compile(r"/backgrounds/gym\.webp$"))
        host.get_by_role("button", name="背景と画角を保存").click()
        expect(host.get_by_role("status")).to_contain_text("背景と画角を保存しました")
        self.navigate("ホーム")
        backdrop = self.page.locator(".home-stage .stage-backdrop")
        expect(backdrop).to_have_attribute("src", re.compile(r"/backgrounds/gym\.webp$"))
        self.assertTrue(backdrop.evaluate("async image => { await image.decode(); return image.naturalWidth > 0; }"))

    def test_v10b1_public_initial_avatar_offline_and_privacy(self):
        sprite = self.page.get_by_alt_text("ゲームアバター 正面", exact=True)
        expect(sprite).to_have_attribute("src", re.compile(r"/official-self-front-cutout\.webp$"))
        self.assertEqual(sprite.evaluate("async img => { await img.decode(); return img.naturalWidth; }"), 640)
        host = self.studio()
        for view in ("side", "back"):
            host.get_by_label("アバターの視点").select_option(view)
            expect(host.get_by_alt_text("ゲームの最新画像")).to_have_attribute(
                "src", re.compile(rf"/official-self-{view}-cutout\.webp$"))
        host.get_by_role("button", name="設定・バックアップ").click()
        host.get_by_text("顔アイコンと表情", exact=True).click()
        expect(host.get_by_alt_text("笑顔", exact=True)).to_have_attribute(
            "src", re.compile(r"/official-self-smile\.webp$"))
        for label in ("通常", "笑顔", "驚き", "考え中", "照れ", "意欲"):
            expression = host.get_by_alt_text(label, exact=True)
            self.assertEqual(expression.evaluate(
                "async img => { await img.decode(); return [img.naturalWidth, img.naturalHeight]; }"
            ), [440, 1280])
        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        StaticHandler.unavailable = True
        try:
            self.page.goto(self.url + "?public-avatar-offline=1")
            expect(sprite).to_be_visible()
            self.assertEqual(sprite.evaluate("async img => { await img.decode(); return img.naturalWidth; }"), 640)
        finally:
            StaticHandler.unavailable = False
        self.navigate("設定")
        self.action("privacy").click()
        self.navigate("ホーム")
        expect(self.page.locator('img[src*="/official-self-"]')).to_have_count(0)

    def test_v10b_character_art_batch_crop_replace_and_offline(self):
        self.manager()
        before = self.save()
        panel = self.page.locator("#content-host")
        panel.get_by_text("画像素材スタジオ", exact=True).click()
        expect(panel.get_by_text("trainer-art-base ・ 基本立ち絵 ・ 登録済み", exact=True)).to_be_visible()

        def image(width, height):
            payload = self.page.evaluate("""([width, height]) => {
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                canvas.getContext('2d').fillRect(0, 0, 2, 2);
                return canvas.toDataURL('image/png').split(',')[1];
            }""", [width, height])
            return {"name": "dummy.png", "mimeType": "image/png", "buffer": base64.b64decode(payload)}

        panel.get_by_label("差し替え先の素材ID").select_option("trainer-art-base")
        panel.get_by_label("画像を一括選択").set_input_files(image(48, 60))
        panel.get_by_role("button", name="透過を確認する").click()
        expect(panel.get_by_text("透過ピクセルあり", exact=True)).to_be_visible()
        panel.get_by_text("画像シートの切り出し", exact=True).click()
        panel.get_by_label("切り出し 幅").fill("30")
        panel.get_by_role("button", name="切り出しを候補に追加").click()
        expect(panel.get_by_alt_text("切り出し候補", exact=True)).to_be_visible()
        self.confirm_next()
        panel.get_by_role("button", name="画像候補を確認して登録").click()
        expect(panel.get_by_role("status")).to_contain_text("画像素材を保存しました")
        expect(panel.get_by_text("trainer-art-base ・ 基本立ち絵 ・ 登録済み", exact=True)).to_be_visible()

        def portrait_width():
            sprite = self.page.locator("#content-host article").get_by_alt_text("trainer-art-base", exact=True)
            expect(sprite).to_be_visible()
            return sprite.evaluate("async img => { await img.decode(); return img.naturalWidth; }")

        self.navigate("交流")
        self.assertEqual(portrait_width(), 30)
        self.assertEqual(self.save(), before)
        self.navigate("設定")
        self.navigate("コンテンツ管理")
        panel.get_by_text("画像素材スタジオ", exact=True).click()
        panel.get_by_label("差し替え先の素材ID").select_option("trainer-art-base")
        panel.get_by_label("画像を一括選択").set_input_files(image(52, 65))
        self.confirm_next()
        panel.get_by_role("button", name="画像候補を確認して登録").click()
        expect(panel.get_by_role("status")).to_contain_text("画像素材を保存しました")

        panel.get_by_label("素材の用途", exact=True).select_option("icon")
        batch = image(35, 42)
        panel.get_by_label("画像を一括選択").set_input_files([batch, batch])
        self.confirm_next()
        panel.get_by_role("button", name="画像候補を確認して登録").click()
        expect(panel.get_by_role("status")).to_contain_text("重複のため省略 1件")

        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        StaticHandler.unavailable = True
        try:
            self.page.goto(self.url + "?art-offline=1")
            self.navigate("交流")
            self.assertEqual(portrait_width(), 52)
        finally:
            StaticHandler.unavailable = False
        self.assertEqual(self.save(), before)

        self.navigate("設定")
        transfer = self.page.locator("#transfer-host")
        transfer.get_by_label("コンテンツに同梱された素材を含める").check()
        password = "dummy-only-art-password"
        transfer.get_by_label("書き出し用パスワード", exact=True).fill(password)
        transfer.get_by_label("書き出し用パスワードの再入力", exact=True).fill(password)
        with self.page.expect_download() as archive:
            transfer.get_by_role("button", name="移行ファイルを書き出す").click()
        other_context = self.browser.new_context()
        self.addCleanup(other_context.close)
        other = other_context.new_page()
        other.goto(self.url)
        self.navigate("設定", other)
        form = other.locator("#transfer-host")
        form.get_by_label("移行ファイルを選ぶ").set_input_files(archive.value.path())
        form.get_by_label("復号用パスワード", exact=True).fill(password)
        form.get_by_role("button", name="復号して確認").click()
        other.once("dialog", lambda dialog: dialog.accept())
        form.get_by_role("button", name="コンテンツを復元").click()
        expect(form.get_by_role("status")).to_contain_text("コンテンツを復元しました")
        self.navigate("交流", other)
        restored = other.locator("#content-host article").get_by_alt_text("trainer-art-base", exact=True)
        expect(restored).to_be_visible()
        self.assertEqual(restored.evaluate("async img => { await img.decode(); return img.naturalWidth; }"), 52)


    def test_v10a2_replacement_over_existing_avatar_images_survives_restart(self):
        fixture = """async () => {
            const { openAvatarStore } = await import('./js/avatar-store.mjs');
            const { imageAsset } = await import('./js/avatar-files.mjs');
            const { applyBase, baseKeys, defaultFixed } = await import('./js/avatar-base.mjs');
            const { approveImage, generationRequest } = await import('./js/avatar-model.mjs');
            const { saveVisual } = await import('./js/avatar-visual.mjs');
            const { fresh } = await import('./js/storage.mjs');
            const store = await openAvatarStore(indexedDB);
            const old = await imageAsset(await fetch('./content/avatar/front.png').then(r => r.blob()));
            const canvas = document.createElement('canvas');
            canvas.width = 17;
            canvas.height = 42;
            const legacy = await imageAsset(await new Promise(resolve => canvas.toBlob(resolve)));
            const date = '2026-11-30';
            await store.commit((await store.read()).revision, studio => {
                applyBase(studio, { id: 'dummy-base', version: '1.0.0', fixed: defaultFixed,
                    assets: Object.fromEntries(baseKeys.map(key => [key, old])) }, date);
                for (const mode of ['game', 'real']) {
                    for (const view of ['front', 'side', 'back']) {
                        const id = mode + '-' + view;
                        const request = generationRequest(studio, fresh(), mode, view, date, id, true);
                        studio.assets[id] = old;
                        studio.requests.push({ ...request, status: 'generated', asset: id });
                        approveImage(studio, id, date);
                    }
                }
                saveVisual(studio, 'front', legacy, 'old-preview-replacement');
                return studio;
            });
            return old.width;
        }"""
        old_width = self.page.evaluate(fixture)
        self.page.reload()

        def width(image):
            return image.evaluate("async img => { await img.decode(); return img.naturalWidth; }")

        sprite = self.page.get_by_alt_text("ゲームアバター 正面", exact=True)
        self.assertEqual(width(sprite), 17)
        host = self.studio()
        host.get_by_role("button", name="設定・バックアップ").click()
        sizes = {"front": 31, "side": 32, "back": 33}
        for view, pixels in sizes.items():
            host.get_by_text("個別画像・切り出し", exact=True).click()
            host.get_by_label("差し替える素材").select_option(view)
            uri = self.page.evaluate("""pixels => {
                const canvas = document.createElement('canvas');
                canvas.width = pixels;
                canvas.height = 65;
                return canvas.toDataURL('image/png').split(',')[1];
            }""", pixels)
            host.get_by_label("個別画像ファイル").set_input_files({
                "name": "dummy.png", "mimeType": "image/png", "buffer": base64.b64decode(uri),
            })
            host.get_by_role("button", name="個別画像をプレビュー").click()
            self.assertEqual(width(host.get_by_alt_text("差し替え候補", exact=True)), pixels)
            host.get_by_role("button", name="この画像を適用").click()
            expect(host.get_by_role("status")).to_contain_text("差し替えました")

        def verify(page):
            snapshot = page.evaluate("""async () => {
                const { openAvatarStore } = await import('./js/avatar-store.mjs');
                const studio = await (await openAvatarStore(indexedDB)).read();
                return {
                    slots: Object.fromEntries(Object.entries(studio.visuals.slots)
                        .map(([key, id]) => [key, studio.assets[id].width])),
                    original: studio.assets[studio.base.assets.front].width,
                    history: studio.images.map(row => [row.asset, studio.assets[row.asset].width]),
                    previousReplacement: studio.assets['old-preview-replacement'].width,
                };
            }""")
            self.assertEqual(snapshot["slots"], sizes)
            self.assertEqual(snapshot["original"], old_width)
            self.assertEqual(snapshot["previousReplacement"], 17)
            self.assertEqual(snapshot["history"], [
                [f"{mode}-{view}", old_width] for mode in ("game", "real") for view in sizes
            ])
            self.assertEqual(width(page.get_by_alt_text("ゲームアバター 正面", exact=True)), 31)
            expect(self.action("mode", page=page)).to_have_count(0)
            self.navigate("設定", page=page)
            page.locator('[data-detail="legacy-avatar"] summary').click()
            self.action("mode", page=page).click()
            self.navigate("ホーム", page=page)
            self.assertEqual(width(page.get_by_alt_text("リアルアバター 正面", exact=True)), 31)
            self.navigate("設定", page=page)
            page.locator('[data-detail="legacy-avatar"] summary').click()
            self.action("mode", page=page).click()
            self.navigate("身体とアバター", page=page)
            panel = page.locator("#studio-host")
            for mode, label in (("game", "ゲーム"), ("real", "リアル")):
                panel.get_by_label("アバターモード").select_option(mode)
                for view, pixels in sizes.items():
                    panel.get_by_label("アバターの視点").select_option(view)
                    self.assertEqual(width(panel.get_by_alt_text(label + "の最新画像", exact=True)), pixels)
            panel.get_by_role("button", name="成長アルバム").click()
            assets = panel.get_by_alt_text(re.compile("^リアル · "))
            self.assertEqual(width(assets.nth(0)), 33)
            self.assertEqual(width(assets.nth(1)), old_width)

        self.navigate("ホーム")
        verify(self.page)
        self.page.reload()
        verify(self.page)
        self.page.close()
        reopened = self.context.new_page()
        reopened.goto(self.url)
        verify(reopened)

    def test_v10a1_visual_editor_transparency_crop_and_responsive_stage(self):
        webp = base64.b64decode("UklGRjAAAABXRUJQVlA4TCMAAAAvH8ALEA8wlqM1yPMf8FDathHU7r/yx3rscET/JwB3lQ+aAQA=")
        test_file = {"name": "dummy-alpha.webp", "mimeType": "image/webp", "buffer": webp}

        def editor():
            host.get_by_role("button", name="設定・バックアップ").click()
            host.get_by_text("個別画像・切り出し", exact=True).click()

        def alpha(image):
            return image.evaluate("""async image => {
                await image.decode();
                const canvas = document.createElement('canvas');
                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(image, 0, 0);
                return ctx.getImageData(0, 0, 1, 1).data[3];
            }""")

        host = self.studio()
        editor()
        host.get_by_label("個別画像ファイル").set_input_files(test_file)
        host.get_by_role("button", name="個別画像をプレビュー").click()
        self.assertEqual(alpha(host.get_by_alt_text("差し替え候補", exact=True)), 0)
        host.get_by_role("button", name="この画像を適用").click()
        expect(host.get_by_role("status")).to_contain_text("正面全身を差し替えました")

        host.get_by_text("個別画像・切り出し", exact=True).click()
        host.get_by_label("差し替える素材").select_option("background")
        host.get_by_label("個別画像ファイル").set_input_files(test_file)
        host.get_by_role("button", name="切り出し枠を調整").click()
        host.get_by_label("切り出し 幅").fill("21")
        host.get_by_label("切り出し 左").fill("2")
        host.get_by_label("切り出し 左").press("Tab")
        host.get_by_role("button", name="切り出し結果をプレビュー").click()
        crop = host.get_by_alt_text("切り出し候補")
        expect(crop).to_be_visible()
        self.assertEqual(crop.evaluate("async img => { await img.decode(); return img.naturalWidth; }"), 21)
        self.assertEqual(alpha(crop), 0)
        host.get_by_role("button", name="この切り出しを適用").click()
        expect(host.get_by_role("status")).to_contain_text("背景画像を差し替えました")

        host.get_by_role("button", name="着せ替え").click()
        host.get_by_text("背景・画角・位置", exact=True).click()
        host.get_by_label("ホーム背景").select_option("local-image")
        host.get_by_label("表示倍率（％）").fill("120")
        host.get_by_label("水平位置（％）").fill("12")
        host.get_by_label("垂直位置（％）").fill("-5")
        host.get_by_role("button", name="背景と画角を保存").click()
        expect(host.get_by_role("status")).to_contain_text("背景と画角を保存しました")
        self.navigate("ホーム")
        sprite = self.page.get_by_alt_text("ゲームアバター 正面", exact=True)
        expect(sprite).to_be_visible()
        expect(self.page.locator(".home-stage .stage-backdrop")).to_be_visible()
        self.assertEqual(sprite.evaluate("img => img.style.getPropertyValue('--sprite-scale')"), "1.2")
        self.assertEqual(sprite.evaluate("img => img.style.getPropertyValue('--sprite-x')"), "12%")
        for width, height in [(320, 568), (390, 844), (820, 1180), (1180, 820), (1440, 900), (844, 390)]:
            self.page.set_viewport_size({"width": width, "height": height})
            self.assert_no_horizontal_overflow(self.page, f"{width}x{height}")
            self.assertTrue(self.page.get_by_role("button", name="報酬", exact=True).evaluate("""button => {
                const span = button.querySelector('span');
                const range = document.createRange();
                range.selectNodeContents(span);
                return range.getClientRects().length === 1 && span.getBoundingClientRect().width <= button.clientWidth;
            }"""))
        expect(self.page.locator("nav svg")).to_have_count(5)
        self.assertIn("viewport-fit=cover", self.page.locator('meta[name=viewport]').get_attribute("content"))

        self.page.wait_for_function("navigator.serviceWorker.controller !== null")
        StaticHandler.unavailable = True
        try:
            self.page.goto(self.url + "?offline-test=1")
            expect(self.page.locator(".home-stage .stage-backdrop")).to_be_visible()
            self.assertEqual(alpha(self.page.get_by_alt_text("ゲームアバター 正面", exact=True)), 0)
        finally:
            StaticHandler.unavailable = False
        self.navigate("設定")
        transfer = self.page.locator("#transfer-host")
        transfer.get_by_label("アバター画像を含める").check()
        password = "dummy-only-visual-password"
        transfer.get_by_label("書き出し用パスワード", exact=True).fill(password)
        transfer.get_by_label("書き出し用パスワードの再入力", exact=True).fill(password)
        with self.page.expect_download() as result:
            transfer.get_by_role("button", name="移行ファイルを書き出す").click()
        other_context = self.browser.new_context(accept_downloads=True)
        self.addCleanup(other_context.close)
        other = other_context.new_page()
        other.goto(self.url)
        self.navigate("設定", other)
        backup = other.locator("#transfer-host")
        backup.get_by_label("移行ファイルを選ぶ").set_input_files(result.value.path())
        backup.get_by_label("復号用パスワード", exact=True).fill(password)
        backup.get_by_role("button", name="復号して確認").click()
        expect(backup.get_by_role("status")).to_contain_text("整合性確認済み")
        other.once("dialog", lambda dialog: dialog.accept())
        backup.get_by_role("button", name="測定・アバターを復元").click()
        expect(backup.get_by_role("status")).to_contain_text("測定・アバターを復元しました")
        self.navigate("ホーム", other)
        expect(other.locator(".home-stage .stage-backdrop")).to_be_visible()
        restored = other.get_by_alt_text("ゲームアバター 正面", exact=True)
        self.assertEqual(alpha(restored), 0)
        self.assertEqual(restored.evaluate("img => img.style.getPropertyValue('--sprite-scale')"), "1.2")

        self.action("privacy").click()
        self.navigate("ホーム")
        expect(self.page.locator(".home-stage img")).to_have_count(0)

    def test_avatar_lab_weekly_snapshot_approval_and_quota(self):
        host = self.studio(lab=True)
        host.get_by_role("button", name="検証XPを設定").click()
        expect(host.get_by_text("更新まで 7 日")).to_be_visible()
        host.get_by_role("button", name="7日進める").click()
        expect(host.get_by_text("週間更新が可能です。")).to_be_visible()
        host.get_by_role("button", name="週間リクエストを作成").click()
        expect(host.get_by_role("status")).to_contain_text("作成しました")
        with self.page.expect_download() as info:
            host.get_by_role("button", name="リクエストJSONを出力").click()
        request = json.loads(info.value.path().read_text())
        self.assertEqual(request["current"]["胸"], 2)
        self.assertIn("初期からの累積", request["prompt"])
        host.get_by_label("検証用の全身XP").fill("1000")
        host.get_by_role("button", name="検証XPを設定").click()
        expect(host.get_by_text("胸 · 1000 XP · Lv.6/6", exact=False)).to_be_visible()
        host.get_by_label("生成済み画像ファイル").set_input_files({
            "name": "broken.png", "mimeType": "image/png", "buffer": b"dummy-not-an-image",
        })
        host.get_by_role("button", name="生成画像を取り込む", exact=True).click()
        expect(host.get_by_role("status")).to_contain_text("PNG・JPEG・WebP")
        expect(host.get_by_alt_text("承認前の生成画像プレビュー")).to_have_count(0)
        host.get_by_role("button", name="ダミー生成画像を取り込む").click()
        expect(host.get_by_alt_text("承認前の生成画像プレビュー")).to_be_visible()
        host.get_by_role("button", name="次の保存を容量不足にする").click()
        self.confirm_next()
        host.get_by_role("button", name="承認して適用").click()
        expect(host.get_by_role("status")).to_contain_text("保存容量不足")
        expect(host.get_by_alt_text("承認前の生成画像プレビュー")).to_be_visible()
        self.confirm_next()
        host.get_by_role("button", name="承認して適用").click()
        expect(host.get_by_role("status")).to_contain_text("適用しました")
        host.get_by_role("button", name="成長アルバム").click()
        expect(host.get_by_text("ゲーム内レベル 胸 2", exact=False)).to_be_visible()
        self.confirm_next()
        host.get_by_role("button", name="この画像に復元").click()
        expect(host.get_by_role("status")).to_contain_text("復元しました")
        host.get_by_label("アバターモード").select_option("real")
        expect(host.get_by_role("heading", name="リアルの成長アルバム")).to_be_visible()
        expect(host.get_by_role("button", name="この画像に復元")).to_have_count(0)
        self.assertIsNone(self.save())
        host = self.studio()
        expect(host.get_by_text("胸 · 0 XP · Lv.0/6", exact=False)).to_be_visible()
        expect(host.get_by_label("生成リクエスト")).to_have_count(0)

    def test_private_measurements_photos_backup_and_restore(self):
        host = self.studio()
        host.get_by_role("button", name="身体測定", exact=True).click()
        host.get_by_role("button", name="測定を追加").click()
        host.get_by_label("測定日").fill("2026-12-01")
        host.get_by_label("体重 kg").fill("65")
        host.get_by_label("身長 cm").fill("172")
        host.get_by_role("button", name="任意項目を追加").click()
        host.get_by_label("任意項目名").fill("ダミー項目")
        host.get_by_label("任意項目の値").fill("42")
        host.get_by_role("button", name="測定を保存").click()
        expect(host.get_by_text("BMI 22", exact=False)).to_be_visible()
        host.get_by_role("button", name="編集", exact=True).click()
        host.get_by_label("測定メモ").fill("ダミーの測定メモ")
        host.get_by_role("button", name="測定を保存").click()
        expect(host.get_by_text("ダミーの測定メモ")).to_be_visible()

        host.get_by_role("button", name="身体写真", exact=True).click()
        for date in ("2026-12-01", "2026-12-02"):
            host.get_by_label("撮影日").fill(date)
            host.get_by_label("身体写真ファイル").set_input_files(self.dummy_image())
            host.get_by_role("button", name="写真を登録").click()
            expect(host.get_by_role("heading", name=date + " · 正面")).to_be_visible()
        host.get_by_label("比較方法").select_option("overlay")
        expect(host.locator(".image-comparison.overlay img")).to_have_count(2)
        self.assertTrue(all(value.startswith("blob:") for value in
                            host.locator(".image-comparison img").evaluate_all("(items) => items.map(x => x.src)")))
        host.get_by_role("button", name="設定・バックアップ").click()
        with self.page.expect_download() as metadata:
            host.get_by_role("button", name="アバターバックアップを出力").click()
        self.assertEqual(json.loads(metadata.value.path().read_text())["studio"]["assets"], {})
        host.get_by_label("非公開画像もバックアップに含める").check()
        self.confirm_next()
        with self.page.expect_download() as archive:
            host.get_by_role("button", name="アバターバックアップを出力").click()
        raw = archive.value.path().read_bytes()
        self.assertEqual(len(json.loads(raw)["studio"]["assets"]), 2)
        host.get_by_role("button", name="身体測定", exact=True).click()
        self.confirm_next()
        host.get_by_role("button", name="削除", exact=True).click()
        expect(host.get_by_text("ダミーの測定メモ")).to_have_count(0)
        host.get_by_role("button", name="身体写真", exact=True).click()
        self.confirm_next()
        host.get_by_role("button", name="写真を削除", exact=True).first.click()
        expect(host.get_by_role("button", name="写真を削除", exact=True)).to_have_count(1)
        host.get_by_role("button", name="設定・バックアップ").click()
        self.confirm_next()
        host.get_by_role("button", name="未参照の画像を削除").click()
        expect(host.get_by_role("status")).to_have_text("未参照の画像を削除しました。")
        host.get_by_label("アバターバックアップJSON").set_input_files({
            "name": "dummy.json", "mimeType": "application/json", "buffer": raw,
        })
        self.confirm_next()
        host.get_by_role("button", name="バックアップを復元", exact=True).click()
        expect(host.get_by_role("status")).to_contain_text("復元しました")
        host.get_by_role("button", name="身体写真", exact=True).click()
        expect(host.get_by_role("button", name="写真を削除", exact=True)).to_have_count(2)
        other = self.context.new_page()
        other.goto(self.url)
        self.navigate("身体とアバター", other)
        other.locator("#studio-host").get_by_role("button", name="身体写真", exact=True).click()
        expect(other.locator(".image-comparison img")).to_have_count(2)
        self.navigate("設定")
        self.action("privacy").click()
        expect(self.page.get_by_role("button", name="プライバシーモードを解除")).to_be_visible()
        expect(other.get_by_text("プライバシーモードが有効です。")).to_be_visible()
        expect(other.locator("img.studio-image")).to_have_count(0)
        self.navigate("ホーム")
        expect(self.page.locator("img.studio-image")).to_have_count(0)
        expect(self.action("go", "身体とアバター")).to_have_count(0)

    def test_avatar_wardrobe_purchase_and_unsupported_view(self):
        self.start()
        self.record("10", "8", 1)
        self.finish()
        self.navigate("交流")
        paid_card = self.page.locator("#content-host article").filter(has=self.page.get_by_role(
            "heading", name="ダミー衣装（自分）", exact=True))
        expect(paid_card).to_be_visible()
        expect(paid_card.get_by_role("button", name="受け取る")).to_have_count(0)
        host = self.studio()
        host.get_by_role("button", name="着せ替え", exact=True).click()
        outfit = host.locator("article").filter(has=self.page.get_by_role("heading", name="ダミー衣装（自分）", exact=True))
        outfit.get_by_role("button", name="30 PTで購入").click()
        expect(self.page.locator("#balance")).to_have_text("70 PT")
        outfit.get_by_role("button", name="試着する").click()
        expect(host.locator(".wardrobe-preview figcaption")).to_contain_text("試着中")
        expect(outfit.get_by_text("着用中")).to_have_count(0)
        outfit.get_by_role("button", name="お気に入り登録").click()
        host.get_by_label("衣装の表示").select_option("favorite")
        expect(outfit).to_be_visible()
        outfit.get_by_role("button", name="着用する").click()
        expect(outfit.get_by_text("着用中")).to_be_visible()
        host.get_by_label("ホームの視点").select_option("side")
        expect(outfit.get_by_text("このポーズ・視点の対応画像はありません。")).to_be_visible()
        host.get_by_role("button", name="表示設定を保存").click()
        expect(host.get_by_role("status")).to_contain_text("表示設定を保存しました")
        self.navigate("ホーム")
        expect(self.page.get_by_alt_text("ゲームアバター 側面")).to_be_visible()
        expect(self.page.get_by_text("選択した衣装の対応画像はありません。")).to_be_visible()

    def guild(self, lab=False):
        if lab:
            self.navigate("設定")
        self.navigate("RPG検証" if lab else "冒険")
        host = self.page.locator("#guild-host")
        expect(host.get_by_role("heading", name="RPG検証" if lab else "冒険者ギルド")).to_be_visible()
        return host

    def area_details(self, host, name):
        card = host.locator("article").filter(has=self.page.get_by_role("heading", name=name, exact=True))
        card.get_by_role("button", name="詳細", exact=True).click()

    def test_guild_quick_choice_equipment_and_lab_isolation(self):
        host = self.guild(lab=True)
        expect(host.get_by_role("heading", name="星明かりの洞窟", exact=True)).to_have_count(0)
        host.get_by_role("button", name="検証能力を設定").click()
        expect(host.get_by_role("status")).to_contain_text("検証能力を設定しました")
        host.get_by_label("戦闘結果の検証").select_option("win")
        self.area_details(host, "ギルドの森林")
        host.get_by_label("冒険の同行者").select_option("demo-character")
        host.get_by_role("button", name="この探索を開始").click()
        expect(host.get_by_role("heading", name="進行中 · ギルドの森林")).to_be_visible()
        host.get_by_role("button", name=re.compile("結果を確定|箱を調べる")).click()
        expect(host.get_by_role("heading", name="ギルドの森林 · クリア")).to_be_visible()
        host.get_by_role("button", name="冒険報酬を受け取る").click()
        expect(host.get_by_text("受領済み", exact=True)).to_be_visible()
        host.get_by_role("button", name="新しいエリアを探す").click()
        expect(host.get_by_role("heading", name="風の遺跡", exact=True)).to_be_visible()
        self.area_details(host, "風の遺跡")
        host.get_by_role("button", name="この探索を開始").click()
        host.get_by_role("button", name="安全な道を選ぶ").click()
        expect(host.get_by_role("heading", name="風の遺跡 · クリア")).to_be_visible()
        host.get_by_role("button", name="装備・持ち物").click()
        host.get_by_role("button", name="練習用の杖を装備").click()
        expect(host.get_by_text("武器 · 練習用の杖", exact=True)).to_be_visible()
        self.assertIsNone(self.save())
        host = self.guild()
        expect(host.get_by_text("装備 なし", exact=True)).to_be_visible()
        expect(host.get_by_role("heading", name="風の遺跡", exact=True)).to_have_count(0)

    def test_rc7_home_avatar_touch_turn_and_presentation_preferences(self):
        self.page.set_viewport_size({"width": 375, "height": 667})
        self.page.evaluate("""async key => {
          const { fresh } = await import('./js/storage.mjs');
          const state = fresh();
          state.xp['胸'] = 60;
          localStorage.setItem(key, JSON.stringify(state));
        }""", SAVE_KEY)
        self.page.reload()
        stage = self.page.locator(".home-stage")
        target = stage.get_by_role("button", name="主人公に声をかける")
        expect(target).to_be_visible()
        before = self.save()
        caption = stage.locator(".reaction-caption")
        original = caption.inner_text()
        target.press("Enter")
        expect(caption).not_to_have_text(original)
        tapped = caption.inner_text()
        target.press("Enter")
        expect(caption).to_have_text(tapped)
        figure = stage.locator(".home-own-picture")
        reaction = figure.locator(".home-avatar-reaction")
        expect(reaction).to_be_visible()
        first = reaction.get_attribute("src")
        self.assertTrue(first.endswith("-cutout.webp"))
        self.assertTrue(reaction.evaluate("""image => {
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext('2d');
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, 1, 1).data[3] === 0 &&
            context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3] > 0;
        }"""))
        expect(reaction).to_have_count(0)
        expect(stage.get_by_alt_text("ゲームアバター 正面", exact=True)).to_be_visible()
        target.press("Enter")
        expect(reaction).to_be_visible()
        self.assertNotEqual(first, reaction.get_attribute("src"))
        expect(self.page.get_by_role("button", name="右へ向く")).to_have_count(0)
        target.press("ArrowRight")
        expect(reaction).to_have_count(0)
        side = stage.get_by_alt_text("ゲームアバター 側面", exact=True)
        expect(side).to_be_visible()
        self.assertTrue(side.evaluate("img => img.decode().then(() => img.naturalWidth > 0)"))
        target.evaluate("""el => {
          for (const [type, x] of [['pointerdown', 120], ['pointerup', 55]]) {
            el.dispatchEvent(new PointerEvent(type, {isPrimary: true, pointerId: 1, button: 0, clientX: x, clientY: 50}));
          }
        }""")
        expect(stage.get_by_alt_text("ゲームアバター 背面", exact=True)).to_be_visible()
        target.evaluate("""el => el.dispatchEvent(new PointerEvent('pointerdown',
          {isPrimary: true, pointerId: 1, button: 0, clientX: 100, clientY: 50}))""")
        expect(self.page.locator("#home-scene-settings")).to_have_attribute("open", "")
        self.assertEqual(self.save(), before)
        self.navigate("設定")
        self.page.get_by_label("ホームの台詞").uncheck()
        self.page.reload()
        self.navigate("ホーム")
        expect(stage.locator(".reaction-caption")).to_be_empty()
        self.assertEqual(self.save(), before)

    def test_rc6_reactions_and_presentation_settings_do_not_award_progress(self):
        self.start()
        self.record('20', '8', 1)
        self.finish()
        self.navigate('交流')
        touch = self.page.get_by_role('button', name=TRAINER + 'に声をかける')
        expect(touch).to_be_visible()
        before = self.save()
        touch.press('Enter')
        reaction = self.page.locator('.social-card .reaction-caption').first
        expect(reaction).not_to_be_empty()
        self.assertEqual(self.save(), before)
        self.navigate('設定')
        settings = self.page.locator('#game-presentation')
        expect(settings.get_by_label('効果音')).to_have_value('0')
        expect(settings.get_by_label('BGM')).to_have_value('0')
        settings.get_by_label('アニメーション').select_option('still')
        settings.get_by_label('戦闘演出の速度').select_option('instant')
        self.page.reload()
        self.navigate('設定')
        expect(settings.get_by_label('アニメーション')).to_have_value('still')
        expect(settings.get_by_label('戦闘演出の速度')).to_have_value('instant')
        self.assertEqual(self.save(), before)
        self.action('privacy').press('Enter')
        self.navigate('ホーム')
        expect(self.page.locator('.touch-reaction')).to_have_count(0)

    def test_rc6_workout_receipt_only_shows_committed_progress(self):
        self.start()
        self.record('20', '8', 1)
        self.finish()
        receipt = self.page.locator('.workout-receipt')
        expect(receipt.get_by_role('heading', name='トレーニング完了')).to_be_focused()
        expect(receipt.get_by_text('自己ベスト更新', exact=False)).to_have_count(0)
        expect(receipt.get_by_text('冒険の基礎能力')).to_be_visible()
        expect(receipt.get_by_role('progressbar', name='胸の成長進捗')).to_be_attached()
        before = self.save()
        self.page.reload()
        self.assertEqual(self.save(), before)
        self.start()
        expect(self.page.locator('#w0')).to_have_value('20')
        expect(self.page.locator('#r0')).to_have_value('8')
        self.record('25', '8', 1)
        self.finish()
        expect(receipt.get_by_text('自己ベスト更新 · チェストプレス')).to_be_visible()

    def test_fresh_preview_playthrough_encounter_workout_story_and_adventure(self):
        self.assertIsNone(self.save())
        self.navigate('筋トレ')
        self.action('start', '上半身').click()
        expect(self.page.get_by_role('heading', name='初対面')).to_be_visible()
        self.assertEqual(self.save()['session']['encounter']['character'], 'demo-character')
        self.enter_workout(self.page)
        self.record('10', '8', 1)
        self.finish()
        self.assertEqual(len(self.save()['history']), 1)
        self.navigate('交流')
        host = self.page.locator('#content-host')
        story_title = CONTENT['bond-coach-trust']['name']
        romance_title = CONTENT['bond-coach-date']['name']
        expect(host.get_by_role('heading', name=romance_title, exact=True)).to_have_count(0)
        story = host.locator('article').filter(has=self.page.get_by_role('heading', name=story_title, exact=True))
        story.get_by_role('button', name='シナリオを読む').click()
        host.get_by_role('button', name='次へ').click()
        host.get_by_role('button', name='読み終える').click()
        expect(host.get_by_role('status')).to_contain_text('読み終えました')
        self.assertIn('bond-coach-trust', self.save()['social']['memories'])
        expect(host.get_by_role('heading', name=romance_title, exact=True)).to_have_count(0)
        trainer = host.locator('article').filter(has=self.page.get_by_role('heading', name=TRAINER, exact=True))
        link = trainer.get_by_role('button', name='このキャラクターと話す')
        last = self.save()['contentProgress']['lastDialogue']
        for _ in range(2):
            link.click()
            self.page.wait_for_function("""
                ([key, previous]) => {
                    const next = JSON.parse(localStorage.getItem(key))?.contentProgress?.lastDialogue;
                    return next && next !== previous;
                }
            """, arg=[SAVE_KEY, last])
            picked = self.save()['contentProgress']['lastDialogue']
            expect(host.get_by_text(CONTENT[picked]['data']['text'], exact=True)).to_be_visible()
            last = picked
        guild = self.guild()
        self.area_details(guild, 'ギルドの森林')
        guild.get_by_label('冒険の同行者').select_option('demo-character')
        guild.get_by_role('button', name='この探索を開始').click()
        expect(guild.get_by_role('heading', name='進行中 · ギルドの森林')).to_be_visible()
        guild.get_by_role('button', name=re.compile('結果を確定|箱を調べる')).click()
        expect(guild.get_by_role('heading', name=re.compile(r'^ギルドの森林 · (クリア|安全に撤退)$'))).to_be_visible()
        self.assertEqual(len(self.save()['history']), 1)

    def test_official_expedition_solo_boss_and_offline_art(self):
        self.start()
        self.record('12', '8', 1)
        self.finish()
        page = self.page
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        expect(page.locator('#offline-status')).to_contain_text('準備済み')
        StaticHandler.unavailable = True
        try:
            page.goto(self.url + '?offline-expedition=1')
            page.evaluate('Math.random = () => 93 / 4294967296')
            guild = self.guild()
            guild.get_by_role('button', name='新しいエリアを探す').click()
            title = CONTENT['exp-area-canal']['name']
            self.area_details(guild, title)
            expect(guild.get_by_label('探索の種類')).to_have_count(0)
            self.assertEqual(guild.get_by_label('冒険の同行者').input_value(), '')
            expect(guild.locator('img[src$="/content/expedition/canal.webp"]')).to_be_visible()
            guild.get_by_role('button', name='この探索を開始').click()
            guild.get_by_role('button', name='安全な足場を選ぶ').click()
            expect(guild.get_by_role('heading', name=title + ' · クリア')).to_be_visible()
            guild.get_by_role('button', name='冒険報酬を受け取る').click()
            self.area_details(guild, title)
            guild.get_by_label('探索の種類').select_option('boss')
            guild.get_by_role('button', name='この探索を開始').click()
            boss_art = guild.locator('img[src$="/content/expedition/guardian.webp"]')
            expect(boss_art).to_be_visible()
            self.assertTrue(boss_art.evaluate('async image => { await image.decode(); return image.naturalWidth > 0; }'))
            guild.get_by_role('button', name='安全な足場を選ぶ').click()
            expect(guild.get_by_role('heading', name=title + ' · クリア')).to_be_visible()
            guild.get_by_role('button', name='冒険報酬を受け取る').click()
            expect(guild.get_by_text('受領済み', exact=True)).to_be_visible()
            self.assertEqual(self.save()['rpg']['clears'][CONTENT['exp-area-canal']['data']['boss']], 1)
            self.assertEqual(len(self.save()['history']), 1)
        finally:
            StaticHandler.unavailable = False

    def test_reactions_follow_recorded_sets_consecutive_days_and_return(self):
        self.page.evaluate('Math.random = () => 0.99')
        for date, weight, expected in [('2026-11-10', '10', 'muscle'), ('2026-11-11', '15', 'best'),
                                       ('2026-11-12', '15', 'streak')]:
            self.page.clock.set_fixed_time(f'{date}T05:00:00Z')
            self.start()
            self.record(weight, '8', 1)
            self.finish()
            saved = self.save()
            self.assertEqual(saved['history'][-1]['rpgDate'], date)
            self.assertEqual(saved['social']['lastEvent']['context'], expected)
        self.page.clock.set_fixed_time('2026-11-19T05:00:00Z')
        self.navigate('筋トレ')
        self.action('start', '上半身').click()
        expect(self.page.get_by_role('heading', name='再会')).to_be_visible()
        encounter = self.save()['session']['encounter']
        self.assertIn('return', CONTENT[encounter['dialogue']]['data']['contexts'])
        self.assertEqual(len(self.save()['history']), 3)

    def test_guild_timed_reload_storage_failure_and_double_claim(self):
        self.page.clock.install()
        result_seed = self.page.evaluate("""async () => {
            const { randomAt } = await import('./js/rpg-adventure.mjs');
            let seed = 0;
            while (randomAt(seed, 3) > 0.05) seed++;
            return seed;
        }""")
        self.page.evaluate("(seed) => Math.random = () => seed / 4294967296", result_seed)
        host = self.guild()
        self.area_details(host, "夜明けの野営路")
        host.get_by_role("button", name="この探索を開始").click()
        expect(host.get_by_role("button", name="結果を確定")).to_be_disabled()
        frozen = self.save()["rpg"]["active"]
        self.navigate("設定")
        with self.page.expect_download() as backup:
            self.action("backup").click()
        self.assertEqual(json.loads(backup.value.path().read_text())["rpg"]["active"], frozen)
        self.page.reload()
        host = self.guild()
        expect(host.get_by_role("heading", name="進行中 · 夜明けの野営路")).to_be_visible()
        self.assertEqual(self.save()["rpg"]["active"], frozen)
        self.page.clock.fast_forward(46000)
        self.page.evaluate("""() => {
            const original = Storage.prototype.setItem;
            Storage.prototype.setItem = function(key, value) {
                Storage.prototype.setItem = original;
                throw new DOMException('検証用保存失敗', 'QuotaExceededError');
            };
        }""")
        host.get_by_role("button", name="結果を確定").click()
        expect(self.page.locator("#notice")).to_contain_text("検証用保存失敗")
        self.assertEqual(self.save()["rpg"]["active"], frozen)
        host.get_by_role("button", name="結果を確定").click()
        expect(host.get_by_role("heading", name="夜明けの野営路 · クリア")).to_be_visible()
        stale = self.context.new_page()
        stale.goto(self.url)
        self.navigate("冒険", stale)
        stale.locator("#guild-host").get_by_role("button", name="冒険履歴", exact=True).click()
        expect(stale.locator("#guild-host").get_by_role("button", name="冒険報酬を受け取る")).to_be_visible()
        host.get_by_role("button", name="冒険報酬を受け取る").click()
        expect(host.get_by_text("受領済み", exact=True)).to_be_visible()
        paid = self.save()["pt"]
        expect(stale.locator("#notice")).to_contain_text("別のタブ")
        stale.locator("#guild-host").get_by_role("button", name="冒険報酬を受け取る").click()
        self.assertEqual(self.save()["pt"], paid)

    def test_guild_quest_period_rest_and_privacy(self):
        host = self.guild(lab=True)
        host.get_by_label("検証日").fill("2026-12-30")
        host.get_by_role("button", name="クエスト", exact=True).click()
        host.get_by_role("button", name="休養日を予定に追加").click()
        expect(host.get_by_role("status")).to_contain_text("予定に追加")
        host.get_by_role("button", name="予定した休養を記録").click()
        expect(host.get_by_role("heading", name="予定した休養日 · 達成済み")).to_be_visible()
        host.get_by_label("検証日").fill("2027-01-01")
        expect(host.get_by_role("heading", name="冬の野営路", exact=True)).to_have_count(0)
        rest = host.locator("article").filter(has=self.page.get_by_role("heading", name="予定した休養日 · 達成済み"))
        rest.get_by_role("button", name="クエスト報酬を受け取る").click()
        expect(host.get_by_role("status")).to_contain_text("クエスト報酬を受け取りました")
        self.assertIsNone(self.save())
        self.navigate("設定")
        self.action("privacy").click()
        expect(self.page.get_by_role("button", name="プライバシーモードを解除")).to_be_visible()
        guild = self.guild()
        expect(guild.get_by_alt_text("自分のアバター")).to_have_count(0)
        self.area_details(guild, "ギルドの森林")
        expect(guild.get_by_label("冒険の同行者").locator("option")).to_have_count(1)

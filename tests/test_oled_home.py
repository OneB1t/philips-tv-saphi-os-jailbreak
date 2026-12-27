"""Drive oled_home.py over loopback with a scripted TV; no real TV is contacted."""
import argparse
import contextlib
import io
import json
from pathlib import Path
import re
import socket
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
import urllib.error
import urllib.parse
import urllib.request
from xml.etree import ElementTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import oled_home

MENU = b'{"item": []}'
HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class FakeTV:
    name = 'Living room'
    events = ()
    backup = None

    def __init__(self, host):
        pass

    def call(self, service, action, **args):
        if action == 'SetAVTransportURI':
            title = ElementTree.fromstring(args['CurrentURIMetaData']).findtext(
                './/{http://purl.org/dc/elements/1.1/}title')
            type(self).url = re.search(r"http://[^']+", title)[0]
        elif action == 'Play':
            threading.Thread(target=self.play).start()

    def play(self):
        base = self.url.rsplit('/', 1)[0]
        type(self).script = HTTP.open(self.url, timeout=3).read().decode()
        if self.backup is not None:
            try:
                HTTP.open(base + '/backup', data=self.backup, timeout=3).close()
                type(self).status = 200
            except urllib.error.HTTPError as error:
                type(self).status = error.code
        for event in self.events:
            HTTP.open(base + '/event?data=' + urllib.parse.quote(json.dumps(event)), timeout=3).close()


class OledHomeTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.build = Path(directory.name) / 'build'

    def execute(self, command, events=(), backup=None, model='OLED754', tv_address='127.0.0.1'):
        tv = type('TV', (FakeTV,), {'events': events, 'backup': backup})
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]
        args = argparse.Namespace(command=command, tv='127.0.0.1', tv_address=tv_address, host='127.0.0.1',
                                  port=port, wait=1, hold=0, mode='adhide')
        output = io.StringIO()
        with patch.object(oled_home, 'TV', tv), patch.object(oled_home, 'BUILD', self.build), \
                patch.object(oled_home, 'supported_model', return_value=model), \
                patch.object(oled_home, 'jointspace_key', side_effect=OSError('refused')), \
                patch.object(oled_home.time, 'sleep'), contextlib.redirect_stdout(output):
            code = oled_home.run(args)
        self.tv = tv
        return code, output.getvalue()

    def test_restore_reports_what_happened(self):
        for event, code, text in (
                ({'event': 'stock-restored', 'source': 'backup'}, 0, 'from the original backup'),
                ({'event': 'stock-restored', 'source': 'unhooked'}, 0, 'hook was removed'),
                ({'event': 'restore-error', 'message': 'bad menu'}, 1, 'Restore FAILED: bad menu')):
            with self.subTest(text):
                result, output = self.execute('restore', [event])
                self.assertEqual(result, code)
                self.assertIn(text, output)
        self.assertIn('Press Home on the remote', output)
        code, output = self.execute('restore')
        self.assertEqual(code, 1)
        self.assertIn('TV fetched /boot-restore.js', output)
        self.assertIn('The TV loaded the script', output)
        with patch.object(FakeTV, 'play', lambda tv: None):
            self.assertIn('never contacted', self.execute('restore')[1])

    def test_install_keeps_earlier_backups(self):
        events = [{'event': 'installed'}, {'event': 'ready'}]
        code, output = self.execute('install', events, MENU)
        self.assertEqual(code, 0)
        self.assertNotIn('Press Home', output)  # Home would close the new screen again.
        self.assertIn('Press Home', self.execute('install', events[:1], MENU)[1])
        self.assertEqual(self.execute('install', events, b'{"item": [1]}')[0], 0)
        self.assertEqual((self.build / 'oled-ihs-backup.json').read_bytes(), MENU)
        self.assertEqual(len(list(self.build.glob('oled-ihs-backup-*.json'))), 1)

    def test_invalid_backups_are_refused(self):
        for data in (b'junk', b'[]', b'{"item": 1}', b'{"item": ["data-compact-home="]}'):
            with self.subTest(data):
                code, _ = self.execute('install', [{'event': 'install-error', 'message': 'x'}], data)
                self.assertEqual((code, self.tv.status), (1, 400))
        self.assertFalse(self.build.exists())

    def test_only_the_selected_tv_is_served(self):
        with patch.object(threading, 'excepthook'):  # The refused request raises in the fake TV.
            self.assertEqual(self.execute('restore', [{'event': 'stock-restored'}], tv_address='192.0.2.1')[0], 1)
        self.assertFalse(hasattr(self.tv, 'script'))

    def test_diagnose_saves_the_report(self):
        code, _ = self.execute('diagnose', [{'event': name} for name in oled_home.DIAGNOSTICS])
        self.assertEqual(code, 0)
        self.assertEqual(set(json.loads((self.build / 'oled-diagnostics.json').read_text(encoding='utf-8'))),
                         set(oled_home.DIAGNOSTICS))
        self.assertEqual(self.execute('diagnose')[0], 1)

    def test_unknown_model_can_restore_but_not_install(self):
        with self.assertRaisesRegex(RuntimeError, 'Not recognised'):
            self.execute('install', model=None)
        self.assertEqual(self.execute('restore', [{'event': 'stock-restored'}], model=None)[0], 0)

    def test_model_comes_from_dial_not_the_friendly_name(self):
        def check(body, name):
            opener = unittest.mock.Mock()
            opener.open = unittest.mock.Mock(side_effect=body) if isinstance(body, OSError) else (
                lambda *_, **__: io.BytesIO(body))
            with patch.object(oled_home.urllib.request, 'build_opener', return_value=opener):
                return oled_home.supported_model('192.0.2.1', name)
        xml = '<root xmlns="urn:schemas-upnp-org:device-1-0"><device><modelName>{}</modelName></device></root>'
        self.assertEqual(check(xml.format('OLED754').encode(), 'Renamed'), 'OLED754')
        self.assertIsNone(check(xml.format('OLED999').encode(), '55OLED754/12'))
        self.assertEqual(check(OSError(), '55OLED754/12'), '55OLED754/12')
        self.assertIsNone(check(OSError(), 'Renamed'))


if __name__ == '__main__':
    unittest.main()

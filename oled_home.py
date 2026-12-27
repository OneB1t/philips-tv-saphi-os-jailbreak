#!/usr/bin/env python3
"""Install (or restore) the reversible custom Home on the 55OLED754/12 (TPM196E).

Reuses the project's home UI and JS, adapted for this firmware via native-home/
compat.js (flat bridge) and the content-browser install path. The reversible hook
lives in localStorage['IHSMenuItems']; the original is backed up to this PC first
and the install refuses if that backup does not arrive. Verification uses a real
JointSpace Home press to load the dashboard so the boot hook fires.

Commands:
  install  - back up, patch the launcher hook, store the runtime, then verify
  restore  - remove the hook and restore the stock launcher
  diagnose - read back whether the hook ran, and any key log; changes nothing
  rehearse - like install but immediately restores (a safe dry run)

Safety: valid MP3 served for the injection vector (renderer can't hang); DMR
SetAVTransportURI retries on 705; JointSpace Home recovers a wedged renderer.
Nothing is written to firmware or app state — only this browser localStorage.
"""
import argparse
import json
import secrets
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from xml.sax.saxutils import escape

from native_home import home_html, ROOT
from tv_control import TV

PIXEL = bytes.fromhex('47494638396101000100800000000000ffffff21f90401000000002c00000000010001000002024401003b')
MP3 = (ROOT / 'native-home/silence.mp3').read_bytes()
BUILD = ROOT / 'build'
MAX_BACKUP = 1048576
DIAGNOSTICS = ('diagnostics', 'diagnostics-keys', 'diagnostics-api')


def supported_model(tv_ip, friendly_name):
    """Return the model if supported, else None.

    The DIAL description names the model; the renderer's friendly name is
    whatever the owner called the TV.
    """
    http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with http.open('http://{}:56790/dd.xml'.format(tv_ip), timeout=5) as response:
            model = ET.fromstring(response.read()).findtext('.//{urn:schemas-upnp-org:device-1-0}modelName')
        if model:
            return model if model in ('OLED754', '65PUT6703') else None
    except (OSError, ET.ParseError):
        pass
    return friendly_name if friendly_name in ('65PUT6703/56', '55OLED754/12') else None


def save_backup(data, nonce):
    """Validate a stock menu and store it without replacing a different one."""
    menu = json.loads(data)
    if not isinstance(menu, dict) or not isinstance(menu.get('item'), list) or b'data-compact-home=' in data:
        raise ValueError('Not a stock launcher menu')
    BUILD.mkdir(parents=True, exist_ok=True)
    path = BUILD / 'oled-ihs-backup.json'
    if path.exists() and path.read_bytes() != data:
        path = BUILD / 'oled-ihs-backup-{}.json'.format(nonce)
    path.write_bytes(data)
    return path


def jointspace_key(tv_ip, key):
    req = urllib.request.Request('http://{}:1925/6/input/key'.format(tv_ip),
                                 data=json.dumps({'key': key}).encode(),
                                 headers={'Content-Type': 'application/json'}, method='POST')
    urllib.request.urlopen(req, timeout=5).close()


def run(args):
    tv = TV(args.tv)
    if not supported_model(args.tv, tv.name):
        if args.command in ('install', 'rehearse'):
            raise RuntimeError('Not recognised as a supported model: ' + str(tv.name))
        print('Warning: model not recognised; continuing because {} installs nothing.'.format(args.command))
    base_host = 'http://{}:{}'.format(args.host, args.port)
    nonce = secrets.token_hex(4)
    base = base_host + '/' + nonce

    compat = (ROOT / 'native-home/compat.js').read_text(encoding='utf-8')
    install_js = (ROOT / 'native-home/install.js').read_text(encoding='utf-8')
    restore_js = (ROOT / 'native-home/restore.js').read_text(encoding='utf-8')
    diagnose_js = (ROOT / 'native-home/diagnose.js').read_text(encoding='utf-8')
    if args.mode in ('adhide', 'keylog'):
        # Minimal, non-intrusive runtime: just hide the home promotion.
        adhide_js = (ROOT / 'native-home/adhide.js').read_text(encoding='utf-8')
        runtime = ('window.__nativeHomeConfig=' + json.dumps({'base': base, 'keylog': args.mode == 'keylog'}) + ';\n'
                   + compat + '\n' + adhide_js)
    else:
        # Not session.js: it would delete the page element that is this firmware's bridge.
        frame_js = (ROOT / 'native-home/frame.js').read_text(encoding='utf-8')
        html = home_html(atmosphere=False)  # The see-through layout shows neither.
        runtime = ('window.__nativeHomeConfig=' + json.dumps({'base': base, 'html': html}) + ';\n'
                   + compat + '\n' + frame_js)

    events = {}
    backup_paths = []
    fetched = []
    installed = threading.Event()
    ready = threading.Event()
    restored = threading.Event()
    restore_done = threading.Event()  # success or reported failure
    install_done = threading.Event()
    diagnosed = threading.Event()
    queue = deque()

    def boot_js(target):
        report = ("function R(o){var i=new Image();window.__b=window.__b||[];window.__b.push(i);"
                  "i.src=" + json.dumps(base + '/event?data=') + "+encodeURIComponent(JSON.stringify(o));}")
        return ('(function(){' + report + compat
                + 'R({event:"bootstrap",path:location.pathname,bridge:typeof getTvJspService});'
                'if(typeof $!=="undefined"&&$.getScript){$.getScript(' + json.dumps(base + target) + ');}'
                'else{R({event:"bootstrap-nojquery",path:location.pathname});}}());').encode()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def _send(self, body, mime='application/json', status=200, extra=None):
            self.send_response(status)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(len(body)))
            # The install runs on the TV's file:// origin and POSTs the backup
            # here cross-origin; without this header Chrome 55 blocks reading the
            # response and the install aborts even though the backup arrived.
            self.send_header('Access-Control-Allow-Origin', '*')
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            if self.command != 'HEAD':
                self.wfile.write(body)

        def parse_request(self):
            # Only the selected TV may load scripts, report or send a backup.
            if not super().parse_request():
                return False
            if self.client_address[0] != args.tv_address:
                self.send_error(403)
                return False
            return True

        def do_OPTIONS(self):
            self.send_response(200)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Content-Length', '0')
            self.end_headers()

        def do_POST(self):
            p = urllib.parse.urlsplit(self.path)
            if p.path == '/' + nonce + '/backup':
                try:
                    length = int(self.headers.get('Content-Length', 0))
                    if not 0 < length < MAX_BACKUP:
                        raise ValueError('Unexpected backup size')
                    path = save_backup(self.rfile.read(length), nonce)
                except ValueError as error:
                    print('  <- backup refused: {}'.format(error), flush=True)
                    self.send_error(400)
                    return
                backup_paths.append(path)
                print('  <- backup received -> {}'.format(path), flush=True)
                self._send(b'{"ok":true}')
                return
            self.send_error(404)

        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            p = urllib.parse.urlsplit(self.path)
            prefix = '/' + nonce
            if not p.path.startswith(prefix + '/'):
                self.send_error(404)
                return
            path = p.path[len(prefix):]
            if path not in fetched and path != '/event':
                fetched.append(path)
                print('  TV fetched ' + path, flush=True)
            if path == '/silence':
                start, end, status = 0, len(MP3) - 1, 200
                extra = {'Accept-Ranges': 'bytes',
                         'contentFeatures.dlna.org': 'DLNA.ORG_PN=MP3;DLNA.ORG_OP=01;DLNA.ORG_CI=0',
                         'transferMode.dlna.org': 'Streaming'}
                rng = self.headers.get('Range', '')
                if rng.startswith('bytes='):
                    lo, hi = rng[6:].split('-', 1)
                    start = int(lo or 0)
                    end = int(hi) if hi else len(MP3) - 1
                    status = 206
                    extra['Content-Range'] = 'bytes {}-{}/{}'.format(start, end, len(MP3))
                self._send(MP3[start:end + 1], 'audio/mpeg', status, extra)
                return
            if path == '/boot-install.js':
                self._send(boot_js('/install.js'), 'application/javascript')
                return
            if path == '/boot-restore.js':
                self._send(boot_js('/restore.js'), 'application/javascript')
                return
            if path == '/boot-diagnose.js':
                self._send(boot_js('/diagnose.js'), 'application/javascript')
                return
            if path == '/diagnose.js':
                data = 'window.__nativeHomeDiagnoseBase=' + json.dumps(base) + ';\n' + diagnose_js
                self._send(data.encode(), 'application/javascript')
                return
            if path == '/install.js':
                data = ('window.__nativeHomeInstall=' + json.dumps({'base': base, 'runtime': runtime}) + ';\n'
                        + install_js)
                self._send(data.encode(), 'application/javascript')
                return
            if path == '/restore.js':
                data = 'window.__nativeHomeRestoreBase=' + json.dumps(base) + ';\n' + restore_js
                self._send(data.encode(), 'application/javascript')
                return
            if path == '/home.js':
                self._send(runtime.encode(), 'application/javascript')
                return
            if path == '/control.js':
                cmd = queue.popleft() if queue else None
                self._send(('window.NativeHome&&window.NativeHome.command(' + json.dumps(cmd) + ');').encode(),
                           'application/javascript')
                return
            if path == '/event':
                try:
                    value = urllib.parse.parse_qs(p.query).get('data', [''])[0]
                    event = json.loads(value)
                    events[event.get('event')] = event
                    print('  <- [{}] {}'.format(event.get('event'), json.dumps(event)[:220]), flush=True)
                    if event.get('event') == 'installed':
                        installed.set()
                    if event.get('event') in ('installed', 'install-error'):
                        install_done.set()
                    if event.get('event') in ('released', 'full-disabled'):
                        print('  Stock Home is showing; custom Home stepped aside.', flush=True)
                    if event.get('event') == 'ready':
                        ready.set()
                    if event.get('event') == 'stock-restored':
                        restored.set()
                    if event.get('event') in ('stock-restored', 'restore-error'):
                        restore_done.set()
                    if all(name in events for name in DIAGNOSTICS):
                        diagnosed.set()
                except Exception:
                    pass
                self._send(PIXEL, 'image/gif')
                return
            self.send_error(404)

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print('Helper serving {} ; TV {}'.format(base, tv.name))

    def set_uri_retry(uri, meta, attempts=10):
        for _ in range(attempts):
            try:
                tv.call('AVTransport', 'SetAVTransportURI', InstanceID=0, CurrentURI=uri, CurrentURIMetaData=meta)
                return True
            except Exception as e:
                if '705' in str(e):
                    time.sleep(2.5)
                    continue
                raise
        return False

    def inject(target):
        title = '<img src=x onerror="this.onerror=null;$.getScript(\'' + base + target + '\')">'
        if len(title) > 127:
            raise RuntimeError('Bootstrap title too long')
        uri = base + '/silence?t=' + format(int(time.time()), 'x')
        meta = ('<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" '
                'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">'
                '<item id="h" parentID="0" restricted="1"><dc:title>' + escape(title) + '</dc:title>'
                '<upnp:class>object.item.audioItem.musicTrack</upnp:class>'
                '<res protocolInfo="http-get:*:audio/mpeg:DLNA.ORG_PN=MP3">' + uri + '</res></item></DIDL-Lite>')
        try:
            tv.call('AVTransport', 'Stop', InstanceID=0)
        except Exception:
            pass
        time.sleep(2)
        if not set_uri_retry(uri, meta):
            raise RuntimeError('Transport stayed locked (705). Power-cycle the TV and retry.')
        tv.call('AVTransport', 'Play', InstanceID=0, Speed='1')

    def cleanup_audio():
        time.sleep(1)
        for _ in range(3):
            try:
                tv.call('AVTransport', 'Stop', InstanceID=0)
                return
            except Exception as e:
                if '705' in str(e):
                    time.sleep(2)
                    continue
                return

    def explain():
        # Tell apart the steps before the first beacon.
        if not fetched:
            return 'The TV never contacted this computer. Check the firewall and --host.'
        if not any(path.startswith('/boot-') for path in fetched):
            return 'The TV loaded the audio but did not run the title script. Power-cycle the TV and retry once.'
        return 'The TV loaded the script; the beacons above show how far it got.'

    def recover():
        try:
            jointspace_key(args.tv, 'Home')
            print('  (JointSpace Home sent)')
        except Exception as e:
            print('  JointSpace unavailable ({}). Press Home on the remote now.'.format(str(e)[:60]))

    def restore():
        inject('/boot-restore.js')
        restore_done.wait(args.wait)
        cleanup_audio()
        recover()
        if restored.is_set():
            source = events['stock-restored'].get('source')
            print({'backup': '\nStock launcher restored from the original backup.',
                   'unhooked': '\nNo usable backup on the TV; the hook was removed from its current menu instead.',
                   }.get(source, '\nNo hook was present; nothing needed restoring.'))
            return 0
        error = events.get('restore-error')
        print('\nRestore FAILED: ' + str(error.get('message')) if error else
              '\nRestore not confirmed. ' + explain())
        return 1

    try:
        if args.command in ('install', 'rehearse'):
            print('Step 1: inject + install hook (from content browser)...')
            inject('/boot-install.js')
            install_done.wait(args.wait)
            if not installed.is_set():
                print('\nInstall not confirmed. ' + explain())
                err = events.get('install-error')
                if err:
                    print('install-error: ' + err.get('message', ''))
                cleanup_audio()
                recover()
                return 1
            print('\nInstall confirmed. Backup: ' + ', '.join(map(str, backup_paths)))
            cleanup_audio()
            print('Step 2: wait for the dashboard to run the saved hook...')
            # The installer already opened it. Home toggles, so pressing it now
            # would close a Home that has just appeared.
            if not ready.wait(min(8, args.wait)):
                recover()
            if ready.wait(args.wait):
                print('\nSUCCESS: the {} runtime started on the dashboard (ready beacon received).'.format(args.mode))
            else:
                print('\nHook installed but no "ready" beacon yet. The hook may still have run;')
                print('check the TV, then use the diagnose command to read its own record.')
            if args.command == 'rehearse':
                print('\nRehearse mode: restoring stock now...')
                return restore()
            else:
                print('\nThe {} runtime is now stored (reversible).'.format(args.mode))
                if events['installed'].get('handoff') and ready.is_set():
                    print('The running dashboard switched to it. Press Home; no restart is needed.')
                else:
                    print('Unplug the TV for 60 seconds now: until then the Home button opens the old copy.')
                if args.hold > 0:
                    ready.clear()
                    print('\n>>> POWER-CYCLE THE TV NOW (pull power or hold the power button). <<<')
                    print('    Keeping the helper up for {}s to catch the boot...'.format(int(args.hold)))
                    if ready.wait(args.hold):
                        print('\nSUCCESS: the saved hook ran on cold boot (ready beacon received)!')
                    else:
                        print('\nNo ready beacon within the hold window. Run diagnose to read the TV\'s own record.')
                print('To revert:  python oled_home.py restore --tv {} --host {}'.format(args.tv, args.host))
        elif args.command == 'restore':
            print('Injecting restore...')
            return restore()
        elif args.command == 'diagnose':
            inject('/boot-diagnose.js')
            complete = diagnosed.wait(args.wait)
            cleanup_audio()
            recover()
            report = {name: events[name] for name in DIAGNOSTICS if name in events}
            if report:
                BUILD.mkdir(parents=True, exist_ok=True)
                path = BUILD / 'oled-diagnostics.json'
                path.write_text(json.dumps(report, indent=2), encoding='utf-8')
                print(json.dumps(report, indent=2))
                print('\nSaved to ' + str(path))
            if not complete:
                print('\nDiagnostics incomplete. ' + explain())
                return 1
        return 0
    finally:
        time.sleep(1)
        server.shutdown()
        server.server_close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=('install', 'restore', 'rehearse', 'diagnose'))
    parser.add_argument('--tv', required=True)
    parser.add_argument('--host', required=True)
    parser.add_argument('--port', type=int, default=8772)
    parser.add_argument('--wait', type=float, default=20.0)
    parser.add_argument('--hold', type=float, default=0.0,
                        help='After install, keep the helper up this many seconds to catch a cold boot')
    parser.add_argument('--mode', choices=('full', 'adhide', 'keylog'), default='full',
                        help='full = custom Home UI; adhide = only hide the home promotion (stock home kept); '
                             'keylog = adhide plus a passive record of remote key codes')
    args = parser.parse_args()
    args.tv_address = socket.gethostbyname(args.tv)
    return run(args)


if __name__ == '__main__':
    sys.exit(main())

# Philips 55OLED754 / TPM196E (MediaTek MT5806) support

This adds support for a second SAPHI generation to the reversible custom-Home
jailbreak. The original work targets the **65PUT6703/56 (TPM186E)**; this port
makes the same reversible launcher hook — and a new minimal **ad-hider** mode —
work on the **55OLED754/12 (TPM196E, MediaTek MT5806)**.

The hook is **reversible** and lives in `localStorage`; no stock firmware file or
app-install state is modified.

## Firmware differences (TPM186E → TPM196E)

| | TPM186E (65PUT6703) | TPM196E (55OLED754) |
|---|---|---|
| Platform | | MediaTek MT5806 |
| UA | `com.tpv-tech.TPM186E` | `com.tpv-tech.TPM196E` |
| Browser / jQuery | | Chrome 55, jQuery 2.1.4 |
| Native bridge global | `TV_JSP` is a function | `TV_JSP` **undefined** — reached via `getTvJspService()` |
| Bridge API shape | **namespaced**: `svc.utility.X`, `svc.tvServices.Y`, `svc.mmpServices.Z` | **flat**: methods sit directly on `getTvJspService()` (`notifyOpenUrl`, `advMsg`, `executeJSSnippet`, `getConfigValue`, …) |
| Injection landing page | dashboard | the content browser (`ContentBrowser/content_browser.html`), not the dashboard |

### `compat.js` — flat-bridge shim

`native-home/compat.js` makes a flat service look namespaced so the rest of the
(firmware-agnostic) code runs unchanged on both sets. It is additive and
idempotent: on namespaced firmware it detects the namespaces already exist and
does nothing. On flat firmware it aliases `svc.utility`, `svc.tvServices`,
`svc.mmpServices` to the service itself and aliases `TV_JSP` to
`getTvJspService`.

Accordingly, every bridge call in `install.js` / `restore.js` now uses the
`(svc.utility || svc)` / `(svc.tvServices || svc)` pattern so it resolves on
either firmware.

### Install from the content browser

On TPM196E, the DMR/injection vector lands the webview on the content browser,
not the dashboard. Both pages share `localStorage['IHSMenuItems']` on the same
`file://` origin, so `install.js` now accepts **either** page. When it installs
from the content browser it patches the menu, then `notifyOpenUrl`s a fresh
dashboard so its menu images fire the boot `onload` hook exactly as a cold boot
does.

## Modes

`oled_home.py` installs the hook with two runtime modes (`--mode`):

- **`full`** — the custom Home UI, drawn by `frame.js` in an iframe above the
  running stock page. Confirmed by its owner on a 55OLED754/12 after a cold boot.
  **Power-cycle the TV after installing:** the Home button keeps opening the
  dashboard loaded at power-on, which still runs the previous version.
- **`adhide`** (recommended, safe) — a minimal, non-intrusive runtime that does
  **not** replace the UI or capture navigation keys. The stock home stays fully
  functional; only Philips' native advertisement windows are suppressed.

### `adhide.js` — full ad suppression

SAPHI shows two promotions: the **boot promotion** (the `smallAdv` native window
that pops shortly after the dashboard renders) and the promotion that **re-opens
whenever you return to the dashboard with the Home/Menu key**. `adhide.js`
suppresses both:

- a **permanent** lightweight guard (`advMsg('<adWindow>', 'HIDE_WIN ')` once a
  second) — never stops, so the ad can't creep back;
- an **instant re-hide** on `visibilitychange` / `focus` / `keydown`, so the
  Home/Menu promotion is closed before it becomes visible;
- reports "Home closed" through `setIhsStatusforAd(0)`. The stock Home calls this
  with `1` when it opens and `0` when it closes; it is a status, not a setting;
- neutralises the stock `open_*_Ads_window` / `show_*_Ads_window` functions.

### `frame.js` — why full mode does not replace the page

On TPM196E the native bridge is an `<object id="id_tvapi_object">` in the page.
`session.js` replaces the document, which removes it, so Home can no longer be
closed and the remote appears trapped. `frame.js` leaves the page alone.

It returns to the stock Home by itself when:

- the UI does not start within 5 seconds;
- Home does not close within 2.5 seconds of being asked to;
- Home is pressed three times within 3 seconds;
- two starts in a row did not finish. It then stays on stock Home until reinstalled.

The stock 120-second idle close stays active to protect the OLED panel.
`diagnose` shows the reason in `record.released` or `record.disabled`.

## Usage

```sh
# Hide all ads, keep the stock home (recommended)
python oled_home.py install --mode adhide --tv <tv-ip> --host <pc-ip>

# Revert everything (reversible, localStorage only)
python oled_home.py restore --tv <tv-ip> --host <pc-ip>
```

`--tv` is the TV's LAN IP; `--host` is the PC running the helper (reachable by
the TV). A backup of the stock menu is written under `build/` before any change.

`restore` prefers the exact backup on the TV. If that is missing or damaged, it
removes only the text the installer appended to the current menu. It exits with
an error if neither is possible. PC backups are never overwritten by a different
menu; a second one gets its own `oled-ihs-backup-<id>.json` file.

The model is read from the DIAL description (`:56790/dd.xml`), so a renamed TV
is accepted.

### Check whether the hook survives a cold boot

A missing `ready` beacon does not show whether the hook failed or the network was
not up yet. The hook therefore keeps its own record on the TV:

```sh
python oled_home.py diagnose --tv <tv-ip> --host <pc-ip>   # note record.hooks
# power-cycle, open Home once, then run diagnose again
```

| Result | Meaning |
|---|---|
| `record.hooks` and `record.runs` both rose | The hook and runtime ran; only the beacon was lost |
| `hooks` rose, `runs` did not | The runtime failed; see `record.error` |
| Neither rose, `menu.hooked` is 0 | The stock dashboard rewrote its menu and dropped the hook |
| Neither rose, `menu.hooked` is above 0 | The menu images did not trigger the hook |

Confirmed on a 55OLED754/12: after 60 seconds without mains power, the hook and
runtime ran 13 seconds into the boot. The TV clock still read 1 January 2015 then,
so expect early `hookAt` / `runAt` values and no beacon that soon.

### Network (DLNA) and USB

Both open the TV's own media browser. To pin one to Home, open **Add apps** and
press OK on **Network (DLNA)** or **USB**; Left / Right changes its position. The other
inputs (TV, HDMI and so on) can be added the same way, under the name set on the TV.

The remote's **Source** key opens the list of inputs, also while watching TV; pressing it
again moves down, OK switches, and Back returns to where you were.

To pin a server, folder or file, open **Network (DLNA)** from Home, select the item
and press the **blue** button. It appears on Home; hiding it there removes it, and so
does the blue button on the tile.

A pinned folder starts playing at once: its first video, or the one that was playing
last. When a video ends, the next one in the folder follows, ordered by name with
numbers compared as numbers, or by `S01E02` when every name has it. After the last one it
goes on with the next season: a folder beside it whose name differs only by the season,
such as `Show`, `Show2` or `Show S02`. A folder that holds only seasons starts the season
played last. Back returns to the list. In the browser, **OK** opens a
folder as before and **Play** plays it. A folder with only other subfolders just opens.
After the last season the folder starts from the beginning next time; after a playback error
nothing else is started. This applies when the browser was opened from this Home.
Folder playback was tested against the stock media browser in desktop Chrome, not yet on a TV.

**Continue watching** is a tile for the network video played last; it is hidden while there
is none. **Sleep timer** sets the TV's own timer (`g_custom_base__sleep_timer`, minutes),
the value the stock Home changes too.

### See-through layout

On this firmware Home is drawn over the running TV picture: a clock, one row of apps
and one line with connected devices and controls. The browser window is transparent
over video, as on the stock Home. Scenery photos and prayer times
(`home-app/atmosphere.js`) are not part of this build. Styles are
under `html.clear` in `home-app/app.css`; `native-home/frame.js` sets that class.

### 5 GHz Wi-Fi

The Wi-Fi drivers in this firmware have no WPA3 (SAE) support, so a WPA3-only
network cannot be used. Use a WPA2-AES
network instead, for example a separate one for the TV. Confirmed on a 55OLED754:
it did not list a WPA3-only network but joined a WPA2 one on the same channel (36).

### Record remote key codes

Recorded on a 55OLED754/12: Back is `461`; Home is `462` and sends **no keyup**.
The TV itself also sends `478` (dialog request, about every two seconds) and `806`.
A custom Home must ignore those two, as the stock Home does.

`install --mode keylog` is `adhide` plus a passive record of the last 60 key
events on the dashboard. It never blocks a key and skips `setIhsStatusforAd()`. Press the arrows, OK, Back and
Home, then run `diagnose`; the codes are in `diagnostics-keys`. Reinstall with
`--mode adhide` to stop logging. Reports stay in the ignored `build/` directory.

## Operational notes & safety (TPM196E)

These were learned the hard way; they keep the TV's web stack healthy:

- **The DMR renderer (UPnP, port 2870) is the only injection vector and does not
  survive a soft reboot.** After a reboot it may be fully down. A **full
  power-cycle** (pull the plug ~30 s) restarts it. JointSpace (port 1925)
  normally stays up and is the safe recovery + input channel, but it has also been
  seen refusing connections while the DMR worked. Use the remote's Home key then.
- **Do not iterate live on the TV.** Rapid repeated DMR injections destabilise
  the whole web stack (JointSpace and UPnP stop answering HTTP) and the DMR
  renderer locks with `errorCode 705 "Transport locked"`. Build/adapt offline,
  then do **one** clean install run on a freshly power-cycled set.
- **Always serve a valid MP3 with Range support** at the audio path; a 404 there
  hangs the renderer in `TRANSITIONING` until a reboot.
- **Never send the `Standby` key during recovery** — standby stops JointSpace
  HTTP from responding. Wake with `POST http://<tv>:1925/6/powerstate
  {"powerstate":"On"}` or the remote power button.
- JointSpace v6.1 (port 1925, `pairing_type: none`) exposes `input/key`,
  `activities/browser` (`POST /6/activities/browser {url}` opens a URL without
  DMR), `audio/volume`, `ambilight`, etc. `applications` / `sources` /
  `applicationmanager` are **Forbidden**, so native app launch needs the
  `file://` `getTvJspService` bridge, not JointSpace.

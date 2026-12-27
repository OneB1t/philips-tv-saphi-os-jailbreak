/* Stop periodic Home work completely while another app/input owns the screen. */
function HomeIntervals(tasks) {
    var timers=[], dead=false;
    function pause() {timers.forEach(function (timer) {clearInterval(timer);});timers=[];}
    function visible() {
        if(dead)return;
        if(document.hidden){pause();return;}
        if(timers.length)return;
        tasks.forEach(function (task) {timers.push(setInterval(function () {
            if(!dead && !document.hidden)task.run();
        },task.delay));});
    }
    document.addEventListener('visibilitychange',visible);visible();
    return {count:function () {return timers.length;},destroy:function () {
        dead=true;pause();document.removeEventListener('visibilitychange',visible);
    }};
}

/* See-through layout over the TV picture; frame.js sets the class. No photos then. */
function HomeClear() {var root=document.documentElement;return !!root && /(^| )clear( |$)/.test(root.className || '');}

/* The TV clock at boot can be wrong; the offset is the owner's fixed setting. */
function HomeLocal(now) {
    var offset = HomeConfig.utcOffsetMinutes, year = new Date(now).getUTCFullYear();
    // EU summer time changes at 01:00 UTC on the last Sunday of March and October.
    function change(month) {var end = new Date(Date.UTC(year, month + 1, 0, 1)); return end.getTime() - end.getUTCDay() * 86400000;}
    if (HomeConfig.summerTime === 'EU' && now >= change(2) && now < change(9)) offset += 60;
    return new Date(now + offset * 60000);
}
function HomeClock(now) {
    var d = HomeLocal(now), hour = d.getUTCHours(), minute = d.getUTCMinutes(), czech = HomeConfig.language === 'cs';
    minute = (minute < 10 ? '0' : '') + minute;
    return {hour:hour, time:HomeConfig.clock24 ? hour + ':' + minute : (hour % 12 || 12) + ':' + minute + (hour < 12 ? ' AM' : ' PM'),
        date:czech ? ['ne','po','út','st','čt','pá','so'][d.getUTCDay()] + ' ' + d.getUTCDate() + '. ' + (d.getUTCMonth() + 1) + '.' :
            ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getUTCDay()] + ', ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()] + ' ' + d.getUTCDate()};
}

/* Used when the build has no atmosphere.js: no scenery, prayer times or requests. */
function HomeQuiet() {
    var last=0;
    function touch() {last=Date.now();}
    document.addEventListener('keydown',touch,true);
    // A build with scenery may have left up to 900 kB in the browser storage.
    try {Object.keys(localStorage).forEach(function (key) {
        if (/^compact-home\.(scene|prayers)\./.test(key)) localStorage.removeItem(key);
    });} catch(e) {}
    return {busy:function () {return Date.now()-last<1200;},inspect:function () {
        return {activity:{timers:0,pendingCalendars:0,scenePending:false},background:{state:'none',id:null}};
    },destroy:function () {document.removeEventListener('keydown',touch,true);}};
}

/* Home UI */
(function () {
    if (window.HomeApp) window.HomeApp.destroy();
    document.documentElement.lang = HomeConfig.language || 'en';
    HomeTranslate(document.body);
    var catalog = HomeTV.live ? HomeTV.installedApps().concat(HomeTV.shortcuts()) : [
        {id:"youtube",name:"YouTube",symbol:"▶",style:"youtube"},
        {id:"netflix",name:"Netflix",symbol:"N",style:"netflix"},
        {id:"app:example",name:"Example app",symbol:"E",style:"installed"},
        {id:"SmartTVHome",name:"Smart TV",symbol:"S",style:"SmartTVHome"},
        {id:"appGallery",name:"App Gallery",symbol:"A",style:"appGallery"},
        {id:"OpenInternet",name:"Internet browser",symbol:"◎",style:"OpenInternet"},
        {id:"source:1_8",name:"Network (DLNA)",symbol:"⇄",style:"source"}
    ];
    var OWN_TILES = /^(source:|dlna:|service$|continue$|sleep$)/;
    var destroyed=false, appRequest=null, allSaved=null, lastAppRefresh=0, appSignature=JSON.stringify(catalog), appRefreshGeneration=0;
    var performanceStats={keys:0,keyMaxMs:0,sourceLastMs:0,sourceMaxMs:0};
    var key = "compact-home.favourites.v1", favourites = (HomeClear() ? ["continue"] : []).concat("youtube", "netflix").concat(HomeClear() ? ["source:1_8", "sleep"] : []), dialog = null, previousFocus = null;
    var sourcesOnly = false, connected = [], sourceSignature = null, lastSourceRefresh = 0, noticeTimer = null;
    if (HomeClear()) {
        // Hidden here, so arrows must skip them. "Edit" opens the app library, and
        // devices share one line with the TV controls.
        ['customize','change-scene'].forEach(function (id) {var b=document.getElementById(id); if (b) b.removeAttribute('data-row');});
        Array.prototype.forEach.call(document.querySelectorAll('[data-row="3"]'), function (b) {b.setAttribute('data-row','2');});
    }
    var overlay = document.getElementById("overlay"), options = document.getElementById("dialog-options");
    try {
        var saved = JSON.parse(localStorage.getItem(key));
        if (Array.isArray(saved)) {allSaved=saved; favourites = saved.filter(function (id, i) {
            return saved.indexOf(id) === i && catalog.some(function (app) {return app.id === id;});
        });}
    } catch (e) {}
    // Offer the two newer tiles once to an owner who already arranged the Home.
    if (HomeClear() && getApp('continue')) try {
        if (allSaved && !localStorage.getItem('compact-home.tiles.v1')) {
            allSaved = ['continue'].concat(allSaved.filter(function (id) {return id !== 'continue' && id !== 'sleep';}), 'sleep');
            favourites = allSaved.filter(function (id, i) {return allSaved.indexOf(id) === i && !!getApp(id);});
            localStorage.setItem(key, JSON.stringify(allSaved));
        }
        localStorage.setItem('compact-home.tiles.v1', '1');
    } catch (e) {}
    // Not every TV lists the default apps; an unknown one would break the library.
    if (!allSaved) favourites = favourites.filter(function (id) {return !!getApp(id);});
    function notify(message) {
        document.getElementById("notice").textContent = HomeText(message);
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(function () {document.getElementById("notice").textContent = '';}, 7000);
    }
    function attempt(action) { try { action(); } catch (error) { document.body.classList.remove("leaving"); notify(error.message || "The TV command could not be completed."); } }
    function button(text, action) {
        var b = document.createElement("button"); b.type = "button"; b.textContent = text;
        b.addEventListener("click", action); return b;
    }
    function getApp(id) { return catalog.filter(function (app) {return app.id === id;})[0]; }
    function save() { try { localStorage.setItem(key, JSON.stringify(favourites)); } catch (e) { notify("Favourites could not be saved on this device."); } }
    function renderApps() {
        var row = document.getElementById("apps"); row.textContent = "";
        favourites.forEach(function (id) {
            var app = getApp(id), b = button("", function () { attempt(function () { if (id === 'service') showService(); else if (id === 'sleep') showSleep(); else HomeTV.app(id); }); });
            if (!app || app.hidden) return;
            // Native recommendation callbacks delete .netflix globally. Keep
            // our visual classes separate from stock selectors and launch IDs.
            b.setAttribute("data-app",id); b.className = "app-card home-app-" + app.style; b.setAttribute("data-row", "1");
            var symbol = document.createElement("span"); symbol.className = "symbol"; symbol.textContent = app.symbol;
            var name = document.createElement("span"); name.className = "app-name"; name.textContent = app.name; b.appendChild(symbol);
            if (app.icon && app.style === 'installed') {
                var img=document.createElement('img');img.className='app-icon';img.alt='';img.hidden=true;
                img.onload=function () {symbol.hidden=true;img.hidden=false;};img.onerror=function () {img.hidden=true;symbol.hidden=false;};img.src=app.icon;b.appendChild(img);
            }
            b.appendChild(name);
            if (app.detail) {var detail = document.createElement("span"); detail.className = "app-detail"; detail.textContent = app.detail; b.appendChild(detail);}
            row.appendChild(b);
        });
        var more = button("", function () {customize();}); more.className = "app-card more"; more.setAttribute("data-row", "1");
        var icon = document.createElement("span"); icon.className = "symbol"; icon.textContent = "+";
        var label = document.createElement("span"); label.className = "app-name"; label.textContent = HomeText(HomeClear() ? "Edit" : "Add apps"); more.appendChild(icon); more.appendChild(label); row.appendChild(more);
        document.getElementById("app-count").textContent=HomeText("Installed apps: ")+catalog.filter(function (app) {return !OWN_TILES.test(app.id);}).length;
    }
    function refreshDevices(force) {
        if (document.hidden || (!force && (Date.now()-lastSourceRefresh<30000 || (atmosphere && atmosphere.busy())))) return;
        lastSourceRefresh = Date.now();
        var list = [], error = false;
        try {
            list = HomeTV.live ? HomeTV.connectedInputs() : [
                {id:'6', name:'Streaming box', port:'HDMI 3 / MHL', kind:'hdmi', active:false}
            ];
        } catch (e) {error = true;}
        performanceStats.sourceLastMs=Date.now()-lastSourceRefresh;
        performanceStats.sourceMaxMs=Math.max(performanceStats.sourceMaxMs,performanceStats.sourceLastMs);
        var signature = JSON.stringify({list:list, error:error});
        if (signature === sourceSignature) return;
        sourceSignature = signature; connected = list;
        var row = document.getElementById('devices'), active = document.activeElement;
        var focusedId = active && active.getAttribute('data-source');
        row.textContent = '';
        list.forEach(function (item) {
            var b = button('', function () {attempt(function () {HomeTV.source(item.id);});});
            b.className = 'device-card glass'; b.setAttribute('data-row','2'); b.setAttribute('data-source',item.id);
            var icon = document.createElement('span'); icon.className = 'device-icon'; icon.setAttribute('aria-hidden','true');
            var copy = document.createElement('span'); copy.className = 'device-copy';
            var name = document.createElement('span'); name.className = 'device-name'; name.textContent = item.name;
            var meta = document.createElement('span'); meta.className = 'device-meta';
            var dot = document.createElement('span'); dot.className = 'connection-dot'; meta.appendChild(dot);
            meta.appendChild(document.createTextNode(item.port + (item.active ? ' · ' + HomeText('Current') : '')));
            copy.appendChild(name); copy.appendChild(meta); b.appendChild(icon); b.appendChild(copy); row.appendChild(b);
        });
        document.getElementById('device-count').textContent = String(list.length);
        document.getElementById('device-status').textContent = HomeText(HomeTV.live ? 'Detected by your TV' : 'Preview device');
        var empty = document.getElementById('devices-empty'); empty.hidden = list.length > 0;
        empty.textContent = HomeText(error ? 'Device detection is unavailable. You can still use All sources.' : 'No devices detected. Switch on your device, or open All sources.');
        if (focusedId) {
            var next = Array.prototype.filter.call(row.querySelectorAll('button'), function (b) {return b.getAttribute('data-source') === focusedId;})[0];
            (next || row.querySelector('button') || document.querySelector('[data-action="inputs"]')).focus();
        }
    }
    function openDialog(title, hint, type) {
        previousFocus = document.activeElement; dialog = type;
        document.getElementById("dialog-title").textContent = title;
        document.getElementById("dialog-hint").textContent = HomeText(hint); options.textContent = ""; overlay.hidden = false;
    }
    function addOption(label, callback, id) {
        var b = button(label, callback); b.className = "option";
        if (id) b.setAttribute("data-id", id); options.appendChild(b); return b;
    }
    function focusFirst() { var first = options.querySelector("button"); if (first) first.focus(); }
    function closeDialog() { overlay.hidden = true; dialog = null; if (previousFocus && document.body.contains(previousFocus)) previousFocus.focus(); else document.querySelector("#apps button").focus(); }
    function refreshApps(force) {
        if (!HomeTV.live || document.hidden || appRequest || destroyed || (!force && Date.now()-lastAppRefresh<60000)) return;
        lastAppRefresh=Date.now();
        var generation=appRefreshGeneration;
        try {appRequest=HomeTV.refreshApps(function (list) {
            if(destroyed || document.hidden || generation!==appRefreshGeneration)return;
            appRequest=null;if (!list) return;
            list=list.concat(HomeTV.shortcuts());
            var signature=JSON.stringify(list);if(signature===appSignature)return;appSignature=signature;
            var active=document.activeElement, focused=active && active.getAttribute('data-app');
            catalog=list;
            favourites=(allSaved || favourites).filter(function (id,i,array) {return array.indexOf(id)===i && !!getApp(id);});allSaved=null;
            renderApps();
            if(dialog==='customize')customize(active && active.getAttribute('data-id'));
            else if(focused) {var found=Array.prototype.filter.call(document.querySelectorAll('#apps button'),function (b) {return b.getAttribute('data-app')===focused;})[0];(found || document.querySelector('#apps button')).focus();}
            if(window.NativeHome)window.NativeHome.report({event:'installed-apps',names:catalog.map(function (a) {return a.name;})});
        });} catch(e) {appRequest=null;}
    }
    // Items pinned with the blue button in the TV's media browser appear at once.
    function importPins() {
        if (!HomeTV.live || document.hidden) return;
        try {
            var fresh = HomeTV.newPins(); if (!fresh.length) return;
            catalog = catalog.filter(function (app) {return !OWN_TILES.test(app.id);}).concat(HomeTV.shortcuts());
            appSignature = JSON.stringify(catalog);
            favourites = favourites.concat(fresh); allSaved = null; save(); renderApps();
        } catch(e) {notify('New shortcuts could not be loaded.');}
    }
    document.addEventListener('visibilitychange', importPins);
    // Redraws the tiles without losing the selected one.
    function redraw() {
        var active = document.activeElement, id = active && active.getAttribute('data-app'), inRow = active && active.parentNode && active.parentNode.id === 'apps';
        renderApps();
        if (!inRow) return;
        var same = Array.prototype.filter.call(document.querySelectorAll('#apps button'), function (b) {return b.getAttribute('data-app') === id;})[0];
        (same || document.querySelector('#apps button')).focus();
    }
    function refreshLiveTiles() {
        if (!HomeTV.live || document.hidden || !HomeTV.liveTiles) return;
        var changed = false;
        HomeTV.liveTiles().forEach(function (tile) {
            catalog = catalog.map(function (app) {
                if (app.id !== tile.id || JSON.stringify(app) === JSON.stringify(tile)) return app;
                changed = true; return tile;
            });
        });
        if (changed) {appSignature = JSON.stringify(catalog); redraw();}
    }
    function showSleep() {
        var now = HomeTV.sleepTimer();
        openDialog(HomeText('Sleep timer'), HomeText(now ? 'Minutes until the TV switches off: ' : 'The timer is off. Choose when the TV should switch off.') + (now || ''), 'sleep');
        [0, 10, 20, 30, 60, 90, 120, 180].forEach(function (minutes) {
            if (minutes || now) addOption(minutes ? minutes + ' min' : HomeText('Switch the timer off'), function () {attempt(function () {
                var set = HomeTV.sleepTimer(minutes);
                closeDialog(); refreshLiveTiles();
                if (!set !== !minutes) throw new Error('The TV command could not be completed.');
                notify(set ? HomeText('Minutes until the TV switches off: ') + set : 'The sleep timer is off.');
            });});
        });
        focusFirst();
    }
    function showService() {
        openDialog(HomeText('Service information'), 'The TV\'s own read-only information screen (CSM): software versions, panel hours and error codes. If it does not open, press 1 2 3 6 5 4 on the remote while watching TV.', 'service');
        addOption(HomeText('Open service information'), function () {attempt(function () {closeDialog(); HomeTV.serviceInfo();});});
        focusFirst();
    }
    function removeTile(id) {
        favourites.splice(favourites.indexOf(id), 1);
        if (id.indexOf('dlna:') === 0) {
            HomeTV.removePin(id); catalog = catalog.filter(function (app) {return app.id !== id;});
            notify('Shortcut removed. You can add it again from Network (DLNA).');
        }
    }
    function askRemove(id) {
        var app = getApp(id); if (!app || favourites.indexOf(id) < 0) return;
        openDialog(app.name, /^dlna:/.test(id) ? 'The files on the server are not touched.' : 'The app stays installed. You can add the tile again under Edit.', 'remove');
        addOption(HomeText('Remove from Home'), function () {removeTile(id); allSaved = null; save(); renderApps(); closeDialog();});
        addOption(HomeText('Keep'), closeDialog);
        focusFirst();
    }
    function customize(focusId) {
        refreshApps(false);
        if (dialog !== "customize") openDialog(HomeText("Your app library"), HomeText("OK adds or removes a tile. Left / Right moves it.") + (HomeClear() ? HomeText(" On Home, the blue button removes the selected tile. For a DLNA folder or video: open Network (DLNA), select it and press the blue button.") : ""), "customize");
        options.textContent = "";
        var order = favourites.filter(function (id) {return !!getApp(id);}).concat(catalog.map(function (app) {return app.id;}).filter(function (id) {return favourites.indexOf(id) < 0;}));
        order.forEach(function (id) {
            var selected = favourites.indexOf(id) >= 0;
            var b = addOption((selected ? "✓  " : "+  ") + getApp(id).name, function () {
                if (favourites.indexOf(id) >= 0) removeTile(id); else favourites.push(id);
                allSaved=null; save(); renderApps(); customize(id);
            }, id);
            b.setAttribute("aria-pressed", String(selected));
        });
        var focusButton=Array.prototype.filter.call(options.querySelectorAll('button'),function (b) {return b.getAttribute('data-id')===focusId;})[0];
        if (focusButton) focusButton.focus(); else focusFirst();
    }
    // direct: opened by the Source key over the picture, so Back returns there.
    function showInputs(direct) {
        var list, current;
        if (HomeTV.live) { try {list = HomeTV.inputs();} catch(e) {notify(e.message);return;} }
        else list = [{id:"1",name:"TV"},{id:"4",name:"HDMI 1"},{id:"5",name:"HDMI 2"},{id:"6",name:"HDMI 3"}];
        sourcesOnly = direct === true;
        openDialog(HomeText("All sources"), HomeTV.live ? "Every input on your TV. Detected devices appear on Home." : "Preview inputs. No source changes are sent to the TV.", "sources");
        list.forEach(function (item) {
            var device = connected.filter(function (d) {return d.id === item.id;})[0];
            var option = addOption((device ? device.name + ' · ' + device.port : item.name) + (item.active ? ' · ' + HomeText('Current') : ''), function () {attempt(function () {HomeTV.source(item.id);});});
            if (item.active) current = option;
        });
        if (current) current.focus(); else focusFirst();
    }
    // Another press of the Source key moves to the next input.
    function sourceKey(direct) {
        if (dialog === 'sources') {
            var all = Array.prototype.slice.call(options.querySelectorAll('button'));
            if (all.length) all[(all.indexOf(document.activeElement) + 1) % all.length].focus();
            return;
        }
        if (dialog) closeDialog();
        showInputs(direct);
    }
    document.getElementById("customize").addEventListener("click", function () {customize();});
    Array.prototype.forEach.call(document.querySelectorAll("[data-action]"), function (b) {
        b.addEventListener("click", function () {
            var action = b.getAttribute("data-action");
            if (action === "inputs") showInputs();
            else attempt(function () {if (action === "watch") HomeTV.source("1"); else HomeTV.settings();});
        });
    });
    function handleKey(event) {
        var code = event.which || event.keyCode, active = document.activeElement;
        if ([8,27,461].indexOf(code) >= 0) {
            event.preventDefault(); if (dialog && !(dialog === 'sources' && sourcesOnly)) closeDialog(); else if (HomeTV.live) attempt(function () {HomeTV.back();}); else notify("Preview only. This page is not the TV's default Home screen."); return;
        }
        if (code === 13 || code === 14) {event.preventDefault(); if (!event.repeat && active && active.tagName === "BUTTON") active.click();return;}
        if (code === 406 && HomeClear()) {
            event.preventDefault();
            if (!dialog && !event.repeat && active && active.getAttribute('data-app')) askRemove(active.getAttribute('data-app'));
            return;
        }
        if ([37,38,39,40].indexOf(code) < 0) {HomeTV.systemKey(code);return;}
        event.preventDefault();
        if (dialog) {
            var buttons = Array.prototype.slice.call(options.querySelectorAll("button")), index = buttons.indexOf(active);
            if ((code === 38 || code === 40) && buttons.length) buttons[Math.max(0,Math.min(buttons.length-1,index+(code===38?-1:1)))].focus();
            else if (dialog === "customize" && active) {
                var id = active.getAttribute("data-id"), pos = favourites.indexOf(id), next = pos + (code===37?-1:1);
                if (pos >= 0 && next >= 0 && next < favourites.length) {favourites.splice(pos,1);favourites.splice(next,0,id);save();renderApps();customize(id);}
            }
            return;
        }
        if (!active || !active.hasAttribute("data-row")) {document.querySelector("#apps button").focus();return;}
        var row = Number(active.getAttribute("data-row"));
        var peers = Array.prototype.slice.call(document.querySelectorAll('[data-row="' + row + '"]'));
        if (code === 37 || code === 39) peers[Math.max(0,Math.min(peers.length-1,peers.indexOf(active)+(code===37?-1:1)))].focus();
        else {
            var nextRow = row + (code===38?-1:1), rect = active.getBoundingClientRect(), center = rect.left+rect.width/2;
            var candidates = Array.prototype.slice.call(document.querySelectorAll('[data-row="' + nextRow + '"]'));
            while (!candidates.length && nextRow >= 0 && nextRow <= 3) {
                nextRow += code === 38 ? -1 : 1;
                candidates = Array.prototype.slice.call(document.querySelectorAll('[data-row="' + nextRow + '"]'));
            }
            var closest=null, distance=Infinity;
            candidates.forEach(function (b) {var r=b.getBoundingClientRect(), d=Math.abs(r.left+r.width/2-center);if(d<distance){closest=b;distance=d;}});
            if (closest) closest.focus();
        }
    }
    function onKey(event) {
        var start=Date.now();try {handleKey(event);} finally {performanceStats.keys++;performanceStats.keyMaxMs=Math.max(performanceStats.keyMaxMs,Date.now()-start);}
    }
    document.addEventListener("keydown", onKey);
    function clock() {
        var now = HomeClock(Date.now()), hour = now.hour;
        document.getElementById("clock").textContent = now.time;
        document.getElementById('date').textContent = now.date;
        document.getElementById('greeting').textContent = HomeText(hour < 5 ? 'WELCOME HOME' : hour < 12 ? 'GOOD MORNING' : hour < 17 ? 'GOOD AFTERNOON' : 'GOOD EVENING');
    }
    function fit() { if (!HomeTV.live) document.body.style.transform = "scale(" + Math.min(innerWidth/1920,innerHeight/1080) + ")"; }
    function cancelAppRefresh() {
        appRefreshGeneration++;
        if(appRequest){appRequest.onload=appRequest.onerror=appRequest.ontimeout=null;appRequest.abort();appRequest=null;lastAppRefresh=0;}
    }
    function restore() {
        document.body.classList.remove("leaving");
        if(document.hidden){if(dialog==='sources')closeDialog();cancelAppRefresh();return;}
        clock();refreshLiveTiles();refreshDevices(false);refreshApps(false);
    }
    document.addEventListener("visibilitychange", restore);
    window.addEventListener("focus", restore); window.addEventListener("resize", fit);
    document.getElementById("mode").textContent = HomeTV.live ? "" : HomeText("DESIGN PREVIEW");
    function reveal(event) {
        var b=event.target, row=b.parentNode;
        if(row && (row.id==='apps' || row.id==='devices')) {
            var left=b.offsetLeft-row.offsetLeft, right=left+b.offsetWidth;
            if(left<row.scrollLeft+12)row.scrollLeft=Math.max(0,left-12);
            else if(right>row.scrollLeft+row.clientWidth-12)row.scrollLeft=right-row.clientWidth+12;
        }
    }
    document.addEventListener('focus',reveal,true);
    var atmosphere=typeof HomeAtmosphere==='function' ? new HomeAtmosphere() : HomeQuiet();
    var uiTimers=new HomeIntervals([{run:function () {if(!atmosphere.busy()){clock();refreshLiveTiles();}},delay:30000},{run:function () {refreshDevices(false);},delay:5000}]);
    if (atmosphere.newScene) document.getElementById('change-scene').addEventListener('click',atmosphere.newScene);
    window.HomeApp = {performance:function () {performanceStats.uiTimers=uiTimers.count();return performanceStats;},inspect:atmosphere.inspect,apps:function () {return catalog.map(function (a) {return a.name;});},connected:function () {return connected;}, sources:sourceKey, refreshDevices:refreshDevices, destroy:function () {
        destroyed=true;document.removeEventListener('visibilitychange',importPins);atmosphere.destroy();uiTimers.destroy();cancelAppRefresh();document.removeEventListener('focus',reveal,true);
        clearTimeout(noticeTimer);
        document.removeEventListener('keydown',onKey); document.removeEventListener('visibilitychange',restore);
        window.removeEventListener('focus',restore); window.removeEventListener('resize',fit);
    }};
    renderApps();clock();refreshDevices(true);refreshApps(true);fit();document.querySelector("#apps button").focus();
    if (HomeTV.live && /[?&]action=source(?:&|$)/.test(location.search)) showInputs();
}());

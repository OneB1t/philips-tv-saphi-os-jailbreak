/* Optional: online scenery and prayer times. The OLED754 build leaves this file out. */
/* ES5 date helpers use the owner's configured fixed UTC offset. */
var HomeData = (function () {
    var names = ['Fajr','Dhuhr','Asr','Maghrib','Isha'];
    function pad(n) {return n < 10 ? '0' + n : String(n);}
    function local(now) {return new Date(now + HomeConfig.utcOffsetMinutes * 60000);}
    function dateKey(now) {var d=local(now);return d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate());}
    function monthKey(now) {return dateKey(now).slice(0,7);}
    function nextMonth(now) {var d=local(now);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)-HomeConfig.utcOffsetMinutes*60000;}
    function time(value) {var m=/^([01]\d|2[0-3]):([0-5]\d)(?:\s|$)/.exec(String(value || ''));return m ? m[1]+':'+m[2] : null;}
    function validDay(day) {return day && names.every(function (name) {return typeof day[name]==='string' && time(day[name]) === day[name];});}
    function calendar(rows, month) {
        var days={};
        if (!Array.isArray(rows)) throw new Error('Invalid prayer calendar');
        rows.forEach(function (row) {
            var date=row.date && row.date.gregorian && row.date.gregorian.date, m=/^(\d{2})-(\d{2})-(\d{4})$/.exec(date || '');
            if (!m || !row.meta || row.meta.timezone!==HomeConfig.prayers.timezone || Number(row.meta.method && row.meta.method.id)!==HomeConfig.prayers.method) return;
            var key=m[3]+'-'+m[2]+'-'+m[1], day={};
            if (key.slice(0,7)!==month) return;
            names.forEach(function (name) {day[name]=time(row.timings && row.timings[name]);});
            if (validDay(day)) days[key]=day;
        });
        if (!Object.keys(days).length) throw new Error('No valid prayer times');
        return days;
    }
    function nextPrayer(now, days) {
        var today=dateKey(now), tomorrow=dateKey(now+86400000), d=local(now), minutes=d.getUTCHours()*60+d.getUTCMinutes();
        for(var offset=0;offset<2;offset++) {
            var key=offset ? tomorrow : today, day=days[key]; if (!validDay(day)) continue;
            for(var i=0;i<names.length;i++) {
                var value=day[names[i]], bits=value.split(':'), delta=offset*1440+Number(bits[0])*60+Number(bits[1])-minutes;
                if (delta>=0) return {name:names[i],time:value,minutes:delta,tomorrow:!!offset};
            }
        }
        return null;
    }
    function twelve(value) {var bits=value.split(':'), h=Number(bits[0]);return (h%12||12)+':'+bits[1]+(h<12?' AM':' PM');}
    return {names:names,local:local,dateKey:dateKey,monthKey:monthKey,nextMonth:nextMonth,time:time,validDay:validDay,calendar:calendar,nextPrayer:nextPrayer,twelve:twelve};
}());

/* All network requests run on the TV; no laptop proxy is involved. */
function HomeAtmosphere() {
    var prayerConfig=HomeConfig.prayers;
    var prayerEnabled=prayerConfig.enabled===true && typeof prayerConfig.latitude==='number' && isFinite(prayerConfig.latitude) && Math.abs(prayerConfig.latitude)<=90 &&
        typeof prayerConfig.longitude==='number' && isFinite(prayerConfig.longitude) && Math.abs(prayerConfig.longitude)<=180 &&
        typeof prayerConfig.method==='number' && isFinite(prayerConfig.method) && typeof prayerConfig.timezone==='string' && !!prayerConfig.timezone;
    var dead=false, requests=[], pending={}, attempts={}, cache={months:{}}, prayerState='loading', workGeneration=0;
    var prayerKey='compact-home.prayers.v2.'+encodeURIComponent(JSON.stringify([prayerConfig.latitude,prayerConfig.longitude,prayerConfig.timezone,prayerConfig.method,HomeConfig.utcOffsetMinutes]));
    var sceneKey='compact-home.scene.v1', activeScene=0, image=null, imageTimer=null;
    document.getElementById('prayer-card').hidden=!prayerEnabled;
    document.getElementById('prayer-location').textContent=prayerConfig.location || 'Prayer times';
    document.getElementById('prayer-region').textContent=prayerConfig.region || '';
    if(!prayerEnabled)prayerState='disabled';
    var sceneState={state:'fallback',id:null}, previousId=null, lastSceneAt=0, lastInteraction=0;
    var sceneRequest=null, sceneReader=null, applyTimer=null, sceneCleanup=null, lastPrayerRows='';
    var scenePeriod=120000;
    function interacting() {return Date.now()-lastInteraction<1200;}
    function touch() {lastInteraction=Date.now();}
    document.addEventListener('keydown',touch,true);
    var scenes=[{id:10,author:'Paul Jarvis'},{id:16,author:'Paul Jarvis'},{id:28,author:'Jerry Adney'},
        {id:29,author:'Go Wild'},{id:37,author:'Austin Neill'},{id:49,author:'Margaret Barley'}];
    function report(event,detail) {if (window.NativeHome) window.NativeHome.report({event:event,detail:detail});}
    function readDays() {
        var days={};Object.keys(cache.months).forEach(function (month) {
            var record=cache.months[month];Object.keys(record.days || {}).forEach(function (key) {if (HomeData.validDay(record.days[key])) days[key]=record.days[key];});
        });return days;
    }
    function renderPrayer() {
        if (dead) return;
        var now=Date.now(), days=readDays(), today=days[HomeData.dateKey(now)], next=HomeData.nextPrayer(now,days), row=document.getElementById('prayer-times');
        var signature=JSON.stringify([today,next && !next.tomorrow ? next.name : null]);
        if (signature!==lastPrayerRows) {lastPrayerRows=signature;row.textContent='';
        HomeData.names.forEach(function (name) {
            var cell=document.createElement('div');cell.className='prayer-slot'+(next && next.name===name && !next.tomorrow?' next':'');cell.textContent=name;
            var value=document.createElement('strong');value.textContent=today ? today[name] : '—';cell.appendChild(value);row.appendChild(cell);
        });}
        document.getElementById('next-label').textContent=next ? (next.tomorrow ? 'Tomorrow · ' : 'Next · ')+next.name : 'Prayer times';
        document.getElementById('next-time').textContent=next ? HomeData.twelve(next.time) : '—';
        var delta=next && next.minutes;
        document.getElementById('prayer-countdown').textContent=next ? (delta===0 ? 'It is time for '+next.name : 'In '+(delta>=60?Math.floor(delta/60)+'h ':'')+(delta%60)+'m') :
            (prayerState==='loading'?'Fetching today’s times…':'Times unavailable · waiting for internet');
        document.getElementById('prayer-note').textContent='Calculated · '+(prayerConfig.source || 'AlAdhan')+(prayerState==='offline' && today?' · Saved times':'');
    }
    function fetchMonth(month) {
        var now=Date.now(), old=cache.months[month], generation=workGeneration;
        if (pending[month] || (attempts[month] && now-attempts[month]<600000) || (old && now-old.fetchedAt<43200000 && old.fetchedAt<=now)) return;
        attempts[month]=now;pending[month]=true;
        var xhr=new XMLHttpRequest();requests.push(xhr);
        xhr.open('GET','https://api.aladhan.com/v1/calendar/'+month.slice(0,4)+'/'+Number(month.slice(5))+'?latitude='+encodeURIComponent(prayerConfig.latitude)+'&longitude='+encodeURIComponent(prayerConfig.longitude)+'&method='+encodeURIComponent(prayerConfig.method)+'&timezonestring='+encodeURIComponent(prayerConfig.timezone),true);xhr.timeout=18000;
        function finish(ok) {
            if(dead || generation!==workGeneration)return;
            pending[month]=false;var index=requests.indexOf(xhr);if(index>=0)requests.splice(index,1);
            if (month===HomeData.monthKey(Date.now())) prayerState=ok?'online':'offline';
            report('prayer-calendar',{month:month,ok:ok,days:ok?Object.keys(cache.months[month].days).length:0});renderPrayer();
        }
        xhr.onload=function () {
            if(dead || document.hidden || generation!==workGeneration)return;
            try {
                if(xhr.status!==200)throw new Error('HTTP');
                var payload=JSON.parse(xhr.responseText), days=HomeData.calendar(payload.data,month);
                if(dead)return;
                cache.months[month]={days:days,fetchedAt:Date.now()};
                var keep=[HomeData.monthKey(Date.now()),HomeData.monthKey(HomeData.nextMonth(Date.now()))];
                Object.keys(cache.months).forEach(function (key) {if(keep.indexOf(key)<0)delete cache.months[key];});
                try {localStorage.setItem(prayerKey,JSON.stringify(cache));} catch(e) {}
                finish(true);
            } catch(e) {finish(false);}
        };
        xhr.onerror=xhr.ontimeout=function () {finish(false);};
        try {xhr.send();} catch(e) {finish(false);}
    }
    function refreshPrayers() {
        if(!prayerEnabled || dead || document.hidden || interacting())return;
        renderPrayer();var now=Date.now();fetchMonth(HomeData.monthKey(now));fetchMonth(HomeData.monthKey(HomeData.nextMonth(now)));
    }
    function present(src, scene, state) {
        if(dead)return;
        var panels=[document.getElementById('scene-a'),document.getElementById('scene-b')], next=1-activeScene;
        clearTimeout(sceneCleanup);
        panels[next].style.backgroundImage='url("'+src+'")';panels[next].classList.add('visible');panels[activeScene].classList.remove('visible');activeScene=next;
        previousId=scene.id;lastSceneAt=Date.now();sceneState={state:state,id:scene.id};
        sceneCleanup=setTimeout(function () {if(!dead)panels[1-activeScene].style.backgroundImage='none';},500);
        document.getElementById('photo-credit').textContent='Photo: '+scene.author+' · Unsplash';
    }
    function loadScene(force) {
        if(HomeClear() || dead || document.hidden || image || sceneRequest || sceneReader || (!force && interacting()))return;
        var generation=workGeneration;
        function workActive() {return !dead && !document.hidden && generation===workGeneration;}
        var pool=scenes.filter(function (s) {return s.id!==previousId;}), scene=pool[Math.floor(Math.random()*pool.length)];
        // Decode 56% fewer pixels; keep the 1080p UI and text full resolution.
        var url='https://picsum.photos/id/'+scene.id+'/1280/720.jpg';
        function showImage(src, cacheable) {
            if(!workActive())return;
            var current=new Image();image=current;
            function failed() {
                if(dead || generation!==workGeneration || image!==current)return;
                clearTimeout(imageTimer);current.onload=current.onerror=null;image=null;lastSceneAt=Date.now();
                report('landscape',{ok:false,id:scene.id});
            }
            function apply() {
                if(dead || generation!==workGeneration || image!==current)return;
                if(document.hidden){current.onload=current.onerror=null;image=null;return;}
                if(interacting()){applyTimer=setTimeout(apply,500);return;}
                present(src,scene,'online');
                if(cacheable)try {localStorage.setItem(sceneKey,JSON.stringify({id:scene.id,data:src}));sceneState.cached=true;} catch(e) {}
                current.onload=current.onerror=null;image=null;report('landscape',{ok:true,id:scene.id});
            }
            current.onload=function () {clearTimeout(imageTimer);apply();};
            current.onerror=failed;imageTimer=setTimeout(failed,18000);current.src=src;
        }
        // Read the already-compressed JPEG asynchronously. Canvas JPEG encoding
        // used to block this TV's UI thread on every downloaded scene.
        if(typeof FileReader==='undefined'){showImage(url,false);return;}
        var xhr=new XMLHttpRequest();sceneRequest=xhr;
        function fallback() {if(!workActive())return;sceneRequest=null;sceneReader=null;showImage(url,false);}
        try {
            xhr.open('GET',url,true);xhr.responseType='blob';xhr.timeout=18000;
            xhr.onload=function () {
                if(!workActive())return;sceneRequest=null;
                if(xhr.status!==200 || !xhr.response || xhr.response.size>650000){fallback();return;}
                var reader=new FileReader();sceneReader=reader;
                reader.onload=function () {if(!workActive())return;sceneReader=null;showImage(reader.result,true);};
                reader.onerror=fallback;reader.readAsDataURL(xhr.response);
            };
            xhr.onerror=xhr.ontimeout=fallback;xhr.send();
        } catch(e) {fallback();}
    }
    try {var saved=prayerEnabled && JSON.parse(localStorage.getItem(prayerKey));if(saved && saved.months){cache=saved;prayerState='saved';}} catch(e) {}
    try {
        var savedScene=!HomeClear() && JSON.parse(localStorage.getItem(sceneKey)), scene=savedScene && scenes.filter(function (s) {return s.id===savedScene.id;})[0];
        if(scene && /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(savedScene.data) && savedScene.data.length<900000){present(savedScene.data,scene,'saved');sceneState.cached=true;}
    } catch(e) {}
    function cancelWork() {
        // Detach callbacks before abort: an abort must not trigger a fallback
        // download, update storage, or delay the next visible-page retry.
        workGeneration++;
        Object.keys(pending).forEach(function (month) {if(pending[month])delete attempts[month];});pending={};
        requests.forEach(function (xhr) {xhr.onload=xhr.onerror=xhr.ontimeout=null;xhr.abort();});requests=[];
        if(sceneRequest){sceneRequest.onload=sceneRequest.onerror=sceneRequest.ontimeout=null;sceneRequest.abort();sceneRequest=null;}
        if(sceneReader){sceneReader.onload=sceneReader.onerror=null;if(sceneReader.readyState===1)sceneReader.abort();sceneReader=null;}
        if(image){image.onload=image.onerror=null;image.src='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';image=null;}
        clearTimeout(imageTimer);clearTimeout(applyTimer);clearTimeout(sceneCleanup);
        document.getElementById(activeScene===0?'scene-b':'scene-a').style.backgroundImage='none';
    }
    var tasks=[{run:function () {if(Date.now()-lastSceneAt>=scenePeriod)loadScene();},delay:10000}];
    if(prayerEnabled)tasks.push({run:refreshPrayers,delay:30000});
    var periodic=new HomeIntervals(tasks);
    function visible() {
        if(dead)return;
        if(document.hidden){cancelWork();return;}
        refreshPrayers();if(previousId===null || Date.now()-lastSceneAt>=scenePeriod)loadScene();
    }
    document.addEventListener('visibilitychange',visible);
    visible();
    return {busy:interacting,newScene:function () {loadScene(true);},inspect:function () {return {activity:{timers:periodic.count(),pendingCalendars:requests.length,scenePending:!!(sceneRequest || sceneReader || image)},background:sceneState,prayers:{state:prayerState,date:HomeData.dateKey(Date.now()),today:readDays()[HomeData.dateKey(Date.now())] || null}};},destroy:function () {
        dead=true;periodic.destroy();cancelWork();document.removeEventListener('keydown',touch,true);
        document.removeEventListener('visibilitychange',visible);
    }};
}

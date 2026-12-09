/* Runs on youtube.com. Drives the real YouTube player, so videos whose owners
   disabled embedding play normally — the restriction only applies off-site. */
(function(){
  if(window.__clipPlaylistLoaded) return;
  window.__clipPlaylistLoaded = true;

  var state = { clips: [], pb: { active:false, idx:0, loop:false } };
  var editing = null;      // index of the clip being edited, or null

  var ICONS = {
    up:   '<path d="M8 12.5v-9"/><path d="m4 7.5 4-4 4 4"/>',
    down: '<path d="M8 3.5v9"/><path d="m4 8.5 4 4 4-4"/>',
    edit: '<path d="M3 13h2.2l7.1-7.1a1.2 1.2 0 0 0 0-1.7l-.5-.5a1.2 1.2 0 0 0-1.7 0L3 10.8z"/>',
    del:  '<path d="m4 4 8 8"/><path d="m12 4-8 8"/>'
  };
  function icon(name){
    return '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" ' +
           'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
           ICONS[name] + '</svg>';
  }
  var seeked = false;      // have we jumped to this clip's start yet
  var navigating = false;  // guard against navigation loops
  var panel = null, collapsed = false;

  /* ---------- page facts ---------- */
  function currentVideoId(){
    var m = location.search.match(/[?&]v=([A-Za-z0-9_-]{11})/);
    if(m) return m[1];
    m = location.pathname.match(/^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  }
  function isWatch(){
    return location.pathname === '/watch' || /^\/(shorts|live)\//.test(location.pathname);
  }
  function getVideo(){
    return document.querySelector('video.html5-main-video') || document.querySelector('video');
  }
  function adShowing(){
    var p = document.getElementById('movie_player');
    return !!(p && p.classList.contains('ad-showing'));
  }
  function pageTitle(){
    var h = document.querySelector('#title h1 yt-formatted-string, h1.ytd-watch-metadata');
    if(h && h.textContent.trim()) return h.textContent.trim();
    return document.title.replace(/\s*-\s*YouTube\s*$/, '').trim();
  }

  /* ---------- playback ---------- */
  function clip(){ return state.pb.active ? state.clips[state.pb.idx] : null; }

  function stop(){
    state.pb.active = false;
    CP.save({ pb: state.pb });
    draw();
  }

  function goTo(i){
    if(!state.clips.length) return;
    if(i >= state.clips.length){
      if(state.pb.loop) i = 0; else { stop(); return; }
    }
    if(i < 0) i = state.pb.loop ? state.clips.length - 1 : 0;
    state.pb.active = true;
    state.pb.idx = i;
    seeked = false;
    var c = state.clips[i];
    var sameVideo = (c.id === currentVideoId());
    /* handoff says "we are deliberately moving the page"; without it a stored
       active playlist would hijack any video the user opens later */
    state.pb.handoff = !sameVideo;
    CP.save({ pb: state.pb }).then(function(){
      if(sameVideo){
        /* same video, different range: seek instead of reloading the page */
        var v = getVideo();
        if(v){ try{ v.currentTime = c.start || 0; v.play(); }catch(e){} }
        seeked = true;
        draw();
      } else {
        navigating = true;
        location.href = CP.watchUrl(c);
      }
    });
  }

  function advance(){
    if(navigating) return;
    goTo(state.pb.idx + 1);
  }

  function tick(){
    if(!isWatch()) return;
    var v = getVideo();
    if(!v) return;
    var c = clip();
    if(!c){ draw(); return; }

    /* Not the clip's video. Only follow through if this is our own handoff —
       otherwise the user opened something else and the panel offers Resume. */
    if(currentVideoId() !== c.id){
      if(state.pb.handoff && !navigating){ navigating = true; location.href = CP.watchUrl(c); }
      return;
    }
    if(adShowing()) return;               // currentTime belongs to the ad, not the video
    if(v.readyState < 1) return;

    if(!seeked){
      if(Math.abs(v.currentTime - (c.start || 0)) > 1.5){
        try{ v.currentTime = c.start || 0; }catch(e){ return; }
      }
      seeked = true;
      if(v.paused){ var pr = v.play(); if(pr && pr.catch) pr.catch(function(){}); }
    }
    if(c.end != null && v.currentTime >= c.end - 0.15){ advance(); return; }
    drawNow(v);
  }

  /* ---------- overlay ---------- */
  function el(tag, cls, text){
    var e = document.createElement(tag);
    if(cls) e.className = cls;
    if(text != null) e.textContent = text;
    return e;
  }
  function btn(label, title, fn, cls){
    var b = el('button', 'cp-btn' + (cls ? ' ' + cls : ''), label);
    b.title = title || label;
    b.addEventListener('click', function(ev){ ev.preventDefault(); ev.stopPropagation(); fn(); });
    return b;
  }

  function iconBtn(name, title, fn){
    var b = el('button', 'cp-btn');
    b.innerHTML = icon(name);
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', function(ev){ ev.preventDefault(); ev.stopPropagation(); fn(); });
    return b;
  }

  function build(){
    if(panel) return;
    panel = el('div', 'cp-panel');
    panel.id = 'cp-panel';

    var head = el('div', 'cp-head');
    head.appendChild(el('span', 'cp-title', 'Clip Playlist'));
    head.appendChild(el('span', 'cp-count'));
    var fold = btn('–', 'Collapse', toggleFold, 'cp-fold');
    head.appendChild(fold);
    panel.appendChild(head);

    var body = el('div', 'cp-body');

    /* now playing */
    var now = el('div', 'cp-now');
    now.appendChild(el('div', 'cp-nowtext'));
    var tr = el('div', 'cp-transport');
    tr.appendChild(btn('◀◀', 'Previous clip', function(){ goTo(state.pb.idx - 1); }));
    tr.appendChild(btn('■', 'Stop the playlist', stop));
    tr.appendChild(btn('▶▶', 'Next clip', function(){ goTo(state.pb.idx + 1); }));
    now.appendChild(tr);
    body.appendChild(now);

    /* start the playlist */
    body.appendChild(el('div', 'cp-startrow'));

    /* capture */
    var cap = el('div', 'cp-cap');
    cap.appendChild(el('div', 'cp-caphead', 'Clip this video'));

    var r1 = el('div', 'cp-row');
    r1.appendChild(el('span', 'cp-k', 'Start'));
    var sIn = el('input', 'cp-in'); sIn.type = 'text'; sIn.id = 'cp-start'; sIn.placeholder = '0:00';
    r1.appendChild(sIn);
    r1.appendChild(btn('Now', 'Use the current playback position', function(){
      var v = getVideo(); if(v) sIn.value = CP.fmt(v.currentTime);
    }));
    cap.appendChild(r1);

    var r2 = el('div', 'cp-row');
    r2.appendChild(el('span', 'cp-k', 'End'));
    var eIn = el('input', 'cp-in'); eIn.type = 'text'; eIn.id = 'cp-end'; eIn.placeholder = 'to the end';
    r2.appendChild(eIn);
    r2.appendChild(btn('Now', 'Use the current playback position', function(){
      var v = getVideo(); if(v) eIn.value = CP.fmt(v.currentTime);
    }));
    cap.appendChild(r2);

    cap.appendChild(el('div', 'cp-addrow'));
    cap.appendChild(el('div', 'cp-note'));
    body.appendChild(cap);

    /* list */
    body.appendChild(el('ol', 'cp-list'));

    panel.appendChild(body);
    document.body.appendChild(panel);

    chrome.storage.local.get({ cpCollapsed:false }, function(v){
      collapsed = !!v.cpCollapsed;
      applyFold();
    });
  }

  function toggleFold(){
    collapsed = !collapsed;
    chrome.storage.local.set({ cpCollapsed: collapsed });
    applyFold();
  }
  function applyFold(){
    if(!panel) return;
    panel.classList.toggle('cp-collapsed', collapsed);
    var f = panel.querySelector('.cp-fold');
    if(f){ f.textContent = collapsed ? '+' : '–'; f.title = collapsed ? 'Expand' : 'Collapse'; }
  }

  function fields(){
    return { s: panel.querySelector('#cp-start'), e: panel.querySelector('#cp-end') };
  }
  function setNote(msg, cls){
    var n = panel && panel.querySelector('.cp-note');
    if(!n) return;
    n.textContent = msg || '';
    n.className = 'cp-note' + (cls ? ' ' + cls : '');
  }

  function beginEdit(i){
    var c = state.clips[i];
    if(!c) return;
    editing = i;
    var f = fields();
    f.s.value = CP.fmt(c.start);
    f.e.value = c.end != null ? CP.fmt(c.end) : '';
    if(c.id !== currentVideoId()){
      /* remember across the page load so "Use now" refers to the right video */
      chrome.storage.local.set({ edit: { idx:i, video:c.id } }, function(){
        navigating = true;
        location.href = CP.watchUrl(c);
      });
      return;
    }
    chrome.storage.local.set({ edit: { idx:i, video:c.id } });
    setNote('Editing clip ' + (i + 1) + '. Scrub and press Use now, then Save.', '');
    draw();
  }

  function cancelEdit(){
    editing = null;
    chrome.storage.local.remove('edit');
    var f = fields();
    f.s.value = ''; f.e.value = '';
    setNote('', '');
    draw();
  }

  function saveEdit(){
    var f = fields(), c = state.clips[editing];
    if(!c){ cancelEdit(); return; }
    var st = CP.parseTime(f.s.value); if(st == null) st = 0;
    var en = CP.parseTime(f.e.value);
    if(f.e.value.trim() && en == null){
      setNote('End time not understood. Try 1:45.', 'cp-bad'); return;
    }
    if(en != null && en <= st){
      setNote('End must come after start.', 'cp-bad'); return;
    }
    c.start = st; c.end = en;
    var which = editing + 1;
    editing = null;
    chrome.storage.local.remove('edit');
    CP.save({ clips: state.clips });
    f.s.value = ''; f.e.value = '';
    setNote('Clip ' + which + ' now ' + CP.fmt(st) + ' → ' + (en != null ? CP.fmt(en) : 'end') + '.', 'cp-good');
    draw();
  }

  function showCaptureBlock(){
    var cap = panel && panel.querySelector('.cp-cap');
    if(cap) cap.style.display = '';
  }

  function addClip(){
    var id = currentVideoId();
    var note = panel.querySelector('.cp-note');
    if(!id){ note.textContent = 'Open a video first.'; note.className = 'cp-note cp-bad'; return; }
    var sIn = panel.querySelector('#cp-start'), eIn = panel.querySelector('#cp-end');
    var st = CP.parseTime(sIn.value); if(st == null) st = 0;
    var en = CP.parseTime(eIn.value);
    if(eIn.value.trim() && en == null){
      note.textContent = 'End time not understood. Try 1:45.'; note.className = 'cp-note cp-bad'; return;
    }
    if(en != null && en <= st){
      note.textContent = 'End must come after start.'; note.className = 'cp-note cp-bad'; return;
    }
    state.clips.push({ id:id, start:st, end:en, title:pageTitle() });
    CP.save({ clips: state.clips });
    sIn.value = ''; eIn.value = '';
    note.textContent = 'Added. ' + state.clips.length + ' clip' + (state.clips.length === 1 ? '' : 's') + ' in the playlist.';
    note.className = 'cp-note cp-good';
    draw();
  }

  function drawNow(v){
    if(!panel) return;
    var c = clip(), t = panel.querySelector('.cp-nowtext');
    if(!c){ return; }
    var end = c.end != null ? c.end : (v ? v.duration : 0);
    var left = (v && end) ? Math.max(0, end - v.currentTime) : 0;
    t.textContent = (state.pb.idx + 1) + '/' + state.clips.length + ' · ' +
      CP.fmt(c.start) + ' → ' + (c.end != null ? CP.fmt(c.end) : 'end') +
      (end ? '  (-' + CP.fmt(left) + ')' : '');
  }

  function draw(){
    if(!panel) return;
    panel.querySelector('.cp-count').textContent = state.clips.length ? state.clips.length + ' clips' : 'empty';
    var cur = state.clips[state.pb.idx];
    var standby = state.pb.active && cur && currentVideoId() !== cur.id;
    panel.querySelector('.cp-now').style.display = (state.pb.active && !standby) ? '' : 'none';
    if(state.pb.active && !standby) drawNow(getVideo());

    var ar = panel.querySelector('.cp-addrow');
    ar.innerHTML = '';
    var ch = panel.querySelector('.cp-caphead');
    if(editing != null && state.clips[editing]){
      ch.textContent = 'Editing clip ' + (editing + 1);
      ar.appendChild(btn('Save changes', 'Store the new timestamps', saveEdit, 'cp-primary'));
      ar.appendChild(btn('Cancel', 'Leave the clip as it was', cancelEdit));
    } else {
      ch.textContent = 'Clip this video';
      ar.appendChild(btn('Add clip', 'Add this range to the playlist', addClip, 'cp-primary'));
    }

    var sr = panel.querySelector('.cp-startrow');
    sr.innerHTML = '';
    if(standby){
      sr.style.display = '';
      sr.appendChild(btn('Resume at clip ' + (state.pb.idx + 1),
        'Go back to where the playlist left off', function(){ goTo(state.pb.idx); }, 'cp-primary'));
      sr.appendChild(btn('Stop playlist', 'Forget where the playlist was', stop));
    } else if(!state.pb.active && state.clips.length){
      sr.style.display = '';
      sr.appendChild(btn('Play playlist', 'Play from the first clip', function(){ goTo(0); }, 'cp-primary'));
    } else {
      sr.style.display = 'none';
    }

    var list = panel.querySelector('.cp-list');
    list.innerHTML = '';
    var here = currentVideoId();
    state.clips.forEach(function(c, i){
      var li = el('li', 'cp-item' + (state.pb.active && i === state.pb.idx ? ' cp-on' : ''));
      if(c.id === here) li.classList.add('cp-here');
      var meat = el('div', 'cp-meat');
      meat.appendChild(el('b', null, c.title || c.id));
      meat.appendChild(el('span', null, CP.fmt(c.start) + ' → ' + (c.end != null ? CP.fmt(c.end) : 'end')));
      meat.title = 'Play this clip';
      meat.addEventListener('click', function(){ goTo(i); });
      li.appendChild(el('span', 'cp-n', String(i + 1)));
      li.appendChild(meat);
      var acts = el('div', 'cp-acts');
      acts.appendChild(iconBtn('up',   'Move up',          function(){ swap(i, -1); }));
      acts.appendChild(iconBtn('down', 'Move down',        function(){ swap(i, 1); }));
      acts.appendChild(iconBtn('edit', 'Edit its timestamps', function(){ beginEdit(i); }));
      acts.appendChild(iconBtn('del',  'Remove',           function(){ remove(i); }));
      li.appendChild(acts);
      list.appendChild(li);
    });
  }

  function swap(i, d){
    if(editing != null) cancelEdit();
    var j = i + d;
    if(j < 0 || j >= state.clips.length) return;
    var t = state.clips[i]; state.clips[i] = state.clips[j]; state.clips[j] = t;
    if(state.pb.idx === i) state.pb.idx = j; else if(state.pb.idx === j) state.pb.idx = i;
    CP.save({ clips: state.clips, pb: state.pb });
    draw();
  }
  function remove(i){
    if(editing != null) cancelEdit();
    state.clips.splice(i, 1);
    if(state.pb.idx > i) state.pb.idx--;
    if(!state.clips.length) state.pb.active = false;
    CP.save({ clips: state.clips, pb: state.pb });
    draw();
  }

  /* ---------- wiring ---------- */
  function attach(){
    var v = getVideo();
    if(v && !v.__cpBound){
      v.__cpBound = true;
      v.addEventListener('timeupdate', tick);
      v.addEventListener('loadedmetadata', function(){ seeked = false; });
    }
  }

  function boot(){
    CP.loadMerged().then(function(v){
      state = v;
      navigating = false;
      seeked = false;
      var want = state.clips[state.pb.idx];
      if(state.pb.active && state.pb.handoff && want && want.id === currentVideoId()){
        state.pb.handoff = false;
        CP.save({ pb: state.pb });
      }
      if(isWatch()){
        build();
        chrome.storage.local.get({ edit: null }, function(e){
          var ed = e && e.edit;
          if(!ed) return;
          var c = state.clips[ed.idx];
          /* only resume the edit if that slot still holds the same video */
          if(!c || c.id !== ed.video || c.id !== currentVideoId()){
            chrome.storage.local.remove('edit');
            return;
          }
          editing = ed.idx;
          var f = fields();
          f.s.value = CP.fmt(c.start);
          f.e.value = c.end != null ? CP.fmt(c.end) : '';
          showCaptureBlock();
          setNote('Editing clip ' + (ed.idx + 1) + '. Scrub and press Use now, then Save.', '');
          draw();
        });
        if(panel) panel.style.display = '';
      } else if(panel){
        panel.style.display = 'none';
      }
      attach();
      draw();
      tick();
    });
  }

  /* YouTube is a single-page app: re-evaluate on its own navigation event */
  window.addEventListener('yt-navigate-finish', function(){ setTimeout(boot, 300); });
  document.addEventListener('yt-navigate-finish', function(){ setTimeout(boot, 300); });

  /* backstop for the cases where timeupdate stalls (buffering, ads, tab throttling) */
  setInterval(function(){ attach(); tick(); }, 500);

  chrome.storage.onChanged.addListener(function(ch, area){
    if(area === 'local'){
      if(ch.clips) state.clips = ch.clips.newValue || [];
      if(ch.pb) state.pb = ch.pb.newValue || state.pb;
      draw();
      return;
    }
    if(area === 'sync' && (ch.sv || ch.sc0)){
      /* another machine changed the playlist */
      CP.loadMerged().then(function(v){
        if(!v.adopted) return;
        state.clips = v.clips;
        if(editing != null) cancelEdit();
        draw();
        setNote('Playlist updated from another device.', '');
      });
    }
  });

  boot();
})();

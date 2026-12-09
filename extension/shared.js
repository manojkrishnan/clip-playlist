/* Shared helpers, loaded by both the content script and the popup. */

var CP = (function(){

  var SITE = 'https://manojkrishnan.github.io/clip-playlist/';
  var REPO_JSON = SITE + 'playlist.json';

  function parseTime(tok){
    if(tok == null) return null;
    var s = String(tok).trim().toLowerCase();
    if(!s) return null;
    if(/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    if(/^\d+(\.\d+)?s$/.test(s)) return parseFloat(s);
    var m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/);
    if(m && (m[1] || m[2] || m[3])) return (+(m[1]||0))*3600 + (+(m[2]||0))*60 + (+(m[3]||0));
    var c = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
    if(c) return (+(c[1]||0))*3600 + (+c[2])*60 + parseFloat(c[3]);
    return null;
  }

  function fmt(t){
    if(t == null || isNaN(t)) return '0:00';
    t = Math.max(0, Math.round(t));
    var h = Math.floor(t/3600), m = Math.floor(t%3600/60), s = t%60;
    return (h ? h + ':' + String(m).padStart(2,'0') : String(m)) + ':' + String(s).padStart(2,'0');
  }

  function videoId(tok){
    var m = String(tok).match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/|\/live\/|\/v\/)([A-Za-z0-9_-]{11})/);
    if(m) return m[1];
    if(/^[A-Za-z0-9_-]{11}$/.test(String(tok).trim())) return String(tok).trim();
    return null;
  }

  function watchUrl(c){
    return 'https://www.youtube.com/watch?v=' + c.id + '&t=' + Math.max(0, Math.round(c.start || 0)) + 's';
  }

  /* --- the same link format the web app uses, so the two interoperate --- */
  function encodeClips(clips){
    return clips.map(function(c){
      return [c.id, Math.round(c.start||0), (c.end == null ? '' : Math.round(c.end)),
              encodeURIComponent(c.title || '').replace(/~/g, '%7E')].join('~');
    }).join('|');
  }
  function decodeClips(payload){
    var out = [];
    String(payload).split('|').forEach(function(part){
      if(!part) return;
      var f = part.split('~'), id = videoId(f[0]);
      if(!id) return;
      var ti = '';
      try{ ti = decodeURIComponent(f[3] || ''); }catch(e){ ti = f[3] || ''; }
      out.push({ id:id, start: parseTime(f[1]) || 0,
                 end: (f[2] === '' || f[2] == null) ? null : parseTime(f[2]),
                 title: ti || null });
    });
    return out;
  }
  function shareUrl(clips){ return SITE + '#p1=' + encodeURIComponent(encodeClips(clips)); }
  function fromShareUrl(url){
    var m = String(url).match(/#p1=(.*)$/);
    if(!m) return null;
    var payload = m[1];
    try{ payload = decodeURIComponent(payload); }catch(e){}
    var c = decodeClips(payload);
    return c.length ? c : null;
  }

  /* --- the copy of the playlist kept in git ----------------------------- */
  function normalize(raw){
    var arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.clips) ? raw.clips : null);
    if(!arr) return null;
    var out = [];
    arr.forEach(function(o){
      var id = videoId(o.id || o.video || o.url || '');
      if(!id) return;
      var st = parseTime(o.start); if(st == null) st = 0;
      var en = (o.end == null || o.end === '') ? null : parseTime(o.end);
      if(en != null && en <= st) en = null;
      out.push({ id:id, start:st, end:en, title:(o.title || null) });
    });
    return out;
  }
  function fetchRepo(){
    /* Pages caches for a few minutes; the stamp sidesteps it */
    return fetch(REPO_JSON + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function(r){
        if(!r.ok) throw new Error('playlist.json returned ' + r.status);
        return r.json();
      })
      .then(function(j){
        var c = normalize(j);
        if(!c) throw new Error('playlist.json has no clips array');
        return c;
      });
  }
  function toJSON(clips, name){
    return JSON.stringify({
      name: name || 'Shared playlist',
      clips: clips.map(function(c){
        return { id:c.id, start:Math.round(c.start||0),
                 end:(c.end == null ? null : Math.round(c.end)), title:c.title || null };
      })
    }, null, 2);
  }

  /* --- storage ----------------------------------------------------------
     Local is the working copy. Every change to the clip list is mirrored
     into chrome.storage.sync, which Chrome replicates to any machine signed
     into the same Google account. Sync has an 8KB-per-item cap, so the
     playlist goes in as the compact share-link encoding, split into chunks.
     Last write wins: two machines editing at once will not merge.          */

  var DEFAULT  = { clips: [], pb: { active:false, idx:0, loop:false, handoff:false }, syncT: 0 };
  var S_META   = 'sv';      // { v, n, t, c }
  var S_CHUNK  = 'sc';      // sc0, sc1, ...
  var CHUNK    = 7000;      // comfortably under QUOTA_BYTES_PER_ITEM (8192)

  function load(){
    return new Promise(function(res){
      chrome.storage.local.get(DEFAULT, function(v){
        v.clips = Array.isArray(v.clips) ? v.clips : [];
        v.pb = v.pb || { active:false, idx:0, loop:false };
        v.syncT = v.syncT || 0;
        res(v);
      });
    });
  }

  function save(patch){
    return new Promise(function(res){
      chrome.storage.local.set(patch, function(){
        if(patch && Array.isArray(patch.clips)) syncPush(patch.clips).catch(function(){});
        res();
      });
    });
  }

  function syncPush(clips){
    if(!chrome.storage.sync) return Promise.resolve(null);
    var payload = encodeClips(clips), chunks = [];
    for(var i = 0; i < payload.length; i += CHUNK) chunks.push(payload.slice(i, i + CHUNK));
    var t = Date.now(), set = {};
    set[S_META] = { v:1, n:chunks.length, t:t, c:clips.length };
    chunks.forEach(function(ch, i){ set[S_CHUNK + i] = ch; });

    return new Promise(function(res, rej){
      chrome.storage.sync.set(set, function(){
        if(chrome.runtime && chrome.runtime.lastError)
          return rej(new Error(chrome.runtime.lastError.message));
        chrome.storage.local.set({ syncT: t });
        /* drop chunks left over from a longer playlist */
        chrome.storage.sync.get(null, function(all){
          var stale = Object.keys(all || {}).filter(function(k){
            return k.indexOf(S_CHUNK) === 0 && parseInt(k.slice(S_CHUNK.length), 10) >= chunks.length;
          });
          if(stale.length) chrome.storage.sync.remove(stale, function(){ res(t); });
          else res(t);
        });
      });
    });
  }

  function syncPull(){
    if(!chrome.storage.sync) return Promise.resolve(null);
    return new Promise(function(res){
      chrome.storage.sync.get(null, function(all){
        var meta = all && all[S_META];
        if(!meta || typeof meta.n !== 'number') return res(null);
        var s = '';
        for(var i = 0; i < meta.n; i++) s += (all[S_CHUNK + i] || '');
        res({ t: meta.t || 0, clips: decodeClips(s) });
      });
    });
  }

  /* Local state, with anything newer from another machine folded in. */
  function loadMerged(){
    return load().then(function(v){
      return syncPull().then(function(remote){
        if(!remote){
          if(v.clips.length) syncPush(v.clips).catch(function(){});   // seed sync
          return v;
        }
        if(remote.t > (v.syncT || 0)){
          v.clips = remote.clips;
          v.syncT = remote.t;
          v.adopted = true;
          return new Promise(function(r){
            chrome.storage.local.set({ clips: v.clips, syncT: v.syncT }, function(){ r(v); });
          });
        }
        return v;
      }).catch(function(){ return v; });
    });
  }

  return { SITE:SITE, REPO_JSON:REPO_JSON, normalize:normalize, fetchRepo:fetchRepo, toJSON:toJSON,
           parseTime:parseTime, fmt:fmt, videoId:videoId, watchUrl:watchUrl,
           encodeClips:encodeClips, decodeClips:decodeClips, shareUrl:shareUrl,
           fromShareUrl:fromShareUrl, load:load, save:save,
           loadMerged:loadMerged, syncPush:syncPush, syncPull:syncPull };
})();

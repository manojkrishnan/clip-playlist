/* Shared helpers, loaded by both the content script and the popup. */

var CP = (function(){

  var SITE = 'https://manojkrishnan.github.io/clip-playlist/';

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

  /* --- storage ---------------------------------------------------------- */
  var DEFAULT = { clips: [], pb: { active:false, idx:0, loop:false, handoff:false } };

  function load(){
    return new Promise(function(res){
      chrome.storage.local.get(DEFAULT, function(v){
        v.clips = Array.isArray(v.clips) ? v.clips : [];
        v.pb = v.pb || { active:false, idx:0, loop:false };
        res(v);
      });
    });
  }
  function save(patch){
    return new Promise(function(res){ chrome.storage.local.set(patch, res); });
  }

  return { SITE:SITE, parseTime:parseTime, fmt:fmt, videoId:videoId, watchUrl:watchUrl,
           encodeClips:encodeClips, decodeClips:decodeClips, shareUrl:shareUrl,
           fromShareUrl:fromShareUrl, load:load, save:save };
})();

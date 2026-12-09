var state = { clips: [], pb: { active:false, idx:0, loop:false } };
var $ = function(id){ return document.getElementById(id); };

function note(msg, cls){
  var n = $('note');
  n.textContent = msg || '';
  n.className = 'note' + (cls ? ' ' + cls : '');
}

function render(){
  $('count').textContent = state.clips.length ? state.clips.length + ' clips' : '';
  $('play').disabled = !state.clips.length;
  $('copy').disabled = !state.clips.length;
  $('empty').style.display = state.clips.length ? 'none' : 'block';
  var list = $('list');
  list.innerHTML = '';
  state.clips.forEach(function(c, i){
    var li = document.createElement('li');
    li.innerHTML = '<span class="n"></span><div class="m"><b></b><span></span></div>';
    li.querySelector('.n').textContent = i + 1;
    li.querySelector('b').textContent = c.title || c.id;
    li.querySelector('.m span').textContent = CP.fmt(c.start) + ' → ' + (c.end != null ? CP.fmt(c.end) : 'end');
    li.querySelector('.m').style.cursor = 'pointer';
    li.querySelector('.m').addEventListener('click', function(){ startAt(i); });
    var x = document.createElement('button');
    x.textContent = '✕'; x.title = 'Remove';
    x.addEventListener('click', function(e){
      e.stopPropagation();
      state.clips.splice(i, 1);
      if(state.pb.idx > i) state.pb.idx--;
      CP.save({ clips: state.clips, pb: state.pb }).then(render);
    });
    li.appendChild(x);
    list.appendChild(li);
  });
}

function startAt(i){
  if(!state.clips.length) return;
  state.pb.active = true;
  state.pb.idx = i;
  CP.save({ pb: state.pb }).then(function(){
    var url = CP.watchUrl(state.clips[i]);
    chrome.tabs.query({ active:true, currentWindow:true }, function(tabs){
      var t = tabs && tabs[0];
      if(t && t.id != null) chrome.tabs.update(t.id, { url: url }, function(){ window.close(); });
      else chrome.tabs.create({ url: url }, function(){ window.close(); });
    });
  });
}

$('play').addEventListener('click', function(){ startAt(0); });

$('copy').addEventListener('click', function(){
  var url = CP.shareUrl(state.clips);
  navigator.clipboard.writeText(url).then(function(){
    note('Link copied — ' + url.length + ' characters.', 'good');
  }).catch(function(){ note('Could not reach the clipboard.', 'bad'); });
});

$('open').addEventListener('click', function(){
  chrome.tabs.create({ url: state.clips.length ? CP.shareUrl(state.clips) : CP.SITE });
});

$('impBtn').addEventListener('click', function(){
  var v = $('imp').value.trim();
  if(!v){ note('Paste a link first.', 'bad'); return; }
  var c = CP.fromShareUrl(v);
  if(!c){ note('That link has no playlist in it.', 'bad'); return; }
  state.clips = c;
  state.pb = { active:false, idx:0, loop:false };
  CP.save({ clips: state.clips, pb: state.pb }).then(function(){
    $('imp').value = '';
    note('Imported ' + c.length + ' clips.', 'good');
    render();
  });
});

$('clear').addEventListener('click', function(){
  state.clips = [];
  state.pb = { active:false, idx:0, loop:false };
  CP.save({ clips: state.clips, pb: state.pb }).then(function(){ note('Cleared.', ''); render(); });
});

$('repoLoad').addEventListener('click', function(){
  var b = this;
  b.disabled = true;
  note('Fetching playlist.json…', '');
  CP.fetchRepo().then(function(clips){
    state.clips = clips;
    state.pb = { active:false, idx:0, loop:false, handoff:false };
    return CP.save({ clips: state.clips, pb: state.pb }).then(function(){
      note('Loaded ' + clips.length + ' clips from the repo.', 'good');
      render();
    });
  }).catch(function(e){
    note(String(e.message || e), 'bad');
  }).then(function(){ b.disabled = false; });
});

$('repoCopy').addEventListener('click', function(){
  var text = CP.toJSON(state.clips);
  navigator.clipboard.writeText(text).then(function(){
    note('JSON copied. Paste it into playlist.json and commit.', 'good');
  }).catch(function(){ note('Could not reach the clipboard.', 'bad'); });
});

CP.loadMerged().then(function(v){
  state = v;
  render();
  if(v.adopted) note('Picked up ' + v.clips.length + ' clips from another device.', 'good');
});

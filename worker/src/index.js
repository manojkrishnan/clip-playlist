/* Shared playlists for Clip Playlist.
 *
 * Anyone holding a room's link can read it and append clips — that is the
 * feature. Removing and reordering require the owner key, which only the
 * creator's browser keeps, so a guest cannot quietly delete other people's
 * clips. Room ids are unguessable; there are no accounts.
 */

const MAX_CLIPS   = 300;
const MAX_TITLE   = 200;
const MAX_SECONDS = 86400 * 2;      // sanity bound, not a real limit
const ID_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';   // no look-alike characters

function rid(n){
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  let s = '';
  for(const x of b) s += ID_ALPHABET[x % ID_ALPHABET.length];
  return s;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Owner-Key',
  'Access-Control-Max-Age': '86400'
};
const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS, ...extra }
  });
const fail = (status, msg) => json({ error: msg }, status);

/* ---- validation: everything from a client is hostile until proven otherwise ---- */
function cleanClip(raw){
  if(!raw || typeof raw !== 'object') return 'not an object';
  const video = String(raw.video || raw.id || '');
  if(!/^[A-Za-z0-9_-]{11}$/.test(video)) return 'bad video id';

  let start = Number(raw.start);
  if(!isFinite(start) || start < 0 || start > MAX_SECONDS) start = 0;

  let end = raw.end == null || raw.end === '' ? null : Number(raw.end);
  if(end != null && (!isFinite(end) || end <= start || end > MAX_SECONDS)) end = null;

  let title = raw.title == null ? null : String(raw.title).trim().slice(0, MAX_TITLE);
  if(title === '') title = null;

  return { video, start, end, title };
}

const rowToClip = r => ({ cid: r.cid, id: r.video, start: r.start_s, end: r.end_s, title: r.title });

async function listClips(env, room){
  const { results } = await env.DB
    .prepare('SELECT cid, video, start_s, end_s, title FROM clips WHERE room = ? ORDER BY pos, cid')
    .bind(room).all();
  return (results || []).map(rowToClip);
}
const getRoom = (env, id) =>
  env.DB.prepare('SELECT id, version, name FROM rooms WHERE id = ?').bind(id).first();

async function ownerOk(env, id, key){
  if(!key) return false;
  const r = await env.DB.prepare('SELECT owner_key FROM rooms WHERE id = ?').bind(id).first();
  return !!r && r.owner_key === key;
}

export default {
  async fetch(request, env){
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean);
    const method = request.method;

    if(method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if(parts.length === 0) return json({ ok: true, service: 'clip-playlist-rooms' });
    if(parts[0] !== 'room') return fail(404, 'not found');

    /* POST /room — create one */
    if(parts.length === 1 && method === 'POST'){
      let body = {};
      try{ body = await request.json(); }catch(e){}
      const id = rid(10), ownerKey = rid(32);
      const name = body.name ? String(body.name).trim().slice(0, 80) : null;
      await env.DB.prepare('INSERT INTO rooms (id, owner_key, name, version, created) VALUES (?, ?, ?, 0, ?)')
        .bind(id, ownerKey, name, Date.now()).run();

      const seed = Array.isArray(body.clips) ? body.clips.slice(0, MAX_CLIPS) : [];
      if(seed.length){
        const stmts = [];
        seed.forEach((raw, i) => {
          const c = cleanClip(raw);
          if(typeof c === 'string') return;
          stmts.push(env.DB.prepare(
            'INSERT INTO clips (room, video, start_s, end_s, title, pos, created) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).bind(id, c.video, c.start, c.end, c.title, i + 1, Date.now()));
        });
        if(stmts.length){
          stmts.push(env.DB.prepare('UPDATE rooms SET version = version + 1 WHERE id = ?').bind(id));
          await env.DB.batch(stmts);
        }
      }
      const room = await getRoom(env, id);
      return json({ room: id, ownerKey, version: room.version, clips: await listClips(env, id) }, 201);
    }

    const id = parts[1];
    if(!id || !/^[a-z2-9]{6,32}$/.test(id)) return fail(400, 'bad room id');

    /* GET /room/:id[?v=N] — poll; 204 when nothing changed */
    if(parts.length === 2 && method === 'GET'){
      const room = await getRoom(env, id);
      if(!room) return fail(404, 'no such room');
      const since = url.searchParams.get('v');
      if(since !== null && String(room.version) === since)
        return new Response(null, { status: 204, headers: { ...CORS, 'Cache-Control': 'no-store' } });
      return json({ room: id, name: room.name, version: room.version, clips: await listClips(env, id) });
    }

    /* POST /room/:id/clips — anyone with the link may append */
    if(parts.length === 3 && parts[2] === 'clips' && method === 'POST'){
      const room = await getRoom(env, id);
      if(!room) return fail(404, 'no such room');

      let body;
      try{ body = await request.json(); }catch(e){ return fail(400, 'body must be JSON'); }
      const c = cleanClip(body);
      if(typeof c === 'string') return fail(400, c);

      const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM clips WHERE room = ?').bind(id).first();
      if(n && n.n >= MAX_CLIPS) return fail(409, 'this playlist is full (' + MAX_CLIPS + ' clips)');

      /* position computed inside the INSERT, so simultaneous appends cannot collide */
      await env.DB.batch([
        env.DB.prepare(
          'INSERT INTO clips (room, video, start_s, end_s, title, pos, created) ' +
          'SELECT ?, ?, ?, ?, ?, COALESCE(MAX(pos), 0) + 1, ? FROM clips WHERE room = ?'
        ).bind(id, c.video, c.start, c.end, c.title, Date.now(), id),
        env.DB.prepare('UPDATE rooms SET version = version + 1 WHERE id = ?').bind(id)
      ]);
      const room2 = await getRoom(env, id);
      return json({ version: room2.version, clips: await listClips(env, id) }, 201);
    }

    /* DELETE /room/:id/clips/:cid — owner only */
    if(parts.length === 4 && parts[2] === 'clips' && method === 'DELETE'){
      if(!await ownerOk(env, id, request.headers.get('X-Owner-Key')))
        return fail(403, 'only whoever created this playlist can remove clips');
      const cid = parseInt(parts[3], 10);
      if(!isFinite(cid)) return fail(400, 'bad clip id');
      await env.DB.batch([
        env.DB.prepare('DELETE FROM clips WHERE room = ? AND cid = ?').bind(id, cid),
        env.DB.prepare('UPDATE rooms SET version = version + 1 WHERE id = ?').bind(id)
      ]);
      const room = await getRoom(env, id);
      return json({ version: room.version, clips: await listClips(env, id) });
    }

    /* POST /room/:id/order — owner only; body { cids: [...] } */
    if(parts.length === 3 && parts[2] === 'order' && method === 'POST'){
      if(!await ownerOk(env, id, request.headers.get('X-Owner-Key')))
        return fail(403, 'only whoever created this playlist can reorder it');
      let body;
      try{ body = await request.json(); }catch(e){ return fail(400, 'body must be JSON'); }
      if(!Array.isArray(body.cids)) return fail(400, 'cids must be an array');
      const stmts = body.cids.slice(0, MAX_CLIPS).map((cid, i) =>
        env.DB.prepare('UPDATE clips SET pos = ? WHERE room = ? AND cid = ?').bind(i + 1, id, parseInt(cid, 10)));
      stmts.push(env.DB.prepare('UPDATE rooms SET version = version + 1 WHERE id = ?').bind(id));
      await env.DB.batch(stmts);
      const room = await getRoom(env, id);
      return json({ version: room.version, clips: await listClips(env, id) });
    }

    return fail(404, 'not found');
  }
};

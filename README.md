# Clip Playlist

Build a playlist of YouTube videos where each entry plays only a chosen
timestamp range, then share the whole playlist as a single link.

YouTube used to support per-video start and end times in playlists and
removed it; the `startAt` / `endAt` fields in the Data API v3 are
deprecated and ignored. This is a standalone replacement.

**Live:** https://manojkrishnan.github.io/clip-playlist/

## Using it

1. Paste a YouTube link — the video loads in the player right away.
2. Scrub to where the clip should begin and press **Use now** beside Start.
3. Scrub to the end and press **Use now** beside End. Leave it blank to
   play through to the end of the video.
4. Press **Add to playlist**.

The video stays loaded after adding, so several clips can be cut from one
long video without re-pasting the link. The label is filled in from the
video's own title and can be overwritten.

**Copy share link** encodes the entire playlist into the URL fragment, so
the link *is* the playlist. There is no server and no account; a recipient
can add their own clips and copy a fresh link back.

Keys: `k` play/pause · `n` next · `p` previous · `[` set start · `]` set end.

Times accept `1:23`, `1:02:03`, `83`, `83s` or `1m23s`.

## Chrome extension

`extension/` holds a companion Chrome extension that plays the same
playlists on youtube.com itself, which is the only way to play videos whose
owners disabled embedding. It shares this link format, so playlists move
between the two. See `extension/README.md`.

## Bulk entry

The playlist panel has a text mode, one clip per line:

```
https://youtu.be/dQw4w9WgXcQ 0:43-1:12 The good bit
dQw4w9WgXcQ 2:00 2:30 Second pass
https://youtu.be/9bZkp7q19f0 1:05-1:40
```

Bare 11-character video ids, `youtu.be`, `/shorts/` and `/live/` links all
parse. Pipe-delimited lines (`id | start | end | label`) work too, as does
a pasted JSON array.

## Notes

- Single file, no build step, no dependencies beyond YouTube's IFrame
  Player API. Opening `index.html` from disk works, though a real origin
  (`python3 -m http.server`) is more reliable.
- Built mobile-first: 16px inputs so iOS does not zoom on focus, 46px tap
  targets, no hover-only controls, and the start/end buttons sit directly
  under the video so you can see what you are trimming.
- **Videos whose owners disabled playback on other sites cannot play in
  any embedded player, including this one.** Such clips are flagged
  `not embeddable` in the playlist and skipped during playback; the arrow
  button on the row opens them on YouTube at the right timestamp. The only
  tools that can play these are browser extensions that run on
  youtube.com itself, where the embedding restriction does not apply —
  there is one in `extension/` of this repo.
- Each person's additions live in their own browser. Two people editing
  from the same link produces two divergent links.

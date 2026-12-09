# Clip Playlist — Chrome extension

Plays a playlist of YouTube clips **on youtube.com itself**, so videos whose
owners disabled embedding still work. The web version uses an embedded
player, which those videos refuse to load; this one drives YouTube's own
player on its own site, where the restriction does not apply.

## Install

Chrome blocks installing extensions from outside the Web Store unless you
load them yourself, which takes about thirty seconds:

1. Unzip the folder somewhere you will not delete it — the extension is
   loaded from that path, not copied.
2. Go to `chrome://extensions`
3. Turn on **Developer mode** (top right)
4. Click **Load unpacked** and select the unzipped folder

Works the same in Edge, Brave and Arc. Chrome shows a "disable developer
mode extensions" prompt on some restarts; dismissing it leaves the
extension installed.

## Using it

Open any YouTube video and a panel appears on the right.

- **Clip this video** — press **Now** beside Start, then beside End as the
  video plays, then **Add clip**. The label is taken from the video title.
- **Play playlist** — plays every clip in order. When the next clip is in
  the same video it seeks instead of reloading the page, so cutting many
  ranges out of one long stream plays back seamlessly.
- The panel collapses with the **–** button and stays collapsed.
- The toolbar icon opens a popup with the same playlist, an **Import**
  field, and **Copy link**.

## Editing a clip

The pencil on a playlist row loads that clip's start and end into the
fields. Scrub, press **Now**, then **Save changes**. If the clip belongs to
a different video, the extension opens that video first and keeps the edit
in progress, so **Now** always refers to the right footage.

## Backup and other machines

Two layers, deliberately different in character.

**Chrome sync (automatic).** Every change to the clip list is mirrored into
`chrome.storage.sync`, which Chrome replicates to any machine signed into
the same Google account. Install the extension on a second laptop and the
playlist is simply there. Nothing to click.

The mirror is last-write-wins: two machines edited at once will not merge,
the later write replaces the earlier. It is also a mirror, not a history —
a deletion propagates everywhere, which is what the git copy is for.

Sync caps items at 8KB, so the playlist is stored as the compact
share-link encoding split into 7KB chunks, and the whole store at 100KB,
which is far more than the 300-clip ceiling needs. If a write is ever
rejected, the local copy is still correct and the extension carries on.

## Moving to another machine

`playlist.json` in the repo root is the copy that survives a new laptop.

- **Copy JSON** in the popup puts the current playlist on your clipboard;
  paste it into `playlist.json` and commit.
- **Load from repo** on any machine fetches that file and replaces the local
  playlist.

The extension reads it from the Pages site rather than the GitHub API, which
is why it asks for host access to `manojkrishnan.github.io`. Pages caches for
a few minutes, so a load immediately after a commit may return the previous
version; the request is already cache-busted, but the CDN edge is not.

## Sharing, and the web version

Both halves use the same link format, so a playlist moves between them:

- **Copy link** in the popup produces a
  `manojkrishnan.github.io/clip-playlist/#p1=…` link.
- Paste any such link into the popup's **Import** field to load it here.

Use the web version for sharing with people who have not installed
anything; use the extension when a video blocks embedding, or when you want
to build a playlist while browsing YouTube normally.

## How it works

`content.js` runs on youtube.com, finds the `<video>` element, seeks to the
clip's start, and watches `timeupdate` until the end time, then moves to the
next clip. Enforcement pauses while an ad is showing, since `currentTime`
then belongs to the ad rather than the video. State lives in
`chrome.storage.local`; there is no server and no analytics, and the
extension requests only `storage` plus host access to `www.youtube.com`.

## Limits

- Age-restricted videos requiring sign-in behave however they do for your
  account; the extension does not change that.
- YouTube redesigns its player periodically. If playback stops being
  trimmed, the `video` selector in `content.js` is the thing to check.
- Clip boundaries are enforced by polling at 4 Hz plus `timeupdate`, so an
  end time can overshoot by a fraction of a second.

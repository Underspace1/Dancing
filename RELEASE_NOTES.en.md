## What's new

**3.17.2: tournament overlay keys in game**
- Keys show again when you press them: they are read on every tosu message (much more often than before) and timed in real time, instead of following the map time that only arrives every ~150 ms.
- Even a very short press, released before tosu sees it held, shows up thanks to the key counter.
- "Launch in game" turns key reading back on in tosu if it was off.

**3.17.1: much lighter in-game overlay**
- The tournament overlay no longer redraws the whole screen: each piece (top bar, leaderboard, keys…) has its own small area, so 3 to 4 times fewer pixels are copied into osu! each frame (even fewer at 1440p, 4K or ultrawide).
- New **In-game performance** setting in "In-game overlay": Light (30 frames/s, lighter drawing, lowest latency), Balanced (60 frames/s, default) or Smooth (120 frames/s).
- Style and performance changes apply in game within a few seconds, with no restart.

**3.17.0: in-game overlay driven live from Dancing!**
- **Live in game**: moving, resizing, showing or hiding an overlay in "In-game overlay" applies right away in osu!, with no restart.
- **Canva-style alignment**: overlays snap to the edges and centers of other overlays and of the screen, with pink guides (hold Alt to move freely). Buttons align left, center, right, top, middle or bottom, and arrow keys nudge by one pixel (Shift: 10 px).
- **Fits your screen**: the layout made in Dancing! is adapted to your screen resolution (1366×768, 1440p, 4K…).
- **Install and place in one click**: from the catalog opened in "In-game overlay", an overlay is installed and placed in game right away.
- **Lighter on osu!**: the Dancing! overlay is capped at 60 frames per second, draws nothing outside a play, and separate pieces no longer listen to tosu's fastest data stream unless they need it.
- A hidden overlay stays hidden when tosu restarts.

**3.16.1: in-game tournament overlay, continued**
- No more doubled overlay: the same overlay can no longer be placed twice, and the full tournament overlay and its separate pieces no longer show together. Existing layouts are cleaned up automatically.
- The full tournament overlay now fills the whole osu! screen on its own, with no size or scale to set (in windowed mode, shrink its window in the tosu editor).
- The In-game overlay editor shows placed overlays again, animated with the selected replay.
- Combo and pp are no longer cut off in their separate piece when the combo is long.

**3.16.0: in-game tournament overlay fits your screen**
- The tournament overlay follows your real screen size (1366×768, 1440p, 4K, ultrawide…): each piece sticks to its edge (leaderboard left, keys right, top bar up, combo down), with no empty bars or stretching, and stays sharp on high-density screens.
- No more flickering: the overlay no longer clears during brief tosu state changes, and the health bar no longer jumps between scales.
- **Separate pieces**: top bar, combo and pp, hit error bar, leaderboard, graph and keys also exist as small standalone overlays. In In-game overlay → "Use separate pieces", then move and resize each one wherever you want.

**3.15.1: in-game overlay fixed**
- Fixes the in-game overlay not showing on PCs with two graphics cards ("opening NT shared texture" error): on launch, Dancing! sets Windows so osu! and the tosu overlay use the same, high-performance card. Restart osu! once after updating.
- Fixes the in-game tournament overlay staying empty since 3.11 (a file of the new styles was not copied into tosu).
- Imported widgets get their data even when their page has no <head> tag.

**3.15.0: renders for your Show You Osu profile**
- From your profile setup on **osushow.online**, pick a replay and an overlay: Dancing! opens, you accept, and the video (720p) lands on your profile by itself.
- Nothing starts without your approval, and your settings (quality, overlay, chosen section) stay the same.

**3.14.0: import osu! lazer maps and skins**
- lazer players can finally render their replays: in the setup, **"Import lazer maps and skins"** reads the lazer database and rebuilds Songs and Skins folders danser can read.
- No extra disk space: files are links to lazer's own (copied only if Dancing! is on another drive). Maps pending deletion are skipped.
- Running the import again only adds new maps. lazer can stay open during the import.
- Without osu! stable, the lazer exported replays folder is filled in automatically too.

**3.13.0: automatic osu! folder detection**
- New **Auto-detect** button in the setup (first launch and folder icon): finds osu! stable through Windows (installation, .osz file association) and on every drive, including a moved maps folder (osu!'s BeatmapDirectory setting).
- **osu! lazer** is detected too (data folder, even moved): its exported replays show in the list. lazer keeps its maps and skins in a database danser cannot read: Dancing! uses the osu! stable ones when installed, and tells you otherwise.
- When the setup opens, Dancing! shows what it found and fills in missing folders, without touching the ones you already picked.

**3.12.0: your osu! account and score sharing**
- **Sign in with osu!** (More tab → My osu! account): official sign-in, Dancing! never sees your password.
- **My scores**: your recent and best scores with map, mods, accuracy and pp; one click downloads the replay when osu! kept it, ready to render.
- **Share** a video: a dancing.click/s/… link shows the score card (map, player, grade, pp, accuracy, combo) and the YouTube video. The YouTube link is filled in automatically when you published from Dancing!. Nothing is stored on a server: everything is in the link.
- The osu! application callback URL is now http://127.0.0.1:24070/api/osu/callback (the leaderboard keeps working).

**3.11.0: three new overlay styles**
- Three new presets with their own drawing (not just other colors), from the top bar to the leaderboard: **Broadcast** (slanted navy and gold plates, scorebug in the middle), **Clean** (minimal: no panels, hairlines, big numbers) and **Capsule** (rounded glass capsules, health as a ring around the portrait).
- Pick the drawing style and its accent color under "Customize"; the in-game tournament overlay follows the selected preset too.

**3.10.2: AI-made widgets work**
- Dancing! data now loads before an imported widget's own scripts: AI-made widgets that use window.dancing as soon as they load now show up and animate correctly.

**3.10.1: richer AI widgets**
- The "Create widgets with an AI" prompt now asks for a real art direction: signature motifs, at least three visual layers, entry, idle and gameplay reaction animations, and a list of things to avoid so you no longer get plain rectangles.
- 8 detailed art directions: osu!lazer Pulse, Cyber HUD, neo-brutalist, Y2K chrome, manga, esports broadcast, aurora glass, arcade CRT.
- The 20 suggested widgets have richer descriptions (keys that press down, circular gauge, combo milestone banners…).

**3.10.0: skins for mania, taiko and catch, faster start-up, AI widgets**
- osu!mania, osu!taiko and osu!catch now use the osu! skin selected in the Skin tab, in the preview and in the video: notes, long notes, keys, judgements and hit position (skin.ini) in mania; don / kat circles in taiko; fruits, droplets, bananas and catcher in catch. A switch brings back the Dancing! style.
- Fixes mania / taiko / catch videos with no music when the tosu widget engine was not installed: music is now decoded by ffmpeg.
- Fixes mania / taiko / catch renders failing ("source width is 0") when the danser profile had no resolution.
- Faster start-up with many replays: the list is cached, only new replays are read, and only their header.
- Import a widget: new "Create widgets with an AI" panel: pick a theme (osu!lazer, osu!stable, glass, neon, minimal, tournament, pastel) and up to 20 widgets, copy the prompt for ChatGPT or Claude, then import the files you get.
- Imported widgets now also receive hit errors (UR bars) and key states (key overlays).

**3.9.3: editor export and clips fixed**
- Fixes "no decoder found for: aac" when exporting from the video editor and clips: an ffmpeg that cannot read AAC, MP3, Vorbis, H.264 or H.265 is never used anymore. Dancing! uses a full ffmpeg instead (already installed on the PC, or downloaded once).

**3.9.2: rendering fixed with reduced ffmpeg builds**
- Fixes the "Unrecognized option 'safe'" failure at the end of a render. Some danser installs ship a very reduced ffmpeg that cannot join the video pieces or encode AAC audio.
- Dancing! now checks that ffmpeg before each render. If it is incomplete, it uses a full ffmpeg already installed on the PC, or downloads one once (100 to 200 MB, kept in the Dancing! folder). This also applies to clips, previews and the video editor.

**3.9.1: render fix**
- Fixes the "Requested output format 'mpegts' is not known" render failure: with some danser versions, the bundled ffmpeg cannot write .ts slices. Dancing! now checks what that ffmpeg supports and picks another format (MKV, NUT or MP4) when needed.

**3.9.0: smoother editing**
- Drag and drop: drop your videos, images and music straight into the editor, or drag a video or a text from the library to the right spot on the timeline.
- Right-click a clip, a track or the ruler: split, duplicate, copy and paste, extend to the end, normal speed, delete.
- Markers (M key) on the ruler: click to jump there, clips snap to them.
- Export window: file name, resolution (Full HD or HD), 60 or 30 frames per second, fast, standard or high quality.
- Autosave indicator in the editor bar, J / K / L shortcuts.

**3.8.1: vertical format fixed**
- Switching an edit to 9:16 (TikTok) or 1:1 no longer crops the video: it is shown in full, over a blurred background. "Fill (cropped)" is still available under Framing for each clip.
- An added video automatically gets the right framing for its shape and the edit's format.

**3.8.0: full-screen video editor**
- The editor opens full screen: the window maximizes by itself, with Minimize / Maximize buttons in the editor bar, and true full screen (F11).
- Reworked timeline: the mouse wheel zooms around the pointer, Shift+wheel scrolls, zoom slider, "Fit to window" button (Shift+Z), a ruler that adapts to the zoom level.
- Video thumbnails inside clips and music waveforms, right on the timeline.
- Tracks: mute, hide, lock (the export follows these settings).
- New tools: delete left / right of the playhead (Q / W), duplicate (Ctrl+D), copy and paste (Ctrl+C / Ctrl+V), toggleable snapping (N) that also snaps clip ends and music.
- Inspector in collapsible sections: color filters (Black and white, Vivid, Soft, Punchy, Dark), brightness, contrast, saturation; quick speeds 0.5× to 2×; precise rotation, opacity and position for texts and images; text weight and shadow.
- Preview: guides (thirds and safe area, G key), mouse wheel on a selected text or image to resize it, center snapping.
- Keyboard shortcut list (? key).

**3.7.4: faster start-up**
- Dancing! opens much faster: the splash screen connects immediately, and the heavy parts (drawing engine, video composition, studio) are only loaded when you use them.
- The "The server is taking a while to start… (is Node.js installed?)" message should no longer appear: Node.js ships with Dancing!, nothing to install.
- Preset links are registered with Windows after the app opens, without slowing down the launch.

**3.7.3: cleaner interface**
- New interface font (Geist), easier to read and more neutral than the previous one, with lighter text.
- Cleaner Studio theme: no more glows, animated shine or bounce effects; neutral icons in the top bar; sharper corners.
- Shorter help texts throughout the app, in French and English.
- Solid progress bar, search field labelled for screen readers, app icon.

**3.7.2: Replay Analyzer and Relax**
- Relax replays are no longer counted as full of mistakes: the game clicks for you, so the analysis looks at where your cursor was. Remaining misses are explained (cursor outside the circle, arrived too late).
- Autopilot replays are judged on your key presses only.


**3.7.1: sturdier rendering**
- No more renders stopping with "node stopped": a part of the render that crashes is restarted on its own, with less work in parallel.
- The number of parallel renders adapts to the PC's free memory.
- If a render fails, the message says why (memory, crash) and what to do. Dancing! no longer closes on an unexpected error (details in data/crash.log).

**VS mode**
- New "VS" button at the top of the app: put several replays of the same map head to head (up to 10).
- Ranking, score, accuracy and combo curves over the map, a podium, and the story of the VS: every overtake, who led the longest.
- "Render the VS": a video with every cursor on the same map, each in its own colour, with the live ranking (1v1, showcase, eliminated on combo break…).

**osu!taiko and osu!catch**
- Taiko and catch replays show up in the library (TAIKO and CATCH tags), with a live preview and video export.
- Taiko: a drum that lights up on every hit, don and kat notes, big notes, drumrolls, swells, GREAT / OK / MISS judgements and an error bar.
- Catch: fruits, droplets, tiny droplets and bananas, a running catcher, red trail on hyperdash, fruits stacked on the plate.
- Native maps or converted from osu!standard. Intro, results screen and widgets work too.

**Preset sharing**
- "Share this preset" (Style tab): a link that opens the preset straight in Dancing!, or a .dancing file to send.
- Double-clicking a .dancing file (or dropping it into the app) imports it, custom widgets included. Your username, rank and avatar are never shared.

**Publish to YouTube and TikTok**
- "Publish" button under each video: title, description and tags suggested from the replay.
- YouTube: uploads straight to your channel. TikTok: the video lands in your TikTok inbox so you can finish posting.
- Everyone connects their own (free) developer app, with a step-by-step guide in the window.

**Editing studio**
- Editing tab → "Open the studio": a real multitrack editor, several replays back to back.
- Cuts, transitions (fade, slide, wipe, circle, zoom…), animated text, images and logos, music, speed, framing, zoom and Ken Burns.
- Export 16:9 (YouTube), 9:16 (TikTok) or square. Undo / redo, keyboard shortcuts, autosave.

**English interface**
- More → Appearance → Language: French or English. English is picked automatically when Windows isn't in French.

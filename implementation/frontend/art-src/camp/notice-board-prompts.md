# Notice board art brief (M05)

The camp's "Notices" destination (the inbox) is a roadside notice board. It needs one source sheet with two sprites: idle and lit. The lit state shows while the viewer has anything waiting (requests or unread news), the same way the shrine glows for new visions.

- Spot: `x 150, y 250`, left of the steward's wagon. Sprite about **30 px wide and 40 px tall** (the placeholder is 30 x 40; keep the bounding box identical in both states).
- Source sheet `notice-board.png`, sidecar `notice-board.json` (already in this folder): sprites `notice-board` then `notice-board-lit`, left to right.
- Flat magenta `#ff00ff` background, no ground shadow, no text, at least 60 source pixels of magenta between the two.
- Wood uses the `wood` ramp, paper the `canvas` ramp, pins and the lantern frame `brass`, the lantern flame and wax seal `fire`. The cyan `glow` ramp is reserved for the waystone, so do not use it.

## Prompt (ChatGPT, 3:2 or 1:1)

> True pixel art on a strict pixel grid, no anti-aliasing, no gradients, classic 16-bit RPG look with about 24 colours. A flat magenta (#ff00ff) background with no ground shadow and no text. Two copies of the same small prop side by side with a wide gap between them: a rustic wooden roadside notice board for a night campsite, seen from the front. Two sturdy posts, a small pitched plank roof, a wooden board with a few pinned paper notes at slightly different angles (scribbled lines only, no readable letters), brass pins, one note with a red wax seal, and a small brass lantern hook on the right post. Left copy, idle: the notes are dull parchment and the lantern is unlit. Right copy, lit: identical silhouette and board, but the lantern hangs lit with a warm orange-gold flame, and one fresh bright parchment note with a red seal is pinned on top, slightly overlapping the others, so the board reads as having new news. Same bounding box for both. Weathered brown wood, warm orange firelight from the left, deep hue-shifted shadows. Same visual style as a night campsite on a forest planet.

## Delivery

Delivered 2026-12-20: `notice-board.png` is built with `npm run art:build` (sidecar scale 0.058, giving a 44 x 33 idle and a 46 x 33 lit sprite; the glow makes the lit one two pixels wider, so the draw plan centres both on the idle width). The scene draws the lit board while Notices has anything waiting. The 30 x 40 size in the brief above was a guess; the sheet came out wider than tall.

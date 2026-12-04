# The owner's recordings of boopis, 4 December 2026: frame analysis

Both recordings: 2880x1800 at 60 fps, the real app on the owner's Linux machine. The frame numbers are the recording's own.
Method: per-frame difference by region, decimated unique frames, and a vertical cross-correlation of the scrolled content.

## 003710: opening and closing the bot panel from the title pill (a bot's chat, bot "sage")

- Across the whole recording the screen changes only every 33–67 ms (15–30 fps), even while only the pointer moves.
- Opening (the click lands at about n=171):
  - n=171: the title pill jumps left to its new centre in one frame. The conversation column and its empty-state line re-centre, and the header's right-hand buttons disappear.
  - n=171–180: about 170 ms where the panel's area stays blank.
  - n=181: the whole panel appears in one frame, with no slide and no fade.
  - n=188: the panel jumps once more and the header buttons return.
- Closing (n=280–284) is the same in reverse; the title jumps at n=280.
- Causes, with file:line: `motion-audit-1204.md`, section A.

## 003924: scrolling Settings › General

- The scroll position changes on 143 of 2399 frames. While scrolling it updates every 6–8 frames (100–130 ms), so about 8–10 fps, in jumps of about 40–240 px.
- There is a fade at the bottom edge and never one at the top.
- Causes: `motion-audit-1204.md`, section E. The page is a scroller under a static bottom-only `mask-image` (`dialog.css:34-36`). It is not a `.ui-scroll`, so it never gets the top flag. Every `.ui-scroll` in the app is masked too (`scroll.css:55-78`).

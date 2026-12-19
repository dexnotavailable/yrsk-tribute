# To ‘You’ · shoreline

This is an original offline shot. The browser plays a single muted loop or shows the matching still. It never runs the simulation. Keep the title, switch and booking link out of the render; the replaceable lettering lives in `web/src/poster/ShoreTitle.tsx`.

## Render

Run from the repository root. The tested setup is Blender 5.1.2 with Cycles CUDA, Python 3.13 with NumPy 2.5.1 and ModernGL 5.13.0, desktop OpenGL 4.3 and FFmpeg/FFprobe with x264 and WebP. Use a fresh local output directory outside Git; allow at least 4 GB for the simulation. The Blender script starts a new scene and must run in its own background process.

```powershell
$plate = Join-Path $env:TEMP 'shore-plate'
$cache = Join-Path $env:TEMP 'shore-cache'
blender --background --factory-startup --python-exit-code 1 --python art/shore/shore.py -- $plate 2550
python art/shore/tide.py $plate $cache --bake
python art/shore/tide.py $plate $cache --frame 364 --output web/public/shore/tide.webp
python art/shore/tide.py $plate $cache --frame 364 --portrait --output web/public/shore/tide-portrait.webp
python art/shore/tide.py $plate $cache --output web/public/shore/tide.mp4
python art/shore/tide.py $plate $cache --portrait --output web/public/shore/tide-portrait.mp4
```

- **Camera and props.** `shore.py` saves the editable Cycles scene, a 58 mm beauty pass and a linear elevation mask. The folded letter, fountain-pen lettering, wax seal and ribbon are geometry inside the glass. The lens is focused on the bottle; keep it out of any added smear pass.
- **Tide.** `surf.comp` integrates shallow-water flow on sloping terrain with a submerged bottle footprint. `drift.comp` carries foam, wetness and residual bubbles. One cycle settles the flow before capture. Changing the bottle pose means updating the footprint and rebaking.
- **Finishing.** `grade.frag` separates whitewater from sparse foam lace and outputs flow and wetness. `paint.frag` layers dry-brush pigments and shell chips over sand, and stretches fast-moving water along its local velocity on selected frames. `optics.frag` protects the glass from background blur. Desktop is 2560 × 1440, portrait 1260 × 2240.
- **Timing.** The solver caches 384 frames at 24 fps. Both videos start on frame 364 and use every second drawing for a 16-second, 12 fps loop. Use `--cadence 24` for a comparison or `--frame 96` for an individual smear drawing. Match each still to frame 364.
- **Review.** Check both MP4s through a full loop and the poster-to-playback transition. Test portrait, landscape, reduced motion, blocked video and a direct programme link. Use only synthetic preview bookings. Never publish simulation caches, reference files or account data.

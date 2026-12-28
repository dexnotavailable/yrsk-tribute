# To ‘You’ · shoreline

This is an original offline shot. The browser plays a single muted loop or shows the matching still. It never runs the simulation. Keep the title, switch and booking link out of the render; the replaceable lettering lives in `web/src/poster/ShoreTitle.tsx`.

## Render

Run from the repository root. The tested setup is Blender 5.1.2 with Cycles CUDA, Python 3.13 with NumPy 2.5.1 and ModernGL 5.13.0, desktop OpenGL 4.3 and FFmpeg/FFprobe with x264 and WebP. Use a fresh local output directory outside Git; allow at least 4 GB for the simulation. The Blender script starts a new scene and must run in its own background process.

```powershell
$plate = Join-Path $env:TEMP 'shore-plate'
$cache = Join-Path $env:TEMP 'shore-cache'
blender --background --factory-startup --python-exit-code 1 --python art/shore/shore.py -- $plate 2550
python art/shore/tide.py $plate $cache --bake
python art/shore/tide.py $plate $cache --frame 455 --output web/public/shore/tide.webp
python art/shore/tide.py $plate $cache --frame 455 --portrait --output web/public/shore/tide-portrait.webp
python art/shore/tide.py $plate $cache --output web/public/shore/tide.mp4
python art/shore/tide.py $plate $cache --portrait --output web/public/shore/tide-portrait.mp4
```

- **Camera and props.** `shore.py` saves the editable Cycles scene, a 58 mm beauty pass and `relief.png` (red: elevation, green: cork, blue: bottle). Keep the stopper out of the moving glass reflections. The letter, lettering, seal and ribbon are geometry inside the glass.
- **Tide.** `surf.comp` integrates shallow-water flow against the submerged footprint, not the camera silhouette. `drift.comp` transports foam, current displacement and bubble density. Two cycles settle the flow before capture. `tide.py` measures the waterline across the slope, interpolates across the bottle and smooths along the beach and across the loop boundary. Changing the bottle pose or either compute shader requires a fresh bake.
- **Water direction.** In `grade.frag`, the travelling swell rolls down the beach into three different breaks. The foam fans split at the bottle, throwing droplets and spreading ripple arcs. The retreating edge samples the earlier waterline to leave torn ribbons of bubbles. The contact cues in `impactFoam` use seconds on the solver clock, before the start-frame offset; retime them if changing the wave period.
- **Finishing.** Grain belongs in sand shading, never in the coordinates sampling water depth. `tide.py` combines three shutter samples for each displayed frame. `paint.frag` adds tapered brush drag proportional to flow without single-frame accents. `optics.frag` protects the glass from background blur.
- **Timing.** Render all 480 frames at 30 fps, starting on frame 455, for a 16-second loop. Desktop is 2560 × 1440, portrait 1260 × 2240. Both posters use the first displayed frame. Inspect the receding edge and compare consecutive frames through the seam after compression.
- **Review.** Check both MP4s through a full loop and the poster-to-playback transition. Test portrait, landscape, reduced motion, blocked video and a direct programme link. Use only synthetic preview bookings. Never publish simulation caches, reference files or account data.

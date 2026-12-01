"""Cut a short loopable piece from a long piano recording (step: export).

Run:
  uv run python web/scripts/cut-music.py INPUT.mp3 OUTPUT.m4a --start 1129.62 --end 1329.25

Cut used for the placeholder: 1129.62-1329.25 s (18:49.6-22:09.3) of
piano-cover-placeholder.mp3, chosen between two silences found with
ffmpeg silencedetect noise=-45dB d=1.0. 20 ms fade-in, 1.2 s fade-out,
AAC 96k stereo 44.1 kHz, faststart, no metadata, no cover art.
No audio lives in this script. Needs only ffmpeg on PATH (no Python packages).
"""
import argparse, subprocess

p = argparse.ArgumentParser()
p.add_argument("input"); p.add_argument("output")
p.add_argument("--start", type=float, required=True)
p.add_argument("--end", type=float, required=True)
p.add_argument("--fade-in", type=float, default=0.02)
p.add_argument("--fade-out", type=float, default=1.2)
a = p.parse_args()
dur = a.end - a.start
af = f"afade=t=in:st=0:d={a.fade_in},afade=t=out:st={dur - a.fade_out:.3f}:d={a.fade_out}"
subprocess.run([
    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
    "-ss", f"{a.start:.3f}", "-t", f"{dur:.3f}", "-i", a.input,
    "-map", "0:a:0", "-vn", "-map_metadata", "-1", "-af", af,
    "-ac", "2", "-ar", "44100", "-c:a", "aac", "-b:a", "96k",
    "-fflags", "+bitexact", "-flags:a", "+bitexact", "-movflags", "+faststart", a.output], check=True)
print("wrote", a.output)

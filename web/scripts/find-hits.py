"""Find the moments where notes land in a short audio cut (decode, onsets, bands, thin, write JSON).

Run:
  uv run --with librosa --with soundfile python web/scripts/find-hits.py INPUT.m4a OUTPUT.hits.json \
      --source "placeholder piano cover, cut 1129.62-1329.25 of the original"

Cut used for the placeholder: 1129.62-1329.25 s of the original recording (see cut-music.py).
The input is decoded back with ffmpeg first (22.05 kHz mono WAV in the temp dir, deleted after)
so times match what a browser plays. Needs ffmpeg on PATH. No audio is stored in this script.
Output: {"version":1,"source":...,"duration":s,"bands":12,"hits":[[t,s,b],...]}
"""
import argparse, json, os, subprocess, tempfile
import numpy as np, librosa

p = argparse.ArgumentParser()
p.add_argument("input"); p.add_argument("output")
p.add_argument("--source", default="placeholder piano cover")
p.add_argument("--keep", type=float, default=0.62, help="fraction of strongest onsets kept")
p.add_argument("--same-band-ms", type=float, default=90)
p.add_argument("--cluster-ms", type=float, default=30)
p.add_argument("--max-cluster", type=int, default=3)
p.add_argument("--wav-out", default=None, help="keep the decoded WAV here")
a = p.parse_args()

SR, HOP, NB = 22050, 256, 12
wav = a.wav_out or os.path.join(tempfile.gettempdir(), "hits-decode.wav")
subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", a.input,
                "-vn", "-ac", "1", "-ar", str(SR), wav], check=True)
y, _ = librosa.load(wav, sr=SR, mono=True)
if not a.wav_out: os.remove(wav)
duration = len(y) / SR

# constant-Q magnitude in dB, 7 octaves from C2 (piano range that carries the tune)
C = np.abs(librosa.cqt(y, sr=SR, hop_length=HOP, fmin=librosa.note_to_hz("C2"),
                       n_bins=84, bins_per_octave=12))
L = librosa.amplitude_to_db(C, ref=np.max, top_db=80.0)
flux = np.maximum(0.0, np.diff(L, axis=1, prepend=L[:, :1]))   # positive flux per bin
env = flux.sum(axis=0)

pk = librosa.onset.onset_detect(onset_envelope=env, sr=SR, hop_length=HOP, backtrack=False)
strength_raw = env[pk]

# pitch bin where the energy rose most at each onset (smoothed over 3 semitones)
peakbin = []
for f in pk:
    seg = flux[:, max(0, f - 1):f + 2].sum(axis=1)
    peakbin.append(int(np.convolve(seg, np.ones(3), mode="same").argmax()))
peakbin = np.array(peakbin)
# 12 contiguous bands, edges at quantiles of that distribution so each band is used about equally
edges = [0]
for k in range(1, NB):
    edges.append(max(int(np.quantile(peakbin, k / NB)), edges[-1] + 1))
edges.append(C.shape[0])
hits = [[float(f * HOP / SR), float(s), int(min(np.searchsorted(edges, pb, side="right") - 1, NB - 1))]
        for f, s, pb in zip(pk, strength_raw, peakbin)]

hits = np.array(hits)
norm = np.percentile(hits[:, 1], 98)
hits[:, 1] = np.clip(hits[:, 1] / norm, 0, 1)

# thin: weak ones out, then greedy by strength with same-band gap and cluster limit
thr = np.percentile(hits[:, 1], (1 - a.keep) * 100)
cand = hits[hits[:, 1] >= thr]
cand = cand[np.argsort(-cand[:, 1])]
kept = []
for t, s, b in cand:
    ok = True; near = 0
    for t2, s2, b2 in kept:
        dt = abs(t - t2) * 1000
        if b2 == b and dt < a.same_band_ms: ok = False; break
        if dt < a.cluster_ms: near += 1
    if ok and near < a.max_cluster:
        kept.append((t, s, b))
kept.sort()
kept = [h for h in kept if h[0] <= duration]

out = {"version": 1, "source": a.source, "duration": round(duration, 3), "bands": NB,
       "hits": [[round(t, 3), round(float(s), 2), int(b)] for t, s, b in kept]}
with open(a.output, "w", encoding="utf8") as f:
    json.dump(out, f, separators=(",", ":"))
n = len(kept)
print(f"duration {duration:.3f}s, raw onsets {len(hits)}, kept {n}, {n / duration:.2f} hits/s")
print("band usage", np.bincount([int(h[2]) for h in kept], minlength=NB).tolist(), "edges(bins from C2)", edges)

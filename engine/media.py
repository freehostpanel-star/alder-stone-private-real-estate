"""Small ffmpeg and audio helpers. Music bed comes from Reel Engine by ScaleDen Media."""
import subprocess, wave
import numpy as np

SR, FPS, W, H = 48000, 30, 1080, 1920


def ff(*args):
    r = subprocess.run(["ffmpeg", "-y", "-v", "error", *map(str, args)], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError("ffmpeg failed: " + r.stderr.strip()[-600:])


def duration(p):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                                capture_output=True, text=True, check=True).stdout.strip())


def load(path):
    """Any audio file as float stereo at SR, shape (n, 2)."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)


def save(path, x):
    x = np.asarray(x, float)
    if x.ndim == 1:
        x = np.stack([x, x], 1)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def fit(x, seconds):
    n = int(round(seconds * SR))
    return x[:n] if len(x) >= n else np.concatenate([x, np.zeros((n - len(x), 2))])


def db(x):
    return 20 * np.log10(np.sqrt(np.mean(np.square(x))) + 1e-9) if len(x) else -180.0


def trim_silence(src, dst):
    ff("-i", src, "-af", "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03,areverse,"
       "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.08,areverse", "-ar", SR, "-ac", "1", dst)


def envelope(x, seconds):
    """Loudness per video frame, 0..1. Drives the glow in the template."""
    hop = SR // FPS; m = x.mean(1); n = max(1, len(m) // hop)
    rms = np.sqrt((m[:n * hop].reshape(n, hop) ** 2).mean(1)); rms /= np.percentile(rms, 98) + 1e-6
    return [round(float(v), 3) for v in np.clip(np.convolve(rms, np.ones(3) / 3, "same"), 0, 1)]


def music_bed(D, seed=11):
    """Original generated track: pads, bass, soft kick. No samples, so no licence needed."""
    rng = np.random.default_rng(seed); n = int(SR * D); L, R = np.zeros(n), np.zeros(n)
    beat = 60 / (98 + seed % 13); bar = 4 * beat; key = 2 ** ((seed % 7 - 3) / 12)

    def add(sig, start, gl=1.0, gr=1.0):
        s = int(start * SR)
        if 0 <= s < n:
            e = min(n, s + len(sig)); L[s:e] += sig[:e - s] * gl; R[s:e] += sig[:e - s] * gr
    chords = [[174.61, 207.65, 261.63], [138.59, 174.61, 207.65], [207.65, 261.63, 311.13], [155.56, 196.0, 233.08]]
    bass = [43.65, 34.65, 51.91, 38.89]
    for i in range(int(np.ceil(D / bar)) + 1):
        t = np.arange(int(bar * SR)) / SR; env = np.minimum(1, t / .6) * np.clip((bar - t) / .4, 0, 1)
        pad = .022 * env * sum(np.sin(2 * np.pi * f * key * d * t + rng.random() * 6) for f in chords[i % 4] for d in (.997, 1, 1.003))
        add(pad, i * bar, 1, .85); add(np.roll(pad, 900), i * bar, .85, 1)
        if i >= 1:
            b = np.arange(int(beat * .9 * SR)) / SR
            for k in range(4):
                add(.2 * np.sin(4 * np.pi * bass[i % 4] * key * b) * np.exp(-b * 2.5), i * bar + k * beat)
        if i >= 2:
            a = np.arange(int(.25 * SR)) / SR
            for k in range(8):
                add(.05 * np.sin(4 * np.pi * chords[i % 4][k % 3] * key * a) * np.exp(-a * 14), i * bar + k * beat / 2,
                    .7 if k % 2 else 1, 1 if k % 2 else .7)
    for k in range(int(D / beat) + 1):
        if k >= 4:
            t = np.arange(int(.4 * SR)) / SR
            add(.5 * np.sin(2 * np.pi * np.cumsum(45 + 110 * np.exp(-t * 35)) / SR) * np.exp(-t * 8), k * beat)
        if k >= 2:
            h = int(.04 * SR); add(.04 * np.diff(rng.standard_normal(h), prepend=0) * np.exp(-np.arange(h) / SR * 90), (k + .5) * beat)
    x = np.stack([L, R], 1); fade = min(n, int(1.5 * SR)); x[-fade:] *= np.linspace(1, 0, fade)[:, None]
    x = np.tanh(x * 1.3)
    return x / (np.abs(x).max() + 1e-9) * .9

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


def film_bed(D, drop, seed=3):
    """Original generated track for a film reel: quiet and dark first, opens on `drop` seconds. No samples, so no licence needed."""
    rng = np.random.default_rng(seed); n = int(SR * D); dry, wet = np.zeros((n, 2)), np.zeros((n, 2))
    beat = drop / 16; bar = 4 * beat

    def add(to, sig, start, pan=0.0):
        s = int(start * SR); e = min(n, s + len(sig))
        if 0 <= s < n: to[s:e] += np.stack([sig[:e - s] * (1 - max(0, pan)), sig[:e - s] * (1 + min(0, pan))], 1)
    chords = [[220.0, 261.63, 329.63, 493.88], [174.61, 220.0, 261.63, 329.63], [130.81, 196.0, 261.63, 329.63], [196.0, 246.94, 293.66, 440.0]]
    bass = [55.0, 43.65, 65.41, 49.0]
    for i in range(int(np.ceil(D / bar)) + 1):
        c = chords[i % 4]; on = i * bar >= drop - .01; t = np.arange(int((bar + .8) * SR)) / SR
        env = np.minimum(1, t / .7) * np.clip((bar + .8 - t) / .8, 0, 1)
        for j, f in enumerate(c):                              # warm pad: soft saw, few overtones before the drop, more after
            top = 7 if on else 3
            for d, pan in ((.996, -.5), (1.004, .5)):
                add(wet, .02 * env * sum(np.sin(2 * np.pi * f * d * k * t + rng.random() * 6) / k ** 1.5 for k in range(1, top + 1)), i * bar, pan)
        if i >= 1:
            b = np.arange(int(bar * SR)) / SR
            add(dry, (.17 if on else .1) * np.tanh(1.6 * np.sin(2 * np.pi * bass[i % 4] * b)) * np.minimum(1, b / .02) * np.clip((bar - b) / .15, 0, 1), i * bar)
        p = np.arange(int(1.1 * SR)) / SR
        for k, note in enumerate((0, 2, 3, 1, 2, 3, 0, 2)):     # felt keys
            if on or k % 4 == 0:
                f = c[note] * 2; add(wet, (.055 if on else .04) * np.exp(-p * 5) * np.minimum(1, p / .006) * (np.sin(2 * np.pi * f * p) + .3 * np.sin(4 * np.pi * f * p) * np.exp(-p * 6)), i * bar + k * beat / 2, .35 if k % 2 else -.35)
        if on:
            q = np.arange(int(.45 * SR)) / SR
            for k in range(4): add(dry, .36 * np.sin(2 * np.pi * np.cumsum(44 + 85 * np.exp(-q * 30)) / SR) * np.exp(-q * 7), i * bar + k * beat)
            h = np.diff(rng.standard_normal(int(.06 * SR)), prepend=0) * np.exp(-np.arange(int(.06 * SR)) / SR * 70)
            for k in range(8): add(dry, h * (.028 if k % 2 else .012), i * bar + k * beat / 2, .25)
    m = int(1.9 * SR); r = np.stack([np.convolve(rng.standard_normal(m), np.ones(14) / 14, "same") * np.exp(-np.arange(m) / SR * 3.4) for _ in range(2)], 1); r /= np.sqrt((r ** 2).sum(0))
    size = 1 << int(np.ceil(np.log2(n + m))); room = np.fft.irfft(np.fft.rfft(wet, size, 0) * np.fft.rfft(r, size, 0), size, 0)[:n]
    x = dry + wet * .8 + room * .55; f = min(n, int(1.2 * SR)); x[-f:] *= np.linspace(1, 0, f)[:, None]
    x = np.tanh(x * 1.2); return x / (np.abs(x).max() + 1e-9) * .9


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

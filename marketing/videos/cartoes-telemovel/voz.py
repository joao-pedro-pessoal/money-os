"""Penny's voice: speaks the `say` lines of a video in anuncios.py, one file per line, to ../vozes/<video>/.

  KOKORO_DIR=/folder python3 voz.py penny-apresenta-voz

Runs on this computer; nothing is sent anywhere. Needs kokoro-onnx and soundfile (pip), ffmpeg, and
in KOKORO_DIR the two files of https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
(kokoro-v1.0.onnx and voices-v1.0.bin). compose.py only needs the files this leaves.
"""
import os
import subprocess
import sys

import numpy as np
import soundfile
from kokoro_onnx import Kokoro

from anuncios import VIDEOS

HERE = os.path.dirname(os.path.abspath(__file__))
KOKORO = os.environ['KOKORO_DIR']
VOICE, SPEED, HIGHER = 'am_puck', 0.92, 1.2     # a small coin: the voice is raised by this much, at the same pace


def speak(engine, text, out, speed=SPEED):
    sound, rate = engine.create(text, voice=VOICE, speed=speed, lang='en-us')
    loud = np.flatnonzero(np.abs(sound) > 0.01)
    sound = sound[max(0, loud[0] - rate // 50):loud[-1] + rate // 12]
    raised = f'asetrate={round(rate * HIGHER)},aresample=48000,atempo={1 / HIGHER:.4f}'
    tidy = 'highpass=f=110,acompressor=threshold=-20dB:ratio=2.5:attack=5:release=80,afade=t=in:d=0.01'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(rate), '-ac', '1', '-i', '-', '-af', f'{raised},{tidy}', '-ar', '48000', out],
                   input=sound.astype(np.float32).tobytes(), check=True)
    made, _ = soundfile.read(out)
    made = made * min(0.16 / np.sqrt(np.mean(made[np.abs(made) > 0.01] ** 2)), 0.89 / np.abs(made).max())      # every line as loud as the others
    soundfile.write(out, made, 48000, subtype='PCM_16')
    return len(made) / 48000


def main():
    engine = Kokoro(os.path.join(KOKORO, 'kokoro-v1.0.onnx'), os.path.join(KOKORO, 'voices-v1.0.bin'))
    for name in sys.argv[1:]:
        folder = os.path.join(HERE, '..', 'vozes', name)
        os.makedirs(folder, exist_ok=True)
        for part, (_, text, *speed) in VIDEOS[name]['say'].items():
            print(f'{part}: {speak(engine, text, os.path.join(folder, f"{part}.wav"), *speed):.2f} s  {text}')


if __name__ == '__main__':
    main()

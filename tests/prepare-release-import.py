"""Prepare temporary chart-import fixtures on the test runner."""
from pathlib import Path
import subprocess
import sys
import wave


REFERENCE = 'https://raw.githubusercontent.com/7aGiven/Phigros_Resource/f4540e2070bf2424218d473a0352f6f717ceba70'
SONGS = {
    'STARGAZERS.proxime.0': ('EZ', 'HD', 'IN', 'AT'),
    'OMG.DopamnevszEnsEn.0': ('EZ', 'HD', 'IN'),
    'InvertedWorld.ARForest.0': ('AT',),
}


def prepare(root):
    for song, tiers in SONGS.items():
        directory = root / song
        directory.mkdir(parents=True, exist_ok=True)
        for tier in tiers:
            filename = f'{tier}.json'
            subprocess.run(['curl', '--fail', '--location', '--silent', '--show-error',
                            '--retry', '3', '--max-time', '90', '--output', str(directory / filename),
                            f'{REFERENCE}/{song}/{filename}'], check=True)
        # Each song has its own audio hash. Generated PCM exercises decoding and timing.
        with wave.open(str(directory / 'test.wav'), 'wb') as audio:
            rate = 8000
            audio.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
            audio.writeframes(b'\0\0' * rate * (240 + len(song)))


if __name__ == '__main__':
    prepare(Path(sys.argv[1]))

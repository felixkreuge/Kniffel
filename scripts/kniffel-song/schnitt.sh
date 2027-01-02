#!/usr/bin/env bash
# Lizenziertes Lied als Kniffel-Song einsetzen: 12 Sekunden ausschneiden, Superbass drauf, laut machen.
#   scripts/kniffel-song/schnitt.sh lied.mp4 [startsekunde=12] [zielordner=src/assets/song]
set -euo pipefail
IN=$1; START=${2:-12}; OUT=${3:-src/assets/song}
cut() { # Name, Bass in dB
  # Tiefen anheben, dazu Obertöne aus dem Bass für kleine Handy-Boxen, dann Lautheit + Begrenzer
  ffmpeg -y -loglevel error -ss "$START" -t 12 -i "$IN" -vn -filter_complex "
    [0:a]aresample=44100,aformat=channel_layouts=stereo,asplit[a][b];
    [a]bass=g=$2:f=95:w=0.7[main];
    [b]lowpass=f=130,volume=12dB,asoftclip=type=tanh,bandpass=f=260:width_type=q:w=0.6,volume=-9dB[punch];
    [main][punch]amix=inputs=2:normalize=0,volume=-1dB,alimiter=limit=0.84:attack=3:release=60:level=false,
    afade=t=in:d=0.01,afade=t=out:st=11.5:d=0.5[out]" -map "[out]" -map_metadata -1 -b:a 160k "$OUT/$1.mp3"
}
cut kracher 8
cut kracher6 11

# Vocal screen (YAMNet) and audio measurements for Gemini tracks; feeds scripts/ingest-gemini.mjs.
# Setup: pip install tensorflow tf_keras librosa; fetch YAMNet from tensorflow/models (research/audioset/yamnet)
# and weights from https://storage.googleapis.com/audioset/yamnet.h5 into $YAMNET_DIR.
# Usage: analyze.py <stage_dir> <out.json>  -- vocal screen (YAMNet) + audio features per MP3
import sys, os, json, numpy as np, librosa, csv
MODELS = os.environ.get('YAMNET_DIR', 'models/yamnet')  # yamnet.py, params.py, features.py, yamnet.h5, yamnet_class_map.csv
sys.path.insert(0, MODELS)
import params as yp, yamnet as ym
P = yp.Params()
model = ym.yamnet_frames_model(P); model.load_weights(os.path.join(MODELS, 'yamnet.h5'))
names = [r['display_name'] for r in csv.DictReader(open(os.path.join(MODELS, 'yamnet_class_map.csv')))]
VOC = [i for i, n in enumerate(names) if n in ('Speech','Singing','Choir','Male singing','Female singing','Child singing','Synthetic singing','Rapping','Humming','Yodeling','Chant','Mantra','Vocal music','A capella','Narration, monologue','Male speech, man speaking','Female speech, woman speaking','Child speech, kid speaking','Conversation','Whispering','Beatboxing')]
stage, out = sys.argv[1], sys.argv[2]
res = json.load(open(out)) if os.path.exists(out) else {}
for st in sorted(os.listdir(stage)):
    for f in sorted(os.listdir(f'{stage}/{st}')):
        key = f'{st}/{f}'
        if key in res: continue
        p = f'{stage}/{st}/{f}'
        y16, _ = librosa.load(p, sr=16000, mono=True)
        scores, _, _ = model(y16.astype(np.float32))
        s = scores.numpy()
        v = s[:, VOC].max(axis=1)
        top = np.argsort(-s[:, VOC].mean(axis=0))[:3]
        y, sr = librosa.load(p, sr=22050, mono=True)
        dur = len(y) / sr
        rms = librosa.feature.rms(y=y)[0]
        db = 20 * np.log10(np.maximum(rms, 1e-6))
        H, Pp = librosa.effects.hpss(y)
        perc = float(np.sum(Pp**2) / (np.sum(H**2) + np.sum(Pp**2) + 1e-9))
        onset_env = librosa.onset.onset_strength(y=y, sr=sr)
        tempo, beats = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr)
        pulse = float(np.mean(librosa.beat.plp(onset_envelope=onset_env, sr=sr)))
        onsets = librosa.onset.onset_detect(onset_envelope=onset_env, sr=sr)
        cent = librosa.feature.spectral_centroid(y=y, sr=sr)[0]
        chroma = librosa.feature.chroma_cqt(y=H, sr=sr, hop_length=2048)
        chroma_flux = float(np.mean(np.abs(np.diff(chroma, axis=1))))
        win = int(10 * sr / 512)
        seg = [np.mean(db[i:i+win]) for i in range(0, len(db) - win, win)] or [np.mean(db)]
        res[key] = dict(dur=round(dur, 1), vocalFrac=round(float(np.mean(v > 0.3)), 3), vocalMax=round(float(v.max()), 3),
            vocalTop=[names[VOC[i]] for i in top], loud=round(float(np.mean(db)), 2), perc=round(perc, 3),
            tempo=round(float(np.atleast_1d(tempo)[0]), 1), pulse=round(pulse, 3), onsetRate=round(len(onsets) / dur, 3),
            centroid=round(float(np.mean(cent)), 1), chromaFlux=round(chroma_flux, 4), loudVar=round(float(np.std(seg)), 2))
        print(key, res[key]['vocalFrac'], res[key]['tempo'], flush=True)
        json.dump(res, open(out, 'w'))

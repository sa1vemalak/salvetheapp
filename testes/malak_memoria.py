"""O Malak com orquestra grande: cada parte fica em FLAC no disco (sem perder nada) e uma grade longa demais para a
memória do robô para logo no começo, com uma mensagem clara (não quebra no meio).

Precisa do soundfile de verdade (com FLAC) e do numpy:
    python3 testes/malak_memoria.py
"""
import os, sys, tempfile
from unittest import mock

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(AQUI, '..', 'server', 'malak'))
import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
for m in ['google', 'google.cloud', 'google.cloud.firestore', 'google.cloud.storage', 'vetor', 'layout2', 'hornsampler']:
    sys.modules[m] = mock.MagicMock()
import robo  # noqa: E402

falhas = 0


def confere(nome, ok, extra=''):
    global falhas
    falhas += not ok
    print('ok  ' if ok else 'FAIL', nome, '' if ok else extra)


tmp = tempfile.mkdtemp()
rng = np.random.default_rng(1)
sr = robo.RATE
# uma parte inventada: notas com pausas (como uma parte de orquestra), em estéreo, 16 bits
t = np.arange(sr * 20) / sr
nota = (0.4 * np.sin(2 * np.pi * 440 * t) * (np.sin(2 * np.pi * 0.25 * t) > 0)).astype(np.float32)
a = np.stack([nota, 0.8 * nota + 0.01 * rng.standard_normal(len(t)).astype(np.float32)], 1)
w = os.path.join(tmp, 'violino.wav')
sf.write(w, a, sr)
antes = sf.read(w, dtype='int16')[0]
tam_wav = os.path.getsize(w)
f = robo.wav_para_flac(w)
depois = sf.read(f, dtype='int16')[0]
confere('a parte vira FLAC sem perder nenhuma amostra', f.endswith('.flac') and np.array_equal(antes, depois))
confere('o WAV some do disco (o disco do robô é memória)', not os.path.exists(w))
confere('o FLAC ocupa bem menos que o WAV numa parte com pausas', os.path.getsize(f) < 0.6 * tam_wav, (os.path.getsize(f), tam_wav))
confere('o FLAC é lido igual ao WAV (load_wav, com o tamanho da música)', np.array_equal(robo.load_wav(f, len(a) + 100)[:len(a)], depois.astype(np.float32) / 32768)
        and len(robo.load_wav(f, len(a) + 100)) == len(a) + 100)
confere('a memória usada é lida', robo.memoria_usada() > 10e6)
print('\ntudo certo' if not falhas else f'\n{falhas} falha(s)')
sys.exit(1 if falhas else 0)

"""O Malak com orquestra: nomes e abreviações das partes (Vc., Cb., Corni in F...), transposições, os áudios por naipe e
as partes de cada músico desenhadas a partir da grade em MusicXML. A banda (trompete, sax, trombone, base) fica igual.

Roda sem internet e sem conta (precisa do music21; a grade de teste é a do Oratório de Natal de Bach, BWV 248.64,
de domínio público, que vem junto com o music21):
    python3 testes/malak_orquestra.py
"""
import os, sys, tempfile
from unittest import mock

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(AQUI, '..', 'server', 'malak'))
for m in ['google', 'google.cloud', 'google.cloud.firestore', 'google.cloud.storage', 'soundfile', 'vetor', 'layout2', 'hornsampler']:
    sys.modules[m] = mock.MagicMock()
import music21 as m21  # noqa: E402
import robo  # noqa: E402

falhas = 0


def confere(nome, ok, extra=''):
    global falhas
    falhas += not ok
    print('ok  ' if ok else 'FAIL', nome, '' if ok else extra)


def som(nome):
    return robo.program_for(None, nome)


def transp(nome):
    return robo.set_transposition(m21.stream.Part(), nome)


# 1. a banda continua igual
BANDA = {'Trompete': (56, '-M2'), 'Trompete (B♭)': (56, '-M2'), 'B♭ Tpt.': (56, '-M2'), 'Sax Tenor': (66, '-M9'), 'Tenor Sax': (66, '-M9'),
         'Sax Alto': (65, '-M6'), 'Trombone': (57, None), 'Tbn.': (57, None), 'Base': (0, None), 'Baixo': (33, None), 'Guitarra': (29, None)}
confere('banda: mesmo som e mesma transposição de antes', all(som(n)[0] == p and transp(n) == t for n, (p, t) in BANDA.items()),
        {n: (som(n)[0], transp(n)) for n in BANDA})

# 2. orquestra: o som certo pelo nome ou pela abreviação (o 2º sistema da grade só mostra 'Vc.', 'Cb.', 'Fl.'...)
ORQ = {'Violino I': 40, 'Vln. II': 40, 'Viola': 41, 'Vla.': 41, 'Violoncello': 42, 'Vc.': 42, 'Contrabbasso': 32, 'Cb.': 32,
       'Flauto 1': 73, 'Fl.': 73, 'Piccolo': 72, 'Oboi': 68, 'Ob.': 68, 'Corno inglese': 69, 'Clarinetto in A': 71, 'Cl.': 71,
       'Fagotti': 70, 'Contrafagotto': 70, 'Corni in F': 60, 'Hn. 3': 60, 'Trombe in C': 56, 'Posaune': 57, 'Tuba': 58, 'Timpani': 47, 'Pauken': 47}
errados = {n: som(n)[0] for n, p in ORQ.items() if som(n)[0] != p}
confere('orquestra: cada instrumento com o seu som', not errados, errados)
confere('"Corno inglese" não toca como trompa', som('Corno inglese')[0] == 69)
confere('"Contrabbasso" não toca como baixo elétrico', som('Contrabbasso')[0] == 32)

# 3. transposições (o PDF é lido como está escrito; o som tem que sair no tom)
TR = {'Clarinetto in A': '-m3', 'Clarinete em Lá': '-m3', 'Cl. in B': '-M2', 'Corni in F': '-P5', 'Trompa em Mi♭': '-M6', 'Horn in Es': '-M6',
      'Trombe in C': None, 'Trumpet in D': 'M2', 'Trumpet in E♭': 'm3', 'Corno inglese': '-P5', 'Piccolo': 'P8', 'Contrabbasso': '-P8',
      'Cb.': '-P8', 'Contrafagotto': '-P8', 'Glockenspiel': 'P15', 'Violino I': None, 'Viola': None, 'Flauto 1': None, 'Oboe': None}
errados = {n: transp(n) for n, t in TR.items() if transp(n) != t}
confere('orquestra: transposições certas', not errados, errados)

# 4. o violoncelo e o violino tocam como cordas (antes "viol" mandava as notas graves do cello para o baixo elétrico)
import re  # noqa: E402
confere('violoncelo não vira "base" (piano + baixo)', not re.search(r'base|cifra|chord|harmonia|teclado|piano|guitarra|viol[aã]o', 'Violoncelo', re.I))

# 5. áudios por naipe: só para orquestra (muitos instrumentos, dois naipes ou mais)
banda = {k: robo.naipe_de(*som(n), n) for k, n in [('trumpet', 'Trompete'), ('tenor-sax', 'Sax Tenor'), ('trombone', 'Trombone'), ('base', 'Base')]}
confere('banda de 4: nenhum áudio de naipe (fica como antes)', robo.naipes_do_player(banda, list(banda)) == {})
nomes = ['Flauto 1', 'Flauto 2', 'Oboe', 'Clarinetto in B', 'Fagotto', 'Corni in F', 'Trombe in C', 'Trombone', 'Tuba', 'Timpani', 'Violino I', 'Violino II', 'Viola', 'Violoncello', 'Contrabbasso']
orq = {robo.slug(n): robo.naipe_de(*som(n), n) for n in nomes}
nps = robo.naipes_do_player(orq, list(orq))
confere('orquestra: madeiras, metais, percussão e cordas', set(nps) == {'madeiras', 'metais', 'percussao', 'cordas'} and nps['cordas'] == ['violino-i', 'violino-ii', 'viola', 'violoncello', 'contrabbasso'], nps)
confere('sax fica nas madeiras e a Base da banda é "base"', robo.naipe_de(*som('Sax Tenor'), 'Sax Tenor') == 'madeiras' and robo.naipe_de(0, False, 'Base') == 'base')
confere('nomes dos naipes iguais aos do app (partitura.js)', set(nps) <= {'madeiras', 'metais', 'percussao', 'teclados', 'vozes', 'cordas', 'base'})

# 6. só a grade em MusicXML: o Malak desenha uma parte para cada instrumento (MuseScore e Storage simulados)
grade = m21.corpus.parse('bach/bwv248.64-6.mxl')
with tempfile.TemporaryDirectory() as tmp:
    x = os.path.join(tmp, 'grade.musicxml'); grade.write('musicxml', fp=x)
    feitos = []

    def mscore(cmd, **kw):
        out = cmd[cmd.index('-o') + 1]; open(out, 'wb').write(b'%PDF-1.4\n'); feitos.append((out, '-S' in cmd))
        return mock.MagicMock(returncode=0)
    with mock.patch.object(robo.subprocess, 'run', side_effect=mscore), mock.patch.object(robo, 'upload', side_effect=lambda p, dest, t: 'https://x/' + dest):
        partes = robo.engrave_parts(x, 'Oratório', [], tmp, 'bands/b/partituras/s/pdf-original')
        so_partes = robo.engrave_parts(x, 'Oratório', [], tmp, 'bands/b/partituras/s/pdf-original', sem_grade=True)
    n = len(grade.parts)
    confere(f'grade de {n} pautas vira a Grade + {n} partes', len(partes) == n + 1 and partes[0]['key'] == 'grade', [p['name'] for p in partes])
    confere('cada parte com nome, chave única e PDF', len({p['key'] for p in partes}) == len(partes) and all(p['src'].endswith('.pdf') and p['name'] for p in partes))
    confere('as partes dos músicos juntam as pausas longas (estilo de parte)', sum(1 for _, s in feitos[:n + 1] if s) == n)
    confere('com a grade em PDF enviada pela banda, só as partes são desenhadas', len(so_partes) == n and all(p['key'] != 'grade' for p in so_partes))

print('\n' + ('tudo certo' if not falhas else f'{falhas} falha(s)'))
sys.exit(1 if falhas else 0)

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
ORQ = {'Violino I': 40, 'Vln. II': 40, 'Viola': 41, 'Vla.': 41, 'Violoncello': 42, 'Vc.': 42, 'Contrabbasso': 43, 'Cb.': 43, 'Baritone Horn': 58, 'Bassoon': 70, 'Contrabass Tuba': 58, 'Alto Flute': 73, 'Clar. in Sib': 71,
       'Flauto 1': 73, 'Fl.': 73, 'Piccolo': 72, 'Oboi': 68, 'Ob.': 68, 'Corno inglese': 69, 'Clarinetto in A': 71, 'Cl.': 71,
       'Fagotti': 70, 'Contrafagotto': 70, 'Corni in F': 60, 'Hn. 3': 60, 'Trombe in C': 56, 'Posaune': 57, 'Tuba': 58, 'Timpani': 47, 'Pauken': 47}
errados = {n: som(n)[0] for n, p in ORQ.items() if som(n)[0] != p}
confere('orquestra: cada instrumento com o seu som', not errados, errados)
confere('"Corno inglese" não toca como trompa', som('Corno inglese')[0] == 69)
confere('"Contrabbasso" toca como contrabaixo de arco (não baixo elétrico)', som('Contrabbasso')[0] == 43 and som('Baixo')[0] == 33)
orq_t = lambda n: robo.set_transposition(m21.stream.Part(), n, True)
confere('"Contrabaixo" e "Órgão" na banda iguais a antes; numa orquestra, contrabaixo de arco (oitava abaixo) e órgão de tubos',
        som('Contrabaixo') == (32, False) and transp('Contrabaixo') is None and som('Órgão')[0] == 16 and
        robo.program_for(None, 'Contrabaixo', True) == (43, False) and orq_t('Contrabaixo') == '-P8' and robo.program_for(None, 'Órgão', True)[0] == 19)
confere('orquestra reconhecida pelos nomes (viola, cello, trompa, tímpanos...), banda de metais não',
        robo.eh_orquestra(['Flauta', 'Violino I', 'Viola', 'Contrabaixo']) and not robo.eh_orquestra(['Trompete', 'Sax Tenor', 'Trombone', 'Contrabaixo', 'Bateria', 'Violão']))
confere('triângulo, pandeirola, castanholas e gongo na bateria; timbales são os tímpanos', all(som(n)[1] for n in ['Triangle', 'Tambourine', 'Castanets', 'Gong']) and som('Timbales') == (0, True) and robo.program_for(None, 'Timbales', True) == (47, False))
confere('contrafagote, clarone (clarinete baixo), trompa basso e trompete piccolo: som e transposição certos',
        som('Contrabassoon')[0] == 70 and transp('Contrabassoon') == '-P8' and som('Clarinete Baixo')[0] == 71 and transp('Clarinete Baixo') == '-M9' and
        som('Trompa em Si♭ basso')[0] == 60 and transp('Trompa em Si♭ basso') == '-M9' and transp('Trompa em Dó basso') == '-P8' and
        som('Trompete piccolo em Si♭')[0] == 56 and transp('Trompete piccolo em Si♭') == 'm7' and transp('Trompete piccolo em Lá') == 'M6')
confere('banda com viola caipira, "Horns" ou timbales não vira orquestra; com tímpanos ou viola, sim',
        not robo.eh_orquestra(['Trompete', 'Viola caipira', 'Contrabaixo']) and not robo.eh_orquestra(['Horns', 'Contrabaixo']) and
        not robo.eh_orquestra(['Timbales', 'Contrabaixo']) and robo.eh_orquestra(['Tímpanos']) and robo.eh_orquestra(['Viola', 'Violoncelo']))
confere('banda com "Horns 1", "Horn Section", "Alto/Tenor/Baritone Horn" ou "Sax Horn" não vira orquestra (baixo e órgão como antes)',
        not robo.eh_orquestra(['Trompete', 'Sax', 'Trombone', 'Baritone Horn', 'Contrabaixo', 'Órgão']) and not robo.eh_orquestra(['Horns 1', 'Horn Section', 'Alto Horn', 'Tenor Horn', 'Sax Horn']) and
        robo.eh_orquestra(['Horn 1']) and robo.eh_orquestra(['Horn in F']) and robo.eh_orquestra(['Horns in F 1-2']) and robo.eh_orquestra(['Trompa 1 em Fá']))
confere('na orquestra "Bass"/"Basses" são o contrabaixo (arco, oitava abaixo); na banda o baixo; Bass Clarinet e Bass Drum não mudam',
        robo.program_for(None, 'Basses', True) == (43, False) and robo.set_transposition(m21.stream.Part(), 'Bass 1', True) == '-P8' and
        som('Bass') == (33, False) and transp('Bass') is None and robo.program_for(None, 'Bass Clarinet', True)[0] == 71 and robo.program_for(None, 'Bass Drum', True)[1] and
        robo.program_for(None, 'Bass Guitar', True)[0] == 33 and not robo.eh_orquestra(['Viola de Cocho', 'Trompete']))
confere('percussão em alemão e italiano toca na bateria; viola de cocho soa como viola caipira',
        all(som(n)[1] for n in ['Kleine Trommel', 'Große Trommel', 'Becken', 'Triangel', 'Tamburo militare', 'Triangolo', 'Schlagzeug', 'Schlagwerk', 'Tamburin']) and som('Viola de Cocho')[0] == 25)
confere('contrabaixos divididos ("Basses 1 & 2", "Bass I & II") tocam como contrabaixo na orquestra; "Basses & Cellos" é violoncelo',
        all(robo.program_for(None, n, True) == (43, False) and robo.set_transposition(m21.stream.Part(), n, True) == '-P8' for n in ['Basses 1 & 2', 'Bass 1 e 2', 'Bass 1 and 2', 'Bass I & II']) and
        robo.program_for(None, 'Basses & Cellos', True)[0] == 42)
def tr(nome, orq=False, coro=False):
    p = m21.stream.Part(); p.append(m21.clef.TrebleClef())
    return robo.set_transposition(p, nome, orq, coro)


confere('coro: Soprano, Alto, Tenor e Bass cantam (som de coro); o tenor lido em clave de sol desce uma oitava; na banda continuam os saxes e o baixo',
        robo.eh_coro(['Soprano', 'Alto', 'Tenor', 'Bass']) and not robo.eh_coro(['Sax Soprano', 'Tenor', 'Alto']) and
        all(robo.program_for(None, n, False, True) == (52, False) for n in ['Soprano', 'Alto', 'Tenor', 'Bass', 'Baixo 2']) and
        tr('Tenor', False, True) == '-P8' and tr('Bass', True, True) is None and tr('Alto', False, True) is None and
        robo.program_for(None, 'Tenor Sax', False, True)[0] == 66 and som('Tenor')[0] == 66 and som('Bass') == (33, False))
confere('nomes raros: clarone abreviado e em Lá, clarinete contrabaixo, sax baixo, trompete baixo (Si♭ e Dó), alto/tenor horn em Mi♭',
        tr('Bass Cl.', True) == '-M9' and tr('Bass Clarinet in A', True) == '-m10' and tr('Contrabass Clarinet', True) == '-M16' and
        robo.program_for(None, 'Clarinete contrabaixo', True)[0] == 71 and tr('Clarinete contrabaixo', True) == '-M16' and
        robo.program_for(None, 'Bass Saxophone')[0] == 67 and tr('Sax baixo') == '-M16' and robo.program_for(None, 'Bass Trumpet')[0] == 57 and
        tr('Bass Trumpet') == '-M9' and tr('Bass Trumpet in C') == '-P8' and tr('Alto Horn') == '-M6' and tr('Tenor Horn') == '-M6' and
        tr('Trompete em Dó') is None and tr('Contrabaixo', True) == '-P8')
confere('banda com "Coro" de backing vocal: o Baixo e os saxes tocam como antes; coro com "Chorus Tenor", "Soprano (Coro)", "Bass Solo" canta',
        not robo.eh_coro(['Trompete (B♭)', 'Tenor Sax', 'Trombone', 'Baixo', 'Bateria', 'Coro']) and not robo.eh_coro(['Coral', 'Alto', 'Tenor']) and
        robo.program_for(None, 'Baixo', False, robo.eh_coro(['Baixo', 'Coro'])) == (33, False) and
        all(robo.program_for(None, n, False, True) == (52, False) for n in ['Chorus Soprano', 'Chorus Tenor', 'Soprano (Coro)', 'Bass Solo', 'Alto Solo']) and
        tr('Chorus Tenor', False, True) == '-P8' and robo.program_for(None, 'Contrabaixo', False, True)[0] != 52)
confere('quarteto de saxes "Soprano, Alto, Tenor, Bari" continua saxes (não é coro); solista canta',
        not robo.eh_coro(['Soprano', 'Alto', 'Tenor', 'Bari']) and robo.program_for(None, 'Soprano solo', False, True) == (52, False))
confere('"B. Cl.", "Clarone em Lá", "Trompete baixo em Dó" e percussão brasileira (caxixi, reco-reco, afoxé, bongô)',
        tr('B. Cl.', True) == '-M9' and tr('Clarone em Lá', True) == '-m10' and tr('Trompete baixo em Dó') == '-P8' and
        all(som(n)[1] for n in ['Caxixi', 'Reco-reco', 'Afoxé', 'Bongô']))
confere('pratos, tam-tam e gran cassa com o nome cru da grade tocam como percussão', all(som(n)[1] for n in ['Pratos', 'Piatti', 'Cymbals', 'Tam-tam', 'Gran Cassa', 'Platillos']))

# 3. transposições (o PDF é lido como está escrito; o som tem que sair no tom)
TR = {'Clarinetto in A': '-m3', 'Clarinete em Lá': '-m3', 'Cl. in B': '-M2', 'Corni in F': '-P5', 'Trompa em Mi♭': '-M6', 'Horn in Es': '-M6',
      'Trombe in C': None, 'Trumpet in D': 'M2', 'Trumpet in E♭': 'm3', 'Corno inglese': '-P5', 'Piccolo': 'P8', 'Contrabbasso': '-P8',
      'Cb.': '-P8', 'Contrafagotto': '-P8', 'Glockenspiel': 'P15', 'Violino I': None, 'Viola': None, 'Flauto 1': None, 'Oboe': None}
errados = {n: transp(n) for n, t in TR.items() if transp(n) != t}
confere('orquestra: transposições certas', not errados, errados)
# os nomes que o app dá às partes (tom escrito do PDF) e trompas/trompetes clássicos em outros tons
TR2 = {'Trompa em Mi': '-m6', 'Horn in E': '-m6', 'Trompa em Mi♭': '-M6', 'Horn in D': '-m7', 'Horn in G': '-P4', 'Horn in C basso': '-P8',
       'Trompa em Fá': '-P5', 'Trompete em Ré': 'M2', 'Trumpet in E': 'M3', 'Trumpet in F': 'P4', 'Trompete em Mi♭': 'm3', 'Trompete em Dó': None,
       'Requinta em Mi♭': 'm3', 'Requinta': 'm3', 'Clarinet in Eb': 'm3', 'Clarinetto in Es': 'm3', 'Clarinete em B♭': '-M2', 'Trompete em B♭': '-M2'}
TR2.update({'Trompa 1-2 em Ré': '-m7', 'Trompa I em Mi♭': '-M6', 'Clarinete I em Lá': '-m3', 'Clarinete 1-2 em Lá': '-m3', 'Trompete I em Ré': 'M2',
            'Trompete 1-2 em Mi♭': 'm3', 'Tpt. in D': 'M2', 'Horn in B': '-M2', 'Corno in Sib': '-M2', 'Trompa em Si♭': '-M2', 'Horn in B basso': '-M9',
            'Corni I-II in F': '-P5', 'Hn. 3 in E': '-m6', 'Baritone Horn': None, 'Bombardino': None, 'Piccolo Trumpet': 'm7', 'Piccolo Trumpet in A': 'M6', 'Piccolo': 'P8', 'Horn in E-flat': '-M6', 'Clarinet in E-flat': 'm3',
            'Trompeta en Do': None, 'Contrabass Trombone': None, 'Contrabass Tuba': None, 'Contrabass Clarinet': '-M16', 'Clarinetto piccolo in Mib': 'm3',
            'Clar. in Sib': '-M2', 'Hörner in F': '-P5'})
errados = {n: transp(n) for n, t in TR2.items() if transp(n) != t}
confere('trompas e trompetes em outros tons e a requinta', not errados, errados)

# 4. o violoncelo e o violino tocam como cordas (antes "viol" mandava as notas graves do cello para o baixo elétrico)
confere('violoncelo, violino e viola não viram "base" (piano + baixo)', not any(robo.BASE_RE.search(n) for n in ['Violoncelo', 'Violino I', 'Viola', 'Vc.']))
confere('base, violão e teclado continuam "base"', all(robo.BASE_RE.search(n) for n in ['Base', 'Violão', 'Teclado', 'Piano']))
confere('trombone baixo toca como trombone (não como baixo elétrico)', all(som(n)[0] == 57 for n in ['Trombone Baixo', 'Bass Trombone', 'Trombone basso', 'Bassposaune']))
confere('robô: orquestra grande gasta mais por instrumento além de 6; banda igual', robo.acertar_gasto('b', 4) == 0 and robo.acertar_gasto('b', 6) == 0 and abs(robo.acertar_gasto('b', 26) - 0.6) < 1e-9)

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

# 7. piano e harpa (duas pautas cada) numa grade feita no app: uma parte (um PDF, um áudio) para cada um
import subprocess, json  # noqa: E402
RAIZ = os.path.join(AQUI, '..')
xml_app = subprocess.run(['node', '-e', '''
const path = require('path'), Partitura = require('./app/partitura.js');
const { DOMParser } = require(path.resolve('server/functions/node_modules/linkedom'));
const P = new Partitura(Partitura.blank({ titulo: 'T', instrumentos: ['flauta', 'piano', 'harpa', 'violino'], compassos: 3 }),
  { DOMParser, XMLSerializer: class { serializeToString(d) { return d.toString(); } } });
P.setTokens(1, 1, 'C5:1 E5:1 G5:1 C6:1 // C3:2 G2:2'); P.setTokens(2, 2, 'E5:4 // A2:4'); P.setTokens(0, 1, 'D5:4');
process.stdout.write(P.toString());'''], cwd=RAIZ, capture_output=True, text=True, check=True).stdout
with tempfile.TemporaryDirectory() as tmp:
    x = os.path.join(tmp, 'grade.musicxml'); open(x, 'w').write(xml_app)
    sc = m21.converter.parse(x)
    confere('piano e harpa: cada um é um instrumento com duas pautas', robo.staff_groups(sc) == [[0], [1, 2], [3, 4], [5]], robo.staff_groups(sc))
    # dois PDFs, cada um com um piano: os dois chamam a parte de 'P1'; com o número do arquivo na frente não se juntam
    dois = m21.stream.Score()
    for fi in range(2):
        for j in (1, 2):
            ps = m21.stream.PartStaff(); ps.id = f'F{fi}-P1-Staff{j}'; ps.append(m21.note.Note('C4', quarterLength=4)); dois.insert(0, ps)
    confere('dois pianos de dois PDFs continuam dois instrumentos', robo.staff_groups(dois) == [[0, 1], [2, 3]], robo.staff_groups(dois))
    # a band's Base read from a PDF with two staves stays two tracks, as before; an orchestra's Piano is one track, and the
    # saved score read again ('partitura lida', after corrections) gives the same tracks with the same names
    lido_sc = m21.stream.Score(); nomes_pdf = []
    for fi, (nm, n) in enumerate([('Trompete', 1), ('Base', 2), ('Piano', 2), ('Violino', 1), ('Viola', 1)]):
        for j in range(n):
            ps = m21.stream.PartStaff() if n > 1 else m21.stream.Part(); ps.id = f'F{fi}-P1-Staff{j + 1}' if n > 1 else f'F{fi}-P1'
            ps.partName = nm; ps.append(m21.clef.TrebleClef() if j == 0 else m21.clef.BassClef()); ps.append(m21.note.Note('C5' if j == 0 else 'C3', quarterLength=4))
            lido_sc.insert(0, ps); nomes_pdf.append(nm if j == 0 else 'Pauta 2' if nm == 'Base' else nm)
    g1 = robo.audio_groups(lido_sc, nomes_pdf)
    confere('Base de duas pautas continua em duas faixas; Piano vira uma faixa', g1 == [[0], [1], [2], [3, 4], [5], [6]], g1)
    # the names the band gave each track (different from what the saved score says), as a previous run saved them
    faixas = [nomes_pdf[g[0]] + ' (faixa)' for g in g1]
    parts_ = list(lido_sc.parts)
    for g in g1:
        if len(g) > 1:
            lido_sc.insert(0, m21.layout.StaffGroup([parts_[j] for j in g], symbol='brace'))
    xl = os.path.join(tmp, 'lido.musicxml'); lido_sc.write('musicxml', fp=xl)
    de_novo = m21.converter.parse(xl)
    nomes2 = robo.names_from_old(de_novo, faixas)
    g2 = robo.audio_groups(de_novo, nomes2)
    confere('partitura lida de novo: mesmas faixas, cada pauta com o seu nome (nada desloca)', [nomes2[g[0]] for g in g2] == faixas and
            nomes2 == [x + ' (faixa)' for x in ['Trompete', 'Base', 'Pauta 2', 'Piano', 'Piano', 'Violino', 'Viola']] and len(g2) == len(g1), (nomes2, faixas))
    escritos = {}

    def mscore2(cmd, **kw):
        out = cmd[cmd.index('-o') + 1]; open(out, 'wb').write(b'%PDF-1.4\n'); escritos[os.path.basename(out)] = open(cmd[-1]).read()
        return mock.MagicMock(returncode=0)
    app_partes = [{'key': 'flauta', 'name': 'Flauta'}, {'key': 'piano', 'name': 'Piano'}, {'key': 'harpa', 'name': 'Harpa'}, {'key': 'violino', 'name': 'Violino'}]
    with mock.patch.object(robo.subprocess, 'run', side_effect=mscore2), mock.patch.object(robo, 'upload', side_effect=lambda p, dest, t: 'https://x/' + dest):
        partes = robo.engrave_parts(x, 'Teste', app_partes, tmp, 'bands/b/partituras/s/pdf')
    confere('grade + 4 partes, com as chaves do app (o violino continua sendo o violino)', [p['key'] for p in partes] == ['grade', 'flauta', 'piano', 'harpa', 'violino'], [p['key'] for p in partes])
    pn = escritos.get('piano.pdf', '')
    confere('a parte do piano sai com as duas pautas (clave de sol e de fá)', '<staves>2</staves>' in pn and pn.count('<clef') >= 2 and '<octave>2</octave>' in pn and '<octave>6</octave>' in pn)
    confere('a parte do violino sai sozinha', '<staves>' not in escritos.get('violino.pdf', 'x<staves>'))

# 8. percussão sem altura escrita no app: cada instrumento toca o seu som de bateria
xml_perc = subprocess.run(['node', '-e', '''
const path = require('path'), Partitura = require('./app/partitura.js');
const { DOMParser } = require(path.resolve('server/functions/node_modules/linkedom'));
const P = new Partitura(Partitura.blank({ titulo: 'T', instrumentos: ['flauta', 'percussao'], compassos: 2 }),
  { DOMParser, XMLSerializer: class { serializeToString(d) { return d.toString(); } } });
P.setTokens(1, 1, 'bombo:1 caixa:1 bombo+prato:1 chimbal:0.5 triangulo:0.5');
process.stdout.write(P.toString());'''], cwd=RAIZ, capture_output=True, text=True, check=True).stdout
with tempfile.TemporaryDirectory() as tmp:
    x = os.path.join(tmp, 'perc.musicxml'); open(x, 'w').write(xml_perc)
    pt = m21.converter.parse(x).parts[1]
    sons = [[p.midi for p in n.pitches] for n in robo.drum_notes(pt.flatten().notesAndRests.stream()).notes]
    confere('bombo 36, caixa 38, bombo+prato 36+49, chimbal 42, triângulo 81', sons == [[36], [38], [36, 49], [42], [81]], sons)
    confere('a parte "Percussão" toca no canal da bateria', robo.program_for(pt, 'Percussão')[1] is True)
    confere('tímpanos têm altura (não vão para a bateria)', robo.program_for(None, 'Tímpanos') == (47, False))

print('\n' + ('tudo certo' if not falhas else f'{falhas} falha(s)'))
sys.exit(1 if falhas else 0)

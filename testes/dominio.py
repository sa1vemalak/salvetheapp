"""Domínio oficial salvetheapp.com.br (12/2026): o app fala com os robôs por ele e os textos mostram ele.

Roda sem internet e sem conta:
    python3 testes/dominio.py
"""
import os, re, sys

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ler = lambda p: open(os.path.join(RAIZ, p), encoding='utf-8').read()
falhas = 0
def confere(nome, ok):
    global falhas
    falhas += not ok
    print('ok  ' if ok else 'FAIL', nome)

idx = ler('server/functions/index.js')
origens = re.search(r'const ORIGINS = \[(.*?)\];', idx, re.S).group(1)
for o in ['https://salvetheapp.com.br', 'https://www.salvetheapp.com.br',
          'https://salvetheapp-3cceb.web.app', 'https://salvetheapp.web.app']:
    confere(f'as funções aceitam {o}', f"'{o}'" in origens)

# o que a pessoa lê ou copia aponta para o domínio oficial (os .web.app continuam funcionando)
for arq in ['app/index.html', 'app/beta.html', 'app-src/admin.js']:
    confere(f'{arq}: nenhum texto manda abrir salvetheapp-3cceb.web.app', 'salvetheapp-3cceb.web.app' not in ler(arq))
confere('app/admin.js foi montado de novo (link do beta)', 'https://salvetheapp.com.br/beta' in ler('app/admin.js'))
confere('beta: mensagem de aprovação manda abrir salvetheapp.com.br', 'Abra https://salvetheapp.com.br\\n' in ler('app-src/admin.js'))
confere('modo local reconhece o domínio oficial', "location.hostname.endsWith('salvetheapp.com.br')" in ler('app/index.html'))
sys.exit(1 if falhas else 0)

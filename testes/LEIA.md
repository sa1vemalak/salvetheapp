# Testes

**Rápido (o de todo dia, segundos):** roda sempre, antes de cada pedido no GitHub e de cada publicação.
- `node testes/rapido.js`: abre o app daqui num navegador e confere botões, "Editar com o Caio" (com o servidor
  simulado), "Refazer o áudio" e erros de JavaScript. Não precisa de conta nem internet do Firebase.
- `node testes/orquestra.js`: o app para orquestra sem mudar nada para o naipe de metais: nomes das partes (Violino II, Vc.,
  Corni in F), partitura nova com 25 pautas (claves, transposições), "Criar partitura" por naipe, Ouvir por naipe, estante de cada
  músico e chefe de naipe, regente manda o compasso, piano em duas pautas, várias vozes e percussão no editor. `FOTOS=pasta` salva os prints.
- `node testes/pautas.js` (depois de `cd server/functions && npm ci`): a partitura editável (Partitura) com piano e harpa em duas
  pautas ("cima // baixo"), até quatro vozes ("||") e percussão pelo nome (bombo, caixa, prato); confere que a banda sai igual à da main.
- `python3 testes/malak_orquestra.py`: o Malak com orquestra (som e transposição de cada instrumento, áudios por naipe, partes
  desenhadas da grade, piano em um PDF só, percussão no som de bateria). Grade de teste de domínio público (Bach, corpus do music21).
- Regras da orquestra (estante, chefe de naipe, regente) no emulador: `regras_orquestra.mjs`, como o `regras_firestore.mjs`.
- `node testes/regente_palco.js`: o aparelho do dono comanda o show: trechos da música (letras de ensaio + os que o dono marca)
  na barra Regendo, pedal Bluetooth/teclado (próximo trecho, próxima página, próximo compasso, próxima música), "+ Trecho",
  o músico vê o nome do trecho, a barra no celular e o modo local (sem internet) com o `servidor.js` de verdade. `FOTOS=pasta` salva os prints.
- `node testes/regente_conta.js`: a página de todos vira sozinha, pelo compasso. Um aparelho rege lendo a Base (8 compassos por
  página) e outro segue lendo o Sax (5 por página): o regente dá o início (pedal ou ▶ Começar) e cada um vira a própria página.
  Confere a linha do tempo da partitura (andamento, anacruse, repetição com casa 1 e 2), a correção do regente (pedal = começo da
  página mais perto) que ensina o andamento da banda, a batida do regente (alguns toques no pedal, ● Tempo, nota MIDI ou MIDI Clock dão o andamento e o app segue sozinho; bater de novo noutro andamento muda o de todos),
  relógios diferentes, música sem andamento, ■ Parar, a barra no celular e o `servidor.js` do modo local. As regras do banco para
  a contagem estão no `regras_orquestra.mjs`. `FOTOS=pasta` salva os prints.
- `node testes/daw.js`: Ferramentas › Seguir a DAW › os guias da DAW (cada DAW, Mac e Windows, o .txt) e da rede local (o .zip
  do modo local com programa, atalhos e dados). `FOTOS=pasta` salva os prints e os .txt.
- `node testes/nova_real.js` (FULL, com os emuladores do Firebase; preparo no começo do arquivo): o app de verdade, de ponta a ponta,
  com conta, banda e músicas novas, tirando um print de cada tela da interface nova no iPhone ou no iPad (só prints, para olhar; as
  conferências automáticas ficam no nova.js). Usa fixos /tmp/emu/fb.js (fb.js do emulador), /tmp/pagina.pdf e a porta 8795.
- `node testes/nova.js`: a interface nova (abas Show, Banda e Você; a música em tela toda com anterior, Anotar, Ouvir, ⋯ e próxima embaixo; o ⋯ de cada música; o sino dos avisos dos robôs com Ok e Ensaio; a parte no alto; tema claro na aba Você), no iPad
  e no celular. `FOTOS=pasta` salva os prints.
- `node testes/modo_local_banda.js`: o "Atualizar" do modo local (sem internet) baixa também as partituras, áudios e a partitura
  editável da banda (que ficam no armazenamento online), o dados.json passa a apontar para as cópias do computador, só baixa o que
  falta, apaga as cópias velhas e avisa quando algum arquivo não veio. Sem Firebase (servidor falso).
- `node testes/convite.js`: aba Banda › "+ Convidar alguém" (Toca / Toca e edita, a parte) copia a mensagem pronta (banda,
  quem convidou, link). O código de acesso para quem testa com banda própria fica no painel de admin.
- `node testes/papel_por_banda.js`: a mesma pessoa é dona da banda A e só músico da banda B: cada banda abre com o papel dela e
  lembra a sua própria aba de anotações ("Só eu" / "Banda toda"); o músico começa em "Só eu" e não vê, ao abrir, o aviso "Só o dono e os editores
  mexem aqui". O lado do banco de dados (poder de dono só na A, papel trocado pelo dono, banda de onde a pessoa foi tirada
  sai da lista "Suas bandas") roda no emulador: `papel_por_banda_regras.mjs`, como o `regras_firestore.mjs`.
- `node testes/instalar.js`: no celular e no tablet (iPhone, iPad, Android) aparece "Instalar o app" com o passo a passo para pôr
  o ícone na tela de início; no computador e quando já abriu pelo ícone, não aparece. `FOTOS=pasta` salva os prints.
- `node testes/sugestoes.js`: "Sugerir melhoria" (aba Você e o ⋯ da música) manda ideia ou problema com a tela, o aparelho, os
  últimos erros e o print opcional; a página da equipe mostra ao dono as sugestões em grupos com o parecer do júri.
  `FOTOS=pasta` salva os prints.
- `node testes/admin.js`: "Painel de admin" na aba Você só para o dono (com o número de cadastros novos), "Equipe do
  Salve" na aba Você só para quem o dono marcou, e a página admin.html: resumo, cadastros novos, pessoas e frequência,
  quem entra na Equipe do Salve (marcar/desmarcar), bandas e custo, sugestões, códigos e planilhas. `FOTOS=pasta` salva os prints.
- `node testes/beta.js` (depois de `cd server/functions && npm ci`): a página pública de pedido de acesso ao teste
  (salvetheapp.com.br/beta) no celular e no iPad, a função `pedidoBeta` (confere os dados, barra robôs, não repete a mesma
  pessoa) e a aba "Pedidos de teste" do painel de admin (aprovar cria um código de 1 banda e a mensagem pronta). `FOTOS=pasta` salva os prints.
- `node testes/avisos.js` (depois de `cd server/functions && npm ci`): o aviso no celular do dono quando chega um pedido de teste
  (função `avisoBeta` + `server/functions/avisos.js` + `app/sw.js`): só aceita serviço de aviso de verdade, só o dono liga/tira/testa,
  o texto vai cifrado só para aparelhos de quem ainda é admin, aparelho que sumiu é apagado; a notificação abre o painel na aba
  Pedidos de teste; o cartão "Aviso no celular" (iPhone fora do app instalado, bloqueado, ativar, teste, desligar). `FOTOS=pasta` salva os prints.
- `node testes/aviso_ilimitado.js` (depois de `cd server/functions && npm ci`): liberar uma banda do limite no painel avisa o dono da
  banda (aviso dentro do app + notificação nos aparelhos que ele ligou, só quando muda para sem limite); a função `avisosConta`
  (cada um liga/tira/testa só os seus aparelhos); "Avisar todos" no painel (ex.: "o app já voltou", só para quem instalou o ícone);
  o aviso que aparece ao abrir o app (uma vez, nada com o Ensaio ligado) e "Avisos no celular" no ⋯ da aba Banda. `FOTOS=pasta` salva os prints.
- `node testes/painel.js` (depois de `cd server/functions && npm ci`): a função `painel` só responde ao admin (401/403 para os outros)
  e junta cadastros, frequência, custo por banda e sugestões; as ações mexem só no "visto", no limite e em quem entra na Equipe do Salve (equipe/{uid}).
- `node testes/juri.js`: o júri das sugestões (três avaliadores, a maioria decide, limite de 40 por dia no app inteiro para o que nenhuma banda paga, bug confirmado vai para a correção
  automática, o texto de quem mandou é tratado como dado).
- `node testes/cadastros.js`: cada conta nova e cada entrada em banda viram um registro em `cadastros/{uid}` (nome, e-mail,
  banda, papel, link de convite de quem ou código de acesso) que só o dono do app lê.
- `python3 testes/malak_base.py` (precisa do music21): a pauta da base sem nome na grade não vira trompete; os nomes param no 2º sistema.
- `python3 testes/malak_links.py`: o Malak abre os PDFs da turnê salvos como caminho do site ("scores/...").
- `python3 testes/malak_leitura.py` (precisa de pymupdf e music21): o Malak lê do PDF as pausas, notas agudas com linhas
  suplementares, semicolcheias, pontos, quiálteras e os PDFs do Finale; confere os compassos antes do áudio; e não gera
  de novo (nem gasta) quando nada mudou.
- `node --check server/functions/index.js`: o código do Caio não tem erro de escrita.
- `node testes/caio_servidor.js` (depois de `cd server/functions && npm ci`): o Caio lê a partitura com o mesmo código do app
  (tercinas, dinâmicas, ligaduras), acha compassos com tempo errado, vê os avisos do Malak e tem a proposta testada antes de chegar ao usuário.
- Publicação: `python3 ferramentas/deploy.py` confere as partituras e áudios só confirmando que existem (~3 s).

**Completo (FULL, só quando pedirem "teste full"):** pesado e com calma.
- Conta de teste temporária (`visual_conta.py create` / `remove`) e os testes de ponta a ponta: `visual.js`,
  `visual2.js`, `caio.js` (Caio de verdade), `robo.js` (Malak de verdade), `correcao.js`, `equipe.js`, `treino.js`,
  `senha.js`, `codigo.js`.
- Regras do banco no emulador: `regras_firestore.mjs`.
- Comparações de qualidade: `compara.py`, `vet_cmp.py`, `base_cmp.py`, `avaliar_arr.py`, `arranjo_e2e.py`.
- Publicação com `FULL=1 python3 ferramentas/deploy.py` (baixa cada áudio inteiro depois de publicar).
- `python3 testes/dominio.py`: o domínio oficial salvetheapp.com.br (com e sem www) é aceito pelas funções, os textos e convites
  mostram ele, o painel de admin foi montado de novo e o modo local reconhece o domínio. Sem internet e sem conta.

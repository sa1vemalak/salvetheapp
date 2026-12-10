#!/bin/bash
# Atualiza os robôs do salvetheapp com o código do repositório. Feito para rodar no Cloud Shell do Google
# (console.cloud.google.com, ícone >_), de dentro da pasta do repositório:
#     bash ferramentas/atualizar_robos.sh            # tudo: Caio e funções, Malak, Mestrinho
#     bash ferramentas/atualizar_robos.sh funcoes    # só uma parte: funcoes, malak, mestrinho ou site
#     bash ferramentas/atualizar_robos.sh site       # publica o app (salvetheapp-3cceb.web.app e salvetheapp.web.app) (usa a conta do Cloud Shell)
#     bash ferramentas/atualizar_robos.sh regras     # publica as regras do banco e dos arquivos (firebase/*.rules)
# O Malak leva uns 15-30 minutos e o Mestrinho uns 30-60 (a montagem roda no Google; não feche a aba).
set -euo pipefail
P=salvetheapp-3cceb
R=southamerica-east1
TAG=v$(date -u +%Y%m%d%H%M)
QUAIS=${1:-tudo}
cd "$(dirname "$0")/../server"
gcloud config set project "$P" >/dev/null 2>&1

passo() { echo; echo "=================== $* ==================="; }

if [[ $QUAIS == tudo || $QUAIS == funcoes ]]; then
  passo "1/3 Caio e funções (agente, robo, treino)"
  cp ../app/partitura.js functions/partitura.js   # o Caio lê e testa as mudanças com o mesmo código do app
  (cd functions && npm ci --silent)
  # no Cloud Shell a conta Google já está conectada: o Firebase usa essa conexão, sem link de login
  export GOOGLE_CLOUD_QUOTA_PROJECT="$P"
  npx -y firebase-tools@13 deploy --only functions --project "$P" --force --non-interactive
  echo "OK: funções atualizadas."
fi

robo() {  # $1 = nome do job no Cloud Run, $2 = pasta com o Dockerfile
  local img base novo
  img=$(gcloud run jobs describe "$1" --region="$R" --format='value(spec.template.spec.template.spec.containers[0].image)')
  base=${img%@*}; base=${base%:*}; novo="$base:$TAG"
  echo "Imagem atual: $img"
  echo "Imagem nova:  $novo"
  (cd "$2" && gcloud builds submit --region=us-central1 --config=cloudbuild.yaml --substitutions=_IMAGE="$novo" .)
  gcloud run jobs update "$1" --region="$R" --image="$novo" --quiet
  echo "OK: $1 agora usa $novo (para voltar: gcloud run jobs update $1 --region=$R --image=$img)"
  if [[ $1 == robo ]]; then  # uma orquestra (25 a 30 instrumentos) precisa de 8 GB; só aumenta, nunca diminui o que já está
    local mem cpu
    mem=$(gcloud run jobs describe robo --region="$R" --format='value(spec.template.spec.template.spec.containers[0].resources.limits.memory)')
    cpu=$(gcloud run jobs describe robo --region="$R" --format='value(spec.template.spec.template.spec.containers[0].resources.limits.cpu)')
    local c=2  # 8 GB pede pelo menos 2 CPUs; mantém mais se já tiver ('4', '4000m')
    if [[ $cpu =~ ^([0-9]+)m$ ]]; then (( BASH_REMATCH[1] / 1000 > 2 )) && c=$(( BASH_REMATCH[1] / 1000 ));
    elif [[ $cpu =~ ^([0-9]+)$ ]]; then (( BASH_REMATCH[1] > 2 )) && c=${BASH_REMATCH[1]}; fi
    case "$mem" in
      ''|*Mi|[1-7]Gi|[1-7]G)
        gcloud run jobs update robo --region="$R" --memory=8Gi --cpu="$c" --quiet
        echo "OK: memória do Malak agora é 8 GB (antes: ${mem:-padrão}). Só gasta enquanto trabalha." ;;
    esac
    # uma orquestra longa leva de 35 a 45 minutos: o tempo máximo de cada trabalho vai para 1 hora (só aumenta)
    local tmax
    tmax=$(gcloud run jobs describe robo --region="$R" --format='value(spec.template.spec.template.spec.timeoutSeconds)')
    if [[ -z $tmax || ! $tmax =~ ^[0-9]+$ ]] || (( tmax < 3600 )); then
      gcloud run jobs update robo --region="$R" --task-timeout=3600s --quiet
      echo "OK: o Malak agora pode trabalhar até 1 hora por música (antes: ${tmax:-padrão} s)."
    fi
  fi
}

if [[ $QUAIS == tudo || $QUAIS == malak ]]; then
  passo "2/3 Malak (lê partitura e gera o áudio)"
  robo robo malak
fi

if [[ $QUAIS == tudo || $QUAIS == mestrinho ]]; then
  passo "3/3 Mestrinho (gravação -> arranjo)"
  robo mestrinho mestrinho
fi

if [[ $QUAIS == regras ]]; then
  passo "Regras do banco e dos arquivos (firebase/firestore.rules e storage.rules)"
  tmp=$(mktemp -d)
  cp ../firebase/firestore.rules ../firebase/storage.rules "$tmp/"
  echo '{ "firestore": { "rules": "firestore.rules" }, "storage": { "rules": "storage.rules" } }' > "$tmp/firebase.json"
  export GOOGLE_CLOUD_QUOTA_PROJECT="$P"
  (cd "$tmp" && npx -y firebase-tools@13 deploy --only firestore:rules,storage --project "$P" --non-interactive)
  rm -rf "$tmp"
  echo "OK: regras do banco e dos arquivos publicadas."
fi

if [[ $QUAIS == site ]]; then
  passo "Site: publica o app (salvetheapp-3cceb.web.app e salvetheapp.web.app)"
  cd .. && python3 ferramentas/deploy.py
fi

passo "PRONTO: robôs atualizados com o código do repositório"

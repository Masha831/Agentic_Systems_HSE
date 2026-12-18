#!/bin/sh
# Обновление «Помню» на k3s до свежего main (или до указанной ветки/коммита).
# Запуск на сервере: tsh ssh root@arklual-dev 'sh /root/pomnu-update.sh [ref]'
# Откат: kubectl -n pomnu rollout undo deploy/app
set -e
REF=${1:-main}
WORK=/root/pomnu-build
rm -rf "$WORK" && mkdir -p "$WORK"
curl -fsSL --retry 3 -o "$WORK.tgz" "https://codeload.github.com/Masha831/Agentic_Systems_HSE/tar.gz/$REF"
tar xzf "$WORK.tgz" -C "$WORK" --strip-components=1
# коммит берём из архива GitHub (pax-заголовок comment), без запроса к API
SHA=$(python3 -c 'import sys, tarfile; print(tarfile.open(sys.argv[1]).pax_headers["comment"][:7])' "$WORK.tgz")
IMAGE=docker.io/pomnu/app:$SHA
cd "$WORK"
buildctl --addr unix:///run/buildkit/buildkitd.sock build --frontend dockerfile.v0 \
  --local context=. --local dockerfile=. --opt build-arg:GIT_SHA="$SHA" \
  --output type=image,name="$IMAGE"
kubectl -n pomnu set image deploy/app app="$IMAGE"
kubectl -n pomnu set image cronjob/backup backup="$IMAGE"
kubectl -n pomnu rollout status deploy/app --timeout=180s
curl -fsS https://pomnu.teleport.arklual.dev/api/health
echo

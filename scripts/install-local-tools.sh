#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Linux && "$(uname -m)" == x86_64 ]] || { echo 'This optional installer targets Linux x86_64 only.' >&2; exit 1; }
mkdir -p .local/downloads .local/bin
if [[ ! -x .local/node-v24.23.0-linux-x64/bin/node ]]; then
  curl -fL --retry 2 https://nodejs.org/dist/v24.23.0/node-v24.23.0-linux-x64.tar.xz -o .local/downloads/node.tar.xz
  echo '2fc22187ff0f84142061112bb34fa8e1f5161172f0735b8aa98ba45917fa2369  .local/downloads/node.tar.xz' | sha256sum -c -
  tar -xJf .local/downloads/node.tar.xz -C .local
fi
for tool in node npm npx; do
  if [[ ! -e .local/bin/$tool ]]; then ln -s "../node-v24.23.0-linux-x64/bin/$tool" ".local/bin/$tool"; fi
done
if [[ ! -x .local/bin/redis-server ]]; then
  curl -fL --retry 2 https://download.redis.io/releases/redis-8.4.0.tar.gz -o .local/downloads/redis-8.4.0.tar.gz
  echo 'ca909aa15252f2ecb3a048cd086469827d636bf8334f50bb94d03fba4bfc56e8  .local/downloads/redis-8.4.0.tar.gz' | sha256sum -c -
  tar -xzf .local/downloads/redis-8.4.0.tar.gz -C .local
  make -C .local/redis-8.4.0 -j2 MALLOC=libc BUILD_TLS=no REDIS_CFLAGS='' REDIS_LDFLAGS='' > .local/redis-build.log 2>&1
  cp .local/redis-8.4.0/src/redis-server .local/redis-8.4.0/src/redis-cli .local/bin/
fi
echo 'Native tools ready. Run: export PATH="$PWD/.local/bin:$PATH"'

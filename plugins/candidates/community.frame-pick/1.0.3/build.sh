#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")" && pwd -P)
original="$root/../1.0.2"
# 复用原版构建器与面板源码，在独立临时目录中只换清单。
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/ui"
cp "$original"/{build.sh,index.js,panel.css,timing.js} "$work/"
cp "$original/ui/panel.json" "$work/ui/"
cp "$root/manifest.json" "$work/"
bash "$work/build.sh" "$@"

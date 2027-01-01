#!/usr/bin/env bash
set -euo pipefail
umask 077
unset BUN_OPTIONS
root=$(cd "$(dirname "$0")" && pwd -P)
dest=${1:?请提供全新的输出 ZIP 路径}
[[ "$dest" = /* ]] || dest="$PWD/$dest"
if [[ -e "$dest" || -L "$dest" ]]; then echo "输出已存在" >&2; exit 2; fi
if [[ $# != 1 ]]; then echo "用法 bash build.sh 新包.zip" >&2; exit 2; fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir -p ui dist home tmp
cp "$root"/{manifest.json,index.js,timing.js,panel.css} .
cp "$root/ui/panel.json" ui/
env -i PATH="$PATH" HOME="$work/home" TMPDIR="$work/tmp" bash --noprofile --norc -euo pipefail <<'BUILD'
[[ $(bun --version) == 1.4.3 ]] || { echo "请使用 Bun 1.4.3" >&2; exit 1; }
bun build ./index.js --no-env-file --no-install --format=iife --target=browser --outfile=dist/main.js
BUILD
# 固定时间、条目顺序和文件模式，禁写已有 ZIP。避免不同压缩库生成不同摘要。
python3 -I - "$dest" <<'PY'
from pathlib import Path
from sys import argv
from zipfile import ZipFile, ZipInfo

paths = ("manifest.json", "dist/main.js", "ui/panel.json")
entries = [(name, Path(name).read_bytes()) for name in paths]
with ZipFile(argv[1], mode="x") as result:
    for name, content in entries:
        entry = ZipInfo(name, date_time=(2000, 1, 1, 0, 0, 0))
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        result.writestr(entry, content)
PY
shasum -a 256 "$dest"

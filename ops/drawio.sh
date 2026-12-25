#!/bin/sh
set -eu
archive=.cache/drawio.tar.gz
version=33.0.9
mkdir -p .cache dist/draw
if [ ! -f "$archive" ]; then
  curl --fail --location --silent --show-error --retry 2 "https://codeload.github.com/jgraph/drawio/tar.gz/refs/tags/v$version" -o "$archive.tmp"
  mv "$archive.tmp" "$archive"
fi
echo "21e68f4e4d480c6913541ca11021229d6647d9eb64cd18fb19e8e88b48e33b53  $archive" | shasum -a 256 -c -
tar xzf "$archive" --strip-components 4 -C dist/draw "drawio-$version/src/main/webapp"
tar xzf "$archive" --strip-components 1 -C dist/draw "drawio-$version/LICENSE"

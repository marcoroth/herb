#!/bin/bash

set -euo pipefail

read -ra packages <<< "$PACKAGES"

install_packages() {
  compgen -G "$PACKAGES_DIR/*.deb" > /dev/null || return 1

  # Without any sources, apt can only use the local files and never contacts a server
  sudo apt-get install -y --no-install-recommends \
    -o Dir::Etc::SourceList=/dev/null -o Dir::Etc::SourceParts=/dev/null "$PACKAGES_DIR"/*.deb
}

add_llvm_repository() {
  local version codename

  version=$(printf '%s\n' "${packages[@]}" | sed -nE 's/^clang-([0-9]+)$/\1/p')
  [ -n "$version" ] || return 0

  codename=$(. /etc/os-release && echo "$VERSION_CODENAME")

  sudo install -D -m 644 "$(dirname "$0")/llvm-snapshot.asc" /etc/apt/keyrings/llvm-snapshot.asc
  echo "deb [signed-by=/etc/apt/keyrings/llvm-snapshot.asc] https://apt.llvm.org/$codename/ llvm-toolchain-$codename-$version main" \
    | sudo tee /etc/apt/sources.list.d/llvm.list > /dev/null
}

download() {
  sudo apt-get update \
    && sudo apt-get install -y --no-install-recommends --no-upgrade --download-only \
      -o Dir::Cache::Archives="$PACKAGES_DIR" "${packages[@]}"
}

download_with_retries() {
  local attempt

  for attempt in 1 2 3 4; do
    download && return 0

    echo "Attempt $attempt to download the packages failed"
    [ "$attempt" = 4 ] || sleep $((attempt * 10))
  done

  return 1
}

if install_packages; then
  echo "Installed the packages from the cache"
  exit 0
fi

if compgen -G "$PACKAGES_DIR/*.deb" > /dev/null; then
  echo "::warning::The cached APT packages could not be installed, downloading them again"
fi

sudo rm -rf "$PACKAGES_DIR"
mkdir -p "$PACKAGES_DIR"

add_llvm_repository
download_with_retries

sudo rm -rf "$PACKAGES_DIR/partial" "$PACKAGES_DIR/lock"
sudo chown -R "$(id -u):$(id -g)" "$PACKAGES_DIR"

install_packages

echo "downloaded=true" >> "$GITHUB_OUTPUT"

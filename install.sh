#!/bin/sh
# Jiku v2 one-line installer (Pure Rust native binary, zero Node/Bun/Rust runtime required).
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
#   JIKU_VERSION=v2.0.0 curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
set -eu

REPO="${JIKU_REPO:-Accel-Hack/jiku}"
VERSION="${JIKU_VERSION:-latest}"
INSTALL_DIR="${JIKU_INSTALL_DIR:-$HOME/.local/bin}"

detect_target() {
  os="$(uname -s)"
  arch="$(uname -m)"

  case "$os" in
    Linux)
      case "$arch" in
        x86_64|amd64) echo "x86_64-unknown-linux-gnu" ;;
        aarch64|arm64) echo "aarch64-unknown-linux-gnu" ;;
        *)
          echo "Unsupported Linux architecture: $arch" >&2
          exit 1
          ;;
      esac
      ;;
    Darwin)
      case "$arch" in
        arm64|aarch64) echo "aarch64-apple-darwin" ;;
        x86_64|amd64) echo "x86_64-apple-darwin" ;;
        *)
          echo "Unsupported macOS architecture: $arch" >&2
          exit 1
          ;;
      esac
      ;;
    *)
      echo "Unsupported OS: $os (Windows users: download jiku-x86_64-pc-windows-msvc.zip from GitHub Releases or run via Node.js 22+ npx)." >&2
      exit 1
      ;;
  esac
}

verify_sha256() {
  file="$1"
  sums_file="$2"
  archive_name="$3"

  expected="$(awk -v name="$archive_name" '$2 == name || $2 == ("*" name) { print $1; exit }' "$sums_file")"
  if [ -z "$expected" ]; then
    echo "Warning: checksum entry for $archive_name not found in SHA256SUMS.txt; skipping verification." >&2
    return 0
  fi

  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file" | awk '{ print $1 }')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$file" | awk '{ print $1 }')"
  else
    echo "Warning: neither sha256sum nor shasum found; skipping checksum verification." >&2
    return 0
  fi

  if [ "$actual" != "$expected" ]; then
    echo "SHA256 mismatch for $archive_name!" >&2
    echo "  expected: $expected" >&2
    echo "  actual:   $actual" >&2
    exit 1
  fi
}

main() {
  if ! command -v curl >/dev/null 2>&1; then
    echo "curl is required to install jiku." >&2
    exit 1
  fi

  target="$(detect_target)"
  archive="jiku-${target}.tar.gz"

  if [ "$VERSION" = "latest" ]; then
    base_url="https://github.com/${REPO}/releases/latest/download"
  else
    base_url="https://github.com/${REPO}/releases/download/${VERSION}"
  fi

  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' EXIT INT TERM

  echo "Downloading ${archive} (${VERSION})..."
  curl -fsSL "${base_url}/${archive}" -o "${tmp_dir}/${archive}"

  if curl -fsSL "${base_url}/SHA256SUMS.txt" -o "${tmp_dir}/SHA256SUMS.txt" 2>/dev/null; then
    verify_sha256 "${tmp_dir}/${archive}" "${tmp_dir}/SHA256SUMS.txt" "$archive"
  fi

  tar -xzf "${tmp_dir}/${archive}" -C "$tmp_dir"
  mkdir -p "$INSTALL_DIR"
  install -m 755 "${tmp_dir}/jiku" "${INSTALL_DIR}/jiku"

  echo "Installed $("${INSTALL_DIR}/jiku" --version) to ${INSTALL_DIR}/jiku"

  case ":${PATH}:" in
    *":${INSTALL_DIR}:"*) ;;
    *)
      echo ""
      echo "Add ${INSTALL_DIR} to your PATH to run 'jiku' directly:"
      echo "  export PATH=\"${INSTALL_DIR}:\$PATH\""
      ;;
  esac
}

main "$@"

#!/bin/sh
# Stands in for java under the statechart tool: run.sh sets JAVA to this file
# (README, "Running it"). It runs the pinned everystate, which takes java's
# command line when it is called `java`, on EVERYSTATE_WORKERS workers
# (default 4) in place of the tool's pinned one.
# It is fetched on first use into the user's cache and checked against the
# pinned integrity, so a plain `pnpm install` does not download it for
# everyone who never runs the model. To move the version, change both lines
# and compare a few configs with TLC (README, "Running it").
version=0.4.6
integrity=sha512-F3hYKL4Bwme4twBvSo5rJQMqZGMjXxG8Ov7jO9Qhirvgi8qJ6Ugp3cGcG4oTlRqR1qr3EQZU0XMMq8OIVVQlqw==
cache=${XDG_CACHE_HOME:-$HOME/.cache}/ayme/everystate-$version
java=$cache/java
if [ ! -x "$java" ]; then
  # The npm package's folder name for this machine's binary, as its own launcher finds it.
  platform=$(node -p 'process.platform + "-" + process.arch') || exit 2
  tmp=$(mktemp -d) || exit 2
  echo "Fetching everystate $version for $platform into $cache ..." >&2
  if ! (cd "$tmp" && npm pack --silent "everystate@$version" > /dev/null); then
    rm -rf "$tmp"
    echo "Could not fetch everystate $version with npm." >&2
    exit 2
  fi
  got=sha512-$(node -e 'process.stdout.write(require("node:crypto").createHash("sha512").update(require("node:fs").readFileSync(process.argv[1])).digest("base64"))' "$tmp/everystate-$version.tgz")
  if [ "$got" != "$integrity" ]; then
    rm -rf "$tmp"
    echo "everystate $version does not match its pinned integrity: got $got." >&2
    exit 2
  fi
  if ! tar -xzf "$tmp/everystate-$version.tgz" -C "$tmp" "package/native/$platform/everystate"; then
    rm -rf "$tmp"
    echo "everystate $version has no binary for $platform." >&2
    exit 2
  fi
  mkdir -p "$cache" && mv "$tmp/package/native/$platform/everystate" "$cache/everystate" \
    && chmod +x "$cache/everystate" && ln -sf everystate "$java"
  code=$?
  rm -rf "$tmp"
  [ "$code" -eq 0 ] || exit 2
fi
workers=${EVERYSTATE_WORKERS:-4}
n=$#
prev=
while [ "$n" -gt 0 ]; do
  arg=$1
  shift
  n=$((n - 1))
  [ "$prev" = -workers ] && arg=$workers
  set -- "$@" "$arg"
  prev=$arg
done
exec "$java" "$@"

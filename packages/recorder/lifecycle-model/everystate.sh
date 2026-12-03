#!/bin/sh
# Stands in for java under the statechart tool: run.sh sets JAVA to this file
# (README, "Running it"). It runs the pinned everystate, which takes java's
# command line when it is called `java`, on EVERYSTATE_WORKERS workers in
# place of the tool's pinned one.
# It is fetched on first use into the user's cache and checked against the
# pinned integrity, so a plain `pnpm install` does not download it for
# everyone who never runs the model. To move the version, change both lines
# and compare a few configs with TLC (README, "Running it").
version=0.4.6
integrity=sha512-F3hYKL4Bwme4twBvSo5rJQMqZGMjXxG8Ov7jO9Qhirvgi8qJ6Ugp3cGcG4oTlRqR1qr3EQZU0XMMq8OIVVQlqw==
# The npm package's folder name for this machine's binary, as its own launcher
# finds it; in the cache key too, so Node under Rosetta and native Node do not
# share a binary.
platform=$(node -p 'process.platform + "-" + process.arch') || exit 2
cache=${XDG_CACHE_HOME:-$HOME/.cache}/ayme/everystate-$version-$platform
java=$cache/java
if [ ! -x "$java" ]; then
  # Inside the cache, so the mv below is a rename: a cross-filesystem copy cut
  # short would leave a partial binary that the -x check above then trusts.
  mkdir -p "$cache" && tmp=$(mktemp -d "$cache/fetch.XXXXXX") || exit 2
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
  chmod +x "$tmp/package/native/$platform/everystate" \
    && mv "$tmp/package/native/$platform/everystate" "$java"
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

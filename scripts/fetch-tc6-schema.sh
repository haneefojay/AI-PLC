#!/bin/sh
# Downloads the official PLCopen TC6 XML schema (2.01) for the export tests (docs/specs/export.md).
# PLCopen states no licence for it, so it is not committed: the file goes to var/tc6/, which Git
# ignores. Its SHA-256 is pinned, so a changed or broken download fails. Re-running keeps a good file.
#
#   ./scripts/fetch-tc6-schema.sh   -> var/tc6/tc6_xml_v201.xsd
set -eu
cd "$(git rev-parse --show-toplevel)"
url="https://www.plcopen.org/download_file/force/d397ab98-6a21-47d5-9fb1-37da9e94ef34/342/"
sha256=591b92ba65018a77c32ab9e606abf27bd810cb1f7761d972a85689531c51e20f
name=tc6_xml_v201.xsd
dir=var/tc6

valid() { [ "$(sha256sum "$1" 2>/dev/null | cut -d' ' -f1)" = "$sha256" ]; }

if valid "$dir/$name"; then
  echo "Schema already present in $dir"
  exit 0
fi
mkdir -p "$dir"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL --retry 4 --retry-delay 5 --max-time 120 -o "$work/schema.zip" "$url"
unzip -q -p "$work/schema.zip" "$name" > "$work/$name"
if ! valid "$work/$name"; then
  echo "The downloaded schema is not the expected file; nothing was saved." >&2
  exit 1
fi
mv "$work/$name" "$dir/$name"
echo "Wrote $dir/$name"

#!/bin/sh
# claude.ai에 올릴 .skill 묶음 파일 만들기: ./build-skill.sh → dist/text-motion-clone.skill
set -e
cd "$(dirname "$0")"
mkdir -p dist
rm -f dist/text-motion-clone.skill
tmp=$(mktemp -d)
mkdir -p "$tmp/text-motion-clone"
cp SKILL.md "$tmp/text-motion-clone/"
mkdir -p "$tmp/text-motion-clone/scripts/tmc"
cp scripts/clone.py "$tmp/text-motion-clone/scripts/"
cp scripts/tmc/*.py "$tmp/text-motion-clone/scripts/tmc/"
(cd "$tmp" && zip -qr text-motion-clone.skill text-motion-clone)
mv "$tmp/text-motion-clone.skill" dist/
rm -rf "$tmp"
echo "dist/text-motion-clone.skill"

#!/bin/bash
# Legt einen Ordner als eigenen Zweig ab, der jedes Mal ersetzt wird: ablegen.sh ORDNER ZWEIG NACHRICHT
set -e
cd "$1"
rm -rf .git
git init -q -b "$2"
git config user.name "Flimmer Probelauf"
git config user.email "probelauf@users.noreply.github.com"
git add -A
git commit -qm "$3"
git push -q -f "https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY.git" "$2"

#!/bin/bash
# Publishes a folder as its own branch, replaced every time: publish-results.sh FOLDER BRANCH MESSAGE
set -e
cd "$1"
rm -rf .git
git init -q -b "$2"
git config user.name "Flimmer test run"
git config user.email "test-run@users.noreply.github.com"
git add -A
git commit -qm "$3"
git push -q -f "https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY.git" "$2"

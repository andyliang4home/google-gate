#!/bin/bash
# Double-click to add or remove who can sign in to your apps (google-gate).
# It updates the list, pushes it, then updates and pushes every app listed in
# apps.local.json, so each one redeploys. Close the window to cancel.

cd "$(dirname "$0")" || exit 1

# Terminal does not always load nvm/Homebrew, so make sure node and git are on PATH.
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
fi

finish() {
  echo
  read -r -p "Press Return to close..." _
  exit "${1:-0}"
}

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js was not found. Install Node 20 or newer from https://nodejs.org and try again."
  finish 1
fi
if [ ! -f apps.local.json ]; then
  echo "apps.local.json is missing. Copy apps.example.json to apps.local.json and put in your app folders."
  finish 1
fi

confirm() {
  read -r -p "$1 [y/N] " answer
  [[ "$answer" =~ ^[Yy] ]]
}

echo "Getting the latest list from GitHub..."
if ! git pull --ff-only --quiet; then
  echo "Could not update google-gate from GitHub. Check the internet connection, or open the folder and run: git status"
  finish 1
fi

echo
echo "Who can sign in now:"
node tools/allow.mjs list
echo
echo "  1) Add someone"
echo "  2) Remove someone"
echo "  3) Update the apps only (no change to the list)"
echo "  4) Check the apps (changes nothing)"
echo "  5) Quit"
echo
read -r -p "Choose 1-5: " choice
echo

case "$choice" in
  1)
    read -r -p "Name (a label only, visible on GitHub, e.g. Grandma): " name
    read -r -p "Their Google account email: " email
    if [ -z "$name" ] || [[ "$email" != *@*.* ]]; then
      echo "That needs a name and an email address."
      finish 1
    fi
    confirm "Add $name ($email) and update all apps?" || finish 0
    node tools/allow.mjs add "$name" "$email" --apps all
    finish $?
    ;;
  2)
    read -r -p "Name or email to remove: " who
    [ -n "$who" ] || finish 0
    confirm "Remove $who and update all apps? They will be signed out." || finish 0
    node tools/allow.mjs remove "$who" --apps all
    finish $?
    ;;
  3)
    confirm "Update all apps to the current list?" || finish 0
    node tools/allow.mjs sync --apps all
    finish $?
    ;;
  4)
    node tools/allow.mjs check --apps all
    finish $?
    ;;
  *)
    finish 0
    ;;
esac

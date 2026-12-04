#!/bin/sh
# Builds the kit (the app's own vite.kit.config.ts) to $1; nothing in the repo changes.
cd "$(dirname "$0")/../../../../../apps/desktop/ui" && npx vite build -c vite.kit.config.ts --outDir "$1" >/dev/null

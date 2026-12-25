#!/bin/sh
# Rebuild the README pictures (docs/readme/) from art.html, after a change there or to the site's look.
# Uses a Playwright + Chrome image; set PW_IMAGE to your own, with Playwright's path in it as PLAYWRIGHT.
set -e
cd "$(dirname "$0")/../.."
docker run --rm -m 1800m -v "$PWD":/repo:z \
  -e PLAYWRIGHT="${PLAYWRIGHT:-/opt/node_modules/playwright}" \
  "${PW_IMAGE:-blednify-pw:chrome}" node /repo/tools/readme/build.cjs

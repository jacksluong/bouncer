# Scripts

| Script | What it does |
| --- | --- |
| `vars.sh` | Names and signing identity. Sourced by every other script. |
| `build-app.sh` | Bundles the extension and archives a signed `build/Bouncer.app`. |
| `notarize.sh` | Sends the app to Apple and staples the ticket. |
| `make-dmg.sh` | Packs the notarized app into `Bouncer-<version>.dmg`, then signs, notarizes, and staples the DMG. |
| `release.sh` | Runs the whole release: test, build, sign, notarize, make the DMG, tag, publish. |

# Bouncer

A Safari Web Extension for macOS that limits time on sites you choose.

## Features

- Daily time limit per site. A limit of 0 keeps the site locked.
- A full-page gate when a site is locked.
- Unlocks for a fixed number of minutes, with a cap per day.
- To unlock: wait 5 seconds, then type a string of random letters with no mistakes.
- Optional per-site exemption for pages other than the home page that start a visit, such as a thread opened from a search result.
- Optional per-site setting that keeps the exemption while you move around the site. The home page is never exempt.
- All settings in the toolbar popup. Loosening a setting requires the typing challenge.

## Requirements

- macOS with Safari 26.2 or later
- Xcode
- pnpm

## Build

```sh
pnpm install
pnpm app
```

The signed app is at `build/Bouncer.app`.

## Set up

1. Open Bouncer.app once.
2. In Safari, open Settings, then Extensions, and turn on Bouncer.
3. Turn on "Allow in Private Browsing" for Bouncer.
4. Click the Bouncer toolbar button and press Grant next to each site. Choose "Always Allow".

## Develop

```sh
pnpm test        # unit tests
pnpm typecheck
pnpm build       # bundles the extension into dist/
pnpm icons       # redraws the icons in src/images/
```

- `src/shared/` holds the rule logic.
- `src/content.ts` and `src/gate.ts` run in the page.
- `src/background.ts` writes the ledger.
- `src/popup/` is the settings popup.
- `Bouncer/` is the Xcode project. It references the files in `dist/`.

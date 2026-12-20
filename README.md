<h1 align="center">Bouncer</h1>

<h3 align="center">
  <img
    alt="Bouncer app icon"
    title="Bouncer"
    height="160"
    src="src/images/icon-512.png"
  />
</h3>

<div align="center">
  Safari extension for macOS that limits your time on distracting sites
</div>

## Overview

Bouncer gives each site you add a daily time limit. Once the limit is spent, a full-page cover locks every tab of that site until the next day.

A locked site can be unlocked for a few minutes at a time, a set number of times per day. Each unlock takes a 5-second wait and a string of random letters typed with no mistakes.

Pages you land on from somewhere else, such as a thread opened from a search result, can be left out of the limit.

## Install

Bouncer needs macOS with Safari 26.2 or later.

Download `Bouncer-<version>.dmg` from the [latest release](https://github.com/jacksluong/bouncer/releases/latest), open it, and drag Bouncer into Applications. Then:

1. Open Bouncer once.
2. In Safari, open Settings > Extensions and turn on Bouncer.
3. Turn on Allow in Private Browsing for Bouncer.
4. Click the Bouncer toolbar button and press Grant next to each site. Choose Always Allow.

## Usage

Click the Bouncer toolbar button to see your sites and the time left on each. Bouncer starts with reddit.com and youtube.com. Press `+` to add a site, or click a site to change its settings.

| Setting | What it does |
| --- | --- |
| Daily limit | Time you can spend on the site per day. `0 min` keeps the site locked. |
| Unlock length | How long one unlock lasts. |
| Unlocks per day | How many times you can unlock the site per day. |
| Exempt non-home pages | A page other than the home page does not count when it starts a visit. |
| Allow navigation within the site | Pages you reach from an exempt page are exempt too. The home page never is. |

A change that tightens a site saves at once. A change that loosens one, such as a higher limit or removing the site, needs the typing challenge first.

Time counts while a tab of the site is visible or playing audio. The day resets at 4:00 am, which you can change in the popup.

A countdown of the seconds left shows in the upper right of the page during an unlock and in the last minute of a daily limit. While a site is unlocked, the popup has a Lock button that ends the unlock early.

## Uninstall

Turn off Bouncer in Safari > Settings > Extensions, then move Bouncer from Applications to the Trash.

## Development

Building needs Xcode and pnpm.

```sh
pnpm install
pnpm test        # unit tests
pnpm typecheck
pnpm build       # bundles the extension into dist/
pnpm icons       # redraws the icons in src/images/
pnpm app         # builds the signed app at build/Bouncer.app
```

`pnpm app` signs with the identity in `Scripts/vars.sh`. Set `TEAM_ID` and `SIGNING_IDENTITY` there to your own.

- `src/shared/` holds the rule logic.
- `src/content.ts` and `src/gate.ts` run in the page.
- `src/background.ts` writes the ledger.
- `src/popup/` is the settings popup.
- `Bouncer/` is the Xcode project. It references the files in `dist/`.
- `Scripts/` holds the build and release scripts.

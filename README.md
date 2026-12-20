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

Bouncer allows you to manage the time you spend on certain websites.

It provides you with several settings that customize the level of restriction placed on each site. The main distinguishing feature of Bouncer is that it does not have to target all pages of a site uniformly; instead, it offers the option to open pages that you navigate to from other locations, such as search results or a link someone sends you.

| Setting | What it does |
| --- | --- |
| Daily limit | Time you can spend on the site per day. `0 min` keeps the site locked. |
| Unlock length | How long one unlock lasts. |
| Unlocks per day | How many times you can unlock the site per day. |
| Exempt non-home pages | A page other than the home page does not count when it starts a visit. |
| Allow navigation within the site | Pages you reach from an exempt page are exempt too. |

To use an unlock, you will be prompted to complete a typing challenge where you need to type a string of random letters correctly (no mistakes allowed) before being able to proceed, a type of challenge that has sufficient variation and difficulty.

## Install

Bouncer only works with Safari 26.2 or later.

Download `Bouncer-<version>.dmg` from the [latest release](https://github.com/jacksluong/bouncer/releases/latest), open it, and drag Bouncer into Applications. Then:

1. Open Bouncer once.
2. In Safari, open Settings > Extensions and turn on Bouncer.
3. Turn on Allow in Private Browsing for Bouncer.
4. Click the Bouncer toolbar button and press Grant next to each site. Choose Always Allow.

## Usage

Click the Bouncer toolbar button to see your sites and the time left on each. Bouncer starts with reddit.com and youtube.com. Press `+` to add a site, or click a site to change its settings.

Whenever you make any changes that increase restriction, it saves immediately. However, a change that loosens restrictions, such as a higher limit or removing the site, will require passing the typing challenge.

## Uninstall

Turn off Bouncer in Safari > Settings > Extensions, then move Bouncer from Applications to the Trash.

## Development

To build, you will need Xcode, pnpm, and an [Apple Developer Program](https://developer.apple.com/programs/) membership.

```sh
pnpm install
pnpm test        # unit tests
pnpm typecheck
pnpm build       # bundles the extension into dist/
pnpm icons       # redraws the icons in src/images/
pnpm app         # builds the signed app at build/Bouncer.app
```

`pnpm app` signs with the identity in `Scripts/vars.sh`. Set `TEAM_ID` and `SIGNING_IDENTITY` there to your team ID and Developer ID Application certificate.

- `src/shared/` holds the rule logic.
- `src/content.ts` and `src/gate.ts` run in the page.
- `src/background.ts` writes the ledger.
- `src/popup/` is the settings popup.
- `Bouncer/` is the Xcode project. It references the files in `dist/`.
- `Scripts/` holds the build and release scripts.

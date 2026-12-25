# Lichess Tweaked Challenge Accept

A browser extension for [lichess.org](https://lichess.org) that answers incoming challenges for you, by rules you set up once: accept the next challenge that fits,
decline everything that does not, or just look first at what the rules would do.

It was originally created out of a need by GM Niclas Huschenbeth and is inspired by the random challenge chooser by GitProphet/SimonLammer
([Repo](https://github.com/SimonLammer/lichess-accept-random-challenge)). That one did not have the infrastructure I liked, so I wrote a new extension.

<p align="center">
  <img src="docs/screenshots/panel-preview.png" alt="The panel in the lichess challenge menu, with the preview open: one challenge would be accepted, three declined, one left alone" width="300">
</p>

_The panel that is added to the challenge menu on lichess: pick a profile, accept, decline, or preview what the rules would do. The screenshots show example data._

# Features

- **Rules on 15 properties of a challenge**: who sends it, how strong they are, how long the game takes, which variant and more, see [Fields](#fields).
- **Rules can be combined** in nested AND / OR groups: _only players who are in team ExampleTeam AND were not met more than 3 times, OR who have a rating between 1200 and 1500_.
- **Silent rules**: a challenge that fails a silent rule is neither accepted nor declined, but left alone. Useful if you do not want a game, but do not want to turn the player down either.
- **Profiles**: independent, named sets of rules (say, one for bullet and one for correspondence). Switch the active one in the challenge menu on lichess in one click.
- **Preview**: see what the rules would do to the challenges you have right now, which rule decided each one, without touching anything.
- **Declines with a reason**: a declined challenger is told why where lichess allows it (rated only, casual only, standard only, wrong variant, too fast, too slow, wrong time control, no bots, only bots).
- **A rule editor that helps**: warnings for rules that can never work (an empty selection, a reversed range, ratings outside 100 to 3000, negative counts, unknown fields), a live outline of the rules in words,
  and a check that a team exists on lichess, with a suggestion if you typed a team's name instead of its id.
- **Backup and sharing**: export all profiles to a JSON file and import them again.
- **English and German**, following the language of lichess. Light and dark theme. A click on the toolbar icon opens the options.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/options-dark.png">
  <img src="docs/screenshots/options-light.png" alt="The options page with the profile Blitz evenings: rules about speed, rating, provisional rating, bots, teams and past encounters" width="760">
</picture>

_The options page: here a profile that accepts blitz and rapid challenges from players rated 1200 to 1800 who are not provisional, and ignores bots, and who are either in one of two teams or have not been met more than twice._

## Fields

A rule compares one **field** of the challenge (or of the challenger) with a value. Which comparisons are offered depends on the field:
numbers can be less, less or equal, greater, greater or equal, between or equal; choices can be in or not in; yes/no fields are equal to yes or no; text can be equal, not equal, in or not in
(several values separated by `;`).

| Field                              | What it looks at                                                                                                    | Needs a request to lichess |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------- | :------------------------: |
| Team Name                          | The teams of the challenger. Rules compare the team id, which is the lowercase name with hyphens (`lichess-swiss`). |            yes             |
| User Id                            | The lichess id of the challenger, in lowercase.                                                                     |             no             |
| Number of past encounters          | How many games you have played against the challenger.                                                              |            yes             |
| Number of encounters today         | How many of them were today.                                                                                        |            yes             |
| Rating                             | The challenger's rating in the rating category of the game.                                                         |             no             |
| Rated                              | Whether the game is rated.                                                                                          |             no             |
| Provisional rating                 | Whether lichess still marks the challenger's rating as unreliable because they have played few games.               |             no             |
| Bot                                | Whether the challenger is a bot.                                                                                    |             no             |
| Title                              | The challenger's title: GM, WGM, IM, WIM, FM, WFM, CM, WCM, NM, WNM, LM or BOT. Players without a title match none. |             no             |
| Variant                            | Standard, Chess960, Crazyhouse, Antichess, Atomic, Horde, King Of The Hill, Racing Kings or Three Check.            |             no             |
| Speed                              | Ultrabullet, bullet, blitz, rapid, classical or correspondence.                                                     |             no             |
| Timecontrol Type                   | Real time, correspondence or unlimited.                                                                             |             no             |
| Timelimit in seconds               | The starting time of the clock.                                                                                     |             no             |
| Increment in seconds               | The time added per move.                                                                                            |             no             |
| Your Assigned Color                | The color you would get: white, black or random.                                                                    |             no             |

# Usage

After installation the extension adds a panel to the challenge menu on lichess, in the colors of your lichess theme. At its top you choose the profile, with the rules of each one listed (this appears once you have more than one profile). Below it are:

- **Accept match** accepts a random challenge that matches the rules of the active profile.
  Challenges that do not match and are looked at on the way are declined, unless the rule that failed is silent.
- **Decline others** declines every challenge that does not match (after asking you to confirm, as it cannot be undone). Challenges that failed a silent rule are left alone.
- **Preview** shows, for each challenge in your inbox, whether it would be accepted, declined or left alone, and the rule that decided it. It does not click anything on lichess.

You set up the rules on the options page: open it with a click on the toolbar icon, or from the extension's details in your browser.
Add rules and groups, choose a field, a comparison and a value, mark a rule as silent if you want, and press **Save**.
Profiles are managed in the bar above the rules: create, rename, duplicate, delete, export and import them, and mark one as active with **Use this profile**.

# Installation

Install it from the Chrome Web Store (search for _Lichess Tweaked Challenge Accept_), or build it yourself:

1. Run `bun install` and `bun run build` in the project root (see [Development](#development)).
2. Open `chrome://extensions`, switch on **Developer mode**, click **Load unpacked** and choose the generated **`dist`** folder.
   Not the `src` folder: the extension has to be built first, otherwise the browser cannot find its manifest and scripts.

# Way of working & Caveats

The extension works by selecting challenges at random and checking if they match the criteria.
If one matches, it is accepted. If it does not match, it is declined (if not silent) and the next random challenge is tried.
Because of that, not **all** challenges that do not match are declined, but only those that are looked at "on the way" to accepting a valid one.
If you want to get rid of all unmatching challenges, use **Decline others**.

Some of the fields (team membership and past encounters) need a request to the lichess API, as the information cannot be read from the challenge itself.
Answers are remembered for a minute, so each challenger is only looked up once, and when lichess asks to slow down (HTTP 429) the request is repeated after a short wait.
With many challenges that do not fulfill the requirements, a significant number of requests can still be fired at lichess, and a request can fail. The panel then shows what went wrong instead of guessing.

The extension works by clicking the buttons of the challenge menu on lichess and by reading the lichess API. If lichess changes its page, it can stop working until it is updated.

## Privacy

Your profiles are stored in your browser's synced storage (`chrome.storage.sync`), which means they follow your browser account to your other devices.
The extension only talks to lichess.org (to read your challenges and the teams and games it needs for the rules) and sends nothing anywhere else. It has no analytics.

# Requests

If you have any ideas or requests for other conditions, you can open an issue in this repository.

# Development

The toolchain is [Bun](https://bun.sh) (`nix develop` provides it).

```sh
bun install
bun run build        # production build into dist/ (load that folder as an unpacked extension)
bun run watch        # development build that rebuilds on changes
bun run build-zip    # build and zip for the web store into dist-zip/
bun run test         # vitest
bun run typecheck && bun run lint
```

Screenshots for this README are taken from the built extension with example data: `bun run build`, then `bun scripts/screenshots.mjs`
(it needs [Playwright](https://playwright.dev) and a Chromium, which are not dependencies of the project; the script says how to point it to them).

# Releasing

Bump the version in `package.json`, merge to `main` and push a tag with the same version (`git tag v2.1.1 && git push origin v2.1.1`).
The `Publish` workflow then checks and builds the extension, uploads it to the Chrome Web Store as a draft and creates a GitHub release with the zip.
The draft still has to be submitted for review by hand in the [Developer Dashboard](https://chrome.google.com/webstore/devconsole) ("Submit for review").

One-time setup in the repository settings:

1. Create the environment `chrome-web-store` (optionally with required reviewers, to approve each release by hand).
2. Add these secrets to it: `CHROME_EXTENSION_ID`, `CHROME_PUBLISHER_ID`, `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`.
   How to get the OAuth values is described in [chrome-webstore-upload-keys](https://github.com/fregante/chrome-webstore-upload-keys).

# Donations

If you like this extension, I'd be happy about a [small donation](https://www.paypal.me/lumanzke/5)! :)

# About

It is a Manifest V3 extension powered by [Vue.js](https://github.com/vuejs/vue), built with Vite and Bun. The logic for matching challenges is written with [Effect](https://effect.website),
and the lichess responses are checked with its schemas. This project has become kind of a playground for such things :).

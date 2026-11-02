# 🐉 Dungeon Delve

A D&D take on the card game Golf. Explore a dungeon of hidden rooms, swap in
weak monsters, line up a column of the same monster to slay it, and finish
with the least danger.

## How to play it

Double-click `index.html` to open it in your web browser. Nothing to install.

- **2–8 players**: any mix of people and computer adventurers.
- **📱 This device**: pass one phone or computer around. Golf has no secret
  hands (nobody knows what's behind their own doors either), so there's no
  hide-your-cards screen; the game just shows whose dungeon is up.
- **🌐 Online room**: one person taps *Create a room* and gets a 4-letter code.
  Friends choose *Online room* on their own device and enter the code. The host
  can add computer adventurers too.
- **Teaching mode**: suggests a move each turn and explains the scoring.
- **Options**: 6-, 9- or 12-card dungeons (12 is 3 rows of 4), 1–9 floors, and an optional *Risky finish* rule.

## The rules in short

Each floor (round), your dungeon is a grid of closed 🚪 doors (face-down
cards). On your turn, take the top discard and swap it into your dungeon,
**or** draw from the deck and either swap it in or discard it and open one of
your doors. When someone has opened every door, everyone else gets one last
turn. Monsters score their danger, from 🐀 Giant Rat (1) to 🐉 Dragon (12).
A 🧪 Healing Potion scores 0, a ✨ Blessing scores −1 and a 🎲 Natural 20 scores −2.
A column of the same monster is slain and scores 0 (Blessings and Natural 20s keep
their minus points). The deck has 150 cards: ten of each monster, fifteen
potions, ten Blessings and five Natural 20s. Lowest total after all the floors wins.

## How online rooms work

Online play uses [PeerJS](https://peerjs.com/): the devices connect directly
to each other, and the host's device runs the game. There's no server to set
up, but:

- Everyone needs an internet connection (PeerJS's free matchmaking service
  introduces the devices).
- Each player needs to open the game. For friends elsewhere, the easiest way is
  to put this folder online, for example with GitHub Pages. Then the host's
  *Copy invite link* button gives a link that fills in the room code.
- If a guest's connection drops, they can refresh and press *Join* again to get
  their seat back. Meanwhile the host can let a computer play for them.
- If the **host** closes or refreshes their page, the game ends.
- A few very strict networks (some offices and schools) block direct
  connections between devices.

## Files

| File | What it does |
|---|---|
| `rules.js` | The game rules: deck, turns, scoring, and what each device may see. No screen code. |
| `bots.js` | How computer adventurers choose moves, plus teaching-mode hints. |
| `online.js` | Creating and joining online rooms. |
| `game.js` | The screens and buttons. |
| `style.css` | Colors, card designs and layout. |
| `tests/tests.html` | Open in a browser to run the rules checks. |

## Adding card art later

Put images in an `art/` folder and list them in `CARD_ART` at the top of
`game.js`, for example `dragon: 'art/dragon.png'`. Keys are `'1'` to `'12'`,
`potion`, `bless`, `nat20` and `back` (the door). Cards without an image keep their
emoji design.

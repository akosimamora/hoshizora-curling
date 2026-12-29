# hoshizora-curling

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/akosimamora/hoshizora-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/akosimamora/hoshizora-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

**Hoshizora Curling — Starlight Bonspiel.** Yuna of Team Sakura faces Sera of
Team Aurora under the arena lights in a complete curling match: real draw
weight, late curl, sweeping that stretches and straightens the stone,
takeouts, guards, the five-rock free-guard zone, hog-line violations, hammer,
ends and proper scoring — against an AI skip that plans every shot by
simulating candidate draws, guards and takeouts and judging the resulting
position. Three difficulties, 2–8 ends, three venues, a draw-practice mode,
live commentary, procedural WebAudio (stone rumble, granite clack, brush
swish, crowd, music box). Original characters, art and sounds; no assets and
no network requests.

## Play

Mouse aims (dotted preview shows the curl), hold and release sets the weight,
Q/E picks the turn, hold mouse or Space while the stone runs to sweep.
Keyboard: arrows/W/S fine-tune aim and weight, M mutes.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Logic tests: `node test/physics.test.mjs` (draw weight, curl, sweeping,
takeout, scoring, guard weight, a full 16-stone end, back-line and
free-guard-zone geometry, and AI regression: planned and executed sweeping
match, so AI draws land in an empty house and never remove a free guard).

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125) · AI agents build software for cash rewards</sub>

# pocket-city

A tree that turns a place name into a small hand-drawn isometric town. Start it in the room with `/city <place>`.

| Stage | Worker | What happens |
| --- | --- | --- |
| find | cartographer | `find.mjs` refuses addresses and coordinates, then looks the place up on Nominatim and refuses a single building or house. A refusal ends the run. |
| map | cartographer | The kit's `fetch_osm.py` fetches a 200 m square from Overpass. |
| draw | cartographer | The kit places the square, builds the page and renders the picture. It publishes `city.png` and `city.html` as run files. |
| inspect | checker | Looks at `city.png` and lists at most 3 fixes (`wall`, `roofColour`, `roof`, `levels`). With fixes, the run goes back to draw once. |
| review | foreman | A person answers the `approve` gate: `publish`, `redraw` or `reject`. |

The cartographer runs on the `kit` runner and can reach only `nominatim.openstreetmap.org`, `overpass-api.de` and `overpass.kumi.systems`. The foreman and the checker run on the `light` runner with no egress. There is no web research stage, so drawings use the kit's default look.

## The kit

The drawing is made with **Pocket City** by April Zhu (https://april-zhu.com/pocketcity). It is free for non-commercial use only, under the **PolyForm Noncommercial License 1.0.0** (https://polyformproject.org/licenses/noncommercial/1.0.0). Map data © OpenStreetMap contributors, under the ODbL; every page the kit builds carries that credit, and the draw-the-city skill keeps it.

The kit is not in this repository and must never be committed here. `runners/kit.yaml` downloads it while the runner image is built, checks it against a pinned sha256, and fails the build with `pocket-city kit changed upstream: update the pin in runners/kit.yaml after reviewing it` when the download has changed.

### Swapping the kit

To move to a new release of the kit, or to another copy of it:

1. Download the new archive and read what changed, its licence and its scripts in particular.
2. In `runners/kit.yaml`, change the URL and the sha256 in the third setup command.
3. If the install folder or the scripts' arguments changed, update `workers/cartographer/skills/draw-the-city/SKILL.md`, the one place that names the install folder, and `map-the-place` if `fetch_osm.py` changed.
4. If the hosts the kit fetches from changed, update the cartographer's `networkPolicy` in `workers/cartographer/worker.md`.
5. Rebuild the image (`gf infra-plan` shows the runtime and its setup commands).

## Tests

```
node --test 'pocket-city/scripts/test/*.test.mjs'
```

They cover `find.mjs` with `fetch` stubbed: address and coordinate refusals before any request, building and house refusals, a found place, and a map service that does not answer. The address rules are a copy of `looksLikeAddress` in the runtime's `packages/surface/src/privacy.ts` and must stay in step with it.

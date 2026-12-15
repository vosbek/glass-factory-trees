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

Each worker's skills live under its own folder (`workers/<name>/skills/`), so each worker loads only its own. That limits what a worker is offered, not what it can read on disk: nothing in the skills is secret.

Labels come from Nominatim in English where OpenStreetMap has them. The runner has only Latin fonts (`fonts-dejavu-core`), so street labels in a non-Latin script (Japanese, Chinese, Korean and others) may render as boxes in the picture.

### Chromium without its own sandbox

The kit's `render.mjs` takes the picture with headless Chromium. The runner writes `/etc/chromium.d/gf-sandbox`, which Debian's `/usr/bin/chromium` wrapper reads, adding `--no-sandbox --disable-dev-shm-usage`. Chromium's own sandbox needs kernel features (user namespaces) that the runtime's container may not give, and `/dev/shm` in a container is often small. Turning it off is acceptable here because Chromium only loads the page the session built itself, from `file://`, with no egress beyond the three map hosts, and the container is the boundary. Sandbox check PC-2 proves the render works on a deployed runner.

## The kit

The drawing is made with **Pocket City** by April Zhu (https://april-zhu.com/pocketcity). It is free for non-commercial use only, under the **PolyForm Noncommercial License 1.0.0** (https://polyformproject.org/licenses/noncommercial/1.0.0). Map data © OpenStreetMap contributors, under the ODbL; every page the kit builds carries that credit, and the draw-the-city skill keeps it.

The kit is not in this repository and must never be committed here. `runners/kit.yaml` downloads it while the runner image is built and checks it against a pinned sha256. A failed download fails the build with `pocket-city kit download failed`; a download whose hash differs fails it with `pocket-city kit changed upstream: update the pin in runners/kit.yaml after reviewing it`. The kit is extracted owned by root (`--no-same-owner --no-same-permissions`) and made world-readable.

### Swapping the kit

To move to a new release of the kit, or to another copy of it:

1. Download the new archive and read what changed, its licence and its scripts in particular.
2. In `runners/kit.yaml`, change the URL in the download command and the sha256 in the hash check.
3. If the install folder or the scripts' arguments changed, update `workers/cartographer/skills/draw-the-city/SKILL.md`, the one place that names the install folder, and `map-the-place` if `fetch_osm.py` changed.
4. If the hosts the kit fetches from changed, update the cartographer's `networkPolicy` in `workers/cartographer/worker.md`.
5. Rebuild the image (`gf infra-plan` shows the runtime and its setup commands).

## Tests

```
node --test 'pocket-city/scripts/test/*.test.mjs'
```

They cover `find.mjs` with `fetch` stubbed (address and coordinate refusals before any request, building, house, dwelling and farm refusals, a found place, a map service that does not answer, and timed hostile inputs), and the order and wording of the kit runner's setup commands. The address rules are a copy of `looksLikeAddress` in the runtime's `packages/surface/src/privacy.ts` and must stay in step with it.

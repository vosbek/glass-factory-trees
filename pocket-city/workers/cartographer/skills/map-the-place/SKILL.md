---
name: map-the-place
description: Fetch the OpenStreetMap data around a place that find-the-place found, with the Pocket City kit's fetch script. Use at the map stage.
---

# Map the place

You need `work/place.json` from the find stage (`label`, `lat`, `lon`). If it is missing or its verdict was refused, stop and say so.

The kit's folder (`KIT`) and its Python (`PYTHON`) are named once, in the draw-the-city skill, under "The kit". Use the same values here.

Fetch a 200 m square around the place:

```
timeout 600 $PYTHON $KIT/scripts/fetch_osm.py --lat <lat> --lon <lon> --size 200 --out work/osm.json
```

The script asks Overpass for the map. It tries `overpass-api.de`, then `overpass.kumi.systems`; a third mirror the kit knows is not reachable from this runner, so its failure is expected. `timeout 600` keeps a slow mirror from outlasting the session's step. If the fetch fails, report that the map service is busy and stop: the person can ask again in a minute.

Pass coordinates, never `--place`: the place was already looked up, and the text is not sent again.

## Report

Report the size of `work/osm.json` and the counts the script prints (buildings, roads, trees). If the square holds almost nothing (no buildings and no roads), say so plainly: the drawing will be empty.

---
name: map-the-place
description: Fetch the OpenStreetMap data around a place that find-the-place found, with the Pocket City kit's fetch script. Use at the map stage.
---

# Map the place

First load the draw-the-city skill and read its section "The kit": it names `KIT` and `PYTHON`, which this skill uses.

You need the place's `lat` and `lon` from the find stage. Read them from `work/place.json`. If that file is missing (a session's files live only while the session lives), take them from find's result under "Results so far" in the stage's brief, and write `work/place.json` again from it (`label`, `lat`, `lon`). If find's verdict was refused, stop and say so.

This stage's output is reproducible from find's result alone: the same coordinates give the same fetch, with no new lookup of the place. The draw stage relies on that to rebuild `work/osm.json` when it is gone.

Fetch a 200 m square around the place:

```
timeout 600 $PYTHON $KIT/scripts/fetch_osm.py --lat <lat> --lon <lon> --size 200 --out work/osm.json
```

The script asks Overpass for the map. It tries `overpass-api.de`, then `overpass.kumi.systems`; a third mirror the kit knows is not reachable from this runner, so its failure is expected. `timeout 600` keeps a slow mirror from outlasting the session's step. A busy Overpass server sometimes answers with an empty or non-JSON body, and the script then ends with a Python traceback (`JSONDecodeError`) instead of trying the next mirror. If the fetch fails in any way, traceback included, wait 30 seconds (`sleep 30`) and run the same command once more. If the second try fails too, report that the map service is busy and stop: the person can ask again in a minute.

Pass coordinates, never `--place`: the place was already looked up, and the text is not sent again.

## Report

Report the size of `work/osm.json` and the counts the script prints (buildings, roads, trees). If the square holds almost nothing (no buildings and no roads), say so plainly: the drawing will be empty.

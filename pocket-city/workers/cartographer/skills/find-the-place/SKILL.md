---
name: find-the-place
description: Look up the place text a Pocket City run was started with on OpenStreetMap, or refuse it. Use at the find stage, before any map is fetched.
---

# Find the place

Run the script in this skill's folder with the place text as its argument, quoted as one argument:

```
node <this skill's folder>/scripts/find.mjs "<the place text>"
```

It prints one line of JSON and nothing else:

- `{"verdict":"ok","label":"…","lat":…,"lon":…}`: the place was found. `label` is the public name to use from now on.
- `{"verdict":"refused","reason":"…"}`: the place is not drawn. `reason` is the sentence to show the person.

What the script refuses, and why:

- **Text that looks like an address or coordinates** (a house number next to a street word, two decimal coordinates, or a flat or unit number). It refuses before anything is sent anywhere. The same rule runs in the room before the command is stored.
- **A result that is a single building or a house** (category or type `building`, `place=house`, or an address with a house number). Pocket City draws neighbourhoods, landmarks and towns, never a home.
- **No result**, or **a map service that does not answer** within 20 seconds.

## Report

Report the JSON exactly as printed. Do not change the label or the reason.

- On `refused`, stop. Do not retry with other spellings, a nearby place or coordinates.
- On `ok`, keep `label`, `lat` and `lon` for the map stage. Write them to `work/place.json` (create `work/` first), so the next stages read the same values.
- Never write the place text itself anywhere else. From here on the place is its `label`.

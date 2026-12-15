---
name: check-the-picture
description: Look at the rendered Pocket City picture (gf-in/city.png) and answer with at most three fixes from a fixed list of knobs, as JSON. Use at the inspect stage.
---

# Check the picture

Open `gf-in/city.png` and look at it. It is the isometric view of a Pocket City: a square of real streets and buildings, drawn in flat colour and fine ink on warm paper.

If `gf-in/city.png` is missing, answer with no fixes and a summary that says the picture was not there.

## What to look for

Only what the four knobs can change, across the whole picture:

| Knob | Fix it when | Value |
| --- | --- | --- |
| `wall` | the walls read grey, washed out or far from a plausible town colour | a hex colour such as `#e8d8c0` |
| `roofColour` | the pitched roofs are hard to tell from the walls or the ground | a hex colour |
| `roof` | the roof form clearly does not suit the town (for example flat roofs on an old town of pitched roofs) | `auto`, `flat`, `gabled`, `hipped` or `pyramidal` |
| `levels` | buildings with no mapped height look far too tall or too flat for their street | a whole number from 1 to 12 |

Anything else (landmarks, trees, water, people, layout) cannot be fixed here: mention it in the summary, not as a fix.

## Answer

Answer with one JSON object, valid against `answer.schema.json` in this skill's folder, and nothing else:

```json
{
  "fixes": [
    { "knob": "wall", "value": "#e9dcc4", "why": "Walls read grey against the paving." }
  ],
  "summary": "A dense block of streets with pitched roofs; the walls look washed out."
}
```

- At most 3 fixes, each knob at most once.
- An empty `fixes` list means the picture is fine as it is. Prefer that when a fix would be a matter of taste.
- Say only what you can see in the picture. You have no map, no place name and no network.

---
displayName: Pocket City · supervised
triggers:
  - provider: chat
    event: command
    filter:
      command: city
---
Someone asked for a Pocket City with the `city` command. The text after the command is the place to draw.

Find the place, map it, draw it and have the picture checked. Then ask a person to publish it, ask for a redraw, or reject it. If the place is refused (an address, a single building, or nothing found), end the run and tell the person why, in the words the find stage gave.

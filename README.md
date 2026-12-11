# glass-factory-trees

Factory trees for [Glass Factory](https://github.com/vosbek/glass-factory), a runtime for the Open Factory Spec v0.1. Each directory holding a `factory.yaml` is one tree. CI checks every tree against the runtime's rules.

| Tree | What it is |
| --- | --- |
| `minimal` | The smallest real tree: no blueprint; the foreman routes each request to a planner, writer or reviewer by judgment. |

`pocket-city` and `issue-desk` are coming in later plans.

Before your first push, install the pre-push hook. It runs the runtime's forbidden-names check (from a `glass-factory` clone beside this one, or `GF_RUNTIME`) on the files and commits you are about to push:

```
git config core.hooksPath tools/hooks
```

Dependabot (`.github/dependabot.yml`) and an actionlint step in CI are repository hygiene, not part of OFS.

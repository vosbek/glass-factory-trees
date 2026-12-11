# glass-factory-trees

Factory trees for [Glass Factory](https://github.com/vosbek/glass-factory), a runtime for the Open Factory Spec v0.1. Each directory holding a `factory.yaml` is one tree. CI checks every tree against the runtime's rules.

| Tree | What it is |
| --- | --- |
| `minimal` | The smallest real tree: no blueprint; the foreman routes each request to a planner, writer or reviewer by judgment. |

`pocket-city` and `issue-desk` are coming in later plans.

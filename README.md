# pi-model-guidance

Model-specific guidance for the [pi](https://github.com/earendil-works/pi) coding harness. Drop a
Markdown file in the guidance directory whose name matches a model, and its text is appended to
the system prompt — only while that model is active.

The file appears as the `model_guidance` section of the structured system prompt, so it is added
when the model switches to a match and removed when it switches away. Files are read on every
run: adding or editing a `.md` takes effect on the next message, with no `/reload`.

## Install

```sh
pi install git:github.com/ripvannwinkler/pi-model-guidance
```

or from a local checkout:

```sh
pi install ./pi-model-guidance
```

Either adds the package to the `packages` array in `~/.pi/agent/settings.json`; `pi list` shows it
afterwards. For one invocation: `pi -e ./pi-model-guidance/src/index.ts`.

## Add guidance

Guidance lives in `~/.pi/agent/model-guidance/` (override with `$PI_MODEL_GUIDANCE_DIR`). Each
`*.md` file's base name is a glob pattern, matched case-insensitively against the model's **id**
and its **display name**:

| file name | matches |
| --- | --- |
| `bas-mistral-5-nano-mxfp4-mm-gpu0-1.md` | that id only |
| `bas-mistral-5-nano-*.md` | every alias with that prefix |
| `Mistral 5 Nano Preview*.md` | by display name |
| `bas-qwen3.8-?7b*.md` | `?` is one character; `*` is any run |

Notes:

- Every matching file applies. An exact name (no `*` or `?`) sorts ahead of a pattern, and files
  otherwise apply in file-name order, joined by a blank line.
- Empty and whitespace-only files are skipped, as are dot-prefixed files.
- A missing directory is not an error — it just means no guidance. A matched file that cannot be
  read raises one warning per session.

Copy `examples/bas-mistral-5-nano-*.md` into the guidance directory to start with Mistral 5 Nano.

## Command

`/model-guidance` prints the guidance directory, the active model, and which files apply to it
(and any read problems). Use it to check that a file name matches the id pi actually reports.

## Test

```sh
npm test
```

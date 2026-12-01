# oc-snippets

Reusable text snippets for [OpenCode](https://opencode.ai), injected into the
composer (the message box) with a `$` menu or `$$name` references.

Type `$` in the composer and a searchable list appears. Pick a snippet and its
body is inserted where you typed. Manage your snippets from a modal — list,
create, edit, delete — with `/snippets`.

## What you get

| Trigger | Effect |
| --- | --- |
| `$` in the composer | An inline list of your snippets appears above the text area. Keep typing to filter, `↑`/`↓` move, and **Tab**, **Enter** or a click inserts that snippet's body in place of the `$query` token. |
| `/snippets` | A management modal: pick a snippet to edit it, or use the footer actions — **ctrl+a** new, **ctrl+e** edit, **ctrl+x** delete. |
| `ctrl+shift+s` | Quick-create: the current composer text becomes a new snippet. Prompts for a name with the body prefilled from the composer, then clears the composer. |
| `$$name` in a sent message | Replaced with that snippet's body just before the message is sent. An unknown reference such as `$$doesnotexist` is left **exactly as typed** — it never errors. |

Snippets live in one small JSON file that both parts of the plugin share:

```
~/.config/opencode/oc-snippets/snippets.json
```

On Windows that is `%USERPROFILE%\.config\opencode\oc-snippets\snippets.json`
(for example `C:\Users\you\.config\opencode\oc-snippets\snippets.json`).

## Install

This plugin has a server part and a TUI part, so add it to `plugins` in your
**global** `opencode.json(c)` (not `cli.json` — that is only for TUI-only
plugins). One entry loads both parts.

```jsonc title="~/.config/opencode/opencode.json"
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["github:DiyarD/oc-snippets"]
}
```

Config changes apply live, but a freshly added plugin is picked up on the next
TUI start — restart the TUI once after editing the file.

### Run from a local clone

Clone the repo and point at the directory (absolute path, or `file://` URL):

```jsonc
{
  "plugins": ["/absolute/path/to/oc-snippets"]
}
```

A local directory with a `package.json` `name` + `exports` loads its parts
through them, so no build step is needed.

Requires OpenCode 2.0.26 or later. The `$` menu and the management modal are TUI
features; the `$$name` auto-expansion needs a build with the server `prompt`
hook (2.3+). On an older build the menu and modal still work and `$$name` is
simply left as typed.

## Usage

1. Open a session and press `/snippets`.
2. **ctrl+a** to create one: give it a name like `explain`, then type the body.
   Use `\n` where you want a new line.
3. Back in the composer, type `$` and a list appears. Type to filter, then
   **Tab** to insert.
4. Or just type `$$explain` anywhere in a message and send — it is replaced with
   the body. `$$unknown` stays as `$$unknown`.

### Quick-create from the composer

Type the snippet body straight into the composer and press **ctrl+shift+s**. It
prompts for a name, with the body prefilled from whatever you had typed, then
clears the composer once saved. (If the composer is empty it behaves like a
normal create.)

### Tips

- Names are one token: letters, numbers, `-` and `_` (no spaces).
- The `$` menu only opens when `$` starts a word, so prices like `$5` are left
  alone.
- Editing a snippet and changing its name renames it (the old reference stops
  resolving).
- Deleting asks for confirmation first.

## How it works

- **TUI part (`tui.tsx`)** renders the `$` list into the `session.composer.top`
  slot and follows the focused editor through OpenTUI's public focused-editor
  API (`plainText`, `onContentChange`, `deleteRange`, `insertText`), exactly as
  OpenCode's own autocomplete does. The management modal uses the public
  `ui.dialog` API. It claims only navigation keys, and only while the list is
  visible.
- **Server part (`index.ts`)** registers a `prompt` hook that expands `$$name`
  references from the shared store before the message is admitted.
- **`store.ts`** is the dependency-free JSON store both parts use. Writes are
  atomic (temp file + rename), and a missing or malformed file reads as empty
  rather than throwing.

## Development

```sh
bun install
bun test          # store logic: upsert/remove/expand/escapes
bunx tsc --noEmit # type-check the plugin parts
```

CI runs `bun test` and `tsc --noEmit` on Linux, macOS and Windows.

## Compatibility

Built on documented TUI plugin APIs (`keymap.layer`, `ui.slot`,
`ui.dialog`, `storage`-free file store) and OpenTUI's focused-editor API. It is
verified against the 2.0.26 / 2.3.x–2.4.x line. If a later release renames
something, the `$` list stops appearing rather than breaking your session, and
the type-check fails loudly.

## License

MIT — see [LICENSE](LICENSE).
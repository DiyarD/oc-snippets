/** @jsxImportSource @opentui/solid */
import { Plugin, usePlugin } from "@opencode/plugin/tui"
import { measureEditText, type EditBufferRenderable, type ScrollBoxRenderable } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { createEffect, createMemo, createSignal, Index, onCleanup, onMount, Show } from "solid-js"
import {
  decodeContent,
  encodeContent,
  load,
  preview,
  remove,
  upsert,
  validName,
  type Snippet,
} from "./store.ts"

/**
 * oc-snippets — TUI part.
 *
 *   type `$` in the composer     an inline list of snippets appears above the text
 *                                area; keep typing to filter, ↑/↓ move, Tab/Enter or
 *                                a click inserts that snippet's body in place of the
 *                                `$query` token.
 *   /snippets  or  ctrl+s        a management modal: list, create, edit, delete.
 *   $$name in the sent message   expanded to the snippet body by the server part;
 *                                an unknown `$$name` is left exactly as typed.
 *
 * The inline list uses OpenTUI's public focused-editor API (plainText /
 * onContentChange / deleteRange / insertText) because OpenCode's own autocomplete
 * is internal. Everything it touches is released on dispose, and it degrades to a
 * no-op when no textarea is focused. The only keys it claims are navigation keys,
 * and only while the list is visible.
 */

const MAX_ROWS = 10
/** A trailing `$` or `$$` reference token, e.g. `$expl`, `$$explain`. */
const TRIGGER = /(\${1,2})([A-Za-z0-9_-]*)$/

function truncate(value: string, max = 40) {
  const clean = value.replace(/\s+/g, " ").trim()
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`
}

/** True when the `$` that starts the match sits at the start of the text or after whitespace. */
function atBoundary(text: string, index: number) {
  return index === 0 || /\s/.test(text[index - 1] ?? "")
}

/**
 * Inline snippet autocomplete, modelled on OpenCode's own Autocomplete and the
 * opencode-subchat picker: an absolutely-positioned popup driven by focused-editor
 * events, the `autocomplete` keymap conventions, `<Index>` rows, hover/click
 * selection and native selection colours.
 */
function SnippetPicker(props: { sessionID: string }) {
  const context = usePlugin()
  const { renderer, theme, keymap } = context
  const dimensions = useTerminalDimensions()

  const [query, setQuery] = createSignal("")
  const [visible, setVisible] = createSignal(false)
  const [selected, setSelected] = createSignal(0)
  const [dismissed, setDismissed] = createSignal<string>()

  let editor: EditBufferRenderable | undefined
  let scroll: ScrollBoxRenderable | undefined
  let previousChange: EditBufferRenderable["onContentChange"]
  let bound = false

  const options = createMemo<Snippet[]>(() => {
    const needle = query().trim().toLowerCase()
    return load()
      .snippets.filter(
        (snippet) =>
          !needle ||
          snippet.name.toLowerCase().includes(needle) ||
          snippet.content.toLowerCase().includes(needle),
      )
      .slice(0, MAX_ROWS)
  })

  const listHeight = createMemo(() =>
    Math.min(MAX_ROWS, Math.max(1, options().length || 1), Math.max(1, dimensions().height - 10)),
  )

  const sync = (current: EditBufferRenderable) => {
    const text = current.plainText
    if (dismissed() === text) return
    const match = TRIGGER.exec(text)
    if (!match || !atBoundary(text, match.index)) {
      if (visible()) hide(false)
      return
    }
    const next = match[2] ?? ""
    if (next !== query()) {
      setQuery(next)
      setSelected(0)
    }
    if (!visible()) setVisible(true)
  }

  const hide = (remember = true) => {
    if (remember) setDismissed(editor?.plainText)
    setVisible(false)
    setQuery("")
  }

  // Wrap, never replace: the host's own onContentChange keeps syncing the prompt store.
  const bind = (next: EditBufferRenderable) => {
    if (next === editor && bound) return
    unbind()
    editor = next
    previousChange = next.onContentChange
    next.onContentChange = ((event: Parameters<NonNullable<EditBufferRenderable["onContentChange"]>>[0]) => {
      previousChange?.(event)
      sync(next)
    }) as EditBufferRenderable["onContentChange"]
    bound = true
    sync(next)
  }

  const unbind = () => {
    if (editor && bound) editor.onContentChange = previousChange
    editor = undefined
    previousChange = undefined
    bound = false
  }

  const insert = (index: number) => {
    const choice = options()[index]
    const current = editor
    if (!choice || !current) {
      hide(false)
      return
    }
    const text = current.plainText
    const match = TRIGGER.exec(text)
    if (!match || !atBoundary(text, match.index)) {
      hide(false)
      return
    }
    // The reference is one token at the end of the text; deleteRange uses display columns.
    const width = (value: string) => measureEditText(value, { widthMethod: renderer.widthMethod })
    const end = width(text)
    current.deleteRange(0, end - width(match[0] ?? ""), 0, end)
    current.insertText(choice.content)
    hide(false)
  }

  const move = (delta: number) => {
    const count = options().length
    if (count === 0) return
    setSelected((current) => (current + delta + count) % count)
  }

  onMount(() => {
    // Native uses a focused-editor event; no timer is needed to track which editor we follow.
    // The SDK's renderer type omits EventEmitter, though the runtime renderer implements it.
    const events = renderer as unknown as {
      on(event: string, listener: (next: EditBufferRenderable | null) => void): void
      off(event: string, listener: (next: EditBufferRenderable | null) => void): void
    }
    const onFocus = (next: EditBufferRenderable | null) => {
      if (next) bind(next)
    }
    events.on("focused_editor", onFocus)
    const current = renderer.currentFocusedEditor
    if (current) bind(current)
    onCleanup(() => {
      events.off("focused_editor", onFocus)
      unbind()
    })
  })

  // Keep the highlighted row in view as it moves.
  createEffect(() => {
    const index = selected()
    const id = `snippets.row.${index}`
    if (!scroll?.getRenderable(id)) return
    scroll.scrollChildIntoView(id)
  })

  // Only claim navigation keys while the list is actually visible. A permanently
  // registered high-priority layer would shadow OpenCode's own up/down/tab/enter.
  keymap.layer(() => ({
    mode: "global",
    priority: 10,
    enabled: () => visible(),
    commands: [
      { id: "snippets.picker.prev", title: "Previous snippet", group: "Autocomplete", bind: "up", run: () => move(-1) },
      { id: "snippets.picker.next", title: "Next snippet", group: "Autocomplete", bind: "down", run: () => move(1) },
      { id: "snippets.picker.hide", title: "Hide snippets", group: "Autocomplete", bind: "escape", run: () => hide() },
      {
        id: "snippets.picker.insert",
        title: "Insert snippet",
        group: "Autocomplete",
        bind: "tab",
        run: () => insert(selected()),
      },
      {
        id: "snippets.picker.insertenter",
        title: "Insert snippet",
        group: "Autocomplete",
        bind: "enter",
        run: () => insert(selected()),
      },
    ],
  }))

  return (
    <Show when={visible()}>
      <box flexDirection="column" flexShrink={0} border borderColor={theme.border.base}>
        <scrollbox ref={scroll} height={listHeight()} scrollbarOptions={{ visible: false }}>
          <Index
            each={options()}
            fallback={
              <box paddingLeft={1} paddingRight={1}>
                <text fg={theme.text.muted} wrapMode="none">
                  {load().snippets.length === 0
                    ? "no snippets yet — /snippets to add one"
                    : "no matching snippets"}
                </text>
              </box>
            }
          >
            {(option, index) => (
              <box
                id={`snippets.row.${index}`}
                paddingLeft={1}
                paddingRight={1}
                flexDirection="row"
                backgroundColor={index === selected() ? theme.background.action.primary.focused : undefined}
                onMouseMove={() => setSelected(index)}
                onMouseDown={() => setSelected(index)}
                onMouseUp={() => insert(index)}
              >
                <text
                  fg={index === selected() ? theme.text.action.primary.focused : theme.text.base}
                  wrapMode="none"
                  flexShrink={0}
                >
                  {option().name}
                </text>
                <text
                  fg={index === selected() ? theme.text.action.primary.focused : theme.text.muted}
                  wrapMode="none"
                >
                  {` ${truncate(preview(option().content, 48), 48)}`}
                </text>
              </box>
            )}
          </Index>
        </scrollbox>
      </box>
    </Show>
  )
}

export default Plugin.define({
  id: "oc-snippets",
  setup(context) {
    const { keymap, ui, renderer } = context

    const create = async () => {
      const name = (await ui.dialog.prompt({
        title: "New snippet name",
        description: "Letters, numbers, - and _ (no spaces)",
        placeholder: "explain",
      }))?.trim()
      if (!name) return
      if (!validName(name)) {
        ui.toast.show({ title: "Invalid name", message: "Use letters, numbers, - and _", variant: "warning" })
        return
      }
      const raw = await ui.dialog.prompt({
        title: `Content for "${name}"`,
        description: "Type \\n for a new line",
        placeholder: "Text to inject…",
      })
      if (raw === undefined) return
      upsert(name, decodeContent(raw))
      ui.toast.show({ title: "Snippet saved", message: `$${name}`, variant: "success", duration: 2000 })
    }

    const edit = async (name: string) => {
      const existing = load().snippets.find((snippet) => snippet.name === name)
      if (!existing) return
      const rename = (await ui.dialog.prompt({
        title: "Rename snippet",
        description: "Leave unchanged to keep the name",
        value: existing.name,
      }))?.trim()
      if (!rename) return
      if (!validName(rename)) {
        ui.toast.show({ title: "Invalid name", message: "Use letters, numbers, - and _", variant: "warning" })
        return
      }
      const raw = await ui.dialog.prompt({
        title: `Content for "${rename}"`,
        description: "Type \\n for a new line",
        value: encodeContent(existing.content),
      })
      if (raw === undefined) return
      if (rename !== existing.name) remove(existing.name)
      upsert(rename, decodeContent(raw))
      ui.toast.show({ title: "Snippet saved", message: `$${rename}`, variant: "success", duration: 2000 })
    }

    const remove_ = async (name: string) => {
      const ok = await ui.dialog.confirm({ title: "Delete snippet", message: `Delete "$${name}"?` })
      if (!ok) return
      remove(name)
      ui.toast.show({ title: "Snippet deleted", message: `$${name}`, variant: "info", duration: 2000 })
    }

    const quickCreate = async () => {
      const editor = renderer.currentFocusedEditor
      const text = editor?.plainText ?? ""
      const name = (await ui.dialog.prompt({
        title: "New snippet name",
        description: "Letters, numbers, - and _ (no spaces)",
        placeholder: "explain",
      }))?.trim()
      if (!name) return
      if (!validName(name)) {
        ui.toast.show({ title: "Invalid name", message: "Use letters, numbers, - and _", variant: "warning" })
        return
      }
      const raw = await ui.dialog.prompt({
        title: `Content for "${name}"`,
        description: "Type \\n for a new line",
        value: text.trim() ? encodeContent(text) : undefined,
        placeholder: "Text to inject…",
      })
      if (raw === undefined) return
      upsert(name, decodeContent(raw))
      // Consume the composer text now that it is saved as a snippet.
      if (editor && text) {
        const width = measureEditText(text, { widthMethod: renderer.widthMethod })
        editor.deleteRange(0, 0, 0, width)
      }
      ui.toast.show({ title: "Snippet saved", message: `$${name}`, variant: "success", duration: 2000 })
    }

    const manage = async () => {
      const snippets = load().snippets
      const options: Array<{ title: string; value: string; description?: string; disabled?: boolean }> =
        snippets.map((snippet) => ({
          title: snippet.name,
          value: snippet.name,
          description: preview(snippet.content),
        }))
      if (options.length === 0) options.push({ title: "(no snippets yet)", value: "", disabled: true })

      const chosen = await ui.dialog.select({
        title: `Snippets (${snippets.length})`,
        options,
        actions: [
          {
            bind: "ctrl+a",
            title: "New",
            side: "right" as const,
            selection: "none" as const,
            onTrigger: () => {
              ui.dialog.clear()
              setTimeout(() => void create().then(manage), 0)
            },
          },
          {
            bind: "ctrl+e",
            title: "Edit",
            side: "right" as const,
            selection: "required" as const,
            onTrigger: (value) => {
              ui.dialog.clear()
              setTimeout(() => void edit(String(value)).then(manage), 0)
            },
          },
          {
            bind: "ctrl+x",
            title: "Delete",
            side: "right" as const,
            selection: "required" as const,
            onTrigger: (value) => {
              ui.dialog.clear()
              setTimeout(() => void remove_(String(value)).then(manage), 0)
            },
          },
        ],
      })

      if (chosen) {
        await edit(String(chosen))
        void manage()
      }
    }

    keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "snippets.manage",
          title: "Manage snippets",
          description: "List, create, edit and delete composer snippets",
          group: "Snippets",
          palette: true,
          slash: { name: "snippets" },
          suggested: true,
          run: () => {
            void manage()
          },
        },
        {
          id: "snippets.quickcreate",
          title: "New snippet from composer",
          description: "Save the current composer text as a snippet",
          group: "Snippets",
          palette: true,
          bind: "ctrl+shift+s",
          run: () => {
            void quickCreate()
          },
        },
      ],
    }))

    // The inline list lives above the composer and follows the focused editor.
    ui.slot({
      append: "session.composer.top",
      render: (input) => <SnippetPicker sessionID={input.sessionID} />,
    })
  },
})
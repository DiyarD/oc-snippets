/**
 * oc-snippets shared store.
 *
 * A tiny, dependency-free JSON file that both the server part (index.ts) and the
 * TUI part (tui.tsx) read and write. Keeping snippets in one file means the two
 * parts never need RPC or Effect wiring, and the same file works on Windows,
 * macOS and Linux.
 *
 * Location: ~/.config/opencode/oc-snippets/snippets.json
 * Override (tests): set OC_SNIPPETS_FILE to an absolute path.
 */
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

export type Snippet = {
  /** The reference name, e.g. "explain" for `$$explain`. */
  name: string
  /** The text injected in place of the reference. May contain newlines. */
  content: string
  createdAt: number
  updatedAt: number
}

export type SnippetStore = {
  version: 1
  snippets: Snippet[]
}

/** Names are a single token: letters, digits, `-` and `_`, starting with a letter or digit. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

export function file(): string {
  return process.env.OC_SNIPPETS_FILE ?? join(homedir(), ".config", "opencode", "oc-snippets", "snippets.json")
}

/** Coerce anything read from disk into a clean store, dropping malformed entries. */
function normalize(input: unknown): SnippetStore {
  const empty: SnippetStore = { version: 1, snippets: [] }
  if (!input || typeof input !== "object") return empty
  const list = (input as { snippets?: unknown }).snippets
  if (!Array.isArray(list)) return empty
  const seen = new Set<string>()
  const snippets: Snippet[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue
    const record = raw as Record<string, unknown>
    if (typeof record.name !== "string" || typeof record.content !== "string") continue
    const name = record.name.trim()
    if (!NAME.test(name) || seen.has(name)) continue
    seen.add(name)
    snippets.push({
      name,
      content: record.content,
      createdAt: typeof record.createdAt === "number" ? record.createdAt : 0,
      updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : 0,
    })
  }
  return { version: 1, snippets }
}

let cache: { mtime: number; data: SnippetStore } | undefined

/** Read the store. A missing or unreadable file is an empty store, never an error. */
export function load(): SnippetStore {
  const path = file()
  try {
    const stat = statSync(path)
    if (cache && cache.mtime === stat.mtimeMs) return cache.data
    const data = normalize(JSON.parse(readFileSync(path, "utf8")))
    cache = { mtime: stat.mtimeMs, data }
    return data
  } catch {
    return { version: 1, snippets: [] }
  }
}

/** Write the store atomically (temp file + rename) so a crash never corrupts it. */
export function save(data: SnippetStore): SnippetStore {
  const path = file()
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8")
  renameSync(tmp, path)
  cache = { mtime: statSync(path).mtimeMs, data }
  return data
}

export function validName(name: string): boolean {
  return NAME.test(name)
}

/** Create or update a snippet by name (case-sensitive). Returns the new store. */
export function upsert(name: string, content: string, now = Date.now()): SnippetStore {
  const data = load()
  const clean = name.trim()
  const index = data.snippets.findIndex((snippet) => snippet.name === clean)
  const snippets = data.snippets.slice()
  if (index >= 0) {
    snippets[index] = { ...snippets[index], content, updatedAt: now }
  } else {
    snippets.push({ name: clean, content, createdAt: now, updatedAt: now })
  }
  snippets.sort((left, right) => left.name.localeCompare(right.name))
  return save({ version: 1, snippets })
}

/** Delete a snippet by name. Returns the new store. */
export function remove(name: string): SnippetStore {
  const data = load()
  return save({ version: 1, snippets: data.snippets.filter((snippet) => snippet.name !== name.trim()) })
}

/**
 * Replace every `$$name` reference with its snippet content. Unknown names are
 * left exactly as typed, so `$$doesnotexist` passes through untouched. A single
 * pass, so a snippet whose body contains `$$other` is not expanded again.
 */
export function expand(text: string, snippets?: Snippet[]): string {
  const list = snippets ?? load().snippets
  if (list.length === 0 || !text.includes("$$")) return text
  const map = new Map(list.map((snippet) => [snippet.name, snippet.content] as const))
  return text.replace(/\$\$([A-Za-z0-9][A-Za-z0-9_-]*)/g, (whole, name: string) => map.get(name) ?? whole)
}

/** Turn the two-character `\n` escape into real newlines before storing. */
export function decodeContent(value: string): string {
  return value.replace(/\\n/g, "\n")
}

/** Turn stored content back into a single editable line for the edit prompt. */
export function encodeContent(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\n/g, "\\n")
}

/** One-line preview of a snippet body for lists. */
export function preview(content: string, max = 60): string {
  const line = content.replace(/\s+/g, " ").trim()
  return line.length <= max ? line : `${line.slice(0, max - 1)}…`
}
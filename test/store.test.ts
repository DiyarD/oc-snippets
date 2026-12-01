import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  decodeContent,
  encodeContent,
  expand,
  load,
  remove,
  upsert,
  validName,
} from "../store.ts"

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oc-snippets-"))
  process.env.OC_SNIPPETS_FILE = join(dir, "snippets.json")
})

afterEach(() => {
  delete process.env.OC_SNIPPETS_FILE
  rmSync(dir, { recursive: true, force: true })
})

test("missing file is an empty store", () => {
  expect(load().snippets).toEqual([])
})

test("upsert then load round-trips", () => {
  upsert("explain", "Explain the code")
  expect(load().snippets.map((snippet) => snippet.name)).toContain("explain")
})

test("upsert updates an existing snippet instead of duplicating", () => {
  upsert("k", "v1")
  upsert("k", "v2")
  const matches = load().snippets.filter((snippet) => snippet.name === "k")
  expect(matches.length).toBe(1)
  expect(matches[0]?.content).toBe("v2")
})

test("remove deletes by name", () => {
  upsert("x", "X")
  remove("x")
  expect(load().snippets).toEqual([])
})

test("expand replaces known references and leaves unknown verbatim", () => {
  upsert("explain", "EXPLAINED")
  expect(expand("$$explain and $$doesnotexist")).toBe("EXPLAINED and $$doesnotexist")
})

test("expand replaces every occurrence", () => {
  upsert("a", "A")
  expect(expand("$$a $$a")).toBe("A A")
})

test("expand is a no-op without references", () => {
  upsert("a", "A")
  expect(expand("plain text")).toBe("plain text")
})

test("expand does not recurse into inserted content", () => {
  upsert("a", "$$b")
  upsert("b", "B")
  expect(expand("$$a")).toBe("$$b")
})

test("validName accepts tokens and rejects spaces", () => {
  expect(validName("explain")).toBe(true)
  expect(validName("do-this_2")).toBe(true)
  expect(validName("bad name")).toBe(false)
  expect(validName("")).toBe(false)
})

test("content escapes round-trip through decode/encode", () => {
  expect(decodeContent("a\\nb")).toBe("a\nb")
  expect(encodeContent("a\nb")).toBe("a\\nb")
  expect(decodeContent(encodeContent("line1\nline2"))).toBe("line1\nline2")
})
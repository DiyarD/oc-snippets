/**
 * oc-snippets — server part.
 *
 * Expands `$$name` references in outgoing user prompts using the shared snippet
 * store, so a reference typed by hand (or left behind by the composer menu) is
 * replaced with its snippet just before the message is admitted. Unknown names
 * are left verbatim.
 *
 * The TUI part (tui.tsx) owns the `$` menu and the management modal; this part
 * only needs the prompt hook. If the running OpenCode build lacks the prompt
 * hook, the plugin logs and stays inert — the TUI menu keeps working.
 */
import { Plugin } from "@opencode/plugin"
import { expand } from "./store.ts"

export default Plugin.define({
  id: "oc-snippets",
  async setup(ctx) {
    try {
      const registration = await ctx.session.hook("prompt", (event) => {
        const next = expand(event.prompt.text)
        if (next !== event.prompt.text) event.prompt.text = next
      })
      return () => {
        void registration.dispose()
      }
    } catch (cause) {
      console.error("oc-snippets: prompt hook unavailable; $$ references will not auto-expand", cause)
      return undefined
    }
  },
})
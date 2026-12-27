// @ts-check
// WebMCP adaptér (tech v1.2 kap. 1.1): když prohlížeč nabízí navigator.modelContext, zaregistruje
// tytéž akce jako most lyricon-mcp (src/actions.js = mcp/tools.json) a volá je napřímo v této kartě.
// Bez síťového spojení, bez párování a bez CSP. Nástroje, které obsluhuje jen most (lyricon_pair),
// se nevystavují. API WebMCP je zatím návrh: podporuje registerTool (s unregister / unregisterTool)
// i starší provideContext({ tools }).
(function (LC) {
  'use strict';

  /**
   * @typedef {{ ok: true, data: unknown } | { ok: false, error: { code: string, message: string } }} CallResult
   * @typedef {{ content: { type: 'text', text: string }[], isError?: boolean }} ToolResult
   * @typedef {{ name: string, title?: string, description: string, inputSchema: object,
   *   annotations: { readOnlyHint: boolean, destructiveHint: boolean },
   *   execute: (input: unknown, client?: unknown) => Promise<ToolResult> }} WebTool
   * @typedef {{ registerTool?: (tool: WebTool) => unknown, unregisterTool?: (name: string) => unknown,
   *   provideContext?: (ctx: { tools: WebTool[] }) => unknown, clearContext?: () => unknown }} ModelContext
   */

  /** Výsledek akce jako výsledek nástroje MCP (stejný text jako z mostu, mcp/bridge.js format). @param {CallResult} r @returns {ToolResult} */
  function format(r) {
    if (r.ok) return { content: [{ type: 'text', text: JSON.stringify(r.data) }] };
    return { content: [{ type: 'text', text: r.error.message + '\n(kód chyby: ' + r.error.code + ')' }], isError: true };
  }

  /** Nástroje pro WebMCP z definic akcí (bez nástrojů mostu). @param {(name: string, input: unknown) => Promise<CallResult>} call @returns {WebTool[]} */
  function tools(call) {
    return LC.actions.toolList().filter((t) => {
      const a = LC.actions.get(t.name);
      return !!(a && a.run);
    }).map((t) => ({
      ...t,
      execute: async (/** @type {unknown} */ input) => {
        try {
          return format(await call(t.name, input));
        } catch (e) {
          return format({ ok: false, error: { code: 'failed', message: 'Akce v Lyriconu selhala: ' + (e instanceof Error ? e.message : String(e)) } });
        }
      },
    }));
  }

  /**
   * Zaregistruje akce, když modelContext existuje. Vrací null (WebMCP není), nebo { names, unregister }.
   * @param {{ modelContext: ModelContext | null | undefined, call: (name: string, input: unknown) => Promise<CallResult> }} env
   */
  function register(env) {
    const mc = env.modelContext;
    if (!mc || (typeof mc.registerTool !== 'function' && typeof mc.provideContext !== 'function')) return null;
    const list = tools(env.call);
    /** @type {unknown[]} */
    const regs = [];
    if (typeof mc.registerTool === 'function') for (const t of list) regs.push(mc.registerTool(t));
    else /** @type {(ctx: { tools: WebTool[] }) => unknown} */ (mc.provideContext)({ tools: list });
    return {
      names: list.map((t) => t.name),
      unregister() {
        if (typeof mc.registerTool === 'function') {
          regs.forEach((r, i) => {
            const reg = /** @type {{ unregister?: () => void } | null} */ (r);
            if (reg && typeof reg.unregister === 'function') reg.unregister();
            else if (typeof mc.unregisterTool === 'function') mc.unregisterTool(list[i].name);
          });
        } else if (typeof mc.clearContext === 'function') mc.clearContext();
        else if (typeof mc.provideContext === 'function') mc.provideContext({ tools: [] });
      },
    };
  }

  const api = { register, tools, format };
  LC.webmcp = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));

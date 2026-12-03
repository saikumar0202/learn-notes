#!/usr/bin/env node
// learn-runner: local MCP server (stdio) that runs study-page code examples.
// stdout is the MCP channel; all logging goes to stderr.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { readFileSync } from 'node:fs';
import { loadRegistry, Registry } from './lib/registry.mjs';
import { createRunner, RunnerError, MAX_CODE_BYTES, MAX_STDIN_BYTES, DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS } from './lib/runner.mjs';

const log = (msg) => process.stderr.write(`${msg}\n`);
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const registry = new Registry({ entries: loadRegistry({ log }) });
const runner = createRunner({ registry });

const TOOLS = [
  {
    name: 'list_languages',
    title: 'List languages',
    description: 'List the programming languages learn-runner knows and whether each one is installed on this computer (checked at most once a minute).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'List languages', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'run_code',
    title: 'Run code',
    description: 'Run a code example on this computer in a fresh temporary folder and return its output. One run at a time; the process tree is killed when the time limit is reached.',
    inputSchema: {
      type: 'object',
      properties: {
        language: { type: 'string', description: 'Language id or code-fence alias from list_languages, e.g. "python", "js", "cpp".' },
        code: { type: 'string', description: `Source code (at most ${MAX_CODE_BYTES / 1024} KB).` },
        stdin: { type: 'string', description: `Text fed to the program's standard input (at most ${MAX_STDIN_BYTES / 1024} KB).` },
        timeoutMs: { type: 'number', description: `Time limit for compile + run together, in ms. Default ${DEFAULT_TIMEOUT_MS}, max ${MAX_TIMEOUT_MS}.`, minimum: 1, maximum: MAX_TIMEOUT_MS },
      },
      required: ['language', 'code'],
      additionalProperties: false,
    },
    annotations: { title: 'Run code', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
];

const text = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });
const toolError = (message) => ({ content: [{ type: 'text', text: message }], isError: true });

const server = new Server({ name: 'learn-runner', version: pkg.version }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  try {
    if (name === 'list_languages') return text({ languages: await registry.listLanguages() });
    if (name === 'run_code') return text(await runner.run(args));
    return toolError(`Unknown tool "${name}".`);
  } catch (err) {
    if (err instanceof RunnerError) return toolError(err.message);
    log(`learn-runner: ${err.stack ?? err}`);
    return toolError(`learn-runner internal error: ${err.message}`);
  }
});

await server.connect(new StdioServerTransport());
log(`learn-runner ${pkg.version} ready (${registry.entries.length} languages in registry)`);

# learn-runner

A small local MCP server that runs the code examples from your **Learn** study pages on your own PC.
Claude Desktop starts it in the background (stdio), and the Learn page calls it as `host:runner`
to fill in the output under a code block.

- Two tools: `list_languages` (what's installed) and `run_code` (run one snippet).
- Languages are defined in `languages.json`, not in code. Adding one is a single JSON entry.
- Every run gets a fresh temp folder that is deleted afterwards, a time limit, an output cap and a minimal environment.
- Only dependency: `@modelcontextprotocol/sdk` (exact version pinned, lock file included).

## Install on Windows 11

1. Copy this folder to `D:\Learn\.tools\learn-runner` (any folder works, just change the path below).
2. Open a terminal in that folder and run:
   ```powershell
   npm ci
   ```
3. Optional check: `npm test` (runs the self-tests for whatever languages you have installed).
4. Open Claude Desktop > Settings > Developer > Edit Config, and add `runner` under `mcpServers`
   in `claude_desktop_config.json`:
   ```json
   {
     "mcpServers": {
       "runner": {
         "command": "node",
         "args": ["D:\\Learn\\.tools\\learn-runner\\server.mjs"]
       }
     }
   }
   ```
   (If the file already has other servers, add just the `"runner": { ... }` part inside the existing `mcpServers`.)
5. Fully quit Claude Desktop (tray icon > Quit) and start it again. `runner` should show up in the tools menu.

Node 20+ works; Node 24 (what you have) is ideal. TypeScript needs Node 22.6+.

### Languages and what they need on PATH

| id | Runs with | Notes |
|---|---|---|
| `javascript` | the same `node` that runs this server | always available |
| `typescript` | `node --experimental-strip-types` | types are stripped, not checked; no `enum`/`namespace` |
| `python` | `python`, else `py -3` (Windows); `python3` elsewhere | the Microsoft Store "python" stub is skipped automatically |
| `java` | `java Hello.java` (single-file source launch, JDK 11+) | if the code has `public class Hello`, the file is named `Hello.java` |
| `c` | `gcc` (e.g. MSYS2/MinGW-w64) then the built `main.exe` | |
| `cpp` | `g++ -std=c++20` then `main.exe` | |
| `csharp` | `dotnet run Program.cs` | needs **.NET SDK 10+** (file-based apps). Older SDKs show as unavailable with the reason. The first run is slow (it builds), so pass a bigger `timeoutMs` (up to 30000) |
| `go` | `go run main.go` | first run fills the Go build cache and can take several seconds |
| `rust` | `rustc` then `main.exe` | on Windows needs the MSVC build tools (or the GNU toolchain) that rustup set up |
| `powershell` | `pwsh -File main.ps1` | PowerShell 7, not Windows PowerShell 5.1 |

Installed something new? Availability is re-checked at most once a minute, so it shows up within 60 s (or restart Claude Desktop).

## Tools

### `list_languages` (read-only)
Input: `{}`. Returns text content containing JSON:
```json
{"languages":[{"id":"python","label":"Python 3","fence":["python","py","python3"],"available":true,"version":"3.13.1","reason":null}]}
```
`reason` explains why a language is unavailable, e.g. `"rustc not found on PATH"` or
`".NET SDK 10 or newer is needed ... (found 8.0.404)"`.

### `run_code`
Input:
```json
{"language": "python", "code": "print(input())", "stdin": "hi\n", "timeoutMs": 10000}
```
- `language`: an id or any `fence` alias (`py`, `js`, `c++`, ...), case-insensitive.
- `code`: at most 100 KB. `stdin`: optional, at most 100 KB (programs get end-of-input if it's omitted).
- `timeoutMs`: default 10000, max 30000. Compile and run share this budget.

Returns text content containing JSON:
```json
{"stdout":"hi\n","stderr":"","exitCode":0,"timedOut":false,"durationMs":41,"truncated":false,"language":"python"}
```
- Compile errors come back as a normal result: compiler output in `stderr`, non-zero `exitCode`, plus a `[learn-runner] compile failed` line.
- `timedOut: true` and `exitCode: null` when the time limit killed it.
- stdout and stderr are each cut at 64 KB (`truncated: true`). A program that keeps printing far past that is stopped early.
- Unknown or unavailable language, or input that is too large, is an MCP tool error (`isError: true`) with a plain message.

## Add a language (example: Kotlin)

Add one entry to the `languages` array in `languages.json`:

```json
{
  "id": "kotlin",
  "label": "Kotlin",
  "fence": ["kotlin", "kt"],
  "file": "main.kt",
  "detect": ["kotlinc", "-version"],
  "compile": ["kotlinc", "{file}", "-include-runtime", "-d", "{dir}/main.jar"],
  "run": ["java", "-jar", "{dir}/main.jar"],
  "passEnv": ["JAVA_HOME"]
}
```

On Windows `kotlinc` is a `.bat` file, and batch files can't be started without a shell (that's deliberate here). Point `detect`/`compile` at a real `.exe` instead, or run the compiler jar with `java -jar`.

To keep your own languages out of the shipped file, put them in a separate JSON file (same `{"languages": [...]}` shape) and set the env var in the Claude Desktop config:
```json
"runner": {
  "command": "node",
  "args": ["D:\\Learn\\.tools\\learn-runner\\server.mjs"],
  "env": { "LEARN_RUNNER_LANGUAGES": "D:\\Learn\\.tools\\my-languages.json" }
}
```
Entries there add new languages or replace a built-in one with the same `id`. `{"id": "powershell", "disabled": true}` hides one.
Bad entries are skipped and the reason is logged to Claude Desktop's MCP log (`mcp-server-runner.log`).

### Entry fields

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | lower-case id the page uses |
| `label` | yes | display name |
| `fence` | no | code-fence names that map to this language |
| `file` | yes | source file name written into the temp folder |
| `fileFromCode` | no | `{"pattern": "<regex>", "file": "$1.java"}`, names the file from the code |
| `detect` | yes | command that must exit 0; the first `x.y.z` in its output becomes `version` |
| `minVersion`, `minVersionReason` | no | unavailable (with that reason) if the detected version is lower |
| `compile` | no | runs first; non-zero exit stops and returns the compiler output |
| `run` | yes | the program run; gets `stdin` |
| `env` | no | extra fixed env vars, e.g. `{"PYTHONUTF8": "1"}` |
| `passEnv` | no | names of your env vars to pass through (everything else is dropped) |
| `os` | no | e.g. `["win32"]`: only use this entry/variant on that OS |
| `variants` | no | list of alternative `{detect, run, compile, os, ...}`; the first whose `detect` works is used |

Commands are always arrays of arguments, never one shell string. Placeholders:
`{file}` source file path, `{dir}` the temp folder, `{exe}` compiled program path (`main.exe` on Windows, `main` elsewhere), `{node}` the Node.js running this server.

## Security notes (read this)

- **This runs real code on your PC with your user account's permissions.** It can read and write your files and use the network like any program you start yourself. Only run code you'd be happy to run in a terminal.
- **There is no network or filesystem sandbox.** That isn't possible from a plain Node process on Windows. The protections here are about accidents (runaway loops, huge output, leftover files), not about stopping hostile code.
- What it does do: no shell (`shell: false`, so no command injection through arguments), hidden windows, a fresh temp folder per run (deleted after), a minimal environment (PATH, SystemRoot, TEMP/TMP, HOME/USERPROFILE and per-language extras; your other env vars and secrets aren't passed), the whole process tree killed on timeout (`taskkill /pid <pid> /T /F` on Windows), 64 KB output caps, and only one run at a time.
- `run_code` is marked as not read-only, so **Claude Desktop asks you to confirm each run.** Leave that prompt on. Don't pick "always allow" unless you trust everything that will call it. `list_languages` is read-only and doesn't prompt.

## Second mode: `learnfiles` (move, trash and restore inside your Learn folder)

The same `server.mjs` can also run as a separate server that only reorganizes files inside one folder.
It runs **no code** and has none of the runner tools. Add a second entry next to `runner` in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "runner": {
      "command": "node",
      "args": ["D:\\Learn\\.tools\\learn-runner\\server.mjs"]
    },
    "learnfiles": {
      "command": "node",
      "args": ["D:\\Learn\\.tools\\learn-runner\\server.mjs", "--mode", "files", "--root", "D:\\Learn"]
    }
  }
}
```

`--root` is required. Without it, or if the folder doesn't exist, the server refuses to start; the reason is in Claude Desktop's `mcp-server-learnfiles.log`.

### Tools

All paths are **relative to the root and use `/`**, e.g. `notes/java/intro.md`. Every result is text content containing JSON.

| Tool | Input | Result | Notes |
|---|---|---|---|
| `move_path` | `{from, to}` | `{from, to}` | Move or rename a file or folder. Refuses if `to` exists. Creates missing parent folders. |
| `trash_path` | `{path}` | `{path, trashPath}` | Moves it to `.trash/<YYYYMMDD-HHMMSS>/<path>`, or `<stamp>-2`, `-3`... if that spot is taken. Nothing is ever permanently deleted. |
| `restore_path` | `{trashPath, to?}` | `{trashPath, to}` | Moves it back, to the original path by default. Refuses if the target exists. Removes the stamp folder once it's empty. |
| `list_trash` | `{}` | `{items:[{trashPath, path, trashedAt, size, isDir}]}` | Read-only. `size` is in bytes (whole folder for folders). |

`list_trash` is marked read-only. The other three aren't, so Claude Desktop asks before each one (none are marked destructive, since everything can be undone).
Each `.trash/<stamp>/` folder holds a small `.learnfiles.json` that records what was trashed and when.

### What it refuses (as a tool error with a clear message)

- absolute paths (`/x`, `\x`, `\\server\share`) and drive letters (`C:\...`, `D:/...`)
- backslash separators (use `/`) and any `..` segment
- the root itself (`.`)
- anything under `.git` (at any depth) or `.tools`, so it can't touch your repo internals or this server
- `.trash` as a `move_path`/`trash_path` source or as any destination. Only `restore_path` reads from `.trash`.
- links that lead outside the root: real paths are resolved, and both the source and the destination's nearest existing folder must stay inside `--root`
- a missing source, an existing target, or moving a folder into itself

Moves use `fs.rename`. If the source and target are on different drives (e.g. through a junction), it copies and then removes the original instead.

## Files

- `server.mjs`: MCP wiring (stdio) for both modes. Logs go to stderr only.
- `lib/files.mjs`: the `learnfiles` tools and path checks.
- `languages.json`: the language registry.
- `lib/registry.mjs`: loads and validates the registry, OS variants, detection with a 60 s cache.
- `lib/runner.mjs`: input limits, temp folder, compile then run, run queue.
- `lib/exec.mjs`: spawning, output caps, process-tree kill.
- `lib/env.mjs`: the minimal environment.
- `test/`: `npm test` (unit tests plus end-to-end tests through the MCP SDK client, for both modes).

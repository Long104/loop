# Loop

AI agent orchestrator — run tasks through agents with auto-loaded skills.

```
$ loop run "add hono auth routes"
$ loop add "refactor auth middleware"   # queue background task
$ loop start                            # start worker pool
$ loop serve                            # web dashboard at :3784
```

## Quick Start

```bash
# Install dependencies
pnpm install

# Initialize config + skills directory
pnpm dev init

# Run a task
pnpm dev run "your task description"
```

## Commands

| Command | Description |
|---|---|
| `loop init` | Initialize `~/.loop/config.yaml` + skills directory |
| `loop run <task>` | Run a single task through the agent pipeline |
| `loop add <task>` | Queue a background task |
| `loop start` | Start the background worker pool |
| `loop stop` | Stop the worker pool |
| `loop status` | Show queue + worker status |
| `loop list` | List all tasks grouped by status |
| `loop logs <id>` | Show output for a specific task |
| `loop history` | Show past task history |
| `loop cancel <id>` | Cancel a pending/running task |
| `loop delete <id>` | Delete a task from the database |
| `loop serve` | Start the web dashboard (port 3784) |

## Architecture

```
loop run "task"
    │
    ▼
1. Strategist ── parse task, scan project, detect skills
    │
    ▼
2. Skill Loader ── load SKILL.md from 3 sources (~/.loop, .opencode, ~/.agents)
    │
    ▼
3. Weaver ── spawn agent (opencode/claude-code) in isolated git worktree
    │
    ▼
4. Critic ── 5 checks (exit code, output, error regex, git changes, tsc)
    │
    ╰── FAIL ──► retry with feedback (max: 2)
    │
    ╰── FAIL after retries ──► fallback agent
```

## Deployment

### Docker

```bash
docker build -t loop .
docker run -d --name loop \
  -v ~/.loop:/root/.loop \
  -p 3784:3784 \
  -e OPENCODE_API_KEY=your-key \
  loop
```

### Docker Compose

```bash
cp .env.example .env  # fill in API keys
docker compose up -d
```

### Render

1. Push to GitHub
2. Create Web Service on Render, connect repo
3. `render.yaml` is auto-detected
4. Set API keys in Render dashboard

## Testing

```bash
pnpm test           # run unit tests
pnpm typecheck      # TypeScript type checking
```

## License

MIT

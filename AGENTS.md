# AGENTS.md

Instructions, architecture guide, and operational conventions for AI agents and developers working in `ZeroChat`.

---

## 1. Project Overview & Philosophy

`ZeroChat` is a lightweight, zero-dependency, self-hosted web application for roleplaying with AI characters. It provides multi-character chat threads, persona switching, branching conversation trees, an AI-driven dynamic visual pose/expression director, signature scenarios, and universal JSON backup/export/import.

### Core Architectural Principles
1. **Zero External Dependencies**:
   - The backend runs entirely on modern Node.js built-ins (`node:sqlite`, `http`, `fs`, `os`, `path`).
   - There are **no npm dependencies** in `package.json` (no Express, no ORMs, no external SQLite wrappers).
   - Never add third-party npm packages unless explicitly instructed by the user.
2. **Vanilla Web Frontend**:
   - Built with standard ES6+ JavaScript, semantic HTML5, and modern CSS3.
   - No frontend framework (no React, Vue, Svelte), no bundler, no transpiler (no Webpack, Vite, Babel, Tailwind).
   - Edits take effect immediately upon browser refresh.
3. **Local-First & Data Durability**:
   - Conversations, characters, presets, settings, and image assets are stored locally in an embedded SQLite database (`aichat.db`).
   - WAL (Write-Ahead Logging) mode and automatic snapshot backups protect user data against corruption and accidental deletion.
4. **Monochrome Design System**:
   - UI navigation, tabs, action buttons, and modal dialogs use clean, monochrome SVG icons matching the design aesthetic rather than colored emoji glyphs.

---

## 2. Tech Stack & Runtime Requirements

- **Runtime**: Node.js **>= 22.5.0** (required for the native `node:sqlite.DatabaseSync` module).
- **Environment**: Linux / macOS / Windows with standard POSIX or Node runtime.
- **Port & Networking**:
  - Default port: `3000` (configurable via `PORT` environment variable).
  - Default bind: `0.0.0.0` (all network interfaces, accessible across local network).
  - Bind loopback only: Set `HOST=127.0.0.1`.
- **Scripts**:
  - Start server: `npm start` or `node server.js`
  - Syntax check: `node -c server.js db.js app.js`

---

## 3. Repository Structure & File Map

```text
~/ZeroChat
├── package.json       # Project metadata and start script (0 dependencies)
├── .gitignore         # Ignores aichat.db*, backups/, and node_modules/
├── README.md          # User documentation, feature overview, and quickstart
├── migrate-scenarios.js # Database migration script: backups DB & splits characters and scenarios
├── server.js          # Native HTTP server, REST/SSE routing, LLM streaming, pose agent & build agent
├── db.js              # SQLite schema, tree management, backups, export/import
├── index.html         # Minimal app shell for the reimagined frontend
├── styles.css         # Complete dark/light design system, components, responsive chat UI
├── app.js             # Frontend entry — imports ./js/main.js
└── js/
    ├── main.js        # Hash router, sidebar, command palette (Ctrl/Cmd+K), global events
    ├── core.js        # Icons, modal stack, popovers, toasts, confirm, image processing
    ├── api.js         # Bootstrap, REST/SSE helpers, state, theme/UI persistence, poses
    ├── markdown.js    # Roleplay markdown renderer, macro/tag expansion and previews
    ├── render.js      # Shared avatars, empty states, export helpers
    ├── views.js       # Home/conversations, Characters, Scenarios, Personas libraries
    ├── launcher.js    # Unified new-story flows: Character, Solo environment, Group scene
    ├── chat.js        # Chat surface, branch tree UI, streaming, composer, directives
    ├── editors.js     # Character (+ poses), Scenario, Persona, Preset editor sheets
    ├── crop.js        # Interactive two-pass image cropper used by upload flows
    ├── settings.js    # Settings pages: AI, presets, appearance, features, backup/data
    ├── modelpick.js   # Provider model list fetch and suggestions
    ├── import.js      # JSON backup/card import dialog
    └── agent.js       # Built-in Build Agent drawer (SSE streaming, tools, attachments)
```

### Detailed Component Roles
- **`server.js`**:
  - Custom HTTP router with MIME handling and path traversal protection for static files.
  - REST API endpoints for characters, chats, tree nodes, poses, personalities, presets, settings, export, and import.
  - Server-Sent Events (SSE) streaming endpoints (`/api/chats/:id/messages`, `/api/chats/:id/generate`, `/api/agent/chat`).
  - LLM client integrations for OpenAI-compatible APIs (`/v1/chat/completions`) and Anthropic (`/v1/messages`).
  - Dynamic Pose Director Agent (`runPoseAgent`) using Jev (a fast, low-cost decision model via OpenRouter Decisions API or custom OpenAI-compatible provider) to select matching character poses.
  - Built-in AI Build Agent: `runAgentChat` tool-calling loop, `agentToolDefs`/`runAgentTool` tool set, `buildAgentSystem` live-context system prompt, and `/api/agent/*` routes.
  - Chat rename endpoint (`POST /api/chats/:id/rename`).
  - Saved solo scenes endpoints (`GET/POST /api/solo-scenes`, `GET/PUT/DELETE /api/solo-scenes/:id`, export route).
- **`db.js`**:
  - `DatabaseSync` initialization, WAL configuration, and graceful checkpointing on shutdown.
  - Database snapshot backup engine: automated backups to `backups/` on startup and prior to destructive actions.
  - Chat tree data structures, tree path algorithms (`pathNodes`, `treeTip`, `poseOnPath`, `activeChildId`).
  - Universal Export/Import engine (`exportData`, `importData`) supporting JSON card backups.
  - Hidden built-in environment character (`env-solo`) anchoring character-less solo environment chats; excluded from rosters/exports.
  - Additive `solo_scenes` table storing reusable environment-only scenes; included in full exports/imports and database snapshots.
  - `is_environment` additive column + compatibility with older databases/missing columns.
  - Agent conversation log (`agent_messages` table + `getAgentMessages`/`addAgentMessage`/`clearAgentMessages`).
  - Idempotent database seeder (`seedIfEmpty`) providing demo characters and conversations without collision.
- **`index.html`**:
  - Minimal accessible shell: sidebar/main roots, Build Agent drawer chrome, modal/palette/toast roots.
- **`js/main.js`**:
  - Hash-based routing (`#/home`, `#/chat/:id`, `#/characters`, `#/scenarios`, `#/personas`, `#/settings/:tab`).
  - Renders the unified sidebar (library nav, recent chats, active persona/preset, theme toggle).
  - Command palette (Ctrl/Cmd+K) searching conversations, characters, scenarios, personas and actions.
- **`js/chat.js`**:
  - Branching chat surface with scenario/environment cards, message actions, inline edit, AI rewrite, variants, regenerate/delete, directives.
  - SSE streaming with optimistic messages, group-turn beat updates, pose events, generation recovery.
  - Composer tools: Steer scene (OOC), Respond as me, Let a character speak, attach saved characters to solo directives.
  - Dynamic background crossfade with split/single modes and pose-aware backdrop.
- **`js/launcher.js`**:
  - Unified new story modal: Character (open/signature/AI/scenario openings), Solo environment, Group scene.
  - Missing-variable step for scenarios and AI-generated opening flows.
- **`js/editors.js`**:
  - Right-side sheets for Character (profile/signature scene/variables/poses), Scenario (write/variables/preview), Persona and Preset.
  - Interactive canvas cropper (`crop.js`): square icon crop then free-shape full-image crop (with skip), preserving transparency where possible; `core.processImageFile` remains for non-cropped uploads/attachments.
- **`js/settings.js`**:
  - Settings tabs for AI Connection, AI Presets, Appearance & Visuals (dark/light theme + poses/background), Features & Chats, Backup & Data.
- **`js/agent.js`**:
  - Build Agent drawer: streamed replies, tool cards, image results, attachments, revert/delete/regenerate, resizable width.

## 4. Key Subsystems & Architecture

### 4.1 Chat Tree Branching System
Chats are not flat message lists; each chat contains a tree represented as JSON in `chats.tree`:
```json
{
  "nodes": {
    "root": { "id": "root", "role": "root", "children": ["node-1"], "active": 0 },
    "node-1": {
      "id": "node-1",
      "role": "user",
      "content": "Hello",
      "parent": "root",
      "children": ["node-2", "node-3"],
      "active": 1,
      "createdAt": 1700000000000
    }
  }
}
```
- **Node Roles**: `root`, `scenario`, `user`, `char`, `injection` (OOC directive), `summary` (compacted narrative overview).
- **Branch Operations**:
  - **Edit**: Creates a new sibling node, re-parents downstream subtree to the new variant, and updates `parent.active`.
  - **Regenerate**: Attaches a new child variant to the parent prompt and sets it as active.
  - **Delete**: Prunes the target node and its entire subtree, re-adjusting parent active bounds.
  - **Directives Exception**: Directives (`injection` nodes) are spliced out instead of pruning downstream nodes; their children re-attach to the parent, preserving the subsequent conversation.
  - **Switch**: Changes `parent.active` index between alternative variants.

### 4.2 Dynamic Pose Director & Background Display
Characters support multiple poses (`poses` table) containing an image and descriptive guidance (e.g., *Sitting*, *Close-up*, *Leaning in*).
- **Trigger**: During reply streaming, `runPoseAgent(...)` runs asynchronously to select the matching pose.
- **Decision Engine**: Uses **Jev**, a fast, low-cost System One decision model specializing in selecting options based on text input.
- **Pose Stamps on Nodes**: When a pose changes, `node.poseId` is saved on the character's reply node for branch-accurate visual reverts.
- **Group Background Showcase**: Group chats automatically arrange as many full-height, uncropped character images side by side as fit the viewport. Visible picks prioritize recent turn speakers, filled randomly to capacity; overflow characters appear in the right-side `#chat-bg-rail` to manually bring back (pinned, with reset). The visible set updates as different characters speak; window resize recalculates capacity. Single-character chats still use the two-layer crossfade and `bgFit`.

### 4.3 Composer, Steer Scene (OOC), & "Respond as Me"
- **Normal Input**: Typing sends messages directly to the character (`sendUser`).
- **Composer Actions Menu (⚡)**: Opens a popover (`renderComposerActionsMenu`) with:
  - **Steer scene (OOC)**: Arms directive mode (`setSteerMode`, tinted input, `sendInjection`).
  - **Respond as me**: Generates a first-person user response (`respondAsMe`, input text serves as guidance). Prompts strictly enforce first-person narration ("I", "me", "my"), never third-person narration ("*{{user}} smiles*").
- **Interactive Response Banner (`#composer-directive-bar`)**:
  - Appears whenever the active conversation branch ends with an unreplied node:
    - **Directive waiting** (amber bar): Shows `I.zap` icon, directive status, and `Generate reply now ➔`.
    - **Response ready** (blue bar): Shows `I.user` icon, response readiness, a **Regenerate** button to regenerate an alternative user message variant, and `Generate reply now ➔` to prompt the character (or group) response.
  - Automatically hides once generation starts or a character reply is added.
- **Sidebar & Textarea Resizing**:
  - Left sidebar resizes on desktop via drag handle (`#sidebar-resize-handle`, width persisted in `localStorage`).
  - Textareas auto-grow and provide touch-drag handles (`.touch-resize-handle`).

### 4.4 Signature Scenarios & Scenario Management
- **Signature Scenarios**:
  - Configurable directly within Character Edit (`#modal-char`) with Edit and Preview tabs and touch-resize handles.
  - Bound exclusively to that specific character (`characters.scenario`).
  - Does **not** appear in the global Scenarios tab (`#panel-scenarios`), keeping it private to the character.
  - Strictly limited to `{{char}}` and `{{user}}` variables; custom variables are ignored and not evaluated.
  - Selected by default in the scenario picker modal (`#modal-pick-scenario`).
- **Global Scenarios**:
  - Shared across characters, supporting custom `{{tag}}` variable substitution matrices and special notes.
  - **Per-persona variables**: each scenario stores a separate `persona_variables` map (`{ personaId: { tag: value } }`) alongside `character_variables`. Personas also have their own default `variables`; scenario persona values override persona defaults, and character values win if a tag exists in both namespaces.
  - **Saved solo scenes** store their own `persona_variables` map for per-solo-scene persona values (no character map).
- **Variable Expansion**:
  - Handled via `expandPromptMacros` across all generation routes (`/messages`, `/generate`, `/generate-scenario`, `/generate-group-scenario`, `/assist-scenario`, `/ai-edit`).
  - Supports common aliases: `{{char}}`, `{{character}}`, `{{bot}}`, `{{char_name}}`, `{{user}}`, `{{persona}}`, `{{user_name}}`.

### 4.5 Built-in AI Build Agent
Long-running assistant conversation stored in `agent_messages` (persisted thread; clearing snapshots the DB first).
- **Endpoint**: `POST /api/agent/chat` (SSE). Delivers events: `delta`, `status`, `tool_call`, `tool_result`, `done`, `error`.
- **Live Context Injection**: Every turn calls `buildAgentSystem(settings)`, injecting persona, active preset writing rules, presets library overview, characters/scenarios/solo-scene rosters and recent conversations.
- **Tool-Calling Loop**: Iteration budget configurable via `agentMaxIterations` setting (default 30, max 100) with live delta streaming (`agentCallOpenAI` / `agentCallAnthropic`), graceful fallback to non-streaming retries, and JSON-aware result capping (`capToolResultJson`).
- **Tools**:
  - `site_overview`, `list_characters`, `get_character`, `create_character`, `update_character`, `set_character_variables`, `delete_character`.
  - `set_signature_scenario`: Dedicated tool for managing character signature opening scenes.
  - `list_scenarios`, `get_scenario`, `create_scenario`, `update_scenario`, `set_scenario_character_variables`, `set_scenario_persona_variables`, `delete_scenario`.
  - `list_solo_scenes`, `get_solo_scene`, `create_solo_scene`, `update_solo_scene`, `set_solo_scene_persona_variables`, `delete_solo_scene`, `start_solo_chat`: Manage saved environment-only scenes (including per-persona variables) and launch solo chats directly.
  - `list_chats`, `create_chat`, `rename_chat`, `delete_chat`: Inspect conversations and start/rename/delete single-character, group or solo chats.
  - `list_personas`, `get_persona`, `create_persona`, `update_persona`, `set_persona_variables`, `set_active_persona`.
  - `list_presets`, `get_preset`, `create_preset`, `update_preset`, `delete_preset`, `set_active_preset`.
  - `list_poses`, `create_pose`, `update_pose`, `set_default_pose`, `delete_pose`.
  - `read_chat`: Defaults to one-call `digest` overview of the whole active branch; supports `query` keyword search, exact `linear` range slices and `tree` branch mode; identifies solo/group chats and includes solo environment text.
  - `generate_image`, `edit_image`, `apply_image`: Image generation, editing, and portrait/pose application.
- **Session Checkpoints & Rollbacks**:
  - Atomic database checkpoint (`agent-session-checkpoint.db`) taken before the first mutation.
  - Turn checkpoints (`agent-turn-${msgId}.db`) track per-turn mutations for granular rollback on delete or regenerate.
- **Multimodal Attachments & Vision**:
  - Supports image uploads via drawer paperclip, drag-and-drop, and clipboard paste (`POST /api/agent/attach`).
  - Normalized client-side (scaled to ≤1536px, WebP/PNG) and passed to vision-capable models as native vision blocks.

### 4.6 Multi-Character Group Chats & Turn Orchestration
- **Creation (`POST /api/chats`)**:
  - Supports 2 or more characters (`chats.character_ids`).
  - Supports open scenes and AI-generated multi-character opening scenes featuring all participants.
  - AI-generated openings return `{ scenario, messages }` splicing individual character opening turns into the tree.
  - **AI Assisted Scenario Generator** (`🪄` card in scenario picker) provides collaborative draft generation and refinement.
- **Single-Request Whole-Turn Generation (`runGroupTurn`)**:
  - Generates the entire character turn in one LLM request as tagged beats (e.g. `[Luna] *smiles* "Hello"`, `**Rex:** *nods* "Hey"`).
  - Streamed live through `createGroupTurnParser`, which tokenizes character names and respects line boundaries to prevent mid-dialogue splits.
  - Emits `next_char`, `delta`, and `reply_saved` events, persisting each beat as an independent tree node.
  - First beat belongs to the chat's primary character; subsequent speakers dynamically update avatars and badges.
- **Narration Person Convention**:
  - Action/narration between asterisks is written from outside the character (character is "she"/"he"/name, user is "you").
  - Spoken dialogue inside double quotes uses first person "I".
- **Regeneration**:
  - Regenerating rewinds to the turn start (`groupAnchorId`) and re-runs the whole group turn in one call.
  - Manual "Let [Name] speak" retains the single-reply path (`generateReplyStream`).

### 4.7 Long Chat Compaction & Auto-Titling
- **Long Chat Context Limits (`longChatStrategy`)**:
  - `nothing`: Retains full history.
  - `compact`: Summarizes earlier messages into a `summary` node after the opening scene once token threshold is reached.
  - `delete`: Prunes oldest messages following the opening scene node.
- **Auto Title Generation**: Automatically triggers concise title generation after `autoTitleInterval` turns or `autoTitleIdleMinutes` idle period.
- **On-the-Fly AI Editing**: Rewrite character messages with instructions via inline prompt box (`POST /api/chats/:id/nodes/:nodeId/ai-edit`).

### 4.8 Feature Toggles & Settings
Settings include dedicated tabs for:
- **AI Connection**: Provider credentials, model selection, reasoning effort, and Agent connection overrides.
- **Visuals & Poses**: Pose director settings, likelihood, and recheck intervals.
- **AI Presets**: Writing style instructions, temperature, and provider configurations.
- **Backup & Data**: Full JSON export and transaction-protected import with automatic database snapshots.
- **Features**: Individual feature toggles for AI Agent, AI response editing, auto-titling, long chat compaction, and multi-character group turns.

---

## 5. Development Guidelines & Rules for Agents

When contributing to this codebase, adhere to the following rules:

1. **Maintain Zero Dependencies**:
   - Do NOT run `npm install <package>`.
   - Use Node.js built-ins (`crypto`, `http`, `fs`, `path`, `node:sqlite`).
2. **Schema Alterations**:
   - Never drop tables or make destructive schema migrations.
   - Use `ensureColumn(table, col, ddl)` in `db.js` for adding non-breaking columns with sensible defaults.
3. **Data Protection Invariants**:
   - Any new destructive operation (such as batch deletes or resets) MUST call `snapshotBeforeDestructive()` before executing SQL.
4. **Chat Tree Invariants**:
   - The `root` node must never be removed.
   - Every node must have a valid `parent` (except `root`).
   - `parent.children` must contain valid node IDs.
   - `parent.active` must stay within `0 <= active < parent.children.length`.
5. **Code Style**:
   - JavaScript: Modern ES6+ standard syntax.
   - Keep icons monochrome SVG conforming to the existing UI icon set.
   - Avoid build steps; all files must run directly in Node or evergreen browsers.
6. **Verification Checklist**:
   - Check JavaScript syntax: `node -c server.js db.js app.js`.
   - Verify server startup and cleanly shut down without WAL lock issues.

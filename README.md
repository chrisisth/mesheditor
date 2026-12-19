## Fork changes vs. upstream

This fork contains several fixes and editor improvements, for the 3D Mesh Editor by @peer2p

### Current `main`

- **Safer topology edits:** keeps per-vertex attributes, including packed skinning data, aligned when mesh tools add or change vertices. This covers operations such as knife cuts, extrusion, facets, bevels, UV unwrap, sculpt retopology, and MiniCAD edits, including undo/redo.
- **Create Face and selection feedback:** creates a triangle from three selected vertices with validation and undo/redo; adds adjustable vertex-handle sizing, improves vertex picking and handle feedback, and previews the hovered face without changing the selection.
- **More reliable import/export:** avoids exporting editor-only camera and light objects, clears leftover rig/root transforms when loading another file, and supports glTF/GLB export in wireframe mode.
- **Clearer outliner hierarchy:** improves readability of deeply nested trees while keeping nodes accessible.

### Upstream-facing branches

| Branch | Scope |
| --- | --- |
| `Create-Face-upstream` | Create Face from three selected vertices, adjustable vertex-handle sizing, improved vertex picking/handle feedback, face-hover preview, and wireframe glTF/GLB export. Single-commit export of the work developed on `Create-Face`. |
| `fix/skinning-buffers-topology-edits` | Preserves per-vertex attributes, including packed skinning data, across topology-changing edits and undo/redo. |

These two branches both touch vertex-attribute alignment code. Review that overlap when merging or sequencing the pull requests to avoid applying the same supporting changes twice.

### Additional fixes without a dedicated upstream branch

These changes are already part of this fork's `main`, but they arent ready yet, maybe someone can find a better fix for these:

| Problem | Fix | Current branch |
| --- | --- | --- |
| Editor-only cameras or lights could be included in exported models, and rig/root transforms from a previous import could remain after loading another file. | Exclude editor-only objects from exports and reset stale imported transforms. | `Fix-Export`; included in `main`. |
| Deeply nested outliner hierarchies were difficult to navigate in the  Scene Objects dialog. | Improve tree readability while keeping every node accessible. | `dialog-header-resize`; included in `main`. |

---

# 3D Mesh Editor

[![Homepage](https://img.shields.io/badge/Homepage-peer2p.github.io%2Fmesheditor-0969da?logo=githubpages&logoColor=white)](https://peer2p.github.io/mesheditor/)
[![Developer Docs](https://img.shields.io/badge/Docs-Developer%20%26%20SDK-8957e5)](https://peer2p.github.io/mesheditor/docs.html)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-blue?logo=typescript)](https://www.typescriptlang.org/)
[![Babylon.js](https://img.shields.io/badge/Babylon.js-9.29-orange?logo=babylon.js)](https://www.babylonjs.com/)
[![Electron](https://img.shields.io/badge/Electron-45.1-47848F?logo=electron)](https://www.electronjs.org/)
[![Docker (GHCR)](https://img.shields.io/badge/Docker-ghcr.io%2Fpeer2p%2Fmesheditor-2496ED?logo=docker&logoColor=white)](https://github.com/peer2p/mesheditor/pkgs/container/mesheditor)
[![Touch & Mobile](https://img.shields.io/badge/Touch%20%26%20Mobile-iPad%20%7C%20iPhone%20%7C%20Android-2ea043)](README.md#touch--mobile-controls)
[![Published on webcomponents.org](https://img.shields.io/badge/webcomponents.org-published-blue.svg)](https://www.webcomponents.org/element/mesheditor)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/peer2p/mesheditor)

**Homepage & Live Web App:** [https://peer2p.github.io/mesheditor/](https://peer2p.github.io/mesheditor/) · **Deploy Guide:** [deploy.html](https://peer2p.github.io/mesheditor/deploy.html) · **Developer Docs & SDK:** [docs.html](https://peer2p.github.io/mesheditor/docs.html)

A free, open-source 3D modeling studio and mesh manipulation workbench built with **TypeScript** and **Babylon.js 9.x**. Works 100% client-side across **Desktop, Tablet & Mobile Touch Devices** with optional **Bring-Your-Own-AI (BYO-AI)** and **Live MCP** integration:

1. **Standalone Web Application (Desktop & Touch/Mobile)** — Full-featured browser 3D studio with responsive UI for iPad, iPhone, Android tablets/phones, and desktop browsers.
2. **Self-Hosted Docker Container** — Multi-arch `linux/amd64` & `linux/arm64` image on `ghcr.io/peer2p/mesheditor` with Web UI on `:8080`, integrated Local AI & MCP Bridge on `:8787`, and bundled stdio MCP server.
3. **Desktop Application (Electron)** — Native macOS `.dmg`, Windows `.exe`, and Linux `.AppImage`/`.deb` installers with auto-started Local AI & MCP Bridge.
4. **Embeddable Web Component & NPM SDK** — Drop-in `<mesh-editor>` Custom Element and Plugin API (see [Developer Documentation](https://peer2p.github.io/mesheditor/docs.html)).

Distributed under the **[Apache License 2.0](LICENSE)**.

---

## Table of Contents

- [Quick Start: Running Locally](#quick-start-running-locally)
- [Self-Hosted Docker Deployment](#self-hosted-docker-deployment)
  - [Quick Start (`docker run`)](#quick-start-docker-run)
  - [Docker Compose](#docker-compose)
  - [Exposed Ports & Endpoints](#exposed-ports--endpoints)
  - [Environment Variables](#environment-variables)
  - [Connecting External MCP Clients](#connecting-external-mcp-clients-no-local-nodejs-required)
  - [Building Locally](#building-locally)
- [Desktop Application (Electron)](#desktop-application-electron)
- [Viewport Navigation & Controls](#viewport-navigation--controls)
  - [Touch & Mobile Controls](#touch--mobile-controls)
  - [Mouse Controls](#mouse-controls)
  - [Keyboard Navigation](#keyboard-navigation)
  - [Transformation Gizmos & Editing Shortcuts](#transformation-gizmos--editing-shortcuts)
- [Studio Capabilities](#studio-capabilities)
- [Bring-Your-Own-AI (BYO-AI), Live MCP & Neural 3D](#bring-your-own-ai-byo-ai-live-mcp--neural-3d)
  - [Two Ways to Interact with AI](#two-ways-to-interact-with-ai)
  - [Supported LLM / VLM Endpoints](#supported-llm--vlm-endpoints)
  - [Local AI Bridge (`agy`, `copilot`, `claude`, `codex`, `gemini`)](#local-ai-bridge-agy-copilot-claude-codex-gemini)
  - [Live Mesh Editor MCP Server](#live-mesh-editor-mcp-server)
  - [Hybrid Neural 3D Generators (TRELLIS 2, Hunyuan3D, Hi3D)](#hybrid-neural-3d-generators-trellis-2-hunyuan3d-hi3d)
- [Integration & Developer Documentation](#integration--developer-documentation)
- [License](#license)

---

## Quick Start: Running Locally

Requires **Node.js 20+** and **npm**.

```bash
# 1. Clone the repository
git clone https://github.com/peer2p/mesheditor.git
cd mesheditor

# 2. Install dependencies
npm install

# 3. Start the development server on http://localhost:8080
npm run dev
```

Open **http://localhost:8080** in your browser. During `npm run dev`, the Webpack Dev Server automatically mounts all Local AI Bridge & MCP routes at `/api/copilot/v1/`, `/api/antigravity/v1/`, `/api/cli/v1/`, and `/api/mcp/`.

### Production Web Build & Standalone Bridge

```bash
# Build static production bundle into dist/ (ready for Nginx, Caddy, S3, or GitHub Pages)
npm run build

# Serve the production build locally on http://localhost:8080
npm run prod

# Optional: Run the standalone Local AI & MCP Bridge on port 8787
npm run ai:bridge
```

---

## Self-Hosted Docker Deployment

Run Mesh Editor completely self-hosted on your local machine, NAS, homelab, Raspberry Pi, or internal team server using the official multi-architecture Docker image (`linux/amd64` & `linux/arm64`) published to GitHub Container Registry (**GHCR**).

A single lightweight `node:22-alpine` container serves both the production **Web UI** and the integrated **Local AI & MCP Bridge**, while also bundling the runnable stdio **MCP Server** (`scripts/mesheditor-mcp-server.js`).

### Quick Start (`docker run`)

```bash
docker run -d \
  --name mesheditor \
  -p 8080:8080 \
  -p 8787:8787 \
  --add-host=host.docker.internal:host-gateway \
  ghcr.io/peer2p/mesheditor:latest
```

Then open **http://localhost:8080** in your browser.

### Docker Compose

Use the included [`docker-compose.yml`](docker-compose.yml):

```bash
# Pull and start in the background
docker compose up -d

# Or build locally from source
docker compose up --build -d
```

### Exposed Ports & Endpoints

| Port       | Service                   | Details                                                                                                                                                                                                                                                               |
| :--------- | :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`8080`** | **Mesh Editor Web UI**    | Production static bundle (`dist/`) with Gzip compression, immutable asset caching, `/health` healthcheck endpoint, and automatic same-origin proxying of `/api/*` & `/sdapi/*` to the bridge (works seamlessly behind reverse proxies like Traefik, Caddy, or Nginx). |
| **`8787`** | **Local AI & MCP Bridge** | Hosts the Live Mesh Editor MCP Relay Hub (`/api/mcp/relay/*`), Babylon.js Node Geometry / Node Material MCP Bridge (`/api/mcp/babylon/*`), and Stable Diffusion WebUI proxy (`/sdapi`).                                                                               |

### Environment Variables

| Variable               | Default                 | Description                                                                                              |
| :--------------------- | :---------------------- | :------------------------------------------------------------------------------------------------------- |
| `PORT`                 | `8080`                  | Internal port for the Mesh Editor Web UI                                                                 |
| `HOST`                 | `0.0.0.0`               | Bind address for the Web UI server                                                                       |
| `ENABLE_BRIDGE`        | `true`                  | Set to `false` to run the static Web UI only without starting the bridge on port `8787`                  |
| `LOCAL_AI_BRIDGE_PORT` | `8787`                  | Internal port for the Local AI & MCP Bridge                                                              |
| `LOCAL_AI_BRIDGE_HOST` | `0.0.0.0`               | Bind address for the bridge server                                                                       |
| `SD_WEBUI_URL`         | `http://127.0.0.1:7860` | Optional Stable Diffusion WebUI URL (e.g. `http://host.docker.internal:7860` to reach a host GPU server) |

### Connecting External MCP Clients (No Local Node.js Required)

Because `scripts/mesheditor-mcp-server.js` is bundled inside the image, external MCP clients (Antigravity, Claude Desktop, Cursor, VS Code, Claude Code, Codex) can drive your containerized Mesh Editor viewport live via `docker exec -i`:

```json
{
  "mcpServers": {
    "mesheditor": {
      "command": "docker",
      "args": [
        "exec",
        "-i",
        "mesheditor",
        "node",
        "/app/scripts/mesheditor-mcp-server.js"
      ]
    }
  }
}
```

> [!NOTE]
> **AI Providers Inside Docker**: Cloud API providers (OpenAI, Anthropic, Gemini, OpenRouter, Azure) and host-local servers like **Ollama** or **Stable Diffusion WebUI** (via `http://host.docker.internal:11434` / `:7860`) work out of the box. Host-installed local CLI tools (`agy`, `copilot`, `claude`, `codex`, `gemini`) are not installed inside the container image; if you rely on local CLI subscriptions, use the Electron desktop app or run `npm run ai:bridge` directly on the host.

### Building Locally

```bash
docker build -t mesheditor:local .
docker run --rm -p 8080:8080 -p 8787:8787 mesheditor:local
```

---

## Desktop Application (Electron)

Download prebuilt installers for **macOS** (Apple Silicon & Intel), **Windows**, and **Linux** from **[GitHub Releases](https://github.com/peer2p/mesheditor/releases)**, or build locally from source.

Desktop builds include:

- Native OS Open, Import, and Save dialogs (`⌘S` / `Ctrl+S`) with automatic companion file resolution (`.bin` and textures for `.gltf`)
- Native macOS, Windows, and Linux application menu bars
- **Embedded Local AI & MCP Bridge (`http://localhost:8787`)** that starts automatically on launch — powering local CLI logins (`copilot`, `agy`, `claude`, `codex`, `gemini`), Stable Diffusion / Draw Things proxying, Babylon.js `nge`/`nme` MCP bridging, and the **Live Mesh Editor MCP Relay**
- **Bundled Live MCP Server** with a 1-click **Copy Config** helper inside **Help → How to Setup AI** for Antigravity, Claude Desktop, Cursor, VS Code, Claude Code, and Codex

```bash
# Launch desktop app connected to local dev server
npm run desktop:dev

# Build web assets and launch desktop app locally
npm run desktop:start

# Package native installers into release/
npm run desktop:build:mac    # .dmg & .zip (Apple Silicon + Intel)
npm run desktop:build:win    # NSIS .exe & Portable
npm run desktop:build:linux  # .AppImage & .deb
npm run desktop:build:all    # All platforms in one run
```

> [!NOTE]
> **macOS Gatekeeper & Apple Silicon Signing Note**:
> Because the open-source binary is distributed without a paid Apple Developer ID certificate, macOS may quarantine browser downloads and display _"Mesh Editor.app is damaged and can't be opened."_
>
> To open the app on macOS:
> 1. **Terminal (instant fix)**:
>    ```bash
>    xattr -cr "/Applications/Mesh Editor.app"
>    ```
>    _(Or `xattr -cr ~/Downloads/"Mesh Editor.app"` if running from Downloads.)_
> 2. **System Settings**: Open **System Settings → Privacy & Security**, scroll to **Security**, and click **"Open Anyway"**.

---

## Viewport Navigation & Controls

### Touch & Mobile Controls

Mesh Editor works out of the box on touch devices (iPad, iPhone, Android tablets and phones, and touch laptops) with zero keyboard required:

| Gesture / Control         | Action                  | Description                                                                                                                                                                             |
| :------------------------ | :---------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1-Finger Tap**          | Select / Manipulate     | Select mesh, facet, vertex, or drag 3D transform gizmo handles                                                                                                                          |
| **1-Finger Drag**         | Orbit Camera            | Smoothly orbit around the scene target (or draw a selection rectangle in _Box Select_ mode)                                                                                             |
| **2-Finger Pinch & Drag** | Zoom & Pan              | Pinch in/out to zoom and drag with two fingers to pan the camera                                                                                                                        |
| **Touch Viewport Bar**    | Keyboard-Free Modifiers | Bottom-left floating bar on touch & compact (`≤ 1024px`) viewports for switching _Orbit / Box Select_, _+Select_ (multi-select), _Snap_, and _Focus_                                    |
| **Keyboard-Free Tools**   | Full Tool Parity        | Tap-to-place toggles for 3D Text & Path Extrusion, Stamp/Erase mode in Decal Painter, pointer/pinch support in the 2D Path Extrusion Studio canvas, and `Duplicate` in the Actions menu |
| **Compact Responsive UI** | Auto-Minimized Outliner | Automatically starts with _Scene Objects_ minimized on viewports `≤ 1024px` wide and adapts panels & toolbars for tablets and phones                                                    |

### Mouse Controls

| Action                  | Control               | Description                                               |
| :---------------------- | :-------------------- | :-------------------------------------------------------- |
| **Orbit Camera**        | `Right Click + Drag`  | Free look and orbital rotation around the scene or target |
| **Pan Camera**          | `Middle Click + Drag` | Pan camera view horizontally and vertically               |
| **Select / Manipulate** | `Left Click`          | Select mesh, pick vertices/facets, or drag gizmo handles  |
| **Zoom View**           | `Mouse Wheel`         | Smooth forward and backward camera zoom                   |

### Keyboard Navigation

| Key                 | Action                     |
| :------------------ | :------------------------- |
| **W / Up Arrow**    | Move camera forward        |
| **S / Down Arrow**  | Move camera backward       |
| **A / Left Arrow**  | Move camera left (strafe)  |
| **D / Right Arrow** | Move camera right (strafe) |

### Transformation Gizmos & Editing Shortcuts

| Key Shortcut           | Tool / Action  | Description                                             |
| :--------------------- | :------------- | :------------------------------------------------------ |
| **M**                  | Move Gizmo     | Activates 3D translation gizmo                          |
| **E**                  | Rotate Gizmo   | Activates 3D rotation gizmo                             |
| **R**                  | Scale Gizmo    | Activates 3D uniform & axis scale gizmo                 |
| **B**                  | Bounds Gizmo   | Activates bounding-box sizing handles                   |
| **F**                  | Focus View     | Centers and focuses camera on selected mesh             |
| **Del / Backspace**    | Delete         | Removes selected mesh, group, or hierarchy node         |
| **⌘Z / Ctrl+Z**        | Undo           | Reverts last transformation, creation, or CSG operation |
| **⇧⌘Z / Ctrl+Y**       | Redo           | Re-applies undone operation                             |
| **⌘G / Ctrl+G**        | Group          | Groups selected meshes under a new parent transform     |
| **⇧⌘G / Ctrl+Shift+G** | Ungroup        | Dissolves group and restores world transforms           |
| **⌘C / Ctrl+C**        | Copy           | Copies selected mesh to clipboard                       |
| **⌘V / Ctrl+V**        | Paste          | Pastes copied mesh at cursor or scene origin            |
| **⌘D / Ctrl+D**        | Duplicate      | Duplicates selected mesh in place                       |
| **Esc**                | Cancel / Close | Cancels active Pick & Place mode or closes open popups  |

---

## Studio Capabilities

Access all modeling, material, character, and optimization tools from the **Tools** dropdown menu (organized by category):

- **Modeling & Creation**: Parametric Primitives, Mini CAD, CSG2 Booleans (Union / Subtract / Intersect), Sub-Mesh Facet Editing (extrude, inset, arc, cut-through), Dynamic Topology Sculpting, Voxel Painter, 3D Spline Path Extrusion, 3D Extruded Text, Surface Decal Projection, Heightmap Terrain with 3-texture RGB splatting, Gaussian Splatting, Photogrammetry, and Node Geometry / Node Material (NGE / NME) Graphs.
- **Materials, Painting & UVs**: Full PBR Material Editor, Conformal UV Unwrapping (LSCM / ABF), 3D UV Texture Painting, High-to-Low Poly Texture Baking (Normal, AO, Diffuse), AI Texture Generator, and Shader Studio.
- **Characters & Animation**: Skeletal Rigging & Vertex Weight Painting, Animation Player & Timeline Scrubber.
- **Optimization & Export**: QEM Polygon Decimation, WebP Texture Optimization, Draco Compression, and export to `.glb`, `.gltf`, `.obj`, and `.stl`.

Explore the full feature showcase at **[Studio & Formats](https://peer2p.github.io/mesheditor/features.html)**.

---

## Bring-Your-Own-AI (BYO-AI), Live MCP & Neural 3D

Mesh Editor supports **Bring Your Own AI (BYO-AI)** with zero vendor lock-in and two complementary AI workflows:

### Two Ways to Interact with AI

| Workflow                    | Direction                              | Best For                                                                                                                                                                                                                                                                                                     |
| :-------------------------- | :------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. In-App AI Mesh Agent** | **Mesh Editor → (Local Bridge) → LLM** | Prompting directly inside Mesh Editor using Cloud APIs (Claude, Gemini, OpenAI, OpenRouter), local Ollama/LM Studio/oMLX, or local CLI accounts (`copilot`, `agy`, `claude`, `codex`, `gemini`) via the Local AI Bridge. Works in Browser, Web Component, and Desktop App.                                   |
| **2. Live MCP Server**      | **External Agent → LLM → Mesh Editor** | Driving an open Mesh Editor session live from **Antigravity, Claude Desktop, Cursor, VS Code, Claude Code, or Codex** over the Model Context Protocol (MCP). Watch every 3D mesh, Node Geometry (NGE), and Node Material (NME) appear in real time in the viewport, complete with live viewport screenshots. |

### Supported LLM / VLM Endpoints

Open **Tools → AI Mesh Agent (`✨`)** and click **Settings (`⚙`)** to configure any supported endpoint:

| Endpoint Preset     | Base URL                                                  | Recommended Models                                    | Description                                                                                                                                                |
| :------------------ | :-------------------------------------------------------- | :---------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Local AI Bridge** | `/api/copilot/v1`, `/api/antigravity/v1`, `/api/cli/v1`   | `auto`, `claude-sonnet-5.5`, `gemini-3.8-flash-high`  | Unified zero-CORS local bridge for GitHub Copilot CLI (`copilot`), Antigravity (`agy`), Claude Code (`claude`), Codex (`codex`), and Gemini CLI (`gemini`) |
| **oMLX (Local)**    | `http://localhost:8000/v1`                                | `mlx-community/Qwen2.5-Coder-32B-Instruct`            | Local Apple Silicon MLX inference server                                                                                                                   |
| **Ollama (Local)**  | `http://localhost:11434/v1`                               | `qwen2.5-coder:32b`, `llama3.3:70b`                   | Local Ollama server                                                                                                                                        |
| **LM Studio**       | `http://localhost:1234/v1`                                | Any loaded GGUF model                                 | Local LM Studio OpenAI-compatible server                                                                                                                   |
| **Google Gemini**   | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-pro`, `gemini-2.5-flash`                  | Cloud Gemini via OpenAI compatibility layer                                                                                                                |
| **OpenAI**          | `https://api.openai.com/v1`                               | `gpt-4o`, `o3-mini`                                   | Cloud OpenAI API                                                                                                                                           |
| **OpenRouter**      | `https://openrouter.ai/api/v1`                            | `anthropic/claude-3.7-sonnet`, `deepseek/deepseek-r1` | Universal gateway for open and proprietary models                                                                                                          |

### Local AI Bridge (`agy`, `copilot`, `claude`, `codex`, `gemini`)

Run the local proxy on port `8787` to connect local CLI logins and local Stable Diffusion / Draw Things (`/sdapi`) without browser CORS issues:

```bash
npm run ai:bridge
```

_(Automatically started by `npm run dev` and packaged Electron desktop builds.)_

### Live Mesh Editor MCP Server

Expose your open Mesh Editor window (browser or Electron desktop app) as a standard stdio JSON-RPC 2.0 MCP server (`npm run mcp:server`). Open **Help → How to Setup AI** inside a dev or desktop build for a 1-click **Copy Config** selector for Antigravity, Claude Desktop, Cursor, VS Code, Claude Code, and Codex:

```json
{
  "mcpServers": {
    "mesheditor": {
      "command": "node",
      "args": ["/path/to/mesheditor/scripts/mesheditor-mcp-server.js"]
    }
  }
}
```

### Hybrid Neural 3D Generators (TRELLIS 2, Hunyuan3D, Hi3D)

Under **Settings (`⚙`) → Neural 3D Generators**, configure optional neural 3D backends via `omlx`, `local_rest`, `gradio`, `fal`, or `replicate`:

| Backend                 | Protocol Options                            | Best Use Cases                                                                                                  |
| :---------------------- | :------------------------------------------ | :-------------------------------------------------------------------------------------------------------------- |
| **TRELLIS 2 / TRELLIS** | `omlx`, `local_rest`, `gradio`, `fal`       | **Clean SLAT Mesh Structures & High Visual Fidelity**: Statues, creatures, foliage, and intricate organic props |
| **Hunyuan3D**           | `omlx`, `local_rest`, `gradio`, `fal`       | **Fast Textured Objects (`DiT` + `Paint`)**: Rapid generation of pre-textured game assets with baked UV albedo  |
| **Hi3D (V1.0–V3.0)**    | `omlx`, `local_rest`, `gradio`, `replicate` | **Watertight 2K Meshes (`2k_print`)**: High-resolution, dense manifold geometry ready for direct 3D printing    |

Learn more about AI & MCP workflows at **[AI & MCP Guide](https://peer2p.github.io/mesheditor/ai-mcp.html)**.

---

## Integration & Developer Documentation

All embedding, SDK, plugin, and fork development documentation lives in the dedicated **[Developer Docs](https://peer2p.github.io/mesheditor/docs.html)** (local source: [`docs/docs.html`](docs/docs.html)):

- **[`<mesh-editor>` Web Component](https://peer2p.github.io/mesheditor/docs.html#web-component)** — NPM installation, HTML attributes, DOM events, programmatic methods, UI theming, and host-enforced AI config
- **[Programmatic TypeScript SDK & `HostAppAdapter`](https://peer2p.github.io/mesheditor/docs.html#typescript-sdk)** — Mounting `MeshEditorApp` into custom containers and headless `NullEngine` injection
- **[Plugin API (`MeshEditorPlugin`)](https://peer2p.github.io/mesheditor/docs.html#plugin-api)** — Registering custom File/Actions/Tools/View menu items, toolbar buttons, and custom scene workflows
- **[Forking & Extending Mesh Editor](https://peer2p.github.io/mesheditor/docs.html#architecture)** — Repository architecture, step-by-step guides for writing new **Editor Tools**, **Actions**, **AI-Callable / MCP Tools**, and **Modeling Skills**
- **[Testing, Scripts & CI/CD](https://peer2p.github.io/mesheditor/docs.html#testing)** — Vitest headless 3D integration tests, Playwright WebGL E2E tests, NPM build scripts, and GitHub Actions workflows

### Live Integration Demos & Resources

- **Live Host & Plugin Integration Demo:** [webcomponent-example.html](https://peer2p.github.io/mesheditor/webcomponent-example.html)
- **Interactive StackBlitz Showcase:** [![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz.svg)](https://stackblitz.com/github/peer2p/mesheditor/tree/main/examples/web-component-showcase?view=preview) (source in [`examples/web-component-showcase/`](examples/web-component-showcase/))
- **webcomponents.org Catalog:** [webcomponents.org/element/mesheditor](https://www.webcomponents.org/element/mesheditor)
- **Deployment Architecture & VPC Guide:** [deploy.html](https://peer2p.github.io/mesheditor/deploy.html)

---

## License

This project is licensed under the **Apache License, Version 2.0** (the "License"). You may obtain a copy of the License in the [LICENSE](LICENSE) file or at:

[http://www.apache.org/licenses/LICENSE-2.0](http://www.apache.org/licenses/LICENSE-2.0)

### Summary of Terms

- **Permitted**: Commercial use, modification, distribution, patent grant, and private use.
- **Conditions**: Inclusion of the original copyright notice, attribution, and license text.
- **Warranty**: Software is provided on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND.

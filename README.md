# RepoViz — Repository Structure Analysis & Visualization System

RepoViz is an AI-powered developer tool that parses local Git repositories and produces an interactive, visual map of folder structures, inter-file dependencies, and code complexity metrics. Instead of manually tracing imports across dozens of files, you paste a path and instantly see how every module connects — with AI explanations, health scores, and refactoring suggestions on demand.

---
## Demo Video

▶️ [Watch the Demo on Google Drive](https://drive.google.com/file/d/1dWuVX0PmKjuHSjo5nDgmt3M0otjwq3sx/view?usp=sharing)

---

## Features

**Interactive Dependency Graph**
- Visualizes all files as draggable nodes on an infinite React Flow canvas
- Auto-lays out the graph hierarchically using Dagre (top-to-bottom ranking)
- Supports Python (`import`), JavaScript/TypeScript (`import`/`require`), and C/C++ (`#include`) dependency detection
- Distinguishes internal dependencies (solid edges) from external libraries (animated dashed edges)

**Code Metrics per Node**
- Lines of Code (LoC), Cyclomatic Complexity, Function Count, Class Count
- Fan-in (how many files import this file) and Fan-out (how many files this file imports)
- Health Score (0–100) computed transparently from size, coupling, and complexity penalties
- Architecture layer classification: Presentation/API, Data/Storage, Business/Core, Infrastructure/Config

**AI Integration (Google Gemini)**
- Click any node → "✨ Explain with AI" → 3-sentence plain-English summary of the file
- "🛠️ Refactor" mode → 3 actionable refactoring suggestions with specific function names
- Folder-level explanations based on directory contents
- AI responses are cached in a local SQLite database — a file is only re-analyzed if its content changes

**AI Chat Interface**
- "💬 AI" button opens a chat panel — ask natural language questions about your codebase
- Example: *"Where is the database connection handled?"* → AI finds matching files and explains

**Architecture Report**
- "📄 Report" generates a full Markdown architecture report via Gemini (6 sections: Purpose, Layers, Key Modules, Dependencies, Technical Debt, Refactoring Opportunities)
- Downloadable as `.md`

**Repository Health Check**
- "🩺 Health" scans for architectural smells: God Files (fan-out > 15), High Complexity (CC > 20), Large Files (LOC > 500), Isolated/Dead Code

**Blast Radius / Impact Analysis**
- Select any file → "💥 Analyze Blast Radius" → shows all files that would be affected if this file changes, with distance and risk level

**Dependency Path Explorer**
- "🛣️ Path Explorer" → select source and target file → highlights the shortest dependency path across the graph

**Heatmap Views**
- Switch between Default, Architecture Layer, and Health Heatmap overlays
- Color-coded node borders and backgrounds change based on selected mode

**Graph Theory Stats**
- "📊 Stats" shows: node count, dependency edge count, structural edge count, graph density

**Export**
- "📸 Export" saves the current canvas as a PNG image

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Python, FastAPI, Uvicorn |
| Graph Analysis | NetworkX (betweenness centrality, cycle detection, shortest path) |
| File Parsing | Python AST (Python files), Regex (JS/TS, C/C++) |
| AI | Google Gemini 2.5 Flash via `google-generativeai` |
| Caching | SQLite (via `cache/db.py`) |
| Frontend | React 19, TypeScript, Vite |
| Graph UI | @xyflow/react (React Flow) |
| Layout | Dagre |
| HTTP Client | Axios |
| Markdown Render | react-markdown |
| Image Export | html-to-image |

---

## Project Structure

```
repoviz/
├── backend/
│   ├── main.py              # FastAPI app — all REST endpoints
│   ├── models.py            # Pydantic models (Node, Edge, GraphResponse, RepoStats)
│   ├── requirements.txt
│   ├── scanner/
│   │   ├── walker.py        # Directory traversal, LoC counting
│   │   ├── parsers.py       # AST + regex import/complexity/function extraction
│   │   └── graph_builder.py # Builds the full graph, computes health, centrality, grades
│   ├── cache/
│   │   └── db.py            # SQLite cache for AI summaries + scan history
│   └── tests/
│       └── test_api.py      # Pytest suite for endpoints and path traversal security
└── frontend/
    └── src/
        ├── components/graph/
        │   ├── GraphCanvas.tsx  # Main canvas — all UI state, modals, panels
        │   └── FileNode.tsx     # Custom React Flow node with health/layer coloring
        └── services/
            └── api.ts           # All backend API calls (analyzeRepo, explainFile, askRepo, etc.)
```

---

## Prerequisites

- Python 3.10 or higher
- Node.js 18 or higher
- A Google Gemini API key (free at [aistudio.google.com/apikey](https://aistudio.google.com/apikey))

---

## Setup & Running Locally

### 1. Clone the repository

```bash
git clone https://github.com/ADITYA106K/RepoViz.git
cd RepoViz
```

### 2. Backend setup

```bash
cd backend
pip install -r requirements.txt
```

Create a `.env` file inside the `backend/` folder:

```
GEMINI_API_KEY=your_gemini_api_key_here
```

Start the backend server:

```bash
uvicorn main:app --reload --port 8000
```

The API will be available at `http://localhost:8000`. You can verify it's running by visiting `http://localhost:8000/health`.

### 3. Frontend setup

Open a second terminal:

```bash
cd frontend
npm install
npm run dev
```

The frontend will be available at `http://localhost:5173`.

### 4. Using the app

1. Open `http://localhost:5173` in your browser
2. Enter the **absolute path** to any local repository or folder you want to analyze
   - Windows example: `C:\Users\yourname\Desktop\myproject\backend`
   - Mac/Linux example: `/Users/yourname/Desktop/myproject`
3. Click **Analyze Repo**
4. Click any node to open the details sidebar
5. Click **✨ Explain with AI** to get an AI summary (requires Gemini API key)

> **Note:** The AI explain, chat, report, and refactor features require a valid `GEMINI_API_KEY` in `backend/.env`. The graph visualization and health analysis work without it.

---

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Health check |
| POST | `/api/graph` | Scan a repo, returns nodes + edges + stats |
| POST | `/api/explain` | AI explanation of a file or folder |
| POST | `/api/explain-architecture` | AI explanation of full repo architecture |
| POST | `/api/ask` | Natural language query against the repo graph |
| POST | `/api/report` | Full AI architecture report in Markdown |
| POST | `/api/impact` | Blast radius — files affected if a given file changes |
| POST | `/api/path` | Shortest dependency path between two files |
| POST | `/api/smells` | Architecture smell detection (god files, large files, dead code) |

---

## Supported Languages

| Language | Import Detection | Complexity | Functions/Classes |
|---|---|---|---|
| Python | `import`, `from ... import` (relative + absolute) via AST | AST-based (if/for/while/try) | AST (exact) |
| JavaScript / TypeScript | `import`, `export`, `require` via regex | Regex (if/for/while/switch/&&/\|\|/?) | Regex |
| C / C++ | `#include "..."` (local only) via regex | Regex (if/for/while/switch/do/&&/\|\|) | Regex |

---

## Assumptions & Design Decisions

- **Local paths only:** The tool analyzes directories on the machine running the backend. There is no support for remote URLs or GitHub links.
- **Path traversal protection:** The `/api/explain` endpoint validates that requested file paths cannot escape the provided repository root.
- **AI caching:** Gemini responses are cached by a SHA-256 hash of the file content. Re-analyzing the same file costs zero API tokens unless the file has changed.
- **External libraries:** Any import that cannot be resolved to a local file is grouped under a single "External Libraries" node to keep the graph clean.
- **Dead code detection:** A file is marked as dead/isolated if no other local file imports it and it is not an entry point (`main.py`, `app.py`, `index.js`, `index.ts`).
- **Health score formula:** `100 - min(LOC/15, 40) - min(fan_out×3, 30) - min(complexity×2, 30)`, clamped to 0–100. Entry points are floor-clamped at 60.
- **Codebase grade:** Derived from average health score across all file nodes (A+ ≥ 90, A ≥ 80, B ≥ 70, C ≥ 60, F below 60).

---

## Authors
 Chirag, Aditya Kushwaha
# Dataview

Self-hosted data labeling tool for small and mid-sized ML teams. Built with plain Node.js and SQLite — no external npm packages, no external database, just `npm start` or Docker.

![Dataview Overview](docs/screenshots/overview.png)

## Why I built this

Most labeling tools either lock basic team features (roles, QA review, consensus) behind enterprise plans or require a heavy stack just to run locally. Dataview keeps everything in a single Node.js process with a local SQLite file, while still covering the things teams actually need in production:

- **Multiple annotation types:** single choice, multi-tag, 0–10 rating, free text, multi-field forms, and an image annotator with bounding boxes, keypoints, polygons, and multi-photo support.
- **Flexible imports:** upload CSV, Excel (`.xlsx`), JSON/JSONL, local images, or pull files directly from a public GitHub repo. Columns and label fields are auto-detected, with manual overrides when needed.
- **Roles and review flows:** email + password auth, invite links, Owner / Co-Admin / Annotator / Viewer roles, per-dataset access, QA review (approve/reject with feedback), and dual-blind consensus.
- **Versioned dataset releases:** leaders can freeze snapshots (`v1.0`, `v1.1`, `v2.0`) and export them as CSV, JSONL, COCO, or YOLO.
- **Model benchmarks:** upload training reports (Ultralytics YOLO `results.csv`, HuggingFace `eval_results.json` / `trainer_state.json`, scikit-learn classification reports) or raw prediction CSVs. Runs are ranked by real metrics (Macro F1, mAP50-95, MAE) and linked to the dataset release they were trained on.
- **MCP server for AI-assisted labeling:** includes a stdio MCP server (`mcp/dataview-mcp.mjs`) authenticated with personal API keys so you can connect Claude Desktop, Cursor, or Copilot to inspect records and submit labels in batches.
- **Team board & audit log:** a simple daily work board per team member and an audit log for admin actions.

## Screenshots

| Datasets | Image Annotator |
| --- | --- |
| ![Datasets](docs/screenshots/datasets.png) | ![Image Annotator](docs/screenshots/annotator.png) |

| Team Board | API Keys & MCP Setup |
| --- | --- |
| ![Team Board](docs/screenshots/board.png) | ![API and MCP](docs/screenshots/api-mcp.png) |

## Running locally

Needs **Node.js 22.5+** (uses the built-in `node:sqlite` module).

```bash
npm start
```

Open `http://localhost:8787`. On a fresh database, the first account you create becomes the workspace Owner.

## Running with Docker

```bash
cp .env.example .env
docker compose up -d --build
```

The SQLite database and uploaded images are stored in the `dataview_data` volume. Health check is at `GET /api/health`.

## Connecting Claude / Cursor / Copilot via MCP

1. Open **Settings → API & MCP** in Dataview and create an API key.
2. Copy the config snippet from that page into your MCP client:

```json
{
  "mcpServers": {
    "dataview": {
      "command": "node",
      "args": ["mcp/dataview-mcp.mjs"],
      "env": {
        "DATAVIEW_URL": "http://localhost:8787",
        "DATAVIEW_API_KEY": "dv_live_..."
      }
    }
  }
}
```

Tools exposed by the MCP server: `list_datasets`, `list_records`, `submit_label`, `batch_submit_labels`, `list_releases`, `publish_release`, `list_model_runs`.

## Shortcuts

- `Ctrl/Cmd + S` — save the active record or image annotations
- `Ctrl/Cmd + Z` — undo inside the image annotator
- `↑` / `↓` — move between records
- `Esc` — close open menus or dialogs

## Running tests

```bash
npm test
```

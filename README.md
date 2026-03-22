# SARA — SAR Analysis & Reporting Application

SARA is a browser-based cheminformatics workbench for medicinal chemists and computational scientists. It lets you load a compound dataset (CSV or SDF), explore structure–activity relationships (SAR), and generate insights — all without writing a single line of code.

A lightweight Python/Flask backend handles the cheminformatics-heavy operations (RDKit, ADMET prediction) while the React frontend runs interactively in the browser.

---

## Features

### 🪄 Dataframe Wizard
- Upload CSV or SDF files and preview the dataset
- Clean data: remove invalid SMILES, strip salts, remove duplicates
- Filter molecules by numeric property ranges
- Substructure search with 2D structure highlighting
- Descriptive statistics and distribution histograms
- Calculate RDKit molecular descriptors and ADMET properties (absorption, metabolism, toxicity)
- Export the cleaned, enriched dataset as CSV

### 🔬 Scaffold Hunter
- Extract Murcko or generic Murcko scaffolds from any SMILES dataset (via RDKit backend)
- Frequency distribution plot of top scaffolds
- Scaffold gallery with 2D structure rendering
- Correlate scaffolds with biological activity (boxplot per scaffold)
- Interactive scaffold–molecule network map with drag-and-drop layout
- Export scaffold frequency table as CSV

### 🧩 R-group Decomposition
- Cluster molecules by fingerprint similarity (Morgan, RDKit, MACCS) using Tanimoto distance
- Define a custom scaffold SMILES and decompose a cluster into R-groups via RDKit
- Visualise clusters and R-group tables with colour-coded substituents

### 🔗 MMP Analysis (Matched Molecular Pairs)
- Identify matched molecular pairs (MMPs) and the chemical transformations between them
- Quantify the effect of each structural change on biological activity (Δ activity)
- Sort transforms by frequency or mean Δ activity
- Browse individual pairs with 2D structure rendering

---

## Architecture

```
SARA/
├── backend/
│   └── admet_server.py   # Python/Flask API (port 5050)
├── src/
│   ├── App.tsx            # Main layout, sidebar navigation
│   └── components/
│       ├── DataframeWiz.tsx
│       ├── ScaffoldHunter.tsx
│       ├── RGroupDecomposition.tsx
│       ├── MMPAnalysis.tsx
│       └── MoleculeRenderer.tsx  # RDKit-JS 2D renderer
└── package.json
```

The frontend is React 19 + TypeScript, bundled by Vite.  
The backend is Flask with RDKit (Python), running alongside Vite via `concurrently`.

---

## Requirements

### Node.js
- Node.js ≥ 18
- npm ≥ 9

### Python
- Python 3.10 – 3.14
- A virtual environment is strongly recommended

### Python packages
```
flask
flask-cors
pandas
rdkit
numpy
```

Optional (needed for ADMET predictions in Dataframe Wizard):
```
admetica
```

---

## Installation

### 1. Clone the repository
```bash
git clone <repository-url>
cd SARA
```

### 2. Install Node dependencies
```bash
npm install
```

### 3. Create and activate a Python virtual environment
```bash
python3 -m venv .venv
source .venv/bin/activate      # macOS / Linux
# .venv\Scripts\activate       # Windows
```

### 4. Install Python dependencies
```bash
pip install flask flask-cors pandas rdkit numpy
# Optional — for ADMET predictions:
pip install admetica
```

---

## Running the app

```bash
npm run dev
```

This single command starts both servers concurrently:

| Process | Address |
|---------|---------|
| React frontend (Vite) | http://localhost:5173 |
| Python backend (Flask) | http://localhost:5050 |

Open **http://localhost:5173** in your browser.

> **Note:** The virtual environment must be at `.venv/` inside the project root, as the `dev` script calls `.venv/bin/python` directly. If you placed it elsewhere, update the `dev` script in `package.json`.

---

## Building for production

```bash
npm run build
```

The optimised static assets are written to `dist/`. The Flask backend still needs to be running separately for any server-side cheminformatics features to work.

---

## Sample datasets

Each tool has a **Load Sample Data** button that fetches a public dataset automatically, so you can explore the app without preparing your own files first.

      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

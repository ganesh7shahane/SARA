import { useState, useCallback, useEffect, useRef } from 'react'
import MoleculeRenderer, { loadRDKit } from './MoleculeRenderer'
import './MMPAnalysis.css'

// Types
interface DataRow {
  [key: string]: string | number | null
}

interface TransformResult {
  idx: number
  transform: string
  count: number
  mean_delta: number
  deltas: number[]
}

interface PairResult {
  smiles_1: string
  core_1: string
  rgroup_1: string
  name_1: string
  activity_1: number
  smiles_2: string
  core_2: string
  rgroup_2: string
  name_2: string
  activity_2: number
  transform: string
  delta: number
  idx: number
}

interface MMPResults {
  transforms: TransformResult[]
  pairs: PairResult[]
  activity_col: string
  rows_to_show: number
}

const SAMPLE_DATA_URL = 'https://raw.githubusercontent.com/ganesh7shahane/SAR_Analyser/refs/heads/main/data/hERG.csv'
const BACKEND_URL = 'http://localhost:5050'

export default function MMPAnalysis() {
  // Data State
  const [data, setData] = useState<DataRow[]>([])
  const [columns, setColumns] = useState<string[]>([])
  const [fileName, setFileName] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Column Configuration
  const [smilesColumn, setSmilesColumn] = useState<string>('')
  const [idColumn, setIdColumn] = useState<string>('')
  const [activityColumn, setActivityColumn] = useState<string>('')

  // Analysis Settings
  const [minOccurrence, setMinOccurrence] = useState(3)
  const [maxCuts, setMaxCuts] = useState(1)
  const [rowsToShow, setRowsToShow] = useState(20)
  const [ascending, setAscending] = useState(true)
  const [removeSalts, setRemoveSalts] = useState(false)

  // Update min occurrence when max cuts changes
  const handleMaxCutsChange = (newMaxCuts: number) => {
    setMaxCuts(newMaxCuts)
    // Recommend higher min_occurrence for higher max_cuts to reduce computation
    if (newMaxCuts === 2 && minOccurrence < 3) {
      setMinOccurrence(3)
    } else if (newMaxCuts === 3 && minOccurrence < 5) {
      setMinOccurrence(5)
    }
  }

  // Analysis State
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [progress, setProgress] = useState({ step: '', percent: 0 })
  const [results, setResults] = useState<MMPResults | null>(null)

  // Results Display
  const [showAllTransforms, setShowAllTransforms] = useState(false)
  const [sortBy, setSortBy] = useState<'mean_delta' | 'count'>('mean_delta')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc')

  // Transform Visualization
  const [queryIdx, setQueryIdx] = useState(0)
  const [vizPairs, setVizPairs] = useState<PairResult[]>([])
  const [showViz, setShowViz] = useState(false)
  const [plotColor, setPlotColor] = useState('#64B5F6')

  // Pagination
  const [transformPage, setTransformPage] = useState(1)
  const transformsPerPage = 10
  const [vizPage, setVizPage] = useState(1)
  const vizMoleculesPerPage = 12

  // Preview
  const [previewRows, setPreviewRows] = useState(5)
  const [showPreview, setShowPreview] = useState(true)

  // Dark mode detection
  const [isDarkMode, setIsDarkMode] = useState(false)

  // RDKit
  const [rdkitReady, setRdkitReady] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const vizSectionRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const checkDarkMode = () => {
      setIsDarkMode(document.body.classList.contains('dark-mode'))
    }
    checkDarkMode()
    const observer = new MutationObserver(checkDarkMode)
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    loadRDKit()
      .then(() => setRdkitReady(true))
      .catch((err) => console.error('Failed to preload RDKit:', err))
  }, [])

  // Parse CSV helper
  const parseCSV = useCallback((text: string): { rows: DataRow[]; cols: string[] } => {
    const lines = text.trim().split('\n')
    if (lines.length < 2) return { rows: [], cols: [] }

    const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
    const rows: DataRow[] = []

    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(',').map(v => v.trim().replace(/^"|"$/g, ''))
      if (values.length !== headers.length) continue
      const row: DataRow = {}
      headers.forEach((h, idx) => {
        const num = parseFloat(values[idx])
        row[h] = isNaN(num) ? values[idx] : num
      })
      rows.push(row)
    }
    return { rows, cols: headers }
  }, [])

  // Load sample data
  const loadSampleData = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const response = await fetch(SAMPLE_DATA_URL)
      if (!response.ok) throw new Error('Failed to fetch sample data')
      const text = await response.text()
      const { rows, cols } = parseCSV(text)
      if (rows.length === 0) throw new Error('No data found in CSV')
      setData(rows)
      setColumns(cols)
      setFileName('hERG.csv (sample)')
      // Auto-detect columns
      if (cols.length >= 3) {
        setSmilesColumn(cols[0])
        setIdColumn(cols[1])
        setActivityColumn(cols[2])
      }
      setResults(null)
      setShowViz(false)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }, [parseCSV])

  // Handle file upload
  const handleFileUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setIsLoading(true)
    setError(null)

    const reader = new FileReader()
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string
        const { rows, cols } = parseCSV(text)
        if (rows.length === 0) throw new Error('No data found in CSV')
        setData(rows)
        setColumns(cols)
        setFileName(file.name)
        if (cols.length >= 3) {
          setSmilesColumn(cols[0])
          setIdColumn(cols[1])
          setActivityColumn(cols[2])
        }
        setResults(null)
        setShowViz(false)
      } catch (err: any) {
        setError(err.message)
      } finally {
        setIsLoading(false)
      }
    }
    reader.readAsText(file)
  }, [parseCSV])

  // Run MMP Analysis
  const runAnalysis = useCallback(async () => {
    if (!data.length || !smilesColumn || !idColumn || !activityColumn) {
      setError('Please load data and select all columns')
      return
    }

    // Warn about potentially slow analysis
    if (maxCuts > 1 && minOccurrence < 3 && data.length > 50) {
      const proceed = window.confirm(
        `⚠️ Warning: max_cuts=${maxCuts} with min_occurrence=${minOccurrence} on ${data.length} molecules may take 10-30 minutes.\n\n` +
        `Recommendation: Increase min_occurrence to 3-5 for faster results.\n\n` +
        `Continue anyway?`
      )
      if (!proceed) return
    }

    setIsAnalyzing(true)
    setError(null)
    setProgress({ step: 'Sending data to server...', percent: 5 })
    setResults(null)
    setShowViz(false)
    setTransformPage(1)

    let progressInterval: number | null = null

    try {
      // Prepare CSV data to send to backend
      const csvRows = [
        [smilesColumn, idColumn, activityColumn].join(','),
        ...data.map(row => [
          row[smilesColumn],
          row[idColumn],
          row[activityColumn]
        ].join(','))
      ]
      const csvText = csvRows.join('\n')

      setProgress({ step: 'Fragmenting molecules...', percent: 15 })

      // Simulate progress during analysis
      let currentProgress = 15
      progressInterval = setInterval(() => {
        currentProgress += (95 - currentProgress) * 0.03 // Logarithmic approach to 95%, slower rate
        const percent = Math.min(Math.round(currentProgress), 95)
        
        let step = 'Fragmenting molecules...'
        if (percent > 25) step = 'Identifying molecular cores...'
        if (percent > 45) step = 'Finding matched pairs...'
        if (percent > 65) step = 'Computing activity deltas...'
        if (percent > 85) step = 'Finalizing transformations...'
        
        setProgress({ step, percent })
      }, 2000) // Update every 2 seconds

      // Add timeout to prevent hanging (longer timeout for higher max_cuts)
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 1800000) // 30 minute timeout

      try {
        const response = await fetch(`${BACKEND_URL}/mmp/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            csv_data: csvText,
            smiles_col: smilesColumn,
            id_col: idColumn,
            activity_col: activityColumn,
            min_transform_occurrence: minOccurrence,
            max_cuts: maxCuts,
            rows_to_show: rowsToShow,
            ascending: ascending,
            remove_salts: removeSalts
          }),
          signal: controller.signal
        })
        clearTimeout(timeoutId)
        if (progressInterval) clearInterval(progressInterval)

      if (!response.ok) {
        const errData = await response.json().catch(() => ({ error: 'Server error' }))
        throw new Error(errData.error || `Analysis failed (${response.status})`)
      }

      const result = await response.json()
      console.log('MMP Analysis result:', result)
      setProgress({ step: 'Processing results...', percent: 90 })

      if (!result.transforms || !result.pairs) {
        throw new Error('Invalid response format from server')
      }

      if (result.transforms.length === 0) {
        setError('No transforms found. Try reducing the minimum occurrence threshold.')
        setIsAnalyzing(false)
        setProgress({ step: '', percent: 0 })
        return
      }

      setResults({
        transforms: result.transforms,
        pairs: result.pairs,
        activity_col: activityColumn,
        rows_to_show: rowsToShow
      })

      setProgress({ step: 'Complete!', percent: 100 })
      setTimeout(() => setProgress({ step: '', percent: 0 }), 2000)
      } catch (fetchErr) {
        clearTimeout(timeoutId)
        if (progressInterval) clearInterval(progressInterval)
        throw fetchErr
      }
    } catch (err: any) {
      if (progressInterval) clearInterval(progressInterval)
      console.error('MMP Analysis error:', err)
      if (err.name === 'AbortError') {
        setError('Analysis timed out. Try with a smaller dataset or reduce max cuts.')
      } else {
        setError(err.message || 'Analysis failed')
      }
      setIsAnalyzing(false)
      setProgress({ step: '', percent: 0 })
    } finally {
      setIsAnalyzing(false)
    }
  }, [data, smilesColumn, idColumn, activityColumn, minOccurrence, maxCuts, rowsToShow, ascending, removeSalts])

  // Get sorted & filtered transforms
  const getDisplayTransforms = useCallback(() => {
    if (!results) return []

    const sorted = [...results.transforms].sort((a, b) => {
      const val = sortBy === 'count' ? a.count - b.count : a.mean_delta - b.mean_delta
      return sortOrder === 'asc' ? val : -val
    })

    return showAllTransforms ? sorted : sorted.slice(0, results.rows_to_show)
  }, [results, sortBy, sortOrder, showAllTransforms])

  // Visualize a specific transform
  const visualizeTransform = useCallback((idx: number) => {
    if (!results) return
    const pairs = results.pairs.filter(p => p.idx === idx)
    setVizPairs(pairs)
    setQueryIdx(idx)
    setShowViz(true)
    setVizPage(1)
    // Scroll to visualization section
    setTimeout(() => {
      vizSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 100)
  }, [results])

  // Download helpers
  const downloadCSV = useCallback((dataArray: any[], filename: string, columns: string[]) => {
    const header = columns.join(',')
    const rows = dataArray.map(row =>
      columns.map(col => {
        const val = row[col]
        if (typeof val === 'string' && val.includes(',')) return `"${val}"`
        return val ?? ''
      }).join(',')
    )
    const csv = [header, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  }, [])

  const downloadTransforms = useCallback(() => {
    if (!results) return
    const cols = ['idx', 'transform', 'count', 'mean_delta']
    downloadCSV(results.transforms, 'mmp_transforms.csv', cols)
  }, [results, downloadCSV])

  const downloadPairs = useCallback(() => {
    if (!results) return
    const cols = [
      'smiles_1', 'core_1', 'rgroup_1', 'name_1', `activity_1`,
      'smiles_2', 'core_2', 'rgroup_2', 'name_2', `activity_2`,
      'transform', 'delta', 'idx'
    ]
    downloadCSV(results.pairs, 'mmp_pairs.csv', cols)
  }, [results, downloadCSV])

  // Pagination helper
  const renderPagination = (
    currentPage: number,
    totalItems: number,
    perPage: number,
    setPage: (p: number) => void
  ) => {
    const totalPages = Math.ceil(totalItems / perPage)
    if (totalPages <= 1) return null

    const getVisiblePages = () => {
      const pages: (number | 'ellipsis')[] = []
      if (totalPages <= 7) {
        for (let i = 1; i <= totalPages; i++) pages.push(i)
      } else {
        pages.push(1)
        if (currentPage > 3) pages.push('ellipsis')
        for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
          pages.push(i)
        }
        if (currentPage < totalPages - 2) pages.push('ellipsis')
        pages.push(totalPages)
      }
      return pages
    }

    return (
      <div className="pagination">
        <button
          className="page-btn"
          onClick={() => setPage(Math.max(1, currentPage - 1))}
          disabled={currentPage === 1}
        >
          ‹ Prev
        </button>
        {getVisiblePages().map((p, i) =>
          p === 'ellipsis' ? (
            <span key={`e${i}`} className="page-ellipsis">…</span>
          ) : (
            <button
              key={p}
              className={`page-btn ${currentPage === p ? 'active' : ''}`}
              onClick={() => setPage(p as number)}
            >
              {p}
            </button>
          )
        )}
        <button
          className="page-btn"
          onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
          disabled={currentPage === totalPages}
        >
          Next ›
        </button>
        <span className="page-info">
          Page {currentPage} of {totalPages}
        </span>
      </div>
    )
  }

  // Render delta distribution inline (like stripplot)
  const renderDeltaDistribution = (deltas: number[]) => {
    const min = -5
    const max = 5
    const range = max - min
    const width = 300
    const height = 110
    const padding = 2

    return (
      <svg width={width} height={height} className="delta-strip-plot">
        {/* Background */}
        <rect x={0} y={0} width={width} height={height} fill={isDarkMode ? '#2a2a2a' : '#f5f5f5'} rx={4} />
        
        {/* Grid lines */}
        {[-4, -2, 0, 2, 4].map(val => (
          <line
            key={val}
            x1={(val - min) / range * width}
            y1={padding}
            x2={(val - min) / range * width}
            y2={height - 12}
            stroke={val === 0 ? '#dc3545' : (isDarkMode ? '#444' : '#ddd')}
            strokeWidth={val === 0 ? 1.5 : 0.5}
            strokeDasharray={val === 0 ? '3,3' : '0'}
          />
        ))}
        
        {/* Points */}
        {deltas.map((d, i) => {
          const clamped = Math.max(min, Math.min(max, d))
          const x = ((clamped - min) / range) * width
          // Use deterministic jitter based on index to prevent random changes
          const jitter = ((i * 7919) % 100 - 50) / 6
          const y = (height - 12) / 2 + jitter
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={2.5}
              fill={plotColor}
              opacity={0.7}
            />
          )
        })}
        
        {/* X-axis labels */}
        {[-4, -2, 0, 2, 4].map(val => (
          <text
            key={val}
            x={(val - min) / range * width}
            y={height - 2}
            fontSize={15}
            fill={val === 0 ? '#dc3545' : (isDarkMode ? '#aaa' : '#666')}
            textAnchor="middle"
            fontWeight={val === 0 ? 'bold' : 'normal'}
          >
            {val}
          </text>
        ))}
      </svg>
    )
  }

  // Render transform SMILES as reaction arrow
  const renderTransform = (transform: string) => {
    const parts = transform.split('>>')
    if (parts.length !== 2) return <span className="transform-text">{transform}</span>

    return (
      <div className="transform-display">
        <div className="transform-mol">
          <MoleculeRenderer smiles={parts[0].replace(/\*-/g, '*')} width={140} height={110} />
        </div>
        <span className="transform-arrow">→</span>
        <div className="transform-mol">
          <MoleculeRenderer smiles={parts[1].replace(/\*-/g, '*')} width={140} height={110} />
        </div>
      </div>
    )
  }

  // Get paginated transforms
  const displayTransforms = getDisplayTransforms()
  const paginatedTransforms = displayTransforms.slice(
    (transformPage - 1) * transformsPerPage,
    transformPage * transformsPerPage
  )

  // Get paginated viz molecules
  const paginatedVizPairs = vizPairs.slice(
    (vizPage - 1) * vizMoleculesPerPage,
    vizPage * vizMoleculesPerPage
  )

  return (
    <div className="mmp-analysis">
      {/* Intro Section */}
      <div className="intro-section">
        <p>
          <strong>Matched Molecular Pairs (MMP)</strong> — Identify chemical transformations and their effects on activity.
        </p>
        <ul>
          <li>• <span className="highlight">Before you use</span> this tool, make sure your CSV file contains valid SMILES strings and activity data is on log scale</li>
          <li>• For this, you may use the <strong>DataFrame Wizard</strong> page to clean and preprocess your data.</li>
        </ul>
      </div>

      {/* Data Input Section */}
      <section className="section">
        <h3>📁 Data Input</h3>
        <div className="file-input-container">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            onChange={handleFileUpload}
            className="file-input"
            id="mmp-file-upload"
          />
          <label htmlFor="mmp-file-upload" className="file-label">
            Upload CSV or SDF File
          </label>
          <button
            className="btn btn-secondary"
            onClick={loadSampleData}
            disabled={isLoading}
          >
            Load Sample Data (hERG)
          </button>
        </div>
        {fileName && <p className="file-name">Loaded: {fileName}</p>}
        {isLoading && <p className="loading">Loading...</p>}
        {error && <p className="error">{error}</p>}
      </section>

      {/* Data Preview */}
      {data.length > 0 && (
        <div className="section-card">
          <div className="section-header">
            <h3 className="section-title" onClick={() => setShowPreview(!showPreview)} style={{ cursor: 'pointer' }}>
              📊 Data Preview {showPreview ? '▾' : '▸'}
            </h3>
            <div className="preview-controls">
              <label>
                Rows: {previewRows}
                <input
                  type="range"
                  min={3}
                  max={20}
                  value={previewRows}
                  onChange={e => setPreviewRows(Number(e.target.value))}
                />
              </label>
              <span className="data-info">{data.length} molecules loaded</span>
            </div>
          </div>

          {showPreview && (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    {columns.map(col => (
                      <th key={col}>{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.slice(0, previewRows).map((row, i) => (
                    <tr key={i}>
                      <td className="row-number">{i + 1}</td>
                      {columns.map(col => (
                        <td key={col}>{row[col] != null ? String(row[col]) : ''}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Configuration */}
      {data.length > 0 && (
        <div className="section-card">
          <h3 className="section-title">⚙️ Configuration</h3>
          <div className="config-grid">
            <div className="config-item">
              <label>SMILES Column</label>
              <select value={smilesColumn} onChange={e => setSmilesColumn(e.target.value)}>
                <option value="">Select...</option>
                {columns.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="config-item">
              <label>ID Column</label>
              <select value={idColumn} onChange={e => setIdColumn(e.target.value)}>
                <option value="">Select...</option>
                {columns.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="config-item">
              <label>Activity Column</label>
              <select value={activityColumn} onChange={e => setActivityColumn(e.target.value)}>
                <option value="">Select...</option>
                {columns.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          <div className="config-grid">
            <div className="config-item">
              <label>Min Occurrence</label>
              <input
                type="number"
                min={1}
                max={20}
                value={minOccurrence}
                onChange={e => setMinOccurrence(Number(e.target.value))}
              />
            </div>
            <div className="config-item">
              <label>
                Max Cuts{' '}
                <span 
                  title="Number of bonds to break when fragmenting molecules (1-3). Higher values find more transformations but take exponentially longer to compute. Use 1 for quick analysis, 2-3 for comprehensive results."
                  style={{ cursor: 'help', color: '#646cff', fontWeight: 'bold' }}
                >
                  ?
                </span>
              </label>
              <input
                type="number"
                min={1}
                max={3}
                value={maxCuts}
                onChange={e => handleMaxCutsChange(Number(e.target.value))}
              />
            </div>
            <div className="config-item">
              <label>Rows to Show</label>
              <input
                type="number"
                min={5}
                max={50}
                value={rowsToShow}
                onChange={e => setRowsToShow(Number(e.target.value))}
              />
            </div>
          </div>
          <div className="checkbox-row">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={ascending}
                onChange={e => setAscending(e.target.checked)}
              />
              Sort ascending
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={removeSalts}
                onChange={e => setRemoveSalts(e.target.checked)}
              />
              Remove salts
            </label>
          </div>

          {/* Run Button */}
          <div className="run-section">
            <button
              className="btn btn-primary btn-lg"
              onClick={runAnalysis}
              disabled={isAnalyzing || !smilesColumn || !idColumn || !activityColumn}
            >
              {isAnalyzing ? '⏳ Running...' : '🚀 Run MMP Analysis'}
            </button>
          </div>

          {/* Show error if analysis fails */}
          {!isAnalyzing && error && (
            <div className="error" style={{ marginTop: '1rem' }}>
              ❌ {error}
            </div>
          )}
        </div>
      )}

      {/* Progress Bar */}
      {progress.percent > 0 && (
        <div className="section-card">
          <div className="progress-container">
            <div className="progress-bar">
              <div
                className="progress-fill"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
            <span className="progress-text">{progress.step} ({progress.percent}%)</span>
          </div>
        </div>
      )}

      {/* Results Section */}
      {results && (
        <>
          {/* Summary Stats */}
          <div className="section-card">
            <h3 className="section-title">📊 Summary</h3>
            <div className="stats-row">
              <div className="metric-card">
                <div className="metric-value">{results.transforms.length}</div>
                <div className="metric-label">Transforms Found</div>
              </div>
              <div className="metric-card">
                <div className="metric-value">{results.pairs.length}</div>
                <div className="metric-label">Molecule Pairs</div>
              </div>
              <div className="metric-card">
                <div className="metric-value">{data.length}</div>
                <div className="metric-label">Input Molecules</div>
              </div>
              <div className="metric-card">
                <div className="metric-value">{results.activity_col}</div>
                <div className="metric-label">Activity Column</div>
              </div>
            </div>
          </div>

          {/* Top Transformations */}
          <div className="section-card">
            <h3 className="section-title">⚔️ Top Transformations</h3>

            {/* Controls */}
            <div className="transform-controls">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={showAllTransforms}
                  onChange={e => setShowAllTransforms(e.target.checked)}
                />
                Show all transforms
              </label>
              <div className="control-group">
                <label>Sort by:</label>
                <select value={sortBy} onChange={e => setSortBy(e.target.value as 'mean_delta' | 'count')}>
                  <option value="mean_delta">Mean Delta</option>
                  <option value="count">Count</option>
                </select>
              </div>
              <div className="control-group">
                <label>Order:</label>
                <select value={sortOrder} onChange={e => setSortOrder(e.target.value as 'asc' | 'desc')}>
                  <option value="asc">Ascending</option>
                  <option value="desc">Descending</option>
                </select>
              </div>
              <div className="control-group">
                <label>Plot Color:</label>
                <input
                  type="color"
                  value={plotColor}
                  onChange={e => setPlotColor(e.target.value)}
                  style={{ width: '50px', height: '30px', cursor: 'pointer', border: 'none', borderRadius: '4px' }}
                />
              </div>
            </div>

            {/* Transforms Table */}
            {renderPagination(transformPage, displayTransforms.length, transformsPerPage, setTransformPage)}
            <div className="table-container transforms-table-container">
              <table className="data-table transforms-table">
                <thead>
                  <tr>
                    <th>Idx</th>
                    <th>MMP Transform</th>
                    <th>Count</th>
                    <th>Mean Δ{results.activity_col}</th>
                    <th>Delta Distribution</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedTransforms.map(t => (
                    <tr key={t.idx}>
                      <td className="idx-cell">{t.idx}</td>
                      <td className="transform-cell">
                        {rdkitReady ? renderTransform(t.transform) : (
                          <span className="transform-text">{t.transform}</span>
                        )}
                      </td>
                      <td className="count-cell">{t.count}</td>
                      <td className={`delta-cell ${t.mean_delta > 0 ? 'positive' : 'negative'}`}>
                        {t.mean_delta.toFixed(3)}
                      </td>
                      <td className="distribution-cell">
                        {renderDeltaDistribution(t.deltas)}
                      </td>
                      <td>
                        <button
                          className="btn btn-small"
                          onClick={() => visualizeTransform(t.idx)}
                        >
                          🔍 View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {renderPagination(transformPage, displayTransforms.length, transformsPerPage, setTransformPage)}
          </div>

          {/* Download Section */}
          <div className="section-card">
            <h3 className="section-title">💾 Download Results</h3>
            <div className="download-row">
              <button className="btn btn-secondary" onClick={downloadTransforms}>
                📥 Transforms CSV
              </button>
              <button className="btn btn-secondary" onClick={downloadPairs}>
                📥 All Pairs CSV
              </button>
            </div>
          </div>

          {/* Visualize Transform */}
          <div className="section-card" ref={vizSectionRef}>
            <h3 className="section-title">🔍 Visualise Transform</h3>
            <div className="viz-input-row">
              <div className="config-item">
                <label>Enter idx from table above</label>
                <input
                  type="number"
                  min={0}
                  value={queryIdx}
                  onChange={e => setQueryIdx(Number(e.target.value))}
                />
              </div>
              <button
                className="btn btn-primary"
                onClick={() => visualizeTransform(queryIdx)}
              >
                Show Examples
              </button>
            </div>

            {showViz && (
              <div className="viz-results">
                <h4>Examples for Transform idx={queryIdx} ({vizPairs.length} pairs)</h4>

                {/* Pairs Table */}
                <div className="table-container">
                  <table className="data-table pairs-table">
                    <thead>
                      <tr>
                        <th>SMILES 1</th>
                        <th>SMILES 2</th>
                        <th>{results.activity_col} 1</th>
                        <th>{results.activity_col} 2</th>
                        <th>Delta</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vizPairs.slice(0, 20).map((p, i) => (
                        <tr key={i}>
                          <td className="smiles-cell">{p.smiles_1}</td>
                          <td className="smiles-cell">{p.smiles_2}</td>
                          <td>{typeof p.activity_1 === 'number' ? p.activity_1.toFixed(3) : p.activity_1}</td>
                          <td>{typeof p.activity_2 === 'number' ? p.activity_2.toFixed(3) : p.activity_2}</td>
                          <td className={`delta-cell ${p.delta > 0 ? 'positive' : 'negative'}`}>
                            {typeof p.delta === 'number' ? p.delta.toFixed(3) : p.delta}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Molecule Grid */}
                {rdkitReady && vizPairs.length > 0 && (
                  <>
                    <h4>Molecule Structures</h4>
                    {renderPagination(vizPage, vizPairs.length * 2, vizMoleculesPerPage, setVizPage)}
                    <div className="molecule-grid">
                      {paginatedVizPairs.map((p, i) => (
                        <div key={i} className="pair-card">
                          <div className="pair-molecules">
                            <div className="molecule-card small">
                              <div className="molecule-image">
                                <MoleculeRenderer smiles={p.smiles_1} width={220} height={180} />
                              </div>
                              <div className="molecule-info">
                                <div className="info-row">
                                  <span className="info-label">{p.name_1}</span>
                                </div>
                                <div className="info-row">
                                  <span className="info-label">{results.activity_col}:</span>
                                  <span className="info-value">{typeof p.activity_1 === 'number' ? p.activity_1.toFixed(2) : p.activity_1}</span>
                                </div>
                              </div>
                            </div>
                            <span className="pair-arrow">→</span>
                            <div className="molecule-card small">
                              <div className="molecule-image">
                                <MoleculeRenderer smiles={p.smiles_2} width={220} height={180} />
                              </div>
                              <div className="molecule-info">
                                <div className="info-row">
                                  <span className="info-label">{p.name_2}</span>
                                </div>
                                <div className="info-row">
                                  <span className="info-label">{results.activity_col}:</span>
                                  <span className="info-value">{typeof p.activity_2 === 'number' ? p.activity_2.toFixed(2) : p.activity_2}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                          <div className={`pair-delta ${p.delta > 0 ? 'positive' : 'negative'}`}>
                            Δ = {typeof p.delta === 'number' ? p.delta.toFixed(3) : p.delta}
                          </div>
                        </div>
                      ))}
                    </div>
                    {renderPagination(vizPage, vizPairs.length * 2, vizMoleculesPerPage, setVizPage)}
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

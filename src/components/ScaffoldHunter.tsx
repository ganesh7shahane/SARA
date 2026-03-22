import { useState, useCallback, useEffect, useRef } from 'react'
import Plot from 'react-plotly.js'
import MoleculeRenderer, { loadRDKit } from './MoleculeRenderer'
import './ScaffoldHunter.css'

// Types
interface DataRow {
  [key: string]: string | number | null
}

interface ScaffoldData {
  scaffold: string
  genericScaffold: string
  count: number
  molecules: number[]  // indices of molecules with this scaffold
  avgActivity?: number
}

export default function ScaffoldHunter() {
  // Data State
  const [data, setData] = useState<DataRow[]>([])
  const [columns, setColumns] = useState<string[]>([])
  const [smilesColumn, setSmilesColumn] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Scaffold Analysis State
  const [scaffolds, setScaffolds] = useState<ScaffoldData[]>([])
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [analysisProgress, setAnalysisProgress] = useState({ step: '', percent: 0 })
  const [scaffoldType, setScaffoldType] = useState<'murcko' | 'generic'>('murcko')
  const [minFrequency, setMinFrequency] = useState(1)
  const [activityColumn, setActivityColumn] = useState<string>('')
  const [boxplotColor, setBoxplotColor] = useState('#1f77b4')
  const [showAllScaffolds, setShowAllScaffolds] = useState(false)
  const [selectedScaffold, setSelectedScaffold] = useState<ScaffoldData | null>(null)
  
  // Network map dragging state
  const [moleculePositions, setMoleculePositions] = useState<Record<number, { x: number; y: number }>>({})
  const [draggingMolecule, setDraggingMolecule] = useState<number | null>(null)
  const [isNetworkFullscreen, setIsNetworkFullscreen] = useState(false)
  const networkMapRef = useRef<HTMLDivElement>(null)
  
  // Display Options
  const [sortBy, setSortBy] = useState<'count' | 'activity'>('count')
  const [scaffoldsPerPage, setScaffoldsPerPage] = useState(10)
  const [currentPage, setCurrentPage] = useState(1)
  const [previewRows, setPreviewRows] = useState(5)
  const [showPreview, setShowPreview] = useState(true)

  // RDKit loading state
  const [rdkitReady, setRdkitReady] = useState(false)

  // Dark mode detection
  const [isDarkMode, setIsDarkMode] = useState(false)

  useEffect(() => {
    const checkDarkMode = () => {
      setIsDarkMode(document.body.classList.contains('dark-mode'))
    }
    checkDarkMode()
    const observer = new MutationObserver(checkDarkMode)
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  const plotFontColor = isDarkMode ? '#e0e0e0' : '#333'

  // Preload RDKit
  useEffect(() => {
    loadRDKit()
      .then(() => setRdkitReady(true))
      .catch((err) => console.error('Failed to preload RDKit:', err))
  }, [])

  // Reset molecule positions when selected scaffold changes
  useEffect(() => {
    setMoleculePositions({})
  }, [selectedScaffold])

  // Handle ESC key to exit fullscreen
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isNetworkFullscreen) {
        setIsNetworkFullscreen(false)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isNetworkFullscreen])

  // Drag handlers for network map molecules
  const handleMouseDown = useCallback((e: React.MouseEvent, moleculeIndex: number) => {
    e.preventDefault()
    setDraggingMolecule(moleculeIndex)
  }, [])

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (draggingMolecule === null || !networkMapRef.current) return
    
    const rect = networkMapRef.current.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * 100
    const y = ((e.clientY - rect.top) / rect.height) * 100
    
    // Clamp to reasonable bounds (5% to 95%)
    const clampedX = Math.max(5, Math.min(95, x))
    const clampedY = Math.max(5, Math.min(95, y))
    
    setMoleculePositions(prev => ({
      ...prev,
      [draggingMolecule]: { x: clampedX, y: clampedY }
    }))
  }, [draggingMolecule])

  const handleMouseUp = useCallback(() => {
    setDraggingMolecule(null)
  }, [])

  const handleMouseLeave = useCallback(() => {
    setDraggingMolecule(null)
  }, [])

  // Reset all molecule positions to default
  const resetMoleculePositions = useCallback(() => {
    setMoleculePositions({})
  }, [])

  // Get numeric columns for activity selection
  const numericColumns = useCallback(() => {
    if (data.length === 0) return []
    return columns.filter(col => {
      const firstValue = data.find(row => row[col] !== null && row[col] !== '')?.[col]
      return typeof firstValue === 'number' || !isNaN(Number(firstValue))
    })
  }, [data, columns])

  // Parse CSV
  const parseCSV = (text: string) => {
    const lines = text.trim().split('\n')
    if (lines.length < 2) {
      setError('CSV file must have at least a header and one data row')
      return
    }

    const headers = lines[0].split(',').map(h => h.trim().replace(/^["']|["']$/g, ''))
    const rows: DataRow[] = []

    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(',').map(v => v.trim().replace(/^["']|["']$/g, ''))
      const row: DataRow = {}
      headers.forEach((header, idx) => {
        const val = values[idx] ?? ''
        const numVal = parseFloat(val)
        row[header] = !isNaN(numVal) && val !== '' ? numVal : val
      })
      rows.push(row)
    }

    setColumns(headers)
    setData(rows)

    // Auto-detect SMILES column
    const smilesCol = headers.find(h => 
      h.toLowerCase().includes('smiles') || 
      h.toLowerCase() === 'smi' ||
      h.toLowerCase() === 'structure'
    ) || headers[0]
    setSmilesColumn(smilesCol)

    // Reset scaffold analysis
    setScaffolds([])
    setSelectedScaffold(null)
  }

  // Parse SDF file
  const parseSDF = async (text: string) => {
    if (!rdkitReady) {
      await loadRDKit()
    }
    
    const RDKit = (window as any).RDKit
    if (!RDKit) {
      setError('RDKit not loaded. Please try again.')
      return
    }

    const molBlocks = text.split('$$$$').filter(block => block.trim())
    
    if (molBlocks.length === 0) {
      setError('No molecules found in SDF file')
      return
    }

    const rows: DataRow[] = []
    const allProperties = new Set<string>()
    allProperties.add('SMILES')

    molBlocks.forEach(block => {
      const propMatches = block.matchAll(/>\s*<([^>]+)>/g)
      for (const match of propMatches) {
        allProperties.add(match[1].trim())
      }
    })

    for (const block of molBlocks) {
      const row: DataRow = {}
      
      const firstPropIndex = block.search(/>\s*</)
      const molBlock = firstPropIndex > 0 ? block.substring(0, firstPropIndex).trim() : block.trim()
      
      try {
        const mol = RDKit.get_mol(molBlock)
        if (mol) {
          row['SMILES'] = mol.get_smiles()
          mol.delete()
        } else {
          continue
        }
      } catch {
        continue
      }

      const normalizedBlock = block.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      const propSections = normalizedBlock.split(/(?=>[ \t]*<)/)
      
      for (const section of propSections) {
        const headerMatch = section.match(/^>[ \t]*<([^>]+)>/)
        if (headerMatch) {
          const propName = headerMatch[1].trim()
          const afterHeader = section.substring(headerMatch[0].length)
          const lines = afterHeader.split('\n')
          let propValue = ''
          for (const line of lines) {
            const trimmed = line.trim()
            if (trimmed && !trimmed.startsWith('>')) {
              propValue = trimmed
              break
            }
          }
          
          if (propName && propValue) {
            const numVal = parseFloat(propValue)
            row[propName] = !isNaN(numVal) && propValue !== '' ? numVal : propValue
          }
        }
      }

      rows.push(row)
    }

    if (rows.length === 0) {
      setError('No valid molecules could be parsed from SDF file')
      return
    }

    const headers = ['SMILES', ...Array.from(allProperties).filter(p => p !== 'SMILES')]
    
    setColumns(headers)
    setData(rows)
    setSmilesColumn('SMILES')
    setScaffolds([])
    setSelectedScaffold(null)
  }

  // File Upload Handler
  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    setIsLoading(true)
    setError(null)
    setFileName(file.name)

    try {
      const text = await file.text()
      
      if (file.name.endsWith('.csv')) {
        parseCSV(text)
      } else if (file.name.endsWith('.sdf')) {
        await parseSDF(text)
      }
    } catch (err) {
      setError(`Error reading file: ${err}`)
    } finally {
      setIsLoading(false)
    }
  }

  // Load Sample Data
  const loadSampleData = async () => {
    setIsLoading(true)
    setError(null)
    setFileName('chembl208.csv (Sample)')

    try {
      const response = await fetch('https://raw.githubusercontent.com/ganesh7shahane/streamlit_apps/refs/heads/main/data/chembl208.csv')
      if (!response.ok) throw new Error('Failed to fetch sample data')
      const text = await response.text()
      parseCSV(text)
    } catch (err) {
      setError(`Error loading sample data: ${err}`)
    } finally {
      setIsLoading(false)
    }
  }

  // Extract Murcko Scaffold using Python RDKit backend (rdkit.Chem.Scaffolds.MurckoScaffold)
  const extractScaffolds = async () => {
    if (!smilesColumn) return

    setIsAnalyzing(true)
    setAnalysisProgress({ step: 'Initializing...', percent: 0 })
    setError(null)
    setScaffolds([])

    try {
      // Collect all SMILES from the data
      const smilesList = data.map(row => String(row[smilesColumn] ?? '')).filter(s => s.length > 0)
      
      if (smilesList.length === 0) {
        setError('No valid SMILES found in the selected column')
        setIsAnalyzing(false)
        return
      }

      setAnalysisProgress({ step: 'Sending to server for Murcko scaffold extraction...', percent: 10 })

      // Call Python backend which uses rdkit.Chem.Scaffolds.MurckoScaffold
      const response = await fetch('http://localhost:5050/scaffolds/murcko', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          smiles: smilesList,
          generic: scaffoldType === 'generic'
        })
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        throw new Error(errorData.error || `Server error: ${response.status}`)
      }

      setAnalysisProgress({ step: 'Processing scaffold results...', percent: 60 })

      const result = await response.json()
      
      if (!result.scaffolds || result.scaffolds.length === 0) {
        setError('No scaffolds returned from server')
        setIsAnalyzing(false)
        return
      }

      // Build scaffold map from results
      const scaffoldMap = new Map<string, { count: number; molecules: number[]; activities: number[] }>()
      let processedCount = 0
      let errorCount = 0

      for (let i = 0; i < result.scaffolds.length; i++) {
        const scaffoldResult = result.scaffolds[i]
        
        if (scaffoldResult.error) {
          errorCount++
          continue
        }

        const scaffoldSmiles = scaffoldResult.scaffold
        
        // Skip molecules without scaffolds (acyclic molecules return null)
        if (!scaffoldSmiles) {
          continue
        }

        processedCount++
        const dataIndex = scaffoldResult.index
        const existing = scaffoldMap.get(scaffoldSmiles)
        const activity = activityColumn ? Number(data[dataIndex][activityColumn]) : undefined
        
        if (existing) {
          existing.count++
          existing.molecules.push(dataIndex)
          if (activity !== undefined && !isNaN(activity)) {
            existing.activities.push(activity)
          }
        } else {
          scaffoldMap.set(scaffoldSmiles, {
            count: 1,
            molecules: [dataIndex],
            activities: activity !== undefined && !isNaN(activity) ? [activity] : []
          })
        }
      }

      console.log(`Murcko scaffold extraction: processed ${processedCount}, errors ${errorCount}, unique scaffolds ${scaffoldMap.size}`)

      setAnalysisProgress({ step: 'Generating results...', percent: 90 })

      // Convert map to array and filter by minimum frequency
      const scaffoldArray: ScaffoldData[] = []
      
      scaffoldMap.forEach((value, key) => {
        if (value.count >= minFrequency) {
          scaffoldArray.push({
            scaffold: key,
            genericScaffold: key,
            count: value.count,
            molecules: value.molecules,
            avgActivity: value.activities.length > 0 
              ? value.activities.reduce((a, b) => a + b, 0) / value.activities.length 
              : undefined
          })
        }
      })

      // Sort by count descending
      scaffoldArray.sort((a, b) => b.count - a.count)

      console.log(`Final scaffolds: ${scaffoldArray.length} (filtered by min frequency ${minFrequency})`)

      if (scaffoldArray.length === 0) {
        setError(`No scaffolds found with frequency ≥ ${minFrequency}. Try lowering the minimum frequency.`)
      } else {
        setScaffolds(scaffoldArray)
      }
      
      setAnalysisProgress({ step: 'Complete!', percent: 100 })
      
    } catch (err) {
      console.error('Scaffold extraction error:', err)
      if (err instanceof TypeError && err.message.includes('fetch')) {
        setError('Cannot connect to scaffold server. Make sure the backend is running on port 5050.')
      } else {
        setError(`Error extracting scaffolds: ${err}`)
      }
    } finally {
      setIsAnalyzing(false)
    }
  }

  // Get sorted and paginated scaffolds
  const getSortedScaffolds = useCallback(() => {
    const sorted = [...scaffolds].sort((a, b) => {
      if (sortBy === 'activity' && activityColumn) {
        // Calculate average activity dynamically for both scaffolds
        const getAvgActivity = (scaffold: ScaffoldData) => {
          const activityValues = scaffold.molecules
            .map(molIdx => {
              const val = data[molIdx][activityColumn]
              return typeof val === 'number' ? val : parseFloat(String(val))
            })
            .filter(v => !isNaN(v))
          return activityValues.length > 0
            ? activityValues.reduce((sum, val) => sum + val, 0) / activityValues.length
            : 0
        }
        const avgA = getAvgActivity(a)
        const avgB = getAvgActivity(b)
        return avgB - avgA
      }
      return b.count - a.count
    })
    return sorted
  }, [scaffolds, sortBy, activityColumn, data])

  const paginatedScaffolds = useCallback(() => {
    const sorted = getSortedScaffolds()
    const start = (currentPage - 1) * scaffoldsPerPage
    return sorted.slice(start, start + scaffoldsPerPage)
  }, [getSortedScaffolds, currentPage, scaffoldsPerPage])

  const totalPages = Math.ceil(scaffolds.length / scaffoldsPerPage)

  // Scaffold frequency distribution data for plot - top 20 scaffolds
  const getFrequencyDistribution = useCallback(() => {
    // Get top 20 scaffolds by count
    const top20 = [...scaffolds]
      .sort((a, b) => b.count - a.count)
      .slice(0, 20)
      .reverse() // Reverse so highest is at top of horizontal bar chart
    
    // Create scaffold IDs (S1, S2, etc.)
    const scaffoldIds = top20.map((_, idx) => `S${20 - idx}`)
    const counts = top20.map(s => s.count)
    
    return { scaffoldIds, counts }
  }, [scaffolds])

  return (
    <div className="scaffold-hunter">
      {/* Introduction Section */}
      <section className="intro-section">
        <p>Analyze molecular scaffolds and identify common structural frameworks in your dataset</p>
        <ul>
          <li>• <span className="highlight">Extract</span> Murcko scaffolds and generic frameworks</li>
          <li>• <span className="highlight">Identify</span> common structural patterns across molecules</li>
          <li>• <span className="highlight">Analyze</span> scaffold frequency distribution</li>
          <li>• <span className="highlight">Correlate</span> scaffolds with biological activity</li>
          <li>• <span className="highlight">Visualize</span> scaffold-based molecular clustering</li>
        </ul>
      </section>

      {/* Data Input Section */}
      <section className="section">
        <h3>📁 Data Input</h3>
        <div className="file-input-container">
          <input
            type="file"
            accept=".csv,.sdf"
            onChange={handleFileUpload}
            id="scaffold-file-upload"
            className="file-input"
          />
          <label htmlFor="scaffold-file-upload" className="file-label">
            Upload CSV or SDF file
          </label>
          <button className="btn btn-secondary" onClick={loadSampleData}>
            Load Sample Data
          </button>
        </div>
        {fileName && <p className="file-name">Loaded: {fileName}</p>}
        {isLoading && <p className="loading">Loading...</p>}
        {error && <p className="error">{error}</p>}
      </section>

      {/* Show analysis options only when data is loaded */}
      {data.length > 0 && (
        <>
          {/* Dataset Info */}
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
                    onChange={(e) => setPreviewRows(Number(e.target.value))}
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
                    {data.slice(0, previewRows).map((row, idx) => (
                      <tr key={idx}>
                        <td className="row-number">{idx + 1}</td>
                        {columns.map(col => (
                          <td key={col}>
                            {typeof row[col] === 'number'
                              ? (row[col] as number).toFixed(2)
                              : String(row[col] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* SMILES Column Selection — only shown when 2+ candidate columns are detected */}
            {columns.filter(h =>
              h.toLowerCase().includes('smiles') ||
              h.toLowerCase() === 'smi' ||
              h.toLowerCase() === 'structure'
            ).length >= 2 && (
              <div className="options-row" style={{ justifyContent: 'center', marginTop: '1rem' }}>
                <label>
                  SMILES Column:
                  <select
                    value={smilesColumn || ''}
                    onChange={(e) => setSmilesColumn(e.target.value)}
                    className="select"
                  >
                    {columns.map(col => (
                      <option key={col} value={col}>{col}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          {/* Scaffold Extraction Options */}
          <section className="section">
            <h3>🔬 Scaffold Analysis</h3>
            
            <div className="options-grid">
              <div className="option-group">
                <label>
                  Scaffold Type:
                  <select
                    value={scaffoldType}
                    onChange={(e) => setScaffoldType(e.target.value as 'murcko' | 'generic')}
                    className="select"
                  >
                    <option value="murcko">Murcko Scaffold</option>
                    <option value="generic">Generic Murcko Scaffold</option>
                  </select>
                </label>
                <p className="option-help">
                  {scaffoldType === 'murcko' 
                    ? 'Murcko: Ring systems with linkers (side chains removed)'
                    : 'Generic Murcko: All atoms converted to carbon, all bonds to single'}
                </p>
              </div>

              <div className="option-group">
                <label>
                  Minimum Frequency:
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={minFrequency}
                    onChange={(e) => setMinFrequency(Number(e.target.value))}
                    className="number-input"
                  />
                </label>
                <p className="option-help">Show scaffolds appearing at least this many times</p>
              </div>

              {numericColumns().length > 0 && (
                <div className="option-group">
                  <label>
                    Activity Column (optional):
                    <select
                      value={activityColumn}
                      onChange={(e) => setActivityColumn(e.target.value)}
                      className="select"
                    >
                      <option value="">None</option>
                      {numericColumns().map(col => (
                        <option key={col} value={col}>{col}</option>
                      ))}
                    </select>
                  </label>
                  <p className="option-help">Calculate average activity per scaffold</p>
                </div>
              )}
            </div>

            <button
              className="btn btn-primary"
              onClick={extractScaffolds}
              disabled={isAnalyzing || !smilesColumn}
            >
              {isAnalyzing ? 'Analyzing...' : '🚀 Extract Scaffolds'}
            </button>

            {/* Progress Bar */}
            {isAnalyzing && (
              <div className="loading-container">
                <div className="progress-section">
                  <p className="progress-status">⏳ {analysisProgress.step}</p>
                  <div className="progress-bar-container">
                    <div 
                      className="progress-bar-fill" 
                      style={{ width: `${analysisProgress.percent}%` }}
                    />
                  </div>
                  <p className="progress-percent">{analysisProgress.percent}%</p>
                </div>
              </div>
            )}
          </section>

          {/* Results Section */}
          {scaffolds.length > 0 && (
            <>
              {/* Summary Statistics */}
              <section className="section">
                <h3>📈 Scaffold Statistics</h3>
                <div className="stats-grid">
                  <div className="stat-card">
                    <div className="stat-value">{scaffolds.length}</div>
                    <div className="stat-label">Unique Scaffolds</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-value">{scaffolds.filter(s => s.count === 1).length}</div>
                    <div className="stat-label">Singletons</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-value">{scaffolds[0]?.count || 0}</div>
                    <div className="stat-label">Max Frequency</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-value">
                      {(scaffolds.reduce((sum, s) => sum + s.count, 0) / scaffolds.length).toFixed(1)}
                    </div>
                    <div className="stat-label">Avg Frequency</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-value">
                      {((scaffolds.reduce((sum, s) => sum + s.count, 0) / data.length) * 100).toFixed(1)}%
                    </div>
                    <div className="stat-label">Molecules Covered</div>
                  </div>
                </div>

                {/* Frequency Distribution Plot */}
                <details className="expander" open>
                  <summary>Scaffold Frequency Distribution (Top 20)</summary>
                  <Plot
                    data={[{
                      y: getFrequencyDistribution().scaffoldIds,
                      x: getFrequencyDistribution().counts,
                      type: 'bar',
                      orientation: 'h',
                      marker: { color: '#646cff' },
                      text: getFrequencyDistribution().counts.map(c => String(c)),
                      textposition: 'outside',
                      hovertemplate: '%{y}: %{x} molecules<extra></extra>'
                    }]}
                    layout={{
                      title: { text: 'Top 20 Scaffolds by Frequency', font: { color: plotFontColor } },
                      xaxis: { title: { text: 'Number of Molecules', font: { color: plotFontColor } }, color: plotFontColor, tickfont: { color: plotFontColor } },
                      yaxis: { title: { text: 'Scaffold ID', font: { color: plotFontColor } }, color: plotFontColor, tickfont: { color: plotFontColor, size: 10 }, automargin: true },
                      margin: { t: 50, r: 50, b: 60, l: 50 },
                      height: 500,
                      paper_bgcolor: 'transparent',
                      plot_bgcolor: 'transparent',
                      font: { color: plotFontColor }
                    }}
                    config={{ responsive: true }}
                    style={{ width: '100%' }}
                  />
                </details>

                {/* Activity vs Frequency Plot (if activity column selected) */}
                {activityColumn && (
                  <details className="expander">
                    <summary>Activity vs Scaffold Frequency</summary>
                    <Plot
                      data={[{
                        x: scaffolds.map(s => s.count),
                        y: scaffolds.map(s => {
                          // Calculate average activity dynamically based on current activityColumn
                          const activityValues = s.molecules
                            .map(molIdx => {
                              const val = data[molIdx][activityColumn]
                              return typeof val === 'number' ? val : parseFloat(String(val))
                            })
                            .filter(v => !isNaN(v))
                          return activityValues.length > 0
                            ? activityValues.reduce((a, b) => a + b, 0) / activityValues.length
                            : 0
                        }),
                        mode: 'markers',
                        type: 'scatter',
                        marker: { 
                          size: 10, 
                          color: scaffolds.map(s => s.count),
                          colorscale: 'Viridis',
                          showscale: true,
                          colorbar: { title: { text: 'Frequency', font: { color: plotFontColor } }, tickfont: { color: plotFontColor } }
                        },
                        text: scaffolds.map(s => {
                          // Calculate average activity dynamically for tooltip
                          const activityValues = s.molecules
                            .map(molIdx => {
                              const val = data[molIdx][activityColumn]
                              return typeof val === 'number' ? val : parseFloat(String(val))
                            })
                            .filter(v => !isNaN(v))
                          const avgAct = activityValues.length > 0
                            ? activityValues.reduce((a, b) => a + b, 0) / activityValues.length
                            : 0
                          return `Scaffold: ${s.scaffold.substring(0, 30)}...<br>Count: ${s.count}<br>Avg Activity: ${avgAct.toFixed(2)}`
                        }),
                        hoverinfo: 'text'
                      }]}
                      layout={{
                        title: { text: `Average ${activityColumn} vs Scaffold Frequency`, font: { color: plotFontColor } },
                        xaxis: { title: { text: 'Scaffold Frequency', font: { color: plotFontColor } }, color: plotFontColor, tickfont: { color: plotFontColor } },
                        yaxis: { title: { text: `Average ${activityColumn}`, font: { color: plotFontColor } }, color: plotFontColor, tickfont: { color: plotFontColor } },
                        margin: { t: 50, r: 80, b: 60, l: 60 },
                        height: 400,
                        hovermode: 'closest',
                        paper_bgcolor: 'transparent',
                        plot_bgcolor: 'transparent',
                        font: { color: plotFontColor }
                      }}
                      config={{ responsive: true }}
                      style={{ width: '100%' }}
                    />
                  </details>
                )}
              </section>

              {/* Relate Activity Distribution with Scaffolds */}
              {numericColumns().length > 0 && (
                <section className="section">
                  <h3>📊 Relate Activity Distribution with Scaffolds</h3>
                  <div className="options-row">
                    <label style={{ flex: 2 }}>
                      Select the activity column from the dataframe:
                      <select
                        value={activityColumn}
                        onChange={(e) => setActivityColumn(e.target.value)}
                        className="select"
                      >
                        <option value="">Select activity column...</option>
                        {numericColumns().map(col => (
                          <option key={col} value={col}>{col}</option>
                        ))}
                      </select>
                    </label>
                    {activityColumn && (
                      <>
                        <label style={{ flex: 1 }}>
                          Boxplot color:
                          <input
                            type="color"
                            value={boxplotColor}
                            onChange={e => setBoxplotColor(e.target.value)}
                            style={{ 
                              width: '100%', 
                              height: '38px', 
                              cursor: 'pointer', 
                              border: '1px solid #555',
                              borderRadius: '4px',
                              marginTop: '4px'
                            }}
                          />
                        </label>
                        <label className="checkbox-label" style={{ flex: 1, marginTop: '24px' }}>
                          <input
                            type="checkbox"
                            checked={showAllScaffolds}
                            onChange={e => setShowAllScaffolds(e.target.checked)}
                          />
                          Show all scaffolds
                        </label>
                      </>
                    )}
                  </div>

                  {activityColumn && (
                    <details className="expander" open>
                      <summary>Show/Hide Scaffold Activity Distribution</summary>
                      <div className="scaffold-activity-distribution">
                        <table className="distribution-table">
                          <thead>
                            <tr>
                              <th>Scaffold</th>
                              <th>Count</th>
                              <th>Activity Distribution</th>
                            </tr>
                          </thead>
                          <tbody>
                            {scaffolds.slice(0, showAllScaffolds ? scaffolds.length : 20).map((scaffold, idx) => {
                              // Get activity values for this scaffold
                              const activityValues = scaffold.molecules
                                .map(molIdx => {
                                  const val = data[molIdx][activityColumn]
                                  return typeof val === 'number' ? val : parseFloat(String(val))
                                })
                                .filter(v => !isNaN(v))

                              // Calculate global activity range for consistent x-axis
                              const allActivityValues = data
                                .map(row => {
                                  const val = row[activityColumn]
                                  return typeof val === 'number' ? val : parseFloat(String(val))
                                })
                                .filter(v => !isNaN(v))
                              
                              const globalMin = Math.min(...allActivityValues)
                              const globalMax = Math.max(...allActivityValues)
                              const padding = (globalMax - globalMin) * 0.02
                              const xMin = globalMin - padding
                              const xMax = globalMax + padding

                              return (
                                <tr key={idx}>
                                  <td className="scaffold-cell">
                                    <MoleculeRenderer smiles={scaffold.scaffold} width={200} height={150} />
                                  </td>
                                  <td className="count-cell">{scaffold.count}</td>
                                  <td className="boxplot-cell">
                                    <Plot
                                      data={[{
                                        x: activityValues,
                                        type: 'box',
                                        orientation: 'h',
                                        marker: { color: boxplotColor },
                                        boxmean: 'sd',
                                        name: ''
                                      }]}
                                      layout={{
                                        xaxis: { 
                                          title: { text: activityColumn, font: { size: 10, color: plotFontColor } },
                                          range: [xMin, xMax],
                                          color: plotFontColor,
                                          tickfont: { size: 10, color: plotFontColor }
                                        },
                                        yaxis: { showticklabels: false },
                                        margin: { t: 10, r: 20, b: 40, l: 20 },
                                        height: 150,
                                        width: 400,
                                        paper_bgcolor: 'transparent',
                                        plot_bgcolor: isDarkMode ? '#2a2a2a' : '#f5f5f5',
                                        showlegend: false,
                                        font: { color: plotFontColor }
                                      }}
                                      config={{ 
                                        displayModeBar: false,
                                        staticPlot: false
                                      }}
                                    />
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                        {scaffolds.length > 20 && !showAllScaffolds && (
                          <p className="info">Showing top 20 of {scaffolds.length} scaffolds</p>
                        )}
                        {showAllScaffolds && (
                          <p className="info">Showing all {scaffolds.length} scaffolds</p>
                        )}
                      </div>
                    </details>
                  )}
                </section>
              )}

              {/* Scaffold Gallery */}
              <section className="section">
                <h3>🧬 Scaffold Gallery</h3>
                
                <div className="options-row">
                  <label>
                    Sort by:
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as 'count' | 'activity')}
                      className="select"
                    >
                      <option value="count">Frequency</option>
                      {activityColumn && <option value="activity">Average Activity</option>}
                    </select>
                  </label>
                  <label>
                    Per page:
                    <select
                      value={scaffoldsPerPage}
                      onChange={(e) => {
                        setScaffoldsPerPage(Number(e.target.value))
                        setCurrentPage(1)
                      }}
                      className="select"
                    >
                      <option value={5}>5</option>
                      <option value={10}>10</option>
                      <option value={20}>20</option>
                      <option value={50}>50</option>
                    </select>
                  </label>
                </div>

                {/* Pagination */}
                {(() => {
                  if (totalPages <= 1) return null;
                  
                  const pages: (number | string)[] = [];
                  pages.push(1);
                  if (currentPage > 3) pages.push('...');
                  for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
                    if (!pages.includes(i)) pages.push(i);
                  }
                  if (currentPage < totalPages - 2) pages.push('...');
                  if (totalPages > 1 && !pages.includes(totalPages)) pages.push(totalPages);
                  
                  return (
                    <div className="pagination">
                      <button
                        className="page-btn"
                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                      >
                        ←
                      </button>
                      {pages.map((page, idx) => (
                        typeof page === 'number' ? (
                          <button
                            key={idx}
                            className={`page-btn ${currentPage === page ? 'active' : ''}`}
                            onClick={() => setCurrentPage(page)}
                          >
                            {page}
                          </button>
                        ) : (
                          <span key={idx} className="page-ellipsis">...</span>
                        )
                      ))}
                      <button
                        className="page-btn"
                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                      >
                        →
                      </button>
                      <span className="page-info">
                        Page {currentPage} of {totalPages} ({scaffolds.length} scaffolds)
                      </span>
                    </div>
                  );
                })()}

                {/* Scaffold Cards */}
                <div className="scaffold-grid">
                  {paginatedScaffolds().map((scaffold, idx) => {
                    // Calculate global index for scaffold ID
                    const globalIdx = (currentPage - 1) * scaffoldsPerPage + idx + 1;
                    // Calculate average activity dynamically
                    const avgAct = activityColumn ? (() => {
                      const activityValues = scaffold.molecules
                        .map(molIdx => {
                          const val = data[molIdx][activityColumn]
                          return typeof val === 'number' ? val : parseFloat(String(val))
                        })
                        .filter(v => !isNaN(v))
                      return activityValues.length > 0
                        ? activityValues.reduce((a, b) => a + b, 0) / activityValues.length
                        : undefined
                    })() : undefined;
                    return (
                      <div 
                        key={idx} 
                        className={`scaffold-card ${selectedScaffold?.scaffold === scaffold.scaffold ? 'selected' : ''}`}
                        onClick={() => setSelectedScaffold(scaffold)}
                      >
                        <div className="scaffold-id">S{globalIdx}</div>
                        <div className="scaffold-image">
                          <MoleculeRenderer smiles={scaffold.scaffold} width={250} height={180} />
                        </div>
                        <div className="scaffold-info">
                          <div className="scaffold-count">
                            <strong>{scaffold.count}</strong> molecules
                          </div>
                          {avgAct !== undefined && (
                            <div className="scaffold-activity">
                              Avg {activityColumn}: <strong>{avgAct.toFixed(2)}</strong>
                            </div>
                          )}
                          <div className="scaffold-smiles-full" title={scaffold.scaffold}>
                            {scaffold.scaffold}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Pagination Bottom */}
                {(() => {
                  if (totalPages <= 1) return null;
                  
                  const pages: (number | string)[] = [];
                  pages.push(1);
                  if (currentPage > 3) pages.push('...');
                  for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
                    if (!pages.includes(i)) pages.push(i);
                  }
                  if (currentPage < totalPages - 2) pages.push('...');
                  if (totalPages > 1 && !pages.includes(totalPages)) pages.push(totalPages);
                  
                  return (
                    <div className="pagination">
                      <button
                        className="page-btn"
                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                      >
                        ←
                      </button>
                      {pages.map((page, idx) => (
                        typeof page === 'number' ? (
                          <button
                            key={idx}
                            className={`page-btn ${currentPage === page ? 'active' : ''}`}
                            onClick={() => setCurrentPage(page)}
                          >
                            {page}
                          </button>
                        ) : (
                          <span key={idx} className="page-ellipsis">...</span>
                        )
                      ))}
                      <button
                        className="page-btn"
                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                      >
                        →
                      </button>
                      <span className="page-info">
                        Page {currentPage} of {totalPages} ({scaffolds.length} scaffolds)
                      </span>
                    </div>
                  );
                })()}
              </section>

              {/* Selected Scaffold Details */}
              {selectedScaffold && (() => {
                // Find scaffold ID
                const sortedScaffolds = getSortedScaffolds();
                const scaffoldIdx = sortedScaffolds.findIndex(s => s.scaffold === selectedScaffold.scaffold) + 1;
                // Calculate average activity dynamically
                const avgAct = activityColumn ? (() => {
                  const activityValues = selectedScaffold.molecules
                    .map(molIdx => {
                      const val = data[molIdx][activityColumn]
                      return typeof val === 'number' ? val : parseFloat(String(val))
                    })
                    .filter(v => !isNaN(v))
                  return activityValues.length > 0
                    ? activityValues.reduce((a, b) => a + b, 0) / activityValues.length
                    : undefined
                })() : undefined;
                
                return (
                  <section className="section">
                    <h3>🔍 Scaffold Details - S{scaffoldIdx}</h3>
                    
                    <div className="scaffold-details">
                      <div className="scaffold-detail-image">
                        <MoleculeRenderer smiles={selectedScaffold.scaffold} width={300} height={250} />
                      </div>
                      <div className="scaffold-detail-info">
                        <p><strong>Scaffold ID:</strong> S{scaffoldIdx}</p>
                        <p><strong>SMILES:</strong> {selectedScaffold.scaffold}</p>
                        <p><strong>Frequency:</strong> {selectedScaffold.count} molecules ({((selectedScaffold.count / data.length) * 100).toFixed(1)}%)</p>
                        {avgAct !== undefined && (
                          <p><strong>Average {activityColumn}:</strong> {avgAct.toFixed(3)}</p>
                        )}
                      </div>
                    </div>

                    {/* Network Map with 2D Structures */}
                    <details className="expander">
                      <summary>Scaffold-Molecule Network Map</summary>
                      <div className={`network-map-container ${isNetworkFullscreen ? 'fullscreen' : ''}`}>
                        <div className="network-header">
                          <h4 className="network-title">Network: S{scaffoldIdx} and its molecules</h4>
                          <div className="network-header-buttons">
                            <button 
                              className="btn btn-secondary btn-small"
                              onClick={resetMoleculePositions}
                              title="Reset all molecule positions to default"
                            >
                              🔄 Reset Layout
                            </button>
                            <button 
                              className="btn btn-secondary btn-small"
                              onClick={() => setIsNetworkFullscreen(!isNetworkFullscreen)}
                              title={isNetworkFullscreen ? "Exit fullscreen" : "View in fullscreen"}
                            >
                              {isNetworkFullscreen ? '✕ Exit Fullscreen' : '⛶ Fullscreen'}
                            </button>
                          </div>
                        </div>
                        <p className="network-hint">💡 Drag molecules to rearrange the network layout{isNetworkFullscreen ? ' • Press ESC to exit fullscreen' : ''}</p>
                        <div 
                          className={`network-map ${draggingMolecule !== null ? 'dragging' : ''}`}
                          ref={networkMapRef}
                          onMouseMove={handleMouseMove}
                          onMouseUp={handleMouseUp}
                          onMouseLeave={handleMouseLeave}
                        >
                          {/* SVG for connecting lines */}
                          <svg className="network-lines">
                            {(() => {
                              const numMolecules = Math.min(selectedScaffold.molecules.length, 20);
                              const centerX = 50; // percent
                              const centerY = 50; // percent
                              
                              // Calculate variable radii based on number of molecules
                              // More molecules = use multiple rings with different radii
                              const getRadiusForIndex = (idx: number, total: number): number => {
                                if (total <= 6) return 35; // Single ring, close
                                if (total <= 12) {
                                  // Two rings
                                  return idx < 6 ? 30 : 42;
                                }
                                // Three rings for more molecules
                                if (idx < 5) return 25;
                                if (idx < 12) return 38;
                                return 48;
                              };
                              
                              const getAngleForIndex = (idx: number, total: number): number => {
                                if (total <= 6) {
                                  return (idx * (360 / total) - 90) * (Math.PI / 180);
                                }
                                if (total <= 12) {
                                  if (idx < 6) {
                                    return (idx * 60 - 90) * (Math.PI / 180);
                                  }
                                  return ((idx - 6) * 60 - 60) * (Math.PI / 180);
                                }
                                // Three rings
                                if (idx < 5) {
                                  return (idx * 72 - 90) * (Math.PI / 180);
                                }
                                if (idx < 12) {
                                  return ((idx - 5) * (360 / 7) - 90) * (Math.PI / 180);
                                }
                                return ((idx - 12) * (360 / Math.max(1, total - 12)) - 90) * (Math.PI / 180);
                              };
                              
                              return selectedScaffold.molecules.slice(0, 20).map((molIdx, i) => {
                                // Use custom position if available, otherwise calculate default
                                let x: number, y: number;
                                if (moleculePositions[molIdx]) {
                                  x = moleculePositions[molIdx].x;
                                  y = moleculePositions[molIdx].y;
                                } else {
                                  const radius = getRadiusForIndex(i, numMolecules);
                                  const angle = getAngleForIndex(i, numMolecules);
                                  x = centerX + radius * Math.cos(angle);
                                  y = centerY + radius * Math.sin(angle);
                                }
                                return (
                                  <line
                                    key={molIdx}
                                    x1={`${centerX}%`}
                                    y1={`${centerY}%`}
                                    x2={`${x}%`}
                                    y2={`${y}%`}
                                    className="network-edge"
                                  />
                                );
                              });
                            })()}
                          </svg>
                          
                          {/* Scaffold node at center */}
                          <div className="network-node network-scaffold" style={{ left: '50%', top: '50%' }}>
                            <div className="network-node-structure">
                              <MoleculeRenderer smiles={selectedScaffold.scaffold} width={150} height={120} />
                            </div>
                            <div className="network-node-label scaffold-label">
                              S{scaffoldIdx}
                            </div>
                          </div>
                          
                          {/* Molecule nodes arranged around scaffold */}
                          {(() => {
                            const numMolecules = Math.min(selectedScaffold.molecules.length, 20);
                            // Calculate variable radii based on number of molecules
                            const getRadiusForIndex = (idx: number, total: number): number => {
                              if (total <= 6) return 35;
                              if (total <= 12) {
                                return idx < 6 ? 30 : 42;
                              }
                              if (idx < 5) return 25;
                              if (idx < 12) return 38;
                              return 48;
                            };
                            const getAngleForIndex = (idx: number, total: number): number => {
                              if (total <= 6) {
                                return (idx * (360 / total) - 90) * (Math.PI / 180);
                              }
                              if (total <= 12) {
                                if (idx < 6) {
                                  return (idx * 60 - 90) * (Math.PI / 180);
                                }
                                return ((idx - 6) * 60 - 60) * (Math.PI / 180);
                              }
                              if (idx < 5) {
                                return (idx * 72 - 90) * (Math.PI / 180);
                              }
                              if (idx < 12) {
                                return ((idx - 5) * (360 / 7) - 90) * (Math.PI / 180);
                              }
                              return ((idx - 12) * (360 / Math.max(1, total - 12)) - 90) * (Math.PI / 180);
                            };
                            return selectedScaffold.molecules.slice(0, 20).map((molIdx, i) => {
                              // Use custom position if available, otherwise calculate default
                              let x: number, y: number;
                              if (moleculePositions[molIdx]) {
                                x = moleculePositions[molIdx].x;
                                y = moleculePositions[molIdx].y;
                              } else {
                                const radius = getRadiusForIndex(i, numMolecules);
                                const angle = getAngleForIndex(i, numMolecules);
                                x = 50 + radius * Math.cos(angle);
                                y = 50 + radius * Math.sin(angle);
                              }
                              const smiles = String(data[molIdx][smilesColumn!] ?? '');
                              const activity = activityColumn ? Number(data[molIdx][activityColumn]) : null;
                              const isDragging = draggingMolecule === molIdx;
                              
                              return (
                                <div 
                                  key={molIdx}
                                  className={`network-node network-molecule ${isDragging ? 'is-dragging' : ''}`}
                                  style={{ left: `${x}%`, top: `${y}%` }}
                                  title={`#${molIdx + 1}${activity !== null ? ` | ${activityColumn}: ${activity.toFixed(2)}` : ''}\nDrag to reposition`}
                                  onMouseDown={(e) => handleMouseDown(e, molIdx)}
                                >
                                  <div className="network-node-structure">
                                    <MoleculeRenderer smiles={smiles} width={120} height={90} />
                                  </div>
                                  <div className="network-node-label molecule-label">
                                    #{molIdx + 1}
                                    {activity !== null && (
                                      <span className="molecule-activity-label">
                                        {activity.toFixed(2)}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            });
                          })()}
                        </div>
                        {selectedScaffold.molecules.length > 20 && (
                          <p className="network-info">Showing 20 of {selectedScaffold.molecules.length} molecules</p>
                        )}
                      </div>
                    </details>

                    {/* Molecules containing this scaffold */}
                    <details className="expander" open>
                      <summary>Molecules with this Scaffold ({selectedScaffold.molecules.length})</summary>
                      <p className="info" style={{ marginBottom: '0.5rem' }}>📐 Molecules are aligned to the scaffold core structure</p>
                      <div className="molecule-grid">
                        {selectedScaffold.molecules.slice(0, 20).map((molIdx) => {
                          const smiles = String(data[molIdx][smilesColumn!] ?? '')
                          return (
                            <div key={molIdx} className="molecule-card">
                              <MoleculeRenderer 
                                smiles={smiles} 
                                width={250} 
                                height={180}
                                alignTemplate={selectedScaffold.scaffold}
                              />
                              <div className="molecule-info">
                                <span className="molecule-index">#{molIdx + 1}</span>
                                {activityColumn && (
                                  <span className="molecule-activity">
                                    {activityColumn}: {Number(data[molIdx][activityColumn]).toFixed(2)}
                                  </span>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      {selectedScaffold.molecules.length > 20 && (
                        <p className="info">Showing first 20 of {selectedScaffold.molecules.length} molecules</p>
                      )}
                    </details>
                  </section>
                );
              })()}

              {/* Export Options */}
              <section className="section">
                <h3>💾 Export Results</h3>
                <div className="button-row">
                  <button 
                    className="btn btn-secondary"
                    onClick={() => {
                      const csvContent = [
                        ['Scaffold_SMILES', 'Frequency', activityColumn ? `Avg_${activityColumn}` : null, 'Molecule_Indices'].filter(Boolean).join(','),
                        ...scaffolds.map(s => {
                          // Calculate average activity dynamically for export
                          const avgAct = activityColumn ? (() => {
                            const activityValues = s.molecules
                              .map(molIdx => {
                                const val = data[molIdx][activityColumn]
                                return typeof val === 'number' ? val : parseFloat(String(val))
                              })
                              .filter(v => !isNaN(v))
                            return activityValues.length > 0
                              ? activityValues.reduce((a, b) => a + b, 0) / activityValues.length
                              : undefined
                          })() : undefined;
                          
                          return [
                            `"${s.scaffold}"`,
                            s.count,
                            avgAct?.toFixed(3) || '',
                            `"${s.molecules.join(';')}"`
                          ].join(',')
                        })
                      ].join('\n')
                      
                      const blob = new Blob([csvContent], { type: 'text/csv' })
                      const url = URL.createObjectURL(blob)
                      const a = document.createElement('a')
                      a.href = url
                      a.download = 'scaffolds.csv'
                      a.click()
                    }}
                  >
                    📥 Export Scaffolds (CSV)
                  </button>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {/* RDKit loading indicator */}
      {!rdkitReady && (
        <p className="info loading-rdkit">⏳ Loading RDKit for scaffold analysis...</p>
      )}
    </div>
  )
}

import { useState, useCallback, useEffect } from 'react'
import Plot from 'react-plotly.js'
import MoleculeRenderer, { loadRDKit } from './MoleculeRenderer'
import './RGroupDecomposition.css'

// Clustering results interface
interface ClusteringResults {
  clusters: number[][]  // Array of clusters, each containing molecule indices
  nClusters: number
  nMolecules: number
}

// Types
interface DataRow {
  [key: string]: string | number | null
}

export default function RGroupDecomposition() {
  // Data State
  const [data, setData] = useState<DataRow[]>([])
  const [columns, setColumns] = useState<string[]>([])
  const [smilesColumn, setSmilesColumn] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Preview Options
  const [previewRows, setPreviewRows] = useState(5)
  const [showPreview, setShowPreview] = useState(true)
  const [previewSortColumn, setPreviewSortColumn] = useState<string>('')
  const [previewSortDirection, setPreviewSortDirection] = useState<'asc' | 'desc'>('asc')

  // RDKit loading state
  const [rdkitReady, setRdkitReady] = useState(false)

  // Dark mode detection (will be used for plots)
  const [isDarkMode, setIsDarkMode] = useState(false)

  // Clustering Parameters
  const [idColumn, setIdColumn] = useState<string>('')
  const [activityColumn, setActivityColumn] = useState<string>('')
  const [fingerprintType, setFingerprintType] = useState<'Morgan' | 'RDKit' | 'MACCS'>('Morgan')
  const [morganRadius, setMorganRadius] = useState(2)
  const [distanceCutoff, setDistanceCutoff] = useState(0.4)

  // Clustering Results
  const [clusteringResults, setClusteringResults] = useState<ClusteringResults | null>(null)
  const [isClustering, setIsClustering] = useState(false)
  const [clusteringProgress, setClusteringProgress] = useState({ step: '', percent: 0 })
  const [clustersToDisplay, setClustersToDisplay] = useState(5)

  // R-group Decomposition State
  const [scaffoldSmiles, setScaffoldSmiles] = useState('[*]C(=O)c1ccc(N[*])c(O[*])c1')
  const [selectedClusterForRGroup, setSelectedClusterForRGroup] = useState(0)
  const [scaffoldMolblock, setScaffoldMolblock] = useState('')
  const [rgroupResults, setRgroupResults] = useState<any>(null)
  const [isDecomposing, setIsDecomposing] = useState(false)
  const [rgroupNote, setRgroupNote] = useState<string | null>(null)
  
  // R-group Table Display Options
  const [showMoleculeStructure, setShowMoleculeStructure] = useState(false)
  const [showAllRgroupRows, setShowAllRgroupRows] = useState(false)
  const [showCoreStructure, setShowCoreStructure] = useState(false)
  const [rgroupSortColumn, setRgroupSortColumn] = useState('None')
  const [rgroupSortOrder, setRgroupSortOrder] = useState<'Ascending' | 'Descending'>('Descending')
  const [rgroupAdditionalColumns, setRgroupAdditionalColumns] = useState<string[]>([])
  const [activeRgroupTab, setActiveRgroupTab] = useState<string>('')
  const [clusterPages, setClusterPages] = useState<Record<number, number>>({})
  const moleculesPerClusterPage = 15
  const [rgroupFreqPages, setRgroupFreqPages] = useState<Record<string, number>>({})
  const substituentsPerPage = 12

  useEffect(() => {
    const checkDarkMode = () => {
      setIsDarkMode(document.body.classList.contains('dark-mode'))
    }
    checkDarkMode()
    const observer = new MutationObserver(checkDarkMode)
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  // Preload RDKit
  useEffect(() => {
    loadRDKit()
      .then(() => setRdkitReady(true))
      .catch((err) => console.error('Failed to preload RDKit:', err))
  }, [])

  // Set initial active R-group tab when results are loaded
  useEffect(() => {
    if (rgroupResults && rgroupResults.rgroups && rgroupResults.rgroups.length > 0) {
      setActiveRgroupTab(rgroupResults.rgroups[0])
    }
  }, [rgroupResults])

  // Get numeric columns
  const getNumericColumns = useCallback(() => {
    if (data.length === 0) return []
    return columns.filter(col => {
      const firstValue = data.find(row => row[col] !== null && row[col] !== '')?.[col]
      return typeof firstValue === 'number' || !isNaN(Number(firstValue))
    })
  }, [data, columns])

  const numericColumns = getNumericColumns()

  // Helper to parse CSV line (handling quoted values)
  const parseCSVLine = (line: string): string[] => {
    const result: string[] = []
    let current = ''
    let inQuotes = false
    
    for (let i = 0; i < line.length; i++) {
      const char = line[i]
      if (char === '"') {
        inQuotes = !inQuotes
      } else if (char === ',' && !inQuotes) {
        result.push(current)
        current = ''
      } else {
        current += char
      }
    }
    result.push(current)
    return result
  }

  // Parse CSV
  const parseCSV = (text: string) => {
    const lines = text.trim().split('\n').filter(line => line.trim())
    if (lines.length < 2) {
      setError('CSV file must have at least a header and one data row')
      return
    }

    const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
    const rows: DataRow[] = []

    for (let i = 1; i < lines.length; i++) {
      const values = parseCSVLine(lines[i])
      if (values.length === headers.length) {
        const row: DataRow = {}
        headers.forEach((header, idx) => {
          const val = values[idx].trim().replace(/^"|"$/g, '')
          const numVal = parseFloat(val)
          row[header] = !isNaN(numVal) && val !== '' ? numVal : val
        })
        rows.push(row)
      }
    }

    // Detect SMILES column
    const smilesCol = headers.find(h => 
      h.toLowerCase().includes('smiles') || 
      h.toLowerCase() === 'smi' ||
      h.toLowerCase() === 'structure'
    ) || headers[0]

    setColumns(headers)
    setData(rows)
    setSmilesColumn(smilesCol)
    setError(null)
    
    // Auto-detect ID column
    const idCol = headers.find(h => 
      h.toLowerCase().includes('id') || 
      h.toLowerCase().includes('name') ||
      h.toLowerCase().includes('compound')
    ) || headers[0]
    setIdColumn(idCol)
    
    // Auto-detect activity column
    const numCols = headers.filter(col => {
      const firstValue = rows.find(r => r[col] !== null && r[col] !== '')?.[col]
      return typeof firstValue === 'number' || !isNaN(Number(firstValue))
    })
    const actCol = numCols.find(h => 
      h.toLowerCase().includes('pchembl') ||
      h.toLowerCase().includes('activity') ||
      h.toLowerCase().includes('ic50') ||
      h.toLowerCase().includes('pic50')
    ) || numCols[0] || ''
    setActivityColumn(actCol)
    
    // Reset clustering results
    setClusteringResults(null)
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

    // First pass: collect all property names
    molBlocks.forEach(block => {
      const propMatches = block.matchAll(/>\s*<([^>]+)>/g)
      for (const match of propMatches) {
        allProperties.add(match[1].trim())
      }
    })

    // Second pass: parse each molecule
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

      // Extract properties
      const propRegex = />\s*<([^>]+)>\s*\n([^\n]*)/g
      let match
      while ((match = propRegex.exec(block)) !== null) {
        const propName = match[1].trim()
        const propValue = match[2].trim()
        const numVal = parseFloat(propValue)
        row[propName] = !isNaN(numVal) && propValue !== '' ? numVal : propValue
      }

      rows.push(row)
    }

    if (rows.length === 0) {
      setError('No valid molecules found in SDF file')
      return
    }

    const headers = Array.from(allProperties)
    setColumns(headers)
    setData(rows)
    setSmilesColumn('SMILES')
    setError(null)
    
    // Auto-detect ID column
    const idCol = headers.find(h => 
      h.toLowerCase().includes('id') || 
      h.toLowerCase().includes('name') ||
      h.toLowerCase().includes('compound')
    ) || headers[0]
    setIdColumn(idCol)
    
    // Auto-detect activity column
    const numCols = headers.filter(col => {
      const firstValue = rows.find(r => r[col] !== null && r[col] !== '')?.[col]
      return typeof firstValue === 'number' || !isNaN(Number(firstValue))
    })
    const actCol = numCols.find(h => 
      h.toLowerCase().includes('pchembl') ||
      h.toLowerCase().includes('activity') ||
      h.toLowerCase().includes('ic50') ||
      h.toLowerCase().includes('pic50')
    ) || numCols[0] || ''
    setActivityColumn(actCol)
    
    // Reset clustering results
    setClusteringResults(null)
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
      } else {
        setError('Unsupported file format. Please upload a CSV or SDF file.')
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
    
    try {
      const response = await fetch('https://raw.githubusercontent.com/ganesh7shahane/streamlit_apps/refs/heads/main/data/chembl1075104.csv')
      if (!response.ok) {
        throw new Error(`Failed to fetch sample data: ${response.statusText}`)
      }
      const text = await response.text()
      parseCSV(text)
      setFileName('chembl1075104.csv (Sample)')
      
    } catch (err) {
      setError(`Error loading sample data: ${err}`)
    } finally {
      setIsLoading(false)
    }
  }

  // Butina Clustering Implementation
  const runClustering = async () => {
    console.log('Run Clustering button clicked!')
    console.log('SMILES Column:', smilesColumn)
    console.log('Data length:', data.length)
    
    if (!smilesColumn || data.length === 0) {
      setError('No data loaded for clustering')
      return
    }

    setIsClustering(true)
    setClusteringProgress({ step: 'Initializing...', percent: 0 })
    setError(null)
    
    // Small delay to allow UI to update before heavy computation
    await new Promise(resolve => setTimeout(resolve, 100))

    try {
      const RDKit = (window as any).RDKit
      if (!RDKit) {
        console.log('Loading RDKit...')
        await loadRDKit()
        const RDKitCheck = (window as any).RDKit
        if (!RDKitCheck) {
          throw new Error('Failed to load RDKit')
        }
      }
      
      console.log('Starting fingerprint generation...')
      console.log(`Fingerprint type: ${fingerprintType}, Morgan radius: ${morganRadius}`)
      
      // Generate fingerprints
      const fps: any[] = []
      const validIndices: number[] = []
      
      for (let i = 0; i < data.length; i++) {
        const smiles = String(data[i][smilesColumn] ?? '')
        if (!smiles) continue
        
        try {
          const mol = RDKit.get_mol(smiles)
          if (mol) {
            let fp: any
            
            // Try to get fingerprint as binary string
            try {
              if (fingerprintType === 'Morgan') {
                // Morgan fingerprint with 2048 bits
                if (typeof mol.get_morgan_fp_as_binary_text === 'function') {
                  // Pass radius, nbits (2048)
                  fp = mol.get_morgan_fp_as_binary_text(morganRadius, 2048)
                } else if (typeof mol.get_morgan_fp === 'function') {
                  // Fallback: get the fingerprint object with explicit 2048 bits
                  const fpObj = mol.get_morgan_fp(morganRadius, 2048)
                  fp = String(fpObj)
                } else {
                  console.warn('Morgan fingerprint method not available')
                  fp = smiles // Use SMILES as fallback for similarity
                }
                
                // Log fingerprint info on first molecule
                if (i === 0) {
                  console.log(`Morgan fingerprint generated. Length: ${fp.length} characters`)
                  console.log(`First 100 chars of fingerprint: ${fp.substring(0, 100)}`)
                }
              } else if (fingerprintType === 'RDKit') {
                if (typeof mol.get_rdkit_fp_as_binary_text === 'function') {
                  fp = mol.get_rdkit_fp_as_binary_text()
                } else if (typeof mol.get_rdkit_fp === 'function') {
                  const fpObj = mol.get_rdkit_fp()
                  fp = String(fpObj)
                } else {
                  console.warn('RDKit fingerprint method not available')
                  fp = smiles
                }
                
                if (i === 0) {
                  console.log(`RDKit fingerprint generated. Length: ${fp.length} characters`)
                }
              } else {
                // MACCS or Pattern fingerprint
                if (typeof mol.get_pattern_fp_as_binary_text === 'function') {
                  fp = mol.get_pattern_fp_as_binary_text()
                } else if (typeof mol.get_pattern_fp === 'function') {
                  const fpObj = mol.get_pattern_fp()
                  fp = String(fpObj)
                } else {
                  console.warn('Pattern fingerprint method not available')
                  fp = smiles
                }
                
                if (i === 0) {
                  console.log(`Pattern fingerprint generated. Length: ${fp.length} characters`)
                }
              }
            } catch (fpError) {
              console.warn(`Fingerprint generation failed for molecule ${i}, using SMILES:`, fpError)
              fp = smiles // Fallback to SMILES
            }
            
            if (fp) {
              fps.push(fp)
              validIndices.push(i)
            }
            mol.delete()
          }
        } catch (e) {
          console.warn(`Failed to process molecule ${i}:`, e)
          // Skip invalid molecules
        }
        
        if (i % 50 === 0) {
          setClusteringProgress({ 
            step: 'Generating fingerprints...', 
            percent: Math.round((i / data.length) * 30) 
          })
          // Allow UI to update
          await new Promise(resolve => setTimeout(resolve, 0))
        }
      }

      console.log(`Generated ${fps.length} fingerprints from ${data.length} molecules`)

      if (fps.length < 2) {
        setError('Not enough valid molecules for clustering (need at least 2)')
        setIsClustering(false)
        return
      }

      setClusteringProgress({ step: 'Calculating distance matrix...', percent: 30 })
      await new Promise(resolve => setTimeout(resolve, 50))

      // Calculate Tanimoto distances
      const n = fps.length
      const dists: number[] = []
      
      // Helper function to calculate Tanimoto similarity from binary fingerprint strings
      const calcTanimotoSimilarity = (fp1: string, fp2: string): number => {
        // Check if these are actually binary strings (contain only 0 and 1)
        const isBinary1 = /^[01]+$/.test(fp1.slice(0, 100)) // Check first 100 chars
        const isBinary2 = /^[01]+$/.test(fp2.slice(0, 100))
        
        if (isBinary1 && isBinary2) {
          // Standard Tanimoto for binary fingerprints
          let andCount = 0
          let orCount = 0
          const len = Math.min(fp1.length, fp2.length)
          
          for (let i = 0; i < len; i++) {
            const b1 = fp1[i] === '1'
            const b2 = fp2[i] === '1'
            if (b1 && b2) andCount++
            if (b1 || b2) orCount++
          }
          
          return orCount === 0 ? 0.0 : andCount / orCount
        } else {
          // Fallback: simple string similarity (for SMILES fallback case)
          if (fp1 === fp2) return 1.0
          
          // Calculate Jaccard similarity on character bigrams
          const getBigrams = (str: string) => {
            const bigrams = new Set<string>()
            for (let i = 0; i < str.length - 1; i++) {
              bigrams.add(str.slice(i, i + 2))
            }
            return bigrams
          }
          
          const set1 = getBigrams(fp1)
          const set2 = getBigrams(fp2)
          
          const intersection = new Set([...set1].filter(x => set2.has(x)))
          const union = new Set([...set1, ...set2])
          
          return union.size === 0 ? 0.0 : intersection.size / union.size
        }
      }

      console.log('Calculating distance matrix...')
      
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < i; j++) {
          const sim = calcTanimotoSimilarity(fps[i], fps[j])
          dists.push(1.0 - sim)
        }
        
        if (i % 20 === 0) {
          setClusteringProgress({ 
            step: 'Calculating distance matrix...', 
            percent: 30 + Math.round((i / n) * 40) 
          })
          // Allow UI to update
          await new Promise(resolve => setTimeout(resolve, 0))
        }
      }

      console.log(`Calculated ${dists.length} distances`)

      setClusteringProgress({ step: 'Running Butina clustering...', percent: 70 })
      // Allow UI to update
      await new Promise(resolve => setTimeout(resolve, 0))

      console.log(`Using distance cutoff: ${distanceCutoff}`)

      // Butina clustering algorithm
      const clusters: number[][] = []
      const clustered = new Set<number>()
      
      // Create neighbor lists based on distance cutoff
      const neighbors: number[][] = Array.from({ length: n }, () => [])
      
      let distIdx = 0
      let withinCutoffCount = 0
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < i; j++) {
          if (dists[distIdx] <= distanceCutoff) {
            neighbors[i].push(j)
            neighbors[j].push(i)
            withinCutoffCount++
          }
          distIdx++
        }
      }
      
      console.log(`Found ${withinCutoffCount} molecule pairs within cutoff distance`)
      
      // Log neighbor count distribution
      const neighborCounts = neighbors.map(n => n.length)
      const avgNeighbors = neighborCounts.reduce((a, b) => a + b, 0) / neighborCounts.length
      const maxNeighbors = Math.max(...neighborCounts)
      const minNeighbors = Math.min(...neighborCounts)
      console.log(`Neighbor distribution - Min: ${minNeighbors}, Max: ${maxNeighbors}, Avg: ${avgNeighbors.toFixed(2)}`)

      // Sort molecules by number of neighbors (descending)
      const sortedIndices = Array.from({ length: n }, (_, i) => i)
        .sort((a, b) => neighbors[b].length - neighbors[a].length)

      // Assign clusters
      for (const i of sortedIndices) {
        if (clustered.has(i)) continue
        
        // Start new cluster with this molecule as centroid
        const cluster = [validIndices[i]]
        clustered.add(i)
        
        // Add all unclustered neighbors
        for (const neighbor of neighbors[i]) {
          if (!clustered.has(neighbor)) {
            cluster.push(validIndices[neighbor])
            clustered.add(neighbor)
          }
        }
        
        clusters.push(cluster)
      }

      // Sort clusters by size (descending)
      clusters.sort((a, b) => b.length - a.length)

      setClusteringProgress({ step: 'Complete!', percent: 100 })
      // Allow UI to update
      await new Promise(resolve => setTimeout(resolve, 0))
      
      console.log(`Clustering complete: ${clusters.length} clusters from ${fps.length} molecules`)
      
      // Log cluster size statistics
      const clusterSizes = clusters.map(c => c.length)
      const totalMolsInClusters = clusterSizes.reduce((a, b) => a + b, 0)
      const avgSize = totalMolsInClusters / clusters.length
      const singletons = clusterSizes.filter(s => s === 1).length
      const largest = Math.max(...clusterSizes)
      
      console.log(`Cluster statistics:`)
      console.log(`  - Total molecules clustered: ${totalMolsInClusters}`)
      console.log(`  - Singletons: ${singletons}`)
      console.log(`  - Average cluster size: ${avgSize.toFixed(2)}`)
      console.log(`  - Largest cluster: ${largest} molecules`)
      console.log(`  - Top 10 cluster sizes: ${clusterSizes.slice(0, 10).join(', ')}`)
      
      setClusteringResults({
        clusters,
        nClusters: clusters.length,
        nMolecules: fps.length
      })
      
      // Set default clusters to display (5 or all if less than 5)
      setClustersToDisplay(Math.min(5, clusters.length))

    } catch (err) {
      console.error('Clustering error:', err)
      setError(`Clustering error: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setIsClustering(false)
    }
  }

  // Calculate cluster statistics
  const getClusterStats = useCallback(() => {
    if (!clusteringResults) return null
    
    const sizes = clusteringResults.clusters.map(c => c.length)
    const mean = sizes.reduce((a, b) => a + b, 0) / sizes.length
    const median = [...sizes].sort((a, b) => a - b)[Math.floor(sizes.length / 2)]
    const stdDev = Math.sqrt(sizes.reduce((sum, s) => sum + Math.pow(s - mean, 2), 0) / sizes.length)
    const singletons = sizes.filter(s => s === 1).length
    
    return {
      sizes,
      mean,
      median,
      stdDev,
      min: Math.min(...sizes),
      max: Math.max(...sizes),
      singletons
    }
  }, [clusteringResults])

  const clusterStats = getClusterStats()

  // Perform R-group decomposition
  const performRGroupDecomposition = async () => {
    if (!clusteringResults || !smilesColumn) {
      setError('No clustering results available')
      return
    }

    try {
      setIsDecomposing(true)
      setError(null)
      setRgroupNote(null)

      const RDKit = (window as any).RDKit
      if (!RDKit) {
        setError('RDKit not loaded')
        return
      }

      console.log('Starting R-group decomposition...')
      console.log('Scaffold SMILES:', scaffoldSmiles)

      // Parse scaffold to get molblock
      const scaffoldMol = RDKit.get_mol(scaffoldSmiles)
      if (!scaffoldMol || !scaffoldMol.is_valid()) {
        setError('Invalid scaffold SMILES')
        scaffoldMol?.delete()
        return
      }

      // Get molblock
      const molblock = scaffoldMol.get_molblock()
      setScaffoldMolblock(molblock)
      scaffoldMol.delete()

      // Get selected cluster
      const cluster = clusteringResults.clusters[selectedClusterForRGroup]
      if (!cluster || cluster.length === 0) {
        setError('Selected cluster is empty')
        return
      }

      console.log(`Processing cluster ${selectedClusterForRGroup + 1} with ${cluster.length} molecules`)

      // Prepare molecules from cluster
      const clusterData: DataRow[] = []
      const clusterSmiles: string[] = []
      const validIndices: number[] = []

      for (const molIdx of cluster) {
        const row = data[molIdx]
        if (!row) continue

        const smiles = String(row[smilesColumn] ?? '')
        if (!smiles) continue

        // Quick validation
        try {
          const mol = RDKit.get_mol(smiles)
          if (mol && mol.is_valid()) {
            clusterSmiles.push(smiles)
            clusterData.push(row)
            validIndices.push(molIdx)
            mol.delete()
          }
        } catch (e) {
          console.warn(`Failed to parse molecule at index ${molIdx}:`, e)
        }
      }

      console.log(`Valid molecules for R-group decomposition: ${clusterSmiles.length}`)

      if (clusterSmiles.length < 1) {
        setError('No valid molecules in selected cluster')
        return
      }

      // Call backend R-group decomposition API
      console.log('Calling backend R-group decomposition API...')
      
      const response = await fetch('http://localhost:5050/rgroup/decompose', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          scaffold: scaffoldSmiles,
          smiles_list: clusterSmiles,
          use_labels: true
        })
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'R-group decomposition failed')
      }

      const backendResults = await response.json()
      
      console.log('Backend R-group decomposition results:', backendResults)

      if (!backendResults.success) {
        throw new Error('R-group decomposition failed on backend')
      }

      // Map backend results to our format
      // Add R-group SMILES to clusterData for each successful molecule
      const enrichedClusterData = clusterData.map((row, idx) => {
        const enrichedRow = { ...row }
        
        // Check if this molecule failed
        if (backendResults.failed_indices.includes(validIndices[idx])) {
          return enrichedRow
        }
        
        // Add R-group SMILES to the row
        backendResults.rgroups.forEach((rgroup: string) => {
          const rgroupSmiles = backendResults.rgroup_data[rgroup]?.[idx]
          if (rgroupSmiles) {
            enrichedRow[rgroup] = rgroupSmiles
          }
        })
        
        return enrichedRow
      })

      // Create decomposed mols list (excluding failed ones)
      const decomposedMols = clusterData
        .map((_row, idx) => ({
          molIdx: validIndices[idx],
          data: enrichedClusterData[idx],
          smiles: clusterSmiles[idx],
          index: idx
        }))
        .filter((_, idx) => !backendResults.failed_indices.includes(validIndices[idx]))

      // Set results
      setRgroupResults({
        totalMolecules: clusterSmiles.length,
        decomposedCount: backendResults.decomposed_count,
        failedCount: backendResults.failed_count,
        rgroupData: backendResults.rgroup_data,
        rgroupFrequencies: backendResults.rgroup_frequencies,
        decomposedMols,
        failedIndices: backendResults.failed_indices,
        clusterData: enrichedClusterData,
        rgroups: backendResults.rgroups,
        coreSmiles: backendResults.core_smiles
      })

      console.log('R-group decomposition complete')
      console.log('R-groups found:', backendResults.rgroups)

    } catch (err) {
      console.error('R-group decomposition error:', err)
      if (err instanceof Error && err.message.includes('fetch')) {
        setError('Failed to connect to backend server. Please ensure the backend is running on port 5050.')
      } else {
        setError(`R-group decomposition error: ${err instanceof Error ? err.message : String(err)}`)
      }
    } finally {
      setIsDecomposing(false)
    }
  }

  // Plot font color based on dark mode
  const plotFontColor = isDarkMode ? '#e0e0e0' : '#333'
  const plotBgColor = isDarkMode ? '#1a1a1a' : '#fff'
  const plotGridColor = isDarkMode ? '#333' : '#e0e0e0'

  return (
    <div className={`rgroup-decomp ${isDarkMode ? 'dark-theme' : ''}`}>
      {/* Introduction Section */}
      <div className="intro-section">
        <p>Cluster molecules based on structural similarity and perform R-group analysis:</p>
        <ul>
          <li><span className="highlight">Generate</span> molecular fingerprints</li>
          <li><span className="highlight">Calculate</span> distance matrix</li>
          <li><span className="highlight">Cluster</span> using Butina algorithm</li>
          <li><span className="highlight">Visualize</span> clusters and representatives</li>
          <li><span className="highlight">Perform</span> R-group decomposition based on selected scaffold</li>
        </ul>
      </div>

      {/* Data Input Section */}
      <section className="section">
        <h3>📁 Data Input</h3>
        <div className="file-input-container">
          <input
            type="file"
            id="rgroup-file-input"
            className="file-input"
            accept=".csv,.sdf"
            onChange={handleFileUpload}
          />
          <label htmlFor="rgroup-file-input" className="file-label">
            Upload CSV or SDF File
          </label>
          {/*<span className="or-separator">or</span>*/}
          <button className="btn btn-secondary" onClick={loadSampleData} disabled={isLoading}>
            Load Sample Data
          </button>
        </div>
        {isLoading && <p className="loading-text">Loading...</p>}
        {error && <p className="error-text">❌ {error}</p>}
        {fileName && !error && <p className="file-name">📄 {fileName}</p>}
      </section>

      {/* Dataset Preview Section */}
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
                  max={Math.min(100, data.length)}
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
                    <th 
                      className="index-col sortable-col"
                      onClick={() => {
                        if (previewSortColumn === '#index') {
                          setPreviewSortDirection(prev => prev === 'asc' ? 'desc' : 'asc')
                        } else {
                          setPreviewSortColumn('#index')
                          setPreviewSortDirection('asc')
                        }
                      }}
                    >
                      #
                      <span className="sort-arrows">
                        <span className={`sort-arrow ${previewSortColumn === '#index' && previewSortDirection === 'asc' ? 'active' : ''}`}>▲</span>
                        <span className={`sort-arrow ${previewSortColumn === '#index' && previewSortDirection === 'desc' ? 'active' : ''}`}>▼</span>
                      </span>
                    </th>
                    {columns.map(col => {
                      const isNumeric = numericColumns.includes(col)
                      const isSorted = previewSortColumn === col
                      return (
                        <th 
                          key={col} 
                          className={isNumeric ? 'sortable-col' : ''}
                          onClick={() => {
                            if (isNumeric) {
                              if (previewSortColumn === col) {
                                setPreviewSortDirection(prev => prev === 'asc' ? 'desc' : 'asc')
                              } else {
                                setPreviewSortColumn(col)
                                setPreviewSortDirection('asc')
                              }
                            }
                          }}
                        >
                          {col}
                          {isNumeric && (
                            <span className="sort-arrows">
                              <span className={`sort-arrow ${isSorted && previewSortDirection === 'asc' ? 'active' : ''}`}>▲</span>
                              <span className={`sort-arrow ${isSorted && previewSortDirection === 'desc' ? 'active' : ''}`}>▼</span>
                            </span>
                          )}
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    // Create indexed data for sorting while preserving original index
                    let indexedData = data.map((row, idx) => ({ row, originalIndex: idx }))
                    
                    // Sort by index column
                    if (previewSortColumn === '#index') {
                      indexedData = [...indexedData].sort((a, b) => {
                        return previewSortDirection === 'asc' 
                          ? a.originalIndex - b.originalIndex 
                          : b.originalIndex - a.originalIndex
                      })
                    }
                    // Sort if a numeric column is selected
                    else if (previewSortColumn && numericColumns.includes(previewSortColumn)) {
                      indexedData = [...indexedData].sort((a, b) => {
                        const valA = a.row[previewSortColumn]
                        const valB = b.row[previewSortColumn]
                        
                        if (valA == null && valB == null) return 0
                        if (valA == null) return previewSortDirection === 'asc' ? 1 : -1
                        if (valB == null) return previewSortDirection === 'asc' ? -1 : 1
                        
                        if (typeof valA === 'number' && typeof valB === 'number') {
                          return previewSortDirection === 'asc' ? valA - valB : valB - valA
                        }
                        return 0
                      })
                    }
                    
                    return indexedData.slice(0, previewRows).map(({ row, originalIndex }) => (
                      <tr key={originalIndex}>
                        <td className="row-number">{originalIndex + 1}</td>
                        {columns.map(col => (
                          <td key={col}>
                            {typeof row[col] === 'number' 
                              ? (row[col] as number).toFixed(2)
                              : String(row[col] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))
                  })()}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Clustering Parameters Section */}
      {data.length > 0 && (
        <section className="section">
          <h3>📋 Define Columns and Parameters</h3>
          <div className="params-grid">
            <div className="param-group">
              <label htmlFor="id-column">Select ID Column</label>
              <select
                id="id-column"
                value={idColumn}
                onChange={(e) => setIdColumn(e.target.value)}
              >
                {columns.map(col => (
                  <option key={col} value={col}>{col}</option>
                ))}
              </select>
            </div>
            
            <div className="param-group">
              <label htmlFor="smiles-column-select">Select SMILES Column</label>
              <select
                id="smiles-column-select"
                value={smilesColumn || ''}
                onChange={(e) => setSmilesColumn(e.target.value)}
              >
                {columns.map(col => (
                  <option key={col} value={col}>{col}</option>
                ))}
              </select>
            </div>
            
            <div className="param-group">
              <label htmlFor="activity-column">Select Activity Column</label>
              <select
                id="activity-column"
                value={activityColumn}
                onChange={(e) => setActivityColumn(e.target.value)}
              >
                <option value="">-- Select --</option>
                {numericColumns.map(col => (
                  <option key={col} value={col}>{col}</option>
                ))}
              </select>
            </div>
          </div>

          <h4 className="subsection-title">⚙️ Clustering Parameters</h4>
          <div className="params-grid">
            <div className="param-group">
              <label htmlFor="fingerprint-type">Fingerprint Type</label>
              <select
                id="fingerprint-type"
                value={fingerprintType}
                onChange={(e) => setFingerprintType(e.target.value as 'Morgan' | 'RDKit' | 'MACCS')}
              >
                <option value="Morgan">Morgan</option>
                <option value="RDKit">RDKit</option>
                <option value="MACCS">MACCS</option>
              </select>
            </div>
            
            {fingerprintType === 'Morgan' && (
              <div className="param-group">
                <label htmlFor="morgan-radius">Morgan Radius</label>
                <select
                  id="morgan-radius"
                  value={morganRadius}
                  onChange={(e) => setMorganRadius(Number(e.target.value))}
                >
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={3}>3</option>
                  <option value={4}>4</option>
                </select>
              </div>
            )}
            
            <div className="param-group slider-param">
              <label htmlFor="distance-cutoff">Distance Cutoff: {distanceCutoff.toFixed(2)}</label>
              <input
                type="range"
                id="distance-cutoff"
                min={0.1}
                max={0.9}
                step={0.05}
                value={distanceCutoff}
                onChange={(e) => setDistanceCutoff(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="button-row">
            <button 
              className="btn btn-primary btn-lg"
              onClick={runClustering}
              disabled={isClustering || !smilesColumn}
            >
              {isClustering ? 'Clustering...' : '🚀 Run Clustering'}
            </button>
          </div>
          
          {/* Progress Bar */}
          {isClustering && (
            <div className="loading-container">
              <div className="progress-section">
                <p className="progress-status">⏳ {clusteringProgress.step}</p>
                <div className="progress-bar-container">
                  <div 
                    className="progress-bar-fill" 
                    style={{ width: `${clusteringProgress.percent}%` }}
                  />
                </div>
                <p className="progress-percent">{clusteringProgress.percent}%</p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Clustering Results Section */}
      {clusteringResults && clusterStats && (
        <>
          <section className="section success-section">
            <p className="success-message">
              ✅ Found <strong>{clusteringResults.nClusters}</strong> clusters from <strong>{clusteringResults.nMolecules}</strong> molecules
            </p>
          </section>

          {/* Statistics Section */}
          <section className="section">
            <h3>📊 Statistics</h3>
            <div className="metrics-grid">
              <div className="metric-card">
                <span className="metric-value">{clusteringResults.nClusters}</span>
                <span className="metric-label">Total Clusters</span>
              </div>
              <div className="metric-card">
                <span className="metric-value">{clusterStats.mean.toFixed(1)}</span>
                <span className="metric-label">Avg Size</span>
              </div>
              <div className="metric-card">
                <span className="metric-value">{clusterStats.max}</span>
                <span className="metric-label">Max Size</span>
              </div>
              <div className="metric-card">
                <span className="metric-value">{clusterStats.singletons}</span>
                <span className="metric-label">Singletons</span>
              </div>
            </div>
          </section>

          {/* Cluster Size Distribution Section */}
          <section className="section">
            <h3>📈 Cluster Size Distribution</h3>
            <div className="distribution-grid">
              <div className="histogram-container">
                <Plot
                  data={[{
                    x: clusterStats.sizes,
                    type: 'histogram',
                    xbins: {
                      size: Math.max(1, Math.ceil((clusterStats.max - clusterStats.min) / 20))
                    },
                    marker: {
                      color: '#646cff',
                      line: {
                        color: isDarkMode ? '#888' : '#333',
                        width: 1
                      }
                    },
                    opacity: 0.7
                  } as any]}
                  layout={{
                    title: {
                      text: 'Distribution of Cluster Sizes',
                      font: { color: plotFontColor, size: 14 }
                    },
                    xaxis: {
                      title: { text: 'Cluster Size', font: { color: plotFontColor } },
                      tickfont: { color: plotFontColor },
                      gridcolor: plotGridColor
                    },
                    yaxis: {
                      title: { text: 'Frequency', font: { color: plotFontColor } },
                      tickfont: { color: plotFontColor },
                      gridcolor: plotGridColor
                    },
                    paper_bgcolor: plotBgColor,
                    plot_bgcolor: plotBgColor,
                    margin: { t: 40, b: 50, l: 50, r: 20 },
                    autosize: true
                  }}
                  config={{ responsive: true, displayModeBar: false }}
                  style={{ width: '100%', height: '350px' }}
                />
              </div>
              <div className="summary-table-container">
                <h4>Summary</h4>
                <table className="summary-table">
                  <thead>
                    <tr>
                      <th>Metric</th>
                      <th>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Mean</td>
                      <td>{clusterStats.mean.toFixed(2)}</td>
                    </tr>
                    <tr>
                      <td>Median</td>
                      <td>{clusterStats.median}</td>
                    </tr>
                    <tr>
                      <td>Std Dev</td>
                      <td>{clusterStats.stdDev.toFixed(2)}</td>
                    </tr>
                    <tr>
                      <td>Min</td>
                      <td>{clusterStats.min}</td>
                    </tr>
                    <tr>
                      <td>Max</td>
                      <td>{clusterStats.max}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Cluster Details Section */}
          <section className="section">
            <h3>🔍 Cluster Details</h3>
            <div className="slider-container">
              <label>
                Number of clusters to display: {clustersToDisplay}
                <input
                  type="range"
                  min={1}
                  max={Math.max(1, clusteringResults.nClusters)}
                  value={Math.min(clustersToDisplay, clusteringResults.nClusters)}
                  onChange={(e) => setClustersToDisplay(Number(e.target.value))}
                />
              </label>
            </div>

            <div className="clusters-list">
              {clusteringResults.clusters
                .slice(0, Math.min(clustersToDisplay, clusteringResults.nClusters))
                .map((cluster, clusterIdx) => {
                  const clusterNumber = clusterIdx + 1
                  const clusterSize = cluster.length
                  const currentPage = clusterPages[clusterIdx] || 1
                  const totalPages = Math.ceil(clusterSize / moleculesPerClusterPage)
                  const startIdx = (currentPage - 1) * moleculesPerClusterPage
                  const endIdx = startIdx + moleculesPerClusterPage
                  const paginatedCluster = cluster.slice(startIdx, endIdx)
                  
                  const setClusterPage = (page: number) => {
                    setClusterPages(prev => ({ ...prev, [clusterIdx]: page }))
                  }
                  
                  const renderPagination = () => {
                    if (totalPages <= 1) return null
                    
                    const pages: (number | string)[] = []
                    
                    // Always show first page
                    pages.push(1)
                    
                    // Show ellipsis if needed
                    if (currentPage > 3) {
                      pages.push('...')
                    }
                    
                    // Show pages around current page
                    for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
                      if (!pages.includes(i)) {
                        pages.push(i)
                      }
                    }
                    
                    // Show ellipsis if needed
                    if (currentPage < totalPages - 2) {
                      pages.push('...')
                    }
                    
                    // Always show last page
                    if (totalPages > 1 && !pages.includes(totalPages)) {
                      pages.push(totalPages)
                    }
                    
                    return (
                      <div className="pagination">
                        <button
                          className="page-btn"
                          onClick={() => setClusterPage(Math.max(1, currentPage - 1))}
                          disabled={currentPage === 1}
                        >
                          ←
                        </button>
                        {pages.map((page, idx) => (
                          typeof page === 'number' ? (
                            <button
                              key={idx}
                              className={`page-btn ${currentPage === page ? 'active' : ''}`}
                              onClick={() => setClusterPage(page)}
                            >
                              {page}
                            </button>
                          ) : (
                            <span key={idx} className="page-ellipsis">{page}</span>
                          )
                        ))}
                        <button
                          className="page-btn"
                          onClick={() => setClusterPage(Math.min(totalPages, currentPage + 1))}
                          disabled={currentPage === totalPages}
                        >
                          →
                        </button>
                        <span className="page-info">
                          Page {currentPage} of {totalPages} ({clusterSize} molecules)
                        </span>
                      </div>
                    )
                  }
                  
                  return (
                    <details key={clusterIdx} className="cluster-expander" open={clusterIdx === 0}>
                      <summary className="cluster-summary">
                        <span className="cluster-title">
                          Cluster {clusterNumber}
                        </span>
                        <span className="cluster-meta">
                          Size: {clusterSize} molecule{clusterSize !== 1 ? 's' : ''} | 
                          Rank: #{clusterIdx + 1}
                        </span>
                      </summary>
                      
                      <div className="cluster-content">
                        {renderPagination()}
                        <div className="molecule-grid">
                          {paginatedCluster.map((molIdx) => {
                            const row = data[molIdx]
                            if (!row || !smilesColumn) return null
                            
                            const smiles = String(row[smilesColumn] ?? '')
                            
                            return (
                              <div key={molIdx} className="molecule-card">
                                <div className="molecule-image">
                                  <MoleculeRenderer 
                                    smiles={smiles} 
                                    width={220} 
                                    height={160}
                                  />
                                </div>
                                <div className="molecule-info">
                                  {idColumn && (
                                    <div className="info-row">
                                      <span className="info-label">{idColumn}:</span>
                                      <span className="info-value">
                                        {String(row[idColumn] ?? '')}
                                      </span>
                                    </div>
                                  )}
                                  {activityColumn && row[activityColumn] !== null && row[activityColumn] !== '' && (
                                    <div className="info-row">
                                      <span className="info-label">{activityColumn}:</span>
                                      <span className="info-value">
                                        {typeof row[activityColumn] === 'number' 
                                          ? (row[activityColumn] as number).toFixed(2)
                                          : String(row[activityColumn] ?? '')}
                                      </span>
                                    </div>
                                  )}
                                  <div className="info-row">
                                    <span className="info-label">Index:</span>
                                    <span className="info-value">{molIdx + 1}</span>
                                  </div>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                        {renderPagination()}
                      </div>
                    </details>
                  )
                })}
            </div>
          </section>

          {/* R-group Decomposition Section */}
          <section className="section">
            <h3>🧪 Decompose a selected cluster</h3>
            <p className="section-description">
              Perform R-group decomposition on a selected cluster:
            </p>
            <ul>
              <li>Enter a scaffold/core SMILES structure</li>
              <li>Select a cluster to analyze</li>
              <li>View R-group substitutions and their frequencies</li>
            </ul>

            <div className="rgroup-input-grid">
              <div className="input-col">
                <label>
                  <strong>Enter Core/Scaffold SMILES with dummy atom attachment points</strong>
                  <textarea
                    value={scaffoldSmiles}
                    onChange={(e) => setScaffoldSmiles(e.target.value)}
                    rows={3}
                    placeholder="Use [*] to indicate attachment points for R-groups"
                    className="scaffold-input"
                  />
                  <small>Use [*] to indicate attachment points for R-groups</small>
                </label>
              </div>
              
              <div className="input-col">
                <label>
                  <strong>Select cluster for R-group analysis from dropdown menu</strong>
                  <select
                    value={selectedClusterForRGroup}
                    onChange={(e) => setSelectedClusterForRGroup(Number(e.target.value))}
                    className="cluster-select"
                  >
                    {clusteringResults.clusters
                      .map((cluster, idx) => ({ idx, size: cluster.length }))
                      .sort((a, b) => b.size - a.size)
                      .map(({ idx, size }) => (
                        <option key={idx} value={idx}>
                          Cluster {idx + 1} (Size: {size})
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Core Structure Display */}
            {scaffoldSmiles && (
              <div className="core-structure-section">
                <h4>Core Structure:</h4>
                <div className="core-display-grid">
                  <div className="core-image-col">
                    <MoleculeRenderer 
                      smiles={scaffoldSmiles} 
                      width={400} 
                      height={400}
                    />
                  </div>
                  <div className="core-molblock-col">
                    <details className="molblock-expander">
                      <summary>View MolBlock</summary>
                      {scaffoldMolblock && (
                        <pre className="molblock-code">{scaffoldMolblock}</pre>
                      )}
                      {!scaffoldMolblock && (
                        <p className="text-muted">Molblock will appear after decomposition</p>
                      )}
                    </details>
                  </div>
                </div>
              </div>
            )}

            {/* Perform R-group Decomposition Button */}
            <div className="button-container">
              <button
                onClick={performRGroupDecomposition}
                disabled={isDecomposing || !scaffoldSmiles || !clusteringResults}
                className="btn btn-primary btn-lg"
              >
                {isDecomposing ? '🔄 Processing...' : '🚀 Perform R-group Decomposition'}
              </button>
            </div>

            {/* R-group Results */}
            {rgroupResults && (
              <div className="rgroup-results">
                <h4>📊 R-group Decomposition Results</h4>
                
                {/* Info Note */}
                {rgroupNote && (
                  <div className="info-banner">
                    ℹ️ {rgroupNote}
                  </div>
                )}
                
                {/* Core Structure with R-group Labels and Summary Statistics */}
                <div className="core-and-stats-container">
                  {/* Left: Core Structure */}
                  {rgroupResults.coreSmiles && (
                    <div className="core-with-rgroups-section">
                      <h5>Identified Core with R-group Positions:</h5>
                      <div className="core-rgroup-display">
                        <MoleculeRenderer 
                          smiles={rgroupResults.coreSmiles} 
                          width={300} 
                          height={300}
                        />
                      </div>
                      <p className="text-muted">
                        The R-group decomposition identified {rgroupResults.rgroups?.length || Object.keys(rgroupResults.rgroupData).length} R-group position{(rgroupResults.rgroups?.length || Object.keys(rgroupResults.rgroupData).length) !== 1 ? 's' : ''}: {(rgroupResults.rgroups || Object.keys(rgroupResults.rgroupData)).join(', ')}
                      </p>
                    </div>
                  )}
                  
                  {/* Right: Summary Statistics */}
                  <div className="summary-stats-aside">
                    <h5>Summary Statistics:</h5>
                    <div className="metrics-grid">
                      <div className="metric-card">
                        <span className="metric-value">{rgroupResults.totalMolecules}</span>
                        <span className="metric-label">Total Molecules</span>
                      </div>
                      <div className="metric-card">
                        <span className="metric-value">{rgroupResults.decomposedCount}</span>
                        <span className="metric-label">Fully Decomposed</span>
                      </div>
                      <div className="metric-card">
                        <span className="metric-value">{rgroupResults.failedCount}</span>
                        <span className="metric-label">Failed</span>
                      </div>
                      <div className="metric-card">
                        <span className="metric-value">{Object.keys(rgroupResults.rgroupData).length}</span>
                        <span className="metric-label">R-group Positions</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Matched Molecules (for fallback mode when full R-group decomposition not available) */}
                {Object.keys(rgroupResults.rgroupFrequencies).length === 0 && rgroupResults.decomposedMols && rgroupResults.decomposedMols.length > 0 && (
                  <div className="matched-molecules-section">
                    <h4>✓ Molecules Matching Scaffold</h4>
                    <p className="section-description">
                      {rgroupResults.decomposedCount} molecule{rgroupResults.decomposedCount !== 1 ? 's' : ''} contain the specified scaffold
                    </p>
                    <div className="molecule-grid">
                      {rgroupResults.decomposedMols.slice(0, 24).map((molData: any) => {
                        const row = molData.data
                        if (!row || !smilesColumn) return null
                        const smiles = String(row[smilesColumn] ?? '')
                        return (
                          <div key={molData.molIdx} className="molecule-card">
                            <div className="molecule-image">
                              <MoleculeRenderer 
                                smiles={smiles} 
                                width={200} 
                                height={160}
                              />
                            </div>
                            <div className="molecule-info">
                              {idColumn && (
                                <div className="info-row">
                                  <span className="info-label">{idColumn}:</span>
                                  <span className="info-value">
                                    {String(row[idColumn] ?? '')}
                                  </span>
                                </div>
                              )}
                              {activityColumn && row[activityColumn] !== null && row[activityColumn] !== '' && (
                                <div className="info-row">
                                  <span className="info-label">{activityColumn}:</span>
                                  <span className="info-value">
                                    {typeof row[activityColumn] === 'number' 
                                      ? (row[activityColumn] as number).toFixed(2)
                                      : String(row[activityColumn] ?? '')}
                                  </span>
                                </div>
                              )}
                              <div className="info-row">
                                <span className="info-label">Index:</span>
                                <span className="info-value">{molData.molIdx + 1}</span>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                    {rgroupResults.decomposedMols.length > 24 && (
                      <p className="text-muted">
                        Showing first 24 of {rgroupResults.decomposedMols.length} matched molecules
                      </p>
                    )}
                  </div>
                )}

                {/* R-group Frequencies */}
                {Object.keys(rgroupResults.rgroupFrequencies).length > 0 && (() => {
                  const rgroups = Object.keys(rgroupResults.rgroupFrequencies)
                  const currentTab = activeRgroupTab || rgroups[0]
                  const frequencies = rgroupResults.rgroupFrequencies[currentTab] || {}
                  const currentPage = rgroupFreqPages[currentTab] || 1
                  const sortedFrequencies = Object.entries(frequencies).sort(([, a]: [string, any], [, b]: [string, any]) => (b as number) - (a as number))
                  const totalPages = Math.ceil(sortedFrequencies.length / substituentsPerPage)
                  const startIdx = (currentPage - 1) * substituentsPerPage
                  const endIdx = startIdx + substituentsPerPage
                  const paginatedFrequencies = sortedFrequencies.slice(startIdx, endIdx)
                  
                  const setRgroupFreqPage = (page: number) => {
                    setRgroupFreqPages(prev => ({ ...prev, [currentTab]: page }))
                  }
                  
                  const renderPagination = () => {
                    if (totalPages <= 1) return null
                    
                    const pages: (number | string)[] = []
                    pages.push(1)
                    
                    if (currentPage > 3) {
                      pages.push('...')
                    }
                    
                    for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
                      if (!pages.includes(i)) {
                        pages.push(i)
                      }
                    }
                    
                    if (currentPage < totalPages - 2) {
                      pages.push('...')
                    }
                    
                    if (totalPages > 1 && !pages.includes(totalPages)) {
                      pages.push(totalPages)
                    }
                    
                    return (
                      <div className="pagination">
                        <button
                          className="page-btn"
                          onClick={() => setRgroupFreqPage(Math.max(1, currentPage - 1))}
                          disabled={currentPage === 1}
                        >
                          ←
                        </button>
                        {pages.map((page, idx) => (
                          typeof page === 'number' ? (
                            <button
                              key={idx}
                              className={`page-btn ${currentPage === page ? 'active' : ''}`}
                              onClick={() => setRgroupFreqPage(page)}
                            >
                              {page}
                            </button>
                          ) : (
                            <span key={idx} className="page-ellipsis">{page}</span>
                          )
                        ))}
                        <button
                          className="page-btn"
                          onClick={() => setRgroupFreqPage(Math.min(totalPages, currentPage + 1))}
                          disabled={currentPage === totalPages}
                        >
                          →
                        </button>
                        <span className="page-info">
                          Page {currentPage} of {totalPages} ({sortedFrequencies.length} substituents)
                        </span>
                      </div>
                    )
                  }
                  
                  return (
                    <div className="rgroup-frequencies">
                      <h4>📈 R-group Frequencies</h4>
                      <p className="section-description">
                        Found R-groups: {rgroups.join(', ')}
                      </p>

                      {/* R-group Tabs */}
                      <div className="rgroup-tabs">
                        {rgroups.map(rgroup => (
                          <button
                            key={rgroup}
                            className={`rgroup-tab ${currentTab === rgroup ? 'active' : ''}`}
                            onClick={() => {
                              setActiveRgroupTab(rgroup)
                              if (!rgroupFreqPages[rgroup]) {
                                setRgroupFreqPages(prev => ({ ...prev, [rgroup]: 1 }))
                              }
                            }}
                          >
                            <span className="tab-title">{rgroup}</span>
                            <span className="tab-count">
                              {Object.keys(rgroupResults.rgroupFrequencies[rgroup]).length}
                            </span>
                          </button>
                        ))}
                      </div>

                      {/* R-group Content */}
                      <div className="rgroup-tab-content">
                        <div className="rgroup-table-grid">
                          {/* Frequency Table */}
                          <div className="frequency-table-col">
                            <h5>Frequency Table</h5>
                            <table className="frequency-table">
                              <thead>
                                <tr>
                                  <th>SMILES</th>
                                  <th>Count</th>
                                </tr>
                              </thead>
                              <tbody>
                                {Object.entries(frequencies)
                                  .sort(([, a]: [string, any], [, b]: [string, any]) => (b as number) - (a as number))
                                  .map(([smiles, count]: [string, any]) => (
                                    <tr key={smiles}>
                                      <td className="smiles-cell">{smiles}</td>
                                      <td className="count-cell">{count as number}</td>
                                    </tr>
                                  ))}
                              </tbody>
                            </table>
                          </div>

                          {/* Molecule Grid */}
                          <div className="frequency-viz-col">
                            <h5>Structures</h5>
                            {renderPagination()}
                            <div className="molecule-grid">
                              {paginatedFrequencies.map(([smiles, count]: [string, any]) => (
                                <div key={smiles} className="molecule-card small">
                                  <div className="molecule-image">
                                    <MoleculeRenderer 
                                      smiles={smiles} 
                                      width={150} 
                                      height={150}
                                    />
                                  </div>
                                  <div className="molecule-info">
                                    <div className="info-row">
                                      <span className="info-label">Count:</span>
                                      <span className="info-value">{count as number}</span>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                            {renderPagination()}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })()}

                {/* Failed Molecules */}
                {rgroupResults.failedCount > 0 && (
                  <details className="failed-expander">
                    <summary>
                      ⚠️ Number of molecules that failed to decompose: {rgroupResults.failedCount}
                    </summary>
                    <p className="text-muted">These molecules did not match the core structure:</p>
                    <div className="molecule-grid">
                      {rgroupResults.failedIndices.slice(0, 18).map((molIdx: number) => {
                        const row = data[molIdx]
                        if (!row || !smilesColumn) return null
                        const smiles = String(row[smilesColumn] ?? '')
                        return (
                          <div key={molIdx} className="molecule-card">
                            <div className="molecule-image">
                              <MoleculeRenderer 
                                smiles={smiles} 
                                width={150} 
                                height={150}
                              />
                            </div>
                            <div className="molecule-info">
                              <div className="info-row">
                                <span className="info-label">Index:</span>
                                <span className="info-value">{molIdx + 1}</span>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                    {rgroupResults.failedIndices.length > 18 && (
                      <p className="text-muted">
                        Showing first 18 of {rgroupResults.failedIndices.length} failed molecules
                      </p>
                    )}
                  </details>
                )}

                {/* R-group Decomposition Table */}
                {(Object.keys(rgroupResults.rgroupFrequencies).length > 0 || rgroupResults.decomposedMols.length > 0) && (
                  <div className="rgroup-table-section">
                    <h4>📋 R-group Decomposition Table</h4>

                    {/* Options Grid */}
                    <div className="table-options-grid">
                      <div className="checkbox-col">
                        <label className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={showMoleculeStructure}
                            onChange={(e) => setShowMoleculeStructure(e.target.checked)}
                          />
                          <span>Include full molecule structure</span>
                        </label>
                      </div>
                      
                      <div className="checkbox-col">
                        <label className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={showAllRgroupRows}
                            onChange={(e) => setShowAllRgroupRows(e.target.checked)}
                          />
                          <span>Display entire table</span>
                        </label>
                      </div>
                      
                      <div className="checkbox-col">
                        <label className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={showCoreStructure}
                            onChange={(e) => setShowCoreStructure(e.target.checked)}
                          />
                          <span>Display core structure</span>
                        </label>
                      </div>
                      
                      <div className="select-col">
                        <label>
                          <strong>Sort by the table by:</strong>
                          <select
                            value={rgroupSortColumn}
                            onChange={(e) => setRgroupSortColumn(e.target.value)}
                            className="table-select"
                          >
                            <option value="None">None</option>
                            {numericColumns.map(col => (
                              <option key={col} value={col}>{col}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      
                      {rgroupSortColumn !== 'None' && (
                        <div className="select-col">
                          <label>
                            <strong>Sort order:</strong>
                            <select
                              value={rgroupSortOrder}
                              onChange={(e) => setRgroupSortOrder(e.target.value as 'Ascending' | 'Descending')}
                              className="table-select"
                            >
                              <option value="Descending">Descending</option>
                              <option value="Ascending">Ascending</option>
                            </select>
                          </label>
                        </div>
                      )}
                    </div>

                    {/* Additional Columns Selector */}
                    {(() => {
                      const rgroups = Object.keys(rgroupResults.rgroupFrequencies)
                      const excludedCols = [
                        smilesColumn || '',
                        idColumn,
                        activityColumn,
                        ...rgroups
                      ].filter(Boolean)
                      
                      const availableExtraCols = columns.filter(col => !excludedCols.includes(col))
                      
                      if (availableExtraCols.length > 0) {
                        return (
                          <div className="additional-columns-selector">
                            <label>
                              <strong>Select additional columns to display:</strong>
                              <div className="multiselect-container">
                                {availableExtraCols.map(col => (
                                  <label key={col} className="checkbox-label inline">
                                    <input
                                      type="checkbox"
                                      checked={rgroupAdditionalColumns.includes(col)}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setRgroupAdditionalColumns([...rgroupAdditionalColumns, col])
                                        } else {
                                          setRgroupAdditionalColumns(rgroupAdditionalColumns.filter(c => c !== col))
                                        }
                                      }}
                                    />
                                    <span>{col}</span>
                                  </label>
                                ))}
                              </div>
                            </label>
                          </div>
                        )
                      }
                      return null
                    })()}

                    {/* R-group Table */}
                    {(() => {
                      const rgroups = Object.keys(rgroupResults.rgroupFrequencies)
                      
                      // Prepare table data
                      let tableData = rgroupResults.decomposedMols.map((molData: any) => ({
                        ...molData.data,
                        _molIdx: molData.molIdx,
                        _smiles: molData.smiles || (smilesColumn ? String(molData.data[smilesColumn] ?? '') : '')
                      }))
                      
                      // Apply sorting
                      if (rgroupSortColumn !== 'None' && tableData.length > 0 && rgroupSortColumn in tableData[0]) {
                        tableData = [...tableData].sort((a, b) => {
                          const valA = a[rgroupSortColumn]
                          const valB = b[rgroupSortColumn]
                          if (valA === null || valA === undefined) return 1
                          if (valB === null || valB === undefined) return -1
                          const comparison = valA < valB ? -1 : valA > valB ? 1 : 0
                          return rgroupSortOrder === 'Ascending' ? comparison : -comparison
                        })
                      }
                      
                      // Limit rows if not showing all
                      const displayData = showAllRgroupRows ? tableData : tableData.slice(0, 20)
                      
                      if (displayData.length === 0) {
                        return <p className="text-muted">No data to display</p>
                      }
                      
                      return (
                        <>
                          <div className="table-scroll-container">
                            <table className="rgroup-data-table">
                              <thead>
                                <tr>
                                  {idColumn && <th>{idColumn}</th>}
                                  {activityColumn && <th>{activityColumn}</th>}
                                  {rgroupAdditionalColumns.map(col => (
                                    <th key={col}>{col}</th>
                                  ))}
                                  {showMoleculeStructure && <th>Molecule</th>}
                                  {showCoreStructure && <th>Core</th>}
                                  {rgroups.map(rg => (
                                    <th key={rg}>{rg}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {displayData.map((row: any, idx: number) => (
                                  <tr key={idx}>
                                    {idColumn && (
                                      <td className="text-cell">
                                        {String(row[idColumn] ?? '')}
                                      </td>
                                    )}
                                    {activityColumn && (
                                      <td className="numeric-cell">
                                        {row[activityColumn] !== null && row[activityColumn] !== undefined
                                          ? typeof row[activityColumn] === 'number'
                                            ? (row[activityColumn] as number).toFixed(2)
                                            : String(row[activityColumn])
                                          : '-'}
                                      </td>
                                    )}
                                    {rgroupAdditionalColumns.map(col => (
                                      <td key={col} className="text-cell">
                                        {row[col] !== null && row[col] !== undefined
                                          ? String(row[col])
                                          : '-'}
                                      </td>
                                    ))}
                                    {showMoleculeStructure && (
                                      <td className="structure-cell">
                                        <div className="table-molecule-image">
                                          <MoleculeRenderer 
                                            smiles={row._smiles} 
                                            width={250} 
                                            height={200}
                                          />
                                        </div>
                                      </td>
                                    )}
                                    {showCoreStructure && (
                                      <td className="structure-cell">
                                        <div className="table-molecule-image">
                                          <MoleculeRenderer 
                                            smiles={scaffoldSmiles} 
                                            width={250} 
                                            height={200}
                                          />
                                        </div>
                                      </td>
                                    )}
                                    {rgroups.map(rg => {
                                      // Get R-group SMILES for this molecule
                                      // Since we don't have per-molecule R-group data in fallback mode,
                                      // we'll show placeholder
                                      const rgroupSmiles = row[rg] || '-'
                                      return (
                                        <td key={rg} className="structure-cell">
                                          {rgroupSmiles !== '-' ? (
                                            <div className="table-molecule-image small">
                                              <MoleculeRenderer 
                                                smiles={rgroupSmiles} 
                                                width={150} 
                                                height={120}
                                              />
                                            </div>
                                          ) : (
                                            <span className="text-muted">-</span>
                                          )}
                                        </td>
                                      )
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          
                          {!showAllRgroupRows && tableData.length > 20 && (
                            <p className="text-muted">
                              Showing first 20 of {tableData.length}  molecules. Check &apos;Display entire table&apos; to see all rows or download CSV for full data.
                            </p>
                          )}
                        </>
                      )
                    })()}

                    {/* Download CSV */}
                    <div className="download-section">
                      <h5>💾 Download R-group Table</h5>
                      <button
                        onClick={() => {
                          const rgroups = Object.keys(rgroupResults.rgroupFrequencies)
                          
                          // Prepare CSV data
                          let csvData = rgroupResults.decomposedMols.map((molData: any) => {
                            const row: any = {}
                            if (idColumn) row[idColumn] = molData.data[idColumn]
                            if (activityColumn) row[activityColumn] = molData.data[activityColumn]
                            if (smilesColumn) row[smilesColumn] = molData.data[smilesColumn]
                            
                            rgroupAdditionalColumns.forEach(col => {
                              row[col] = molData.data[col]
                            })
                            
                            rgroups.forEach(rg => {
                              row[rg] = molData.data[rg] || ''
                            })
                            
                            return row
                          })
                          
                          // Apply sorting
                          if (rgroupSortColumn !== 'None' && csvData.length > 0 && rgroupSortColumn in csvData[0]) {
                            csvData = csvData.sort((a: any, b: any) => {
                              const valA = a[rgroupSortColumn]
                              const valB = b[rgroupSortColumn]
                              if (valA === null || valA === undefined) return 1
                              if (valB === null || valB === undefined) return -1
                              const comparison = valA < valB ? -1 : valA > valB ? 1 : 0
                              return rgroupSortOrder === 'Ascending' ? comparison : -comparison
                            })
                          }
                          
                          // Convert to CSV string
                          if (csvData.length === 0) {
                            alert('No data to download')
                            return
                          }
                          
                          const headers = Object.keys(csvData[0])
                          const csvContent = [
                            headers.join(','),
                            ...csvData.map((row: any) =>
                              headers.map(header => {
                                const value = row[header]
                                if (value === null || value === undefined) return ''
                                const stringValue = String(value)
                                // Escape quotes and wrap in quotes if contains comma
                                if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
                                  return `"${stringValue.replace(/"/g, '""')}"`
                                }
                                return stringValue
                              }).join(',')
                            )
                          ].join('\n')
                          
                          // Download
                          const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
                          const link = document.createElement('a')
                          const url = URL.createObjectURL(blob)
                          link.setAttribute('href', url)
                          link.setAttribute('download', `rgroup_table_cluster_${selectedClusterForRGroup + 1}.csv`)
                          link.style.visibility = 'hidden'
                          document.body.appendChild(link)
                          link.click()
                          document.body.removeChild(link)
                        }}
                        className="download-button"
                      >
                        📥 Download R-group Table (CSV)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

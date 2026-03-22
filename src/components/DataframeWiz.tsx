import { useState, useCallback, useMemo, useEffect } from 'react'
import Plot from 'react-plotly.js'
import MoleculeRenderer, { loadRDKit } from './MoleculeRenderer'
import './DataframeWiz.css'

// Types
interface DataRow {
  [key: string]: string | number | null
}

interface FilterRange {
  min: number
  max: number
  currentMin: number
  currentMax: number
}

export default function Wiz() {
  // State
  const [data, setData] = useState<DataRow[]>([])
  const [columns, setColumns] = useState<string[]>([])
  const [smilesColumn, setSmilesColumn] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  
  // Data Cleaning Options
  const [selectedColumns, setSelectedColumns] = useState<string[]>([])
  const [removeInvalidSmiles, setRemoveInvalidSmiles] = useState(true)
  const [removeDuplicates, setRemoveDuplicates] = useState(false)
  const [keepLargestFragment, setKeepLargestFragment] = useState(false)
  const [convertActivity, setConvertActivity] = useState(false)
  const [activityColumn, setActivityColumn] = useState<string>('')
  
  // Preview Options
  const [previewRows, setPreviewRows] = useState(5)
  const [showPreview, setShowPreview] = useState(true)
  const [previewSortColumn, setPreviewSortColumn] = useState<string>('')
  const [previewSortDirection, setPreviewSortDirection] = useState<'asc' | 'desc'>('asc')
  
  // Visualization Options
  const [selectedHistCols, setSelectedHistCols] = useState<string[]>([])
  const [histBins, setHistBins] = useState(30)
  const [histColor, setHistColor] = useState('#646cff')
  const [histColumns, setHistColumns] = useState(3)
  
  // Single Column Plot
  const [singlePlotType, setSinglePlotType] = useState<'histogram' | 'barplot'>('histogram')
  const [singlePlotColumn, setSinglePlotColumn] = useState<string>('')
  const [singlePlotBins, setSinglePlotBins] = useState(15)
  const [singlePlotColor, setSinglePlotColor] = useState('#646cff')
  
  // Correlation Heatmap
  const [correlationColumns, setCorrelationColumns] = useState<string[]>([])
  
  // Scatter Plot
  const [scatterX, setScatterX] = useState<string>('')
  const [scatterY, setScatterY] = useState<string>('')
  const [scatterColor, setScatterColor] = useState<string>('')
  
  // Molecular Grid
  const [moleculeFilters, setMoleculeFilters] = useState<Record<string, FilterRange>>({})
  const [showAllMolecules, setShowAllMolecules] = useState(false)
  const [legendColumns, setLegendColumns] = useState<string[]>([])
  const [sortColumn, setSortColumn] = useState<string>('')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')
  const [substructureQuery, setSubstructureQuery] = useState<string>('')
  const [substructureMatches, setSubstructureMatches] = useState<Set<number>>(new Set())
  const [isSearchingSubstructure, setIsSearchingSubstructure] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const moleculesPerPage = 20
  
  // Descriptor Calculation
  const [calcBasic, setCalcBasic] = useState(false)
  const [calcAll, setCalcAll] = useState(false)
  const [calcMorganFP, setCalcMorganFP] = useState(false)
  const [showDescriptorPreview, setShowDescriptorPreview] = useState(false)
  const [calcAdmetAbsorption, setCalcAdmetAbsorption] = useState(false)
  const [calcAdmetMetabolism, setCalcAdmetMetabolism] = useState(false)
  const [calcAdmetToxicity, setCalcAdmetToxicity] = useState(false)

  // Chemical Space Visualization
  const [chemSpaceFpType, setChemSpaceFpType] = useState<'morgan' | 'rdkit' | 'maccs'>('morgan')
  const [chemSpaceRadius, setChemSpaceRadius] = useState(2)
  const [chemSpaceData, setChemSpaceData] = useState<{ x: number; y: number; smiles: string; index: number }[]>([])
  const [isCalculatingChemSpace, setIsCalculatingChemSpace] = useState(false)
  const [chemSpaceProgress, setChemSpaceProgress] = useState({ step: '', percent: 0 })
  const [hoveredMolecule, setHoveredMolecule] = useState<{ smiles: string; index: number; x: number; y: number } | null>(null)
  const [chemSpaceColorBy, setChemSpaceColorBy] = useState<string>('index')

  // RDKit loading state
  const [rdkitReady, setRdkitReady] = useState(false)

  // Dark mode detection for plot styling
  const [isDarkMode, setIsDarkMode] = useState(false)

  // Detect dark mode changes
  useEffect(() => {
    const checkDarkMode = () => {
      setIsDarkMode(document.body.classList.contains('dark-mode'))
    }
    checkDarkMode()
    
    // Observe body class changes for dark mode toggle
    const observer = new MutationObserver(checkDarkMode)
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  // Plot font color based on dark mode
  const plotFontColor = isDarkMode ? '#e0e0e0' : '#333'

  // Preload RDKit when component mounts
  useEffect(() => {
    loadRDKit()
      .then(() => setRdkitReady(true))
      .catch((err) => console.error('Failed to preload RDKit:', err))
  }, [])

  // Helper: Get numeric columns (only from selected columns)
  const getNumericColumns = useCallback(() => {
    if (data.length === 0) return []
    return selectedColumns.filter(col => {
      const firstValue = data.find(row => row[col] !== null && row[col] !== '')?.[col]
      return typeof firstValue === 'number' || !isNaN(Number(firstValue))
    })
  }, [data, selectedColumns])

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

  // Parse SDF file using RDKit.js
  const parseSDF = async (text: string) => {
    // Ensure RDKit is loaded
    if (!rdkitReady) {
      await loadRDKit()
    }
    
    const RDKit = (window as any).RDKit
    if (!RDKit) {
      setError('RDKit not loaded. Please try again.')
      return
    }

    // Split SDF into individual molecule blocks (separated by $$$$)
    const molBlocks = text.split('$$$$').filter(block => block.trim())
    
    if (molBlocks.length === 0) {
      setError('No molecules found in SDF file')
      return
    }

    const rows: DataRow[] = []
    const allProperties = new Set<string>()
    allProperties.add('SMILES') // Always include SMILES column

    // First pass: collect all property names
    molBlocks.forEach(block => {
      const propMatches = block.matchAll(/>\s*<([^>]+)>/g)
      for (const match of propMatches) {
        allProperties.add(match[1].trim())
      }
    })

    // Second pass: parse each molecule
    let validCount = 0
    let invalidCount = 0
    
    for (const block of molBlocks) {
      const row: DataRow = {}
      
      // Extract the MOL block (everything before the first property line)
      const firstPropIndex = block.search(/>\s*</)
      const molBlock = firstPropIndex > 0 ? block.substring(0, firstPropIndex).trim() : block.trim()
      
      // Try to get SMILES from MOL block using RDKit
      try {
        const mol = RDKit.get_mol(molBlock)
        if (mol) {
          row['SMILES'] = mol.get_smiles()
          mol.delete()
          validCount++
        } else {
          invalidCount++
          continue // Skip invalid molecules
        }
      } catch {
        invalidCount++
        continue
      }

      // Extract properties from the SDF block
      // Normalize line endings first
      const normalizedBlock = block.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      
      // Split by property markers and process each
      const propSections = normalizedBlock.split(/(?=>[ \t]*<)/)
      
      for (const section of propSections) {
        // Match property header: >  <PropertyName>
        const headerMatch = section.match(/^>[ \t]*<([^>]+)>/)
        if (headerMatch) {
          const propName = headerMatch[1].trim()
          // Get the value: everything after the header line until end or next property
          const afterHeader = section.substring(headerMatch[0].length)
          const lines = afterHeader.split('\n')
          // The value is typically on the first non-empty line after the header
          let propValue = ''
          for (const line of lines) {
            const trimmed = line.trim()
            if (trimmed && !trimmed.startsWith('>')) {
              propValue = trimmed
              break
            }
          }
          
          if (propName && propValue) {
            // Try to parse as number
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

    // Convert property set to array and ensure SMILES is first
    const headers = ['SMILES', ...Array.from(allProperties).filter(p => p !== 'SMILES')]
    
    setColumns(headers)
    setSelectedColumns(headers)
    setData(rows)
    setSmilesColumn('SMILES')
    
    // Initialize filters for numeric columns
    const numericCols = headers.filter(col => {
      const firstValue = rows.find(row => row[col] !== null && row[col] !== '')?.[col]
      return typeof firstValue === 'number'
    })
    
    const filters: Record<string, FilterRange> = {}
    numericCols.forEach(col => {
      const values = rows.map(r => r[col]).filter(v => typeof v === 'number') as number[]
      if (values.length > 0) {
        const min = Math.min(...values)
        const max = Math.max(...values)
        filters[col] = { min, max, currentMin: min, currentMax: max }
      }
    })
    setMoleculeFilters(filters)
    
    // Set default selections
    setSelectedHistCols(numericCols.slice(0, Math.min(6, numericCols.length)))
    setCorrelationColumns(numericCols)
    if (numericCols.length > 0) {
      setSinglePlotColumn(numericCols[0])
      setScatterX(numericCols[0])
      setScatterY(numericCols[Math.min(1, numericCols.length - 1)])
      setScatterColor(numericCols[Math.min(2, numericCols.length - 1)])
    }
    setLegendColumns(headers.slice(0, 2))
    
    // Show info about parsing
    if (invalidCount > 0) {
      setError(`Loaded ${validCount} molecules. ${invalidCount} molecules could not be parsed and were skipped.`)
    }
  }

  // Parse CSV
  const parseCSV = (text: string) => {
    const lines = text.trim().split('\n')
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
          // Try to parse as number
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
    ) || null

    setColumns(headers)
    setSelectedColumns(headers)
    setData(rows)
    setSmilesColumn(smilesCol)
    
    // Initialize filters for numeric columns
    const numericCols = headers.filter(col => {
      const firstValue = rows.find(row => row[col] !== null && row[col] !== '')?.[col]
      return typeof firstValue === 'number'
    })
    
    const filters: Record<string, FilterRange> = {}
    numericCols.forEach(col => {
      const values = rows.map(r => r[col]).filter(v => typeof v === 'number') as number[]
      if (values.length > 0) {
        const min = Math.min(...values)
        const max = Math.max(...values)
        filters[col] = { min, max, currentMin: min, currentMax: max }
      }
    })
    setMoleculeFilters(filters)
    
    // Set default selections
    setSelectedHistCols(numericCols.slice(0, Math.min(6, numericCols.length)))
    setCorrelationColumns(numericCols)
    if (numericCols.length > 0) {
      setSinglePlotColumn(numericCols[0])
      setScatterX(numericCols[0])
      setScatterY(numericCols[Math.min(1, numericCols.length - 1)])
      setScatterColor(numericCols[Math.min(2, numericCols.length - 1)])
    }
    setLegendColumns(headers.slice(0, 2))
  }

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

  // Load Sample Data
  const loadSampleData = async () => {
    setIsLoading(true)
    setError(null)
    
    try {
      const response = await fetch('https://raw.githubusercontent.com/ganesh7shahane/useful_cheminformatics/refs/heads/main/data/FINE_TUNING_pi3k-mtor_objectives.csv')
      if (!response.ok) {
        throw new Error(`Failed to fetch sample data: ${response.statusText}`)
      }
      const text = await response.text()
      parseCSV(text)
      setFileName('FINE_TUNING_pi3k-mtor_objectives.csv')
      
    } catch (err) {
      setError(`Error loading sample data: ${err}`)
    } finally {
      setIsLoading(false)
    }
  }

  // Toggle column selection
  const toggleColumnSelection = (col: string) => {
    if (col === smilesColumn) return // Can't deselect SMILES column
    setSelectedColumns(prev => {
      const newSelected = prev.includes(col) 
        ? prev.filter(c => c !== col)
        : [...prev, col]
      
      // If column is being deselected, remove it from all other selections
      if (prev.includes(col) && !newSelected.includes(col)) {
        // Remove from histogram columns
        setSelectedHistCols(current => current.filter(c => c !== col))
        // Remove from correlation columns
        setCorrelationColumns(current => current.filter(c => c !== col))
        // Remove from legend columns
        setLegendColumns(current => current.filter(c => c !== col))
        // Reset sort column if it was the deselected one
        if (sortColumn === col) setSortColumn('')
        // Reset scatter plot selections if they used this column
        if (scatterX === col) setScatterX('')
        if (scatterY === col) setScatterY('')
        if (scatterColor === col) setScatterColor('')
        // Reset single plot column if it was the deselected one
        if (singlePlotColumn === col) setSinglePlotColumn('')
        // Remove from molecule filters
        setMoleculeFilters(current => {
          const { [col]: removed, ...rest } = current
          return rest
        })
      }
      
      return newSelected
    })
  }

  // Apply Data Cleaning
  const applyDataCleaning = async () => {
    if (!smilesColumn) return
    
    setIsLoading(true)
    setError(null)
    
    try {
      const RDKit = (window as any).RDKit
      if (!RDKit && (removeInvalidSmiles || removeDuplicates || keepLargestFragment)) {
        setError('RDKit not loaded. Please wait and try again.')
        setIsLoading(false)
        return
      }

      let cleanedData = [...data]
      let removedCount = 0
      let duplicatesRemoved = 0
      let fragmentsCleaned = 0

      // Step 1: Remove invalid SMILES
      if (removeInvalidSmiles && RDKit) {
        const validData: DataRow[] = []
        for (const row of cleanedData) {
          const smiles = String(row[smilesColumn] ?? '')
          if (smiles) {
            const mol = RDKit.get_mol(smiles)
            if (mol) {
              mol.delete()
              validData.push(row)
            } else {
              removedCount++
            }
          } else {
            removedCount++
          }
        }
        cleanedData = validData
      }

      // Step 2: Keep largest fragment (remove salts/ions)
      if (keepLargestFragment && RDKit) {
        const fragmentedData: DataRow[] = []
        for (const row of cleanedData) {
          const smiles = String(row[smilesColumn] ?? '')
          if (smiles && smiles.includes('.')) {
            // Multiple fragments - find the largest
            const fragments = smiles.split('.')
            let largestFragment = ''
            let largestAtomCount = 0
            
            for (const frag of fragments) {
              const mol = RDKit.get_mol(frag)
              if (mol) {
                const atomCount = mol.get_num_atoms()
                if (atomCount > largestAtomCount) {
                  largestAtomCount = atomCount
                  largestFragment = mol.get_smiles()
                }
                mol.delete()
              }
            }
            
            if (largestFragment) {
              fragmentedData.push({ ...row, [smilesColumn]: largestFragment })
              fragmentsCleaned++
            } else {
              fragmentedData.push(row)
            }
          } else {
            fragmentedData.push(row)
          }
        }
        cleanedData = fragmentedData
      }

      // Step 3: Remove duplicates by canonical SMILES (or InChI if available)
      if (removeDuplicates && RDKit) {
        const seen = new Map<string, number>()
        const uniqueData: DataRow[] = []
        
        for (const row of cleanedData) {
          const smiles = String(row[smilesColumn] ?? '')
          if (smiles) {
            const mol = RDKit.get_mol(smiles)
            if (mol) {
              // Get canonical SMILES as unique identifier
              const canonicalSmiles = mol.get_smiles()
              mol.delete()
              
              if (!seen.has(canonicalSmiles)) {
                seen.set(canonicalSmiles, 1)
                uniqueData.push({ ...row, [smilesColumn]: canonicalSmiles })
              } else {
                duplicatesRemoved++
              }
            } else {
              uniqueData.push(row)
            }
          } else {
            uniqueData.push(row)
          }
        }
        cleanedData = uniqueData
      }

      // Step 4: Filter to selected columns only
      cleanedData = cleanedData.map(row => {
        const newRow: DataRow = {}
        selectedColumns.forEach(col => {
          newRow[col] = row[col]
        })
        return newRow
      })

      // Step 5: Convert activity to pActivity if requested
      if (convertActivity && activityColumn) {
        const pActivityCol = `pActivity_${activityColumn}`
        cleanedData = cleanedData.map(row => {
          const actVal = row[activityColumn]
          if (typeof actVal === 'number' && actVal > 0) {
            return { ...row, [pActivityCol]: 9 - Math.log10(actVal) }
          }
          return row
        })
        
        // Add the new column if not already present
        if (!selectedColumns.includes(pActivityCol)) {
          setSelectedColumns(prev => [...prev, pActivityCol])
          setColumns(prev => [...prev, pActivityCol])
        }
      }

      // Update state
      setData(cleanedData)
      setColumns(selectedColumns)
      
      // Reset pagination
      setCurrentPage(1)

      // Rebuild molecule filters for remaining numeric columns
      const numericCols = selectedColumns.filter(col => {
        const firstValue = cleanedData.find(row => row[col] !== null && row[col] !== '')?.[col]
        return typeof firstValue === 'number'
      })
      
      const filters: Record<string, FilterRange> = {}
      numericCols.forEach(col => {
        const values = cleanedData.map(r => r[col]).filter(v => typeof v === 'number') as number[]
        if (values.length > 0) {
          const min = Math.min(...values)
          const max = Math.max(...values)
          filters[col] = { min, max, currentMin: min, currentMax: max }
        }
      })
      setMoleculeFilters(filters)

      // Show summary message
      const messages: string[] = []
      if (removeInvalidSmiles && removedCount > 0) {
        messages.push(`${removedCount} invalid SMILES removed`)
      }
      if (keepLargestFragment && fragmentsCleaned > 0) {
        messages.push(`${fragmentsCleaned} molecules cleaned (largest fragment kept)`)
      }
      if (removeDuplicates && duplicatesRemoved > 0) {
        messages.push(`${duplicatesRemoved} duplicate molecules removed`)
      }
      if (convertActivity && activityColumn) {
        messages.push(`pActivity calculated from ${activityColumn}`)
      }
      
      if (messages.length > 0) {
        setError(`✅ Cleaning complete: ${messages.join(', ')}. ${cleanedData.length} molecules remaining.`)
      } else {
        setError(`✅ Cleaning complete. ${cleanedData.length} molecules remaining.`)
      }
      
    } catch (err) {
      setError(`Error during cleaning: ${err}`)
    } finally {
      setIsLoading(false)
    }
  }

  // Note: Filter updates are handled automatically by Plotly's constraintrange

  // Get filtered data for molecule display
  const getFilteredData = () => {
    if (showAllMolecules) return data
    
    return data.filter(row => {
      for (const [col, filter] of Object.entries(moleculeFilters)) {
        const val = row[col]
        if (typeof val === 'number') {
          if (val < filter.currentMin || val > filter.currentMax) {
            return false
          }
        }
      }
      return true
    })
  }

  // Get sorted and substructure-filtered data for molecule display
  const getSortedFilteredData = () => {
    let result = getFilteredData()
    
    // Apply substructure filter if active
    if (substructureQuery && substructureMatches.size > 0) {
      result = result.filter((_, idx) => {
        // Find original index in data array
        const originalIdx = data.findIndex(row => row === result[idx] || 
          (smilesColumn && row[smilesColumn] === result[idx]?.[smilesColumn]))
        return substructureMatches.has(originalIdx)
      })
    }
    
    // Apply sorting
    if (sortColumn) {
      result = [...result].sort((a, b) => {
        const valA = a[sortColumn]
        const valB = b[sortColumn]
        
        // Handle null/undefined
        if (valA == null && valB == null) return 0
        if (valA == null) return sortDirection === 'asc' ? 1 : -1
        if (valB == null) return sortDirection === 'asc' ? -1 : 1
        
        // Numeric comparison
        if (typeof valA === 'number' && typeof valB === 'number') {
          return sortDirection === 'asc' ? valA - valB : valB - valA
        }
        
        // String comparison
        const strA = String(valA)
        const strB = String(valB)
        return sortDirection === 'asc' 
          ? strA.localeCompare(strB) 
          : strB.localeCompare(strA)
      })
    }
    
    return result
  }

  // Substructure search using RDKit
  const performSubstructureSearch = async () => {
    if (!substructureQuery || !smilesColumn || !rdkitReady) return
    
    setIsSearchingSubstructure(true)
    const matches = new Set<number>()
    
    try {
      const RDKit = (window as any).RDKit
      if (!RDKit) throw new Error('RDKit not loaded')
      
      // Try to parse as SMARTS first, then as SMILES
      let queryMol = RDKit.get_qmol(substructureQuery)
      if (!queryMol) {
        queryMol = RDKit.get_mol(substructureQuery)
      }
      
      if (queryMol) {
        data.forEach((row, idx) => {
          const smiles = String(row[smilesColumn] ?? '')
          if (smiles) {
            const mol = RDKit.get_mol(smiles)
            if (mol) {
              const hasMatch = mol.get_substruct_match(queryMol)
              if (hasMatch && hasMatch !== '{}') {
                matches.add(idx)
              }
              mol.delete()
            }
          }
        })
        queryMol.delete()
      }
    } catch (err) {
      console.error('Substructure search error:', err)
    }
    
    setSubstructureMatches(matches)
    setIsSearchingSubstructure(false)
  }

  // Clear substructure search
  const clearSubstructureSearch = () => {
    setSubstructureQuery('')
    setSubstructureMatches(new Set())
  }

  // Calculate descriptors using RDKit.js
  const calculateDescriptors = async () => {
    if (!smilesColumn || !rdkitReady) {
      setError('RDKit not ready. Please wait and try again.')
      return
    }

    const RDKit = (window as any).RDKit
    if (!RDKit) {
      setError('RDKit not loaded. Please refresh and try again.')
      return
    }

    // Check if any option is selected
    if (!calcBasic && !calcAll && !calcMorganFP && !calcAdmetAbsorption && !calcAdmetMetabolism && !calcAdmetToxicity) {
      setError('Please select at least one descriptor type to calculate.')
      return
    }

    setIsLoading(true)
    setError(null)

    try {
      const updatedData = [...data]
      const newColumns: string[] = []
      let processedCount = 0

      // Basic 2D Descriptors - only the essential ones
      if (calcBasic) {
        // Mapping from display names to RDKit.js descriptor names
        const basicDescriptorMap: Record<string, string> = {
          'MW': 'amw',           // Average molecular weight
          'logP': 'CrippenClogP', // Crippen LogP
          'TPSA': 'tpsa',         // Topological polar surface area
          'HBD': 'NumHBD',        // Hydrogen bond donors
          'HBA': 'NumHBA',        // Hydrogen bond acceptors
          'NumAromaticRings': 'NumAromaticRings',
          'NumRotatableBonds': 'NumRotatableBonds',
          'FractionCSP3': 'FractionCSP3'
        }

        for (const row of updatedData) {
          const smiles = String(row[smilesColumn] ?? '')
          if (smiles) {
            try {
              const mol = RDKit.get_mol(smiles)
              if (mol) {
                // Get descriptors JSON from RDKit.js
                const descJson = mol.get_descriptors()
                const descriptors = JSON.parse(descJson)
                
                // Map to friendly column names
                for (const [friendlyName, rdkitName] of Object.entries(basicDescriptorMap)) {
                  const colName = `${friendlyName}_1`
                  if (descriptors[rdkitName] !== undefined) {
                    row[colName] = descriptors[rdkitName]
                  } else {
                    row[colName] = null
                  }
                  if (!newColumns.includes(colName)) newColumns.push(colName)
                }
                
                // QED is included in get_descriptors() as 'qed'
                if (descriptors['qed'] !== undefined) {
                  row['QED_1'] = descriptors['qed']
                  if (!newColumns.includes('QED_1')) newColumns.push('QED_1')
                }
                
                // SA Score (Synthetic Accessibility) - check if available
                if (descriptors['SAscore'] !== undefined) {
                  row['SAscore_1'] = descriptors['SAscore']
                  if (!newColumns.includes('SAscore_1')) newColumns.push('SAscore_1')
                }
                
                mol.delete()
              } else {
                for (const friendlyName of Object.keys(basicDescriptorMap)) {
                  row[`${friendlyName}_1`] = null
                }
                row['QED_1'] = null
                row['SAscore_1'] = null
              }
            } catch {
              for (const friendlyName of Object.keys(basicDescriptorMap)) {
                row[`${friendlyName}_1`] = null
              }
              row['QED_1'] = null
              row['SAscore_1'] = null
            }
          }
          processedCount++
        }
      }

      // All RDKit 2D Descriptors - same as basic but with _2 suffix
      if (calcAll) {
        // RDKit.js provides a comprehensive set through get_descriptors()
        for (const row of updatedData) {
          const smiles = String(row[smilesColumn] ?? '')
          if (smiles) {
            try {
              const mol = RDKit.get_mol(smiles)
              if (mol) {
                const descJson = mol.get_descriptors()
                const descriptors = JSON.parse(descJson)
                
                for (const [key, value] of Object.entries(descriptors)) {
                  const colName = `${key}_2`
                  row[colName] = value as number | null
                  if (!newColumns.includes(colName)) newColumns.push(colName)
                }
                
                mol.delete()
              }
            } catch {
              // Skip failed molecules
            }
          }
        }
      }

      // Morgan Fingerprints
      if (calcMorganFP) {
        for (const row of updatedData) {
          const smiles = String(row[smilesColumn] ?? '')
          if (smiles) {
            try {
              const mol = RDKit.get_mol(smiles)
              if (mol) {
                // RDKit.js Morgan fingerprint with radius=2
                const fp = mol.get_morgan_fp(JSON.stringify({ radius: 2, nBits: 2048 }))
                row['MorganFP'] = fp
                mol.delete()
              } else {
                row['MorganFP'] = null
              }
            } catch {
              row['MorganFP'] = null
            }
          }
        }
        if (!newColumns.includes('MorganFP')) newColumns.push('MorganFP')
      }

      // ADMET Absorption properties - call local Python backend with Admetica
      if (calcAdmetAbsorption) {
        try {
          // Collect all SMILES
          const smilesList = updatedData.map(row => String(row[smilesColumn] ?? ''))
          
          // Call the local ADMET backend
          const response = await fetch('http://localhost:5050/predict/absorption', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ smiles: smilesList })
          })
          
          if (!response.ok) {
            throw new Error(`ADMET server error: ${response.statusText}`)
          }
          
          const admetResults = await response.json()
          
          // Map results back to data
          const absorptionCols = ['Caco2', 'Solubility', 'Lipophilicity', 'Pgp_inhibitor', 'Pgp_substrate']
          
          if (admetResults.results) {
            for (const result of admetResults.results) {
              const idx = result.index
              if (idx >= 0 && idx < updatedData.length) {
                for (const col of absorptionCols) {
                  const colName = `${col}_ADMET`
                  updatedData[idx][colName] = result[col]
                  if (!newColumns.includes(colName)) newColumns.push(colName)
                }
              }
            }
          }
          
          if (admetResults.errors && admetResults.errors.length > 0) {
            console.warn('ADMET calculation warnings:', admetResults.errors)
          }
        } catch (admetErr) {
          console.error('ADMET absorption error:', admetErr)
          setError(`⚠️ ADMET Absorption calculation failed. Make sure the backend is running: cd backend && conda activate streamlit && python admet_server.py`)
        }
      }

      // ADMET Metabolism properties - call local Python backend with Admetica
      if (calcAdmetMetabolism) {
        try {
          const smilesList = updatedData.map(row => String(row[smilesColumn] ?? ''))
          
          const response = await fetch('http://localhost:5050/predict/metabolism', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ smiles: smilesList })
          })
          
          if (!response.ok) {
            throw new Error(`ADMET server error: ${response.statusText}`)
          }
          
          const admetResults = await response.json()
          
          // Metabolism columns: CYP enzymes substrate/inhibitor
          const metabolismCols = [
            'CYP1A2_inhibitor', 'CYP1A2_substrate',
            'CYP2C9_inhibitor', 'CYP2C9_substrate',
            'CYP2C19_inhibitor', 'CYP2C19_substrate',
            'CYP2D6_inhibitor', 'CYP2D6_substrate',
            'CYP3A4_inhibitor', 'CYP3A4_substrate'
          ]
          
          if (admetResults.results) {
            for (const result of admetResults.results) {
              const idx = result.index
              if (idx >= 0 && idx < updatedData.length) {
                for (const col of metabolismCols) {
                  const colName = `${col}_ADMET`
                  updatedData[idx][colName] = result[col]
                  if (!newColumns.includes(colName)) newColumns.push(colName)
                }
              }
            }
          }
          
          if (admetResults.errors && admetResults.errors.length > 0) {
            console.warn('ADMET metabolism warnings:', admetResults.errors)
          }
        } catch (admetErr) {
          console.error('ADMET metabolism error:', admetErr)
          setError(prev => `${prev || ''}⚠️ ADMET Metabolism calculation failed. Make sure the backend is running.`)
        }
      }

      // ADMET Toxicity properties - call local Python backend with Admetica
      if (calcAdmetToxicity) {
        try {
          const smilesList = updatedData.map(row => String(row[smilesColumn] ?? ''))
          
          const response = await fetch('http://localhost:5050/predict/toxicity', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ smiles: smilesList })
          })
          
          if (!response.ok) {
            throw new Error(`ADMET server error: ${response.statusText}`)
          }
          
          const admetResults = await response.json()
          
          // Toxicity columns
          const toxicityCols = ['hERG', 'LD50']
          
          if (admetResults.results) {
            for (const result of admetResults.results) {
              const idx = result.index
              if (idx >= 0 && idx < updatedData.length) {
                for (const col of toxicityCols) {
                  const colName = `${col}_ADMET`
                  updatedData[idx][colName] = result[col]
                  if (!newColumns.includes(colName)) newColumns.push(colName)
                }
              }
            }
          }
          
          if (admetResults.errors && admetResults.errors.length > 0) {
            console.warn('ADMET toxicity warnings:', admetResults.errors)
          }
        } catch (admetErr) {
          console.error('ADMET toxicity error:', admetErr)
          setError(prev => `${prev || ''}⚠️ ADMET Toxicity calculation failed. Make sure the backend is running.`)
        }
      }

      // Update state with new data and columns
      const allNewColumns = [...new Set(newColumns)]
      const updatedSelectedColumns = [...selectedColumns, ...allNewColumns.filter(c => !selectedColumns.includes(c))]
      const updatedColumns = [...columns, ...allNewColumns.filter(c => !columns.includes(c))]
      
      setData(updatedData)
      setSelectedColumns(updatedSelectedColumns)
      setColumns(updatedColumns)
      
      // Show preview after calculation
      setShowDescriptorPreview(true)

      // Success message
      const calculatedTypes: string[] = []
      if (calcBasic) calculatedTypes.push('Basic 2D Descriptors')
      if (calcAll) calculatedTypes.push('All RDKit 2D Descriptors')
      if (calcMorganFP) calculatedTypes.push('Morgan Fingerprints')
      if (calcAdmetAbsorption) calculatedTypes.push('ADMET Absorption')
      if (calcAdmetMetabolism) calculatedTypes.push('ADMET Metabolism')
      if (calcAdmetToxicity) calculatedTypes.push('ADMET Toxicity')
      
      if (calculatedTypes.length > 0) {
        setError(`✅ Calculated: ${calculatedTypes.join(', ')} for ${data.length} molecules. ${allNewColumns.length} new columns added.`)
      }

    } catch (err) {
      setError(`Error calculating descriptors: ${err}`)
    } finally {
      setIsLoading(false)
    }
  }

  // Download data as CSV (only selected columns)
  const downloadCSV = () => {
    const headers = selectedColumns.join(',')
    const rows = data.map(row => selectedColumns.map(col => row[col] ?? '').join(','))
    const csv = [headers, ...rows].join('\n')
    
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'molecules.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const numericColumns = getNumericColumns()

  // Calculate correlation matrix
  const correlationMatrix = useMemo(() => {
    if (correlationColumns.length < 2 || data.length === 0) return null
    
    const matrix: number[][] = []
    for (let i = 0; i < correlationColumns.length; i++) {
      const row: number[] = []
      for (let j = 0; j < correlationColumns.length; j++) {
        const col1 = correlationColumns[i]
        const col2 = correlationColumns[j]
        
        // Get paired values (both must be numbers)
        const pairs: [number, number][] = []
        data.forEach(d => {
          const v1 = d[col1]
          const v2 = d[col2]
          if (typeof v1 === 'number' && typeof v2 === 'number') {
            pairs.push([v1, v2])
          }
        })
        
        if (pairs.length < 2) {
          row.push(0)
          continue
        }
        
        // Calculate Pearson correlation
        const n = pairs.length
        const sumX = pairs.reduce((a, p) => a + p[0], 0)
        const sumY = pairs.reduce((a, p) => a + p[1], 0)
        const sumXY = pairs.reduce((a, p) => a + p[0] * p[1], 0)
        const sumX2 = pairs.reduce((a, p) => a + p[0] * p[0], 0)
        const sumY2 = pairs.reduce((a, p) => a + p[1] * p[1], 0)
        
        const numerator = n * sumXY - sumX * sumY
        const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY))
        
        const corr = denominator === 0 ? 0 : numerator / denominator
        row.push(corr)
      }
      matrix.push(row)
    }
    return matrix
  }, [correlationColumns, data])

  return (
    <div className="dataframe-wiz">
      {/* Introduction */}
      <section className="intro-section">
        <p>Clean and analyze CSV files containing SMILES and their properties</p>
        <ul>
          <li>• <span className="highlight">View & Clean</span> the DataFrame</li>
          <li>• <span className="highlight">Compute</span> statistics on numerical columns</li>
          <li>• <span className="highlight">Plot</span> histograms, barplots, correlation heatmaps & chemical space</li>
          <li>• <span className="highlight">Visualise</span> 2D molecular structures</li>
          <li>• <span className="highlight">Calculate</span> physchem descriptors, fingerprints & ADMET properties</li>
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
            id="file-upload"
            className="file-input"
          />
          <label htmlFor="file-upload" className="file-label">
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

      {/* Only show rest if data is loaded */}
      {data.length > 0 && (
        <>
          {/* Data Cleaning Section */}
          <section className="section">
            <h3>🧹 Data Cleaning Options</h3>
            
            {smilesColumn ? (
              <>
                {/* Column Selection */}
                <details className="expander">
                  <summary>📋 Select Columns to Keep</summary>
                  <p>Unselect columns you want to remove from the analysis:</p>
                  <div className="column-grid">
                    {columns.map(col => (
                      <label key={col} className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={selectedColumns.includes(col)}
                          onChange={() => toggleColumnSelection(col)}
                          disabled={col === smilesColumn}
                        />
                        {col} {col === smilesColumn && '(SMILES)'}
                      </label>
                    ))}
                  </div>
                </details>

                {/* Cleaning Options */}
                <div className="options-grid">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={removeInvalidSmiles}
                      onChange={(e) => setRemoveInvalidSmiles(e.target.checked)}
                    />
                    Remove invalid SMILES not read by RDKit
                  </label>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={removeDuplicates}
                      onChange={(e) => setRemoveDuplicates(e.target.checked)}
                    />
                    Remove duplicate molecules (InChI)
                  </label>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={keepLargestFragment}
                      onChange={(e) => setKeepLargestFragment(e.target.checked)}
                    />
                    Keep largest fragment (remove salts/ions)
                  </label>
                </div>

                {/* Activity Conversion */}
                <div className="options-grid">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={convertActivity}
                      onChange={(e) => setConvertActivity(e.target.checked)}
                    />
                    Convert activity (nM) to log scale
                  </label>
                  {convertActivity && numericColumns.length > 0 && (
                    <select
                      value={activityColumn}
                      onChange={(e) => setActivityColumn(e.target.value)}
                      className="select"
                    >
                      <option value="">Select activity column (nM)</option>
                      {numericColumns.map(col => (
                        <option key={col} value={col}>{col}</option>
                      ))}
                    </select>
                  )}
                </div>

                <button className="btn btn-primary" onClick={applyDataCleaning}>
                  Apply Cleaning
                </button>
              </>
            ) : (
              <p className="info">No SMILES column found - data cleaning options unavailable</p>
            )}
          </section>

          {/* Dataset Preview */}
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
                    max={data.length}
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
                    {selectedColumns.map(col => {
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
                        {selectedColumns.map(col => (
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

          {/* Statistical Analysis */}
          {numericColumns.length > 0 && (
            <section className="section">
              <h3>📊 Statistical Analysis</h3>
              
              {/* NaN Analysis */}
              <details className="expander">
                <summary>NaN Analysis</summary>
                <div className="table-container">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Column</th>
                        <th>NaN Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedColumns.map(col => (
                        <tr key={col}>
                          <td>{col}</td>
                          <td>{data.filter(row => row[col] === null || row[col] === '').length}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>

              {/* Descriptive Statistics */}
              <details className="expander" open>
                <summary>Descriptive Statistics</summary>
                <div className="table-container">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Statistic</th>
                        {numericColumns.map(col => (
                          <th key={col}>{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {['count', 'mean', 'std', 'min', '25%', '50%', '75%', 'max'].map(stat => (
                        <tr key={stat}>
                          <td><strong>{stat}</strong></td>
                          {numericColumns.map(col => {
                            const values = data
                              .map(row => row[col])
                              .filter(v => typeof v === 'number') as number[]
                            let value: number | string = '-'
                            
                            if (values.length > 0) {
                              const sorted = [...values].sort((a, b) => a - b)
                              switch (stat) {
                                case 'count':
                                  value = values.length
                                  break
                                case 'mean':
                                  value = (values.reduce((a, b) => a + b, 0) / values.length).toFixed(2)
                                  break
                                case 'std':
                                  const mean = values.reduce((a, b) => a + b, 0) / values.length
                                  value = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length).toFixed(2)
                                  break
                                case 'min':
                                  value = sorted[0].toFixed(2)
                                  break
                                case 'max':
                                  value = sorted[sorted.length - 1].toFixed(2)
                                  break
                                case '25%':
                                  value = sorted[Math.floor(sorted.length * 0.25)].toFixed(2)
                                  break
                                case '50%':
                                  value = sorted[Math.floor(sorted.length * 0.5)].toFixed(2)
                                  break
                                case '75%':
                                  value = sorted[Math.floor(sorted.length * 0.75)].toFixed(2)
                                  break
                              }
                            }
                            return <td key={col}>{value}</td>
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </section>
          )}

          {/* Visualizations */}
          {numericColumns.length > 0 && (
            <section className="section">
              <h3>📈 Visualisations</h3>
              
              {/* Multi-Histogram */}
              {numericColumns.length > 1 && (
                <details className="expander">
                  <summary>Multi-Histogram Plot</summary>
                  <div className="form-group">
                    <label>Select columns:</label>
                    <div className="column-grid">
                      {numericColumns.map(col => (
                        <label key={col} className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={selectedHistCols.includes(col)}
                            onChange={() => {
                              setSelectedHistCols(prev =>
                                prev.includes(col)
                                  ? prev.filter(c => c !== col)
                                  : [...prev, col]
                              )
                            }}
                          />
                          {col}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="options-row">
                    <label>
                      Bins: {histBins}
                      <input
                        type="range"
                        min={5}
                        max={100}
                        value={histBins}
                        onChange={(e) => setHistBins(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      Color:
                      <input
                        type="color"
                        value={histColor}
                        onChange={(e) => setHistColor(e.target.value)}
                      />
                    </label>
                    <label>
                      Columns: {histColumns}
                      <input
                        type="range"
                        min={1}
                        max={4}
                        value={histColumns}
                        onChange={(e) => setHistColumns(Number(e.target.value))}
                      />
                    </label>
                  </div>
                  {selectedHistCols.length > 0 && (
                    <div className="multi-hist-grid" style={{ 
                      display: 'grid', 
                      gridTemplateColumns: `repeat(${histColumns}, 1fr)`, 
                      gap: '1rem' 
                    }}>
                      {selectedHistCols.map(col => {
                        const values = data
                          .map(row => row[col])
                          .filter(v => typeof v === 'number') as number[]
                        return (
                          <Plot
                            key={col}
                            data={[{
                              x: values,
                              type: 'histogram',
                              nbinx: histBins,
                              marker: { color: histColor, line: { color: isDarkMode ? '#555' : 'black', width: 1 } }
                            } as any]}  
                            layout={{                              title: { text: col, font: { size: 14, color: plotFontColor } },
                              xaxis: { title: { text: col }, color: plotFontColor, tickfont: { color: plotFontColor } },
                              yaxis: { title: { text: 'Frequency' }, color: plotFontColor, tickfont: { color: plotFontColor } },
                              margin: { t: 40, r: 20, b: 50, l: 50 },
                              height: 300,
                              paper_bgcolor: 'transparent',
                              plot_bgcolor: 'transparent',
                              font: { color: plotFontColor }
                            } as any}
                            config={{ responsive: true, displayModeBar: false }}
                            style={{ width: '100%' }}
                          />
                        )
                      })}
                    </div>
                  )}
                </details>
              )}

              {/* Single Column Plot */}
              <details className="expander">
                <summary>Single Column Plot</summary>
                <div className="options-row">
                    <label>Plot type:</label>
                  <select
                    value={singlePlotType}
                    onChange={(e) => setSinglePlotType(e.target.value as 'histogram' | 'barplot')}
                    className="select"
                  >
                    <option value="histogram">Histogram</option>
                    <option value="barplot">Bar Plot</option>
                  </select>
                  <select
                    value={singlePlotColumn}
                    onChange={(e) => setSinglePlotColumn(e.target.value)}
                    className="select"
                  >
                    {numericColumns.map(col => (
                      <option key={col} value={col}>{col}</option>
                    ))}
                  </select>
                </div>
                <div className="options-row">
                  <label>
                    Bins: {singlePlotBins}
                    <input
                      type="range"
                      min={5}
                      max={100}
                      value={singlePlotBins}
                      onChange={(e) => setSinglePlotBins(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    Color:
                    <input
                      type="color"
                      value={singlePlotColor}
                      onChange={(e) => setSinglePlotColor(e.target.value)}
                    />
                  </label>
                </div>
                {singlePlotColumn && (
                  <Plot
                    data={[{
                      x: data.map(row => row[singlePlotColumn]).filter(v => typeof v === 'number') as number[],
                      type: 'histogram',
                      nbinx: singlePlotBins,
                      marker: { 
                        color: singlePlotColor, 
                        line: { color: isDarkMode ? '#555' : 'black', width: 1 } 
                      }
                    } as any]}
                    layout={{
                      title: { text: `${singlePlotType === 'histogram' ? 'Histogram' : 'Bar Plot'} of ${singlePlotColumn}`, font: { color: plotFontColor } },
                      xaxis: { title: { text: singlePlotColumn }, color: plotFontColor, tickfont: { color: plotFontColor } },
                      yaxis: { title: { text: singlePlotType === 'histogram' ? 'Frequency' : 'Count' }, color: plotFontColor, tickfont: { color: plotFontColor } },
                      bargap: singlePlotType === 'barplot' ? 0.1 : 0,
                      margin: { t: 50, r: 30, b: 60, l: 60 },
                      height: 400,
                      paper_bgcolor: 'transparent',
                      plot_bgcolor: 'transparent',
                      font: { color: plotFontColor }
                    } as any}
                    config={{ responsive: true }}
                    style={{ width: '100%' }}
                  />
                )}
              </details>

              {/* Correlation Heatmap */}
              {numericColumns.length >= 2 && (
                <details className="expander">
                  <summary>Correlation Heatmap</summary>
                  <p>Choose which numeric columns to include in the correlation heatmap.</p>
                  <div className="column-grid">
                    {numericColumns.map(col => (
                      <label key={col} className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={correlationColumns.includes(col)}
                          onChange={() => {
                            setCorrelationColumns(prev =>
                              prev.includes(col)
                                ? prev.filter(c => c !== col)
                                : [...prev, col]
                            )
                          }}
                        />
                        {col}
                      </label>
                    ))}
                  </div>
                  {correlationMatrix && correlationColumns.length >= 2 && (
                    <Plot
                      data={[{
                        z: correlationMatrix,
                        x: correlationColumns,
                        y: correlationColumns,
                        type: 'heatmap',
                        colorscale: 'RdBu',
                        zmin: -1,
                        zmax: 1,
                        text: correlationMatrix.flat().map(val => val.toFixed(2)),
                        texttemplate: '%{text}',
                        textfont: { size: 10, color: plotFontColor },
                        hovertemplate: '%{x} vs %{y}: %{z:.2f}<extra></extra>'
                      } as any]}
                      layout={{
                        title: { text: 'Correlation Matrix', font: { color: plotFontColor } },
                        xaxis: { tickangle: -45, color: plotFontColor, tickfont: { color: plotFontColor } },
                        yaxis: { autorange: 'reversed', color: plotFontColor, tickfont: { color: plotFontColor } },
                        margin: { t: 50, r: 50, b: 120, l: 120 },
                        height: 500,
                        paper_bgcolor: 'transparent',
                        plot_bgcolor: 'transparent',
                        font: { color: plotFontColor }
                      }}
                      config={{ responsive: true }}
                      style={{ width: '100%' }}
                    />
                  )}
                </details>
              )}

              {/* Interactive Scatter */}
              {numericColumns.length >= 2 && (
                <details className="expander">
                  <summary>Interactive Scatter Plot</summary>
                  <div className="options-row">
                    <label>
                      X-axis:
                      <select
                        value={scatterX}
                        onChange={(e) => setScatterX(e.target.value)}
                        className="select"
                      >
                        {numericColumns.map(col => (
                          <option key={col} value={col}>{col}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Y-axis:
                      <select
                        value={scatterY}
                        onChange={(e) => setScatterY(e.target.value)}
                        className="select"
                      >
                        {numericColumns.map(col => (
                          <option key={col} value={col}>{col}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Color by:
                      <select
                        value={scatterColor}
                        onChange={(e) => setScatterColor(e.target.value)}
                        className="select"
                      >
                        {numericColumns.map(col => (
                          <option key={col} value={col}>{col}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {scatterX && scatterY && (
                    <Plot
                      data={[{
                        x: data.map(row => row[scatterX]).filter(v => typeof v === 'number') as number[],
                        y: data.map(row => row[scatterY]).filter(v => typeof v === 'number') as number[],
                        mode: 'markers',
                        type: 'scatter',
                        marker: {
                          color: scatterColor ? data.map(row => row[scatterColor]).filter(v => typeof v === 'number') as number[] : '#646cff',
                          colorscale: 'Viridis',
                          showscale: !!scatterColor,
                          colorbar: scatterColor ? { 
                            title: { text: scatterColor, font: { color: plotFontColor } }, 
                            tickfont: { color: plotFontColor }
                          } : undefined,
                          size: 8,
                          opacity: 0.7
                        },  
                        text: data.map((row, i) => `Index: ${i}<br>${scatterX}: ${row[scatterX]}<br>${scatterY}: ${row[scatterY]}${scatterColor ? `<br>${scatterColor}: ${row[scatterColor]}` : ''}`),
                        hoverinfo: 'text'
                      }]}
                      layout={{
                        title: { text: `${scatterY} vs ${scatterX}`, font: { color: plotFontColor } },
                        xaxis: { title: { text: scatterX }, color: plotFontColor, tickfont: { color: plotFontColor } },
                        yaxis: { title: { text: scatterY }, color: plotFontColor, tickfont: { color: plotFontColor } },
                        margin: { t: 50, r: 80, b: 60, l: 60 },
                        height: 500,
                        hovermode: 'closest',
                        paper_bgcolor: 'transparent',
                        plot_bgcolor: 'transparent',
                        font: { color: plotFontColor }
                      } as any}
                      config={{ responsive: true }}
                      style={{ width: '100%' }}
                    />
                  )}
                </details>
              )}

              {/* Chemical Space Visualization */}
              {smilesColumn && (
                <details className="expander">
                  <summary>Chemical Space</summary>
                  <p>Visualize the chemical space of your molecules using fingerprint-based dimensionality reduction (t-SNE).</p>
                  
                  <div className="options-row">
                    <label>
                      Fingerprint Type:
                      <select
                        value={chemSpaceFpType}
                        onChange={(e) => setChemSpaceFpType(e.target.value as 'morgan' | 'rdkit' | 'maccs')}
                        className="select"
                      >
                        <option value="morgan">Morgan (ECFP)</option>
                        <option value="rdkit">RDKit</option>
                        <option value="maccs">MACCS Keys</option>
                      </select>
                    </label>
                    {chemSpaceFpType !== 'maccs' && (
                      <label>
                        Radius: {chemSpaceRadius}
                        <input
                          type="range"
                          min={1}
                          max={4}
                          value={chemSpaceRadius}
                          onChange={(e) => setChemSpaceRadius(Number(e.target.value))}
                        />
                      </label>
                    )}
                    <label>
                      Color by:
                      <select
                        value={chemSpaceColorBy}
                        onChange={(e) => setChemSpaceColorBy(e.target.value)}
                        className="select"
                      >
                        <option value="index">Index</option>
                        {numericColumns.map(col => (
                          <option key={col} value={col}>{col}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="btn btn-primary"
                      onClick={async () => {
                        if (!smilesColumn || !rdkitReady) return
                        
                        setIsCalculatingChemSpace(true)
                        setChemSpaceProgress({ step: 'Initializing...', percent: 0 })
                        setError(null)
                        
                        // Helper to yield control to UI
                        const yieldToUI = () => new Promise(resolve => setTimeout(resolve, 0))
                        
                        try {
                          const RDKit = (window as any).RDKit
                          if (!RDKit) throw new Error('RDKit not loaded')
                          
                          // Step 1: Calculate fingerprints for all molecules
                          setChemSpaceProgress({ step: 'Calculating fingerprints...', percent: 5 })
                          await yieldToUI()
                          
                          const fingerprints: number[][] = []
                          const validIndices: number[] = []
                          const validSmiles: string[] = []
                          
                          // Check which fingerprint methods are available
                          const testMol = RDKit.get_mol('CCO')
                          let fpTestResult: string | null = null
                          if (testMol) {
                            try {
                              fpTestResult = testMol.get_morgan_fp(JSON.stringify({ radius: 2, nBits: 2048 }))
                              console.log('Test fingerprint result:', fpTestResult ? `length=${fpTestResult.length}, first 50 chars: ${fpTestResult.substring(0, 50)}` : 'null')
                            } catch (e) {
                              console.error('Test fingerprint failed:', e)
                            }
                            testMol.delete()
                          }
                          
                          for (let i = 0; i < data.length; i++) {
                            // Yield every 50 molecules to update UI
                            if (i % 50 === 0) {
                              const fpProgress = Math.round((i / data.length) * 25)
                              setChemSpaceProgress({ step: `Calculating fingerprints (${i}/${data.length})...`, percent: 5 + fpProgress })
                              await yieldToUI()
                            }
                            
                            const smiles = String(data[i][smilesColumn] ?? '')
                            if (!smiles) continue
                            
                            const mol = RDKit.get_mol(smiles)
                            if (!mol) {
                              if (i < 5) console.warn(`Could not parse SMILES at index ${i}: ${smiles.substring(0, 50)}`)
                              continue
                            }
                            
                            try {
                              // RDKit.js MinimalLib fingerprint - use JSON options format
                              let fpString: string = ''
                              
                              if (chemSpaceFpType === 'morgan') {
                                fpString = mol.get_morgan_fp(JSON.stringify({ radius: chemSpaceRadius, nBits: 2048 }))
                              } else if (chemSpaceFpType === 'rdkit') {
                                // RDKit pattern fingerprint
                                fpString = mol.get_pattern_fp()
                              } else if (chemSpaceFpType === 'maccs') {
                                // MACCS keys
                                fpString = mol.get_maccs_fp()
                              }
                              
                              if (fpString && fpString.length > 0) {
                                // The fingerprint could be a binary string of 0s and 1s
                                // or a different format - let's handle both
                                let fpArray: number[]
                                
                                if (/^[01]+$/.test(fpString)) {
                                  // It's a binary string
                                  fpArray = fpString.split('').map(Number)
                                } else {
                                  // It might be hex or another format - convert to binary
                                  // For hex: each char is 4 bits
                                  if (/^[0-9a-fA-F]+$/.test(fpString)) {
                                    fpArray = []
                                    for (const char of fpString) {
                                      const nibble = parseInt(char, 16)
                                      fpArray.push((nibble >> 3) & 1)
                                      fpArray.push((nibble >> 2) & 1)
                                      fpArray.push((nibble >> 1) & 1)
                                      fpArray.push(nibble & 1)
                                    }
                                  } else {
                                    // Unknown format - try to use char codes
                                    console.warn(`Unknown fingerprint format for molecule ${i}:`, fpString.substring(0, 20))
                                    fpArray = fpString.split('').map(c => c === '1' ? 1 : 0)
                                  }
                                }
                                
                                if (fpArray.length > 0) {
                                  fingerprints.push(fpArray)
                                  validIndices.push(i)
                                  validSmiles.push(smiles)
                                  
                                  // Log first successful fingerprint
                                  if (fingerprints.length === 1) {
                                    console.log(`First fingerprint: length=${fpArray.length}, bits set=${fpArray.filter(v => v === 1).length}`)
                                  }
                                }
                              } else if (i < 5) {
                                console.warn(`Empty fingerprint for molecule ${i}`)
                              }
                            } catch (e) {
                              if (i < 5) console.warn(`Failed to calculate fingerprint for molecule ${i}:`, e)
                            } finally {
                              mol.delete()
                            }
                          }
                          
                          console.log(`Fingerprint calculation complete: ${fingerprints.length} valid out of ${data.length} molecules`)
                          
                          if (fingerprints.length < 3) {
                            throw new Error(`Need at least 3 valid molecules for chemical space visualization. Only got ${fingerprints.length} valid fingerprints from ${data.length} molecules. Check browser console for details.`)
                          }
                          
                          console.log(`Processing ${fingerprints.length} molecules with ${fingerprints[0].length}-bit fingerprints`)
                          
                          // Step 2: Compute pairwise Tanimoto distances
                          setChemSpaceProgress({ step: 'Computing molecular distances...', percent: 35 })
                          await yieldToUI()
                          
                          const n = fingerprints.length
                          
                          // Compute Tanimoto distance matrix (1 - similarity)
                          const D: number[][] = []
                          for (let i = 0; i < n; i++) {
                            D[i] = []
                            for (let j = 0; j < n; j++) {
                              if (i === j) {
                                D[i][j] = 0
                              } else if (j < i) {
                                D[i][j] = D[j][i]
                              } else {
                                // Tanimoto similarity for bit vectors
                                let andCount = 0
                                let orCount = 0
                                for (let k = 0; k < fingerprints[i].length; k++) {
                                  if (fingerprints[i][k] === 1 && fingerprints[j][k] === 1) andCount++
                                  if (fingerprints[i][k] === 1 || fingerprints[j][k] === 1) orCount++
                                }
                                const similarity = orCount > 0 ? andCount / orCount : 0
                                D[i][j] = 1 - similarity // Convert to distance
                              }
                            }
                            
                            // Update progress
                            if (i % 20 === 0) {
                              const distProgress = Math.round((i / n) * 15)
                              setChemSpaceProgress({ step: `Computing distances (${i}/${n})...`, percent: 35 + distProgress })
                              await yieldToUI()
                            }
                          }
                          
                          // Step 3: t-SNE projection to 2D
                          setChemSpaceProgress({ step: 'Running t-SNE...', percent: 55 })
                          await yieldToUI()
                          
                          const perplexity = Math.min(30, Math.max(5, Math.floor(n / 3)))
                          const iterations = 500
                          const learningRate = 100
                          const epsilon = 1e-8
                          
                          // Initialize Y with small random values
                          let Y: number[][] = []
                          for (let i = 0; i < n; i++) {
                            Y.push([(Math.random() - 0.5) * 0.01, (Math.random() - 0.5) * 0.01])
                          }
                          
                          // Compute P matrix (joint probabilities in high-dim space)
                          setChemSpaceProgress({ step: 't-SNE: Computing probabilities...', percent: 58 })
                          await yieldToUI()
                          
                          const P: number[][] = new Array(n).fill(null).map(() => new Array(n).fill(0))
                          const beta: number[] = new Array(n).fill(1) // precision = 1/sigma^2
                          const logPerp = Math.log(perplexity)
                          
                          // For each point, find sigma via binary search
                          for (let i = 0; i < n; i++) {
                            let betaMin = -Infinity
                            let betaMax = Infinity
                            let currentBeta = 1
                            
                            for (let iter = 0; iter < 50; iter++) {
                              // Compute P_i|j with current beta
                              let sumP = 0
                              const pRow: number[] = []
                              for (let j = 0; j < n; j++) {
                                if (i === j) {
                                  pRow.push(0)
                                } else {
                                  const p = Math.exp(-D[i][j] * D[i][j] * currentBeta)
                                  pRow.push(p)
                                  sumP += p
                                }
                              }
                              
                              // Normalize and compute entropy
                              let H = 0
                              for (let j = 0; j < n; j++) {
                                if (i !== j && sumP > 0) {
                                  pRow[j] /= sumP
                                  if (pRow[j] > epsilon) {
                                    H -= pRow[j] * Math.log(pRow[j])
                                  }
                                }
                              }
                              
                              // Check if entropy is close to target
                              const Hdiff = H - logPerp
                              if (Math.abs(Hdiff) < 1e-5) {
                                for (let j = 0; j < n; j++) P[i][j] = pRow[j]
                                break
                              }
                              
                              // Binary search
                              if (Hdiff > 0) {
                                betaMin = currentBeta
                                currentBeta = betaMax === Infinity ? currentBeta * 2 : (currentBeta + betaMax) / 2
                              } else {
                                betaMax = currentBeta
                                currentBeta = betaMin === -Infinity ? currentBeta / 2 : (currentBeta + betaMin) / 2
                              }
                              
                              if (iter === 49) {
                                for (let j = 0; j < n; j++) P[i][j] = pRow[j]
                              }
                            }
                            beta[i] = currentBeta
                          }
                          
                          // Symmetrize P: P_ij = (P_i|j + P_j|i) / 2n
                          for (let i = 0; i < n; i++) {
                            for (let j = i + 1; j < n; j++) {
                              const pij = (P[i][j] + P[j][i]) / (2 * n)
                              P[i][j] = Math.max(pij, epsilon)
                              P[j][i] = Math.max(pij, epsilon)
                            }
                          }
                          
                          // Early exaggeration
                          for (let i = 0; i < n; i++) {
                            for (let j = 0; j < n; j++) {
                              P[i][j] *= 4
                            }
                          }
                          
                          // Gradient descent
                          setChemSpaceProgress({ step: 't-SNE: Optimizing layout...', percent: 65 })
                          await yieldToUI()
                          
                          let gains: number[][] = Y.map(() => [1, 1])
                          let yVel: number[][] = Y.map(() => [0, 0])
                          
                          for (let iter = 0; iter < iterations; iter++) {
                            // Progress update
                            if (iter % 25 === 0) {
                              const tsneProgress = Math.round((iter / iterations) * 30)
                              setChemSpaceProgress({ step: `t-SNE iteration ${iter}/${iterations}...`, percent: 65 + tsneProgress })
                              await yieldToUI()
                            }
                            
                            // Remove early exaggeration after 100 iterations
                            if (iter === 100) {
                              for (let i = 0; i < n; i++) {
                                for (let j = 0; j < n; j++) {
                                  P[i][j] /= 4
                                }
                              }
                            }
                            
                            // Compute Q matrix (Student t-distribution in low-dim)
                            let sumQ = 0
                            const Q: number[][] = new Array(n).fill(null).map(() => new Array(n).fill(0))
                            
                            for (let i = 0; i < n; i++) {
                              for (let j = i + 1; j < n; j++) {
                                const dx = Y[i][0] - Y[j][0]
                                const dy = Y[i][1] - Y[j][1]
                                const dist2 = dx * dx + dy * dy
                                const q = 1 / (1 + dist2)
                                Q[i][j] = q
                                Q[j][i] = q
                                sumQ += 2 * q
                              }
                            }
                            
                            // Normalize Q
                            for (let i = 0; i < n; i++) {
                              for (let j = 0; j < n; j++) {
                                Q[i][j] = Math.max(Q[i][j] / sumQ, epsilon)
                              }
                            }
                            
                            // Compute gradients
                            const grad: number[][] = Y.map(() => [0, 0])
                            for (let i = 0; i < n; i++) {
                              for (let j = 0; j < n; j++) {
                                if (i !== j) {
                                  const dx = Y[i][0] - Y[j][0]
                                  const dy = Y[i][1] - Y[j][1]
                                  const dist2 = dx * dx + dy * dy
                                  const mult = 4 * (P[i][j] - Q[i][j]) / (1 + dist2)
                                  grad[i][0] += mult * dx
                                  grad[i][1] += mult * dy
                                }
                              }
                            }
                            
                            // Update with momentum and adaptive gains
                            const momentum = iter < 250 ? 0.5 : 0.8
                            
                            for (let i = 0; i < n; i++) {
                              for (let d = 0; d < 2; d++) {
                                // Update gains
                                const sameSign = (grad[i][d] > 0) === (yVel[i][d] > 0)
                                gains[i][d] = sameSign ? gains[i][d] * 0.8 : gains[i][d] + 0.2
                                gains[i][d] = Math.max(gains[i][d], 0.1)
                                
                                // Update velocity
                                yVel[i][d] = momentum * yVel[i][d] - learningRate * gains[i][d] * grad[i][d]
                                
                                // Update position
                                Y[i][d] += yVel[i][d]
                              }
                            }
                            
                            // Center the solution
                            let meanX = 0, meanY = 0
                            for (let i = 0; i < n; i++) {
                              meanX += Y[i][0]
                              meanY += Y[i][1]
                            }
                            meanX /= n
                            meanY /= n
                            for (let i = 0; i < n; i++) {
                              Y[i][0] -= meanX
                              Y[i][1] -= meanY
                            }
                          }
                          
                          // Validate results
                          const hasNaN = Y.some(coord => isNaN(coord[0]) || isNaN(coord[1]) || !isFinite(coord[0]) || !isFinite(coord[1]))
                          if (hasNaN) {
                            console.warn('t-SNE produced invalid values, using PCA fallback')
                            // Simple PCA fallback using random projection
                            for (let i = 0; i < n; i++) {
                              let x = 0, y = 0
                              for (let j = 0; j < Math.min(100, fingerprints[i].length); j++) {
                                x += fingerprints[i][j] * Math.cos(j * 0.1)
                                y += fingerprints[i][j] * Math.sin(j * 0.1)
                              }
                              Y[i] = [x, y]
                            }
                          }
                          
                          console.log('t-SNE completed, sample Y values:', Y.slice(0, 3))
                          
                          setChemSpaceProgress({ step: 'Finalizing results...', percent: 98 })
                          await yieldToUI()
                          
                          // Store results
                          const results = Y.map((coords, i) => ({
                            x: coords[0],
                            y: coords[1],
                            smiles: validSmiles[i],
                            index: validIndices[i]
                          }))
                          
                          console.log('Results prepared:', results.length, 'molecules')
                          console.log('Sample results:', results.slice(0, 3))
                          
                          setChemSpaceData(results)
                          
                          // Also add to dataframe
                          const updatedData = [...data]
                          results.forEach(r => {
                            updatedData[r.index]['tsne_x'] = r.x
                            updatedData[r.index]['tsne_y'] = r.y
                          })
                          setData(updatedData)
                          
                          // Add columns if not present
                          if (!columns.includes('tsne_x')) {
                            setColumns(prev => [...prev, 'tsne_x', 'tsne_y'])
                            setSelectedColumns(prev => [...prev, 'tsne_x', 'tsne_y'])
                          }
                          
                          setChemSpaceProgress({ step: 'Complete!', percent: 100 })
                          
                        } catch (err) {
                          console.error('Chemical space error:', err)
                          setError(`Error calculating chemical space: ${err}`)
                        } finally {
                          setIsCalculatingChemSpace(false)
                        }
                      }}
                      disabled={isCalculatingChemSpace || !rdkitReady}
                    >
                      {isCalculatingChemSpace ? 'Calculating...' : '🚀 Visualise Chemical Space'}
                    </button>
                  </div>
                  
                  {isCalculatingChemSpace && (
                    <div className="loading-container">
                      <div className="progress-section">
                        <p className="progress-status">⏳ {chemSpaceProgress.step}</p>
                        <div className="progress-bar-container">
                          <div 
                            className="progress-bar-fill" 
                            style={{ width: `${chemSpaceProgress.percent}%` }}
                          />
                        </div>
                        <p className="progress-percent">{chemSpaceProgress.percent}%</p>
                      </div>
                    </div>
                  )}
                  
                  {chemSpaceData.length > 0 && (
                    <div className="chemical-space-plot">
                      <Plot
                        data={[{
                          x: chemSpaceData.map(d => d.x),
                          y: chemSpaceData.map(d => d.y),
                          mode: 'markers',
                          type: 'scatter',
                          marker: {
                            color: chemSpaceColorBy === 'index' 
                              ? chemSpaceData.map(d => d.index)
                              : chemSpaceData.map(d => {
                                  const row = data[d.index]
                                  const val = row ? row[chemSpaceColorBy] : null
                                  return typeof val === 'number' ? val : null
                                }),
                            colorscale: 'Viridis' as any,
                            size: 8,
                            opacity: 0.7,
                            showscale: true,
                            colorbar: { 
                              title: { 
                                text: chemSpaceColorBy === 'index' ? 'Index' : chemSpaceColorBy, 
                                font: { color: plotFontColor }
                              }, 
                              tickfont: { color: plotFontColor }
                            }
                          },
                          customdata: chemSpaceData.map(d => {
                            const row = data[d.index]
                            const colorVal = chemSpaceColorBy === 'index' ? d.index : (row ? row[chemSpaceColorBy] : 'N/A')
                            return [d.smiles, d.index, colorVal]
                          }),
                          hovertemplate: `Index: %{customdata[1]}<br>${chemSpaceColorBy}: %{customdata[2]}<br>t-SNE X: %{x:.2f}<br>t-SNE Y: %{y:.2f}<extra></extra>`
                        }]}
                        layout={{
                          title: { text: `Chemical Space (${chemSpaceFpType.toUpperCase()} Fingerprints + t-SNE)`, font: { color: plotFontColor } },
                          xaxis: { title: { text: 't-SNE 1' }, color: plotFontColor, tickfont: { color: plotFontColor } },
                          yaxis: { title: { text: 't-SNE 2' }, color: plotFontColor, tickfont: { color: plotFontColor } },
                          margin: { t: 50, r: 80, b: 60, l: 60 },
                          height: 550,
                          hovermode: 'closest',
                          paper_bgcolor: 'transparent',
                          plot_bgcolor: 'transparent',
                          font: { color: plotFontColor }
                        } as any}
                        config={{ responsive: true }}
                        style={{ width: '100%' }}
                        onHover={(event: any) => {
                          if (event.points && event.points.length > 0) {
                            const point = event.points[0]
                            const customdata = point.customdata as [string, number]
                            setHoveredMolecule({
                              smiles: customdata[0],
                              index: customdata[1],
                              x: point.x,
                              y: point.y
                            })
                          }
                        }}
                        onUnhover={() => setHoveredMolecule(null)}
                      />
                      
                      {/* Molecule hover tooltip */}
                      {hoveredMolecule && (
                        <div className="molecule-hover-tooltip">
                          <div className="tooltip-header">Molecule #{hoveredMolecule.index + 1}</div>
                          <MoleculeRenderer 
                            smiles={hoveredMolecule.smiles} 
                            width={200} 
                            height={150} 
                          />
                          <div className="tooltip-smiles" title={hoveredMolecule.smiles}>
                            {hoveredMolecule.smiles.length > 40 
                              ? hoveredMolecule.smiles.substring(0, 40) + '...' 
                              : hoveredMolecule.smiles}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </details>
              )}
            </section>
          )}

          {/* 2D Molecule Visualization */}
          {smilesColumn && (
            <section className="section">
              <h3>🧬 2D Molecule Visualisation</h3>
              
              {/* Parallel Coordinates Filter */}
              {Object.keys(moleculeFilters).length > 0 && (
                <>
                  <p>💡 <strong>Filter molecules by dragging on the axes below</strong></p>
                  <div className="parallel-coords-container">
                    <Plot
                      data={[{
                        type: 'parcoords',
                        line: {
                          color: data.map((_, i) => i),
                          colorscale: 'Viridis'
                        },
                        dimensions: Object.entries(moleculeFilters).map(([col, filter]) => ({
                          label: col,
                          values: data.map(row => typeof row[col] === 'number' ? row[col] : null),
                          range: [filter.min, filter.max],
                          constraintrange: [filter.currentMin, filter.currentMax],
                        })),
                        unselected: {
                          line: {
                            color: 'lightgray',
                            opacity: 0.3
                          }
                        }
                      } as any]}
                      layout={{
                        margin: { t: 80, r: 40, b: 40, l: 40 },
                        height: 350,
                        paper_bgcolor: 'transparent',
                        font: {
                          color: plotFontColor
                        }
                      }}
                      config={{ responsive: true }}
                      style={{ 
                        width: '100%',
                        minWidth: Object.keys(moleculeFilters).length > 5 
                          ? `${Object.keys(moleculeFilters).length * 120}px` 
                          : '100%'
                      }}
                      onRestyle={(eventData: any) => {
                        // Handle constraint range changes from user interaction
                        if (eventData && eventData[0]) {
                          const updates = eventData[0];
                          Object.keys(updates).forEach(key => {
                            // Key format: "dimensions[0].constraintrange"
                            const match = key.match(/dimensions\[(\d+)\]\.constraintrange/);
                            if (match) {
                              const dimIndex = parseInt(match[1]);
                              const colName = Object.keys(moleculeFilters)[dimIndex];
                              const range = updates[key];
                              if (colName && range) {
                                if (range === null || range.length === 0) {
                                  // Reset to full range
                                  const filter = moleculeFilters[colName];
                                  setMoleculeFilters(prev => ({
                                    ...prev,
                                    [colName]: {
                                      ...prev[colName],
                                      currentMin: filter.min,
                                      currentMax: filter.max
                                    }
                                  }));
                                } else if (Array.isArray(range[0])) {
                                  // Multiple ranges - take the first one
                                  setMoleculeFilters(prev => ({
                                    ...prev,
                                    [colName]: {
                                      ...prev[colName],
                                      currentMin: range[0][0],
                                      currentMax: range[0][1]
                                    }
                                  }));
                                } else {
                                  setMoleculeFilters(prev => ({
                                    ...prev,
                                    [colName]: {
                                      ...prev[colName],
                                      currentMin: range[0],
                                      currentMax: range[1]
                                    }
                                  }));
                                }
                              }
                            }
                          });
                        }
                      }}
                    />
                  </div>
                  <p className="info">
                    📊 <strong>Remaining molecules after filtering:</strong> {getFilteredData().length} / {data.length}
                  </p>
                </>
              )}

              {/* Display Options */}
              <div className="radio-group">
                <label>Display options:</label>
                <label className="radio-label">
                  <input
                    type="radio"
                    checked={!showAllMolecules}
                    onChange={() => setShowAllMolecules(false)}
                  />
                  Show filtered molecules
                </label>
                <label className="radio-label">
                  <input
                    type="radio"
                    checked={showAllMolecules}
                    onChange={() => setShowAllMolecules(true)}
                  />
                  Show all molecules (ignore filters)
                </label>
              </div>

              {/* Legend Columns */}
              <div className="form-group">
                <label>Choose columns to display as legends:</label>
                <div className="column-grid">
                  {selectedColumns.filter(col => col !== 'mol').map(col => (
                    <label key={col} className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={legendColumns.includes(col)}
                        onChange={() => {
                          setLegendColumns(prev =>
                            prev.includes(col)
                              ? prev.filter(c => c !== col)
                              : [...prev, col]
                          )
                        }}
                      />
                      {col}
                    </label>
                  ))}
                </div>
              </div>

              {/* Sorting and Substructure Filter - Side by Side */}
              <div className="filter-row">
                {/* Sorting Controls */}
                <div className="form-group">
                  <label>Sort molecules by:</label>
                  <div className="sort-controls">
                    <select
                      className="select"
                      value={sortColumn}
                      onChange={(e) => setSortColumn(e.target.value)}
                    >
                      <option value="">No sorting</option>
                      {selectedColumns.filter(col => col !== 'mol').map(col => (
                        <option key={col} value={col}>{col}</option>
                      ))}
                    </select>
                    <div className="sort-direction">
                      <label className="radio-label">
                        <input
                          type="radio"
                          checked={sortDirection === 'asc'}
                          onChange={() => setSortDirection('asc')}
                          disabled={!sortColumn}
                        />
                        Ascending ↑
                      </label>
                      <label className="radio-label">
                        <input
                          type="radio"
                          checked={sortDirection === 'desc'}
                          onChange={() => setSortDirection('desc')}
                          disabled={!sortColumn}
                        />
                        Descending ↓
                      </label>
                    </div>
                  </div>
                </div>

                {/* Substructure Filter */}
                <div className="form-group">
                  <label>🔍 Substructure filter (SMILES or SMARTS):</label>
                  <div className="substructure-search">
                    <input
                      type="text"
                      className="text-input"
                      placeholder="e.g., c1ccccc1 for benzene"
                      value={substructureQuery}
                      onChange={(e) => setSubstructureQuery(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && performSubstructureSearch()}
                    />
                    <button
                      className="btn btn-primary"
                      onClick={performSubstructureSearch}
                      disabled={!substructureQuery || isSearchingSubstructure || !rdkitReady}
                    >
                      {isSearchingSubstructure ? 'Searching...' : 'Search'}
                    </button>
                    {substructureQuery && (
                      <button
                        className="btn btn-secondary"
                        onClick={clearSubstructureSearch}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {substructureQuery && substructureMatches.size > 0 && (
                    <p className="info">
                      🎯 Found {substructureMatches.size} molecules matching
                    </p>
                  )}
                </div>
              </div>

              {/* Pagination Controls */}
              {(() => {
                const filteredData = getSortedFilteredData();
                const totalPages = Math.ceil(filteredData.length / moleculesPerPage);
                const startIdx = (currentPage - 1) * moleculesPerPage;
                const endIdx = startIdx + moleculesPerPage;
                const paginatedData = filteredData.slice(startIdx, endIdx);
                
                const renderPagination = () => {
                  if (totalPages <= 1) return null;
                  
                  const pages: (number | string)[] = [];
                  
                  // Always show first page
                  pages.push(1);
                  
                  // Show ellipsis if needed
                  if (currentPage > 3) {
                    pages.push('...');
                  }
                  
                  // Show pages around current page
                  for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
                    if (!pages.includes(i)) {
                      pages.push(i);
                    }
                  }
                  
                  // Show ellipsis if needed
                  if (currentPage < totalPages - 2) {
                    pages.push('...');
                  }
                  
                  // Always show last page
                  if (totalPages > 1 && !pages.includes(totalPages)) {
                    pages.push(totalPages);
                  }
                  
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
                          <span key={idx} className="page-ellipsis">{page}</span>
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
                        Page {currentPage} of {totalPages} ({filteredData.length} molecules)
                      </span>
                    </div>
                  );
                };
                
                return (
                  <>
                    {renderPagination()}
                    
                    {/* Molecule Grid */}
                    <div className="molecule-grid">
                      {paginatedData.map((row, idx) => {
                        const currentSmiles = String(row[smilesColumn] ?? '');
                        // For alignment: pass previous molecule's SMILES (starting from 2nd molecule)
                        const previousSmiles = idx > 0 
                          ? String(paginatedData[idx - 1][smilesColumn] ?? '') 
                          : undefined;
                        
                        return (
                          <div key={idx} className="molecule-card">
                            <div className="molecule-image">
                              <MoleculeRenderer 
                                smiles={currentSmiles} 
                                width={250} 
                                height={180}
                                alignToMolecule={previousSmiles}
                              />
                            </div>
                            <div className="molecule-info">
                              {legendColumns.map(col => (
                                <div key={col} className="info-row">
                                  <span className="info-label">{col}:</span>
                                  <span className="info-value">
                                    {typeof row[col] === 'number' 
                                      ? (row[col] as number).toFixed(2)
                                      : String(row[col] ?? '')}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    
                    {renderPagination()}
                  </>
                );
              })()}
              {!rdkitReady && (
                <p className="info">⏳ Loading RDKit for molecule rendering...</p>
              )}
            </section>
          )}

          {/* Calculate Descriptors */}
          {smilesColumn && (
            <section className="section">
              <h3>⚗️ Calculate Descriptors</h3>
              <p className="info">Select one or more descriptor types and click 'Calculate'.</p>
              
              <div className="descriptor-grid">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={calcBasic}
                    onChange={(e) => setCalcBasic(e.target.checked)}
                  />
                  Basic 2D Descriptors
                  <span className="help-icon" title="MW, logP, TPSA, HBD (H-bond donors), HBA (H-bond acceptors), NumAromaticRings, NumRotatableBonds, FractionCSP3, SAscore, QED">?</span>
                </label>
                <label className="checkbox-label" title="All available RDKit descriptors with _2 suffix">
                  <input
                    type="checkbox"
                    checked={calcAll}
                    onChange={(e) => setCalcAll(e.target.checked)}
                  />
                  All RDKit 2D Descriptors (200+)
                </label>
                <label className="checkbox-label" title="Radius=2, Bits=2048">
                  <input
                    type="checkbox"
                    checked={calcMorganFP}
                    onChange={(e) => setCalcMorganFP(e.target.checked)}
                  />
                  Morgan Fingerprints
                </label>
                <label className="checkbox-label" title="Caco2, Solubility, Lipophilicity, Pgp-Inhibitor, Pgp-Substrate">
                  <input
                    type="checkbox"
                    checked={calcAdmetAbsorption}
                    onChange={(e) => setCalcAdmetAbsorption(e.target.checked)}
                  />
                  ADMET: Absorption
                </label>
                <label className="checkbox-label" title="CYP enzymes (1A2, 2C9, 2C19, 2D6, 3A4) substrate and inhibitor predictions">
                  <input
                    type="checkbox"
                    checked={calcAdmetMetabolism}
                    onChange={(e) => setCalcAdmetMetabolism(e.target.checked)}
                  />
                  ADMET: Metabolism
                </label>
                <label className="checkbox-label" title="hERG and LD50 predictions">
                  <input
                    type="checkbox"
                    checked={calcAdmetToxicity}
                    onChange={(e) => setCalcAdmetToxicity(e.target.checked)}
                  />
                  ADMET: Toxicity
                </label>
              </div>

              <div className="button-row">
                <button className="btn btn-primary" onClick={calculateDescriptors}>
                  ✅ Calculate
                </button>
                <button className="btn btn-secondary" onClick={downloadCSV}>
                  ⬇️ Download CSV
                </button>
              </div>

              {/* Descriptor Preview Table */}
              {showDescriptorPreview && (calcBasic || calcAll || calcMorganFP || calcAdmetAbsorption || calcAdmetMetabolism || calcAdmetToxicity) && (
                <div className="descriptor-preview">
                  <h4>📋 Descriptor Preview (5 rows)</h4>
                  <div className="table-container">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th className="index-col">#</th>
                          {selectedColumns.map(col => (
                            <th key={col}>{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {data.slice(0, 5).map((row, idx) => (
                          <tr key={idx}>
                            <td className="index-col">{idx + 1}</td>
                            {selectedColumns.map(col => (
                              <td key={col}>
                                {typeof row[col] === 'number' 
                                  ? (row[col] as number).toFixed(2)
                                  : String(row[col] ?? '').length > 50 
                                    ? String(row[col] ?? '').substring(0, 50) + '...'
                                    : String(row[col] ?? '')}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}

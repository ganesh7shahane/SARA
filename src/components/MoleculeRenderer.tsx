import { useEffect, useState, useRef } from 'react'

// RDKit types
interface RDKitModule {
  get_mol: (smiles: string) => RDKitMol | null
  get_qmol: (smarts: string) => RDKitMol | null
  version: () => string
}

interface RDKitMol {
  get_svg: (width?: number, height?: number) => string
  get_svg_with_highlights: (details: string) => string
  generate_aligned_coords: (templateMol: RDKitMol, useCoordGen: boolean) => string
  get_substruct_match: (queryMol: RDKitMol) => string
  delete: () => void
}

// Global RDKit instance
let rdkitInstance: RDKitModule | null = null
let rdkitLoadPromise: Promise<RDKitModule> | null = null

// Load RDKit module from CDN
async function loadRDKit(): Promise<RDKitModule> {
  if (rdkitInstance) return rdkitInstance
  
  if (rdkitLoadPromise) return rdkitLoadPromise
  
  rdkitLoadPromise = new Promise((resolve, reject) => {
    // Check if already loaded
    if ((window as any).RDKit) {
      rdkitInstance = (window as any).RDKit
      resolve(rdkitInstance!)
      return
    }

    // Check if script is already being loaded
    const existingScript = document.querySelector('script[src*="RDKit_minimal.js"]')
    if (existingScript) {
      // Wait for it to load
      const checkInterval = setInterval(() => {
        if ((window as any).RDKit) {
          clearInterval(checkInterval)
          rdkitInstance = (window as any).RDKit
          resolve(rdkitInstance!)
        }
      }, 100)
      return
    }

    // Load RDKit from CDN
    const script = document.createElement('script')
    script.src = 'https://unpkg.com/@rdkit/rdkit/dist/RDKit_minimal.js'
    script.async = true
    
    script.onload = () => {
      // RDKit loads asynchronously after script loads
      (window as any).initRDKitModule().then((RDKit: RDKitModule) => {
        rdkitInstance = RDKit
        ;(window as any).RDKit = RDKit
        console.log('RDKit loaded from CDN, version:', RDKit.version())
        resolve(RDKit)
      }).catch((err: Error) => {
        console.error('Failed to initialize RDKit:', err)
        reject(err)
      })
    }
    
    script.onerror = (err) => {
      console.error('Failed to load RDKit script:', err)
      reject(new Error('Failed to load RDKit script'))
    }
    
    document.head.appendChild(script)
  })
  
  return rdkitLoadPromise
}

interface MoleculeRendererProps {
  smiles: string
  width?: number
  height?: number
  alignToMolecule?: string  // SMILES of previous molecule to compute MCS and align to (for chained alignment)
  alignTemplate?: string    // Direct template SMILES/SMARTS to align to without MCS computation (for scaffold alignment)
}

// Cache for MCS results to avoid redundant API calls
const mcsCache = new Map<string, string | null>()

// Compute MCS between two SMILES using backend
async function computeMCS(smiles1: string, smiles2: string): Promise<string | null> {
  const cacheKey = `${smiles1}|${smiles2}`
  if (mcsCache.has(cacheKey)) {
    return mcsCache.get(cacheKey) || null
  }
  
  try {
    const response = await fetch('http://localhost:5050/mcs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ smiles: [smiles1, smiles2] })
    })
    
    if (!response.ok) {
      mcsCache.set(cacheKey, null)
      return null
    }
    
    const result = await response.json()
    const mcs = result.mcs_smarts || result.mcs || null
    mcsCache.set(cacheKey, mcs)
    return mcs
  } catch {
    mcsCache.set(cacheKey, null)
    return null
  }
}

export default function MoleculeRenderer({ smiles, width = 200, height = 150, alignToMolecule, alignTemplate }: MoleculeRendererProps) {
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    let mol: RDKitMol | null = null
    let templateMol: RDKitMol | null = null
    
    async function renderMolecule() {
      if (!smiles) {
        setError('No SMILES provided')
        setLoading(false)
        return
      }

      try {
        setLoading(true)
        setError(null)
        
        const rdkit = await loadRDKit()
        
        if (!mountedRef.current) return
        
        mol = rdkit.get_mol(smiles)
        
        if (!mol) {
          setError('Invalid SMILES')
          setLoading(false)
          return
        }
        
        // Determine which template to use for alignment
        let templatePattern: string | null = null
        
        // Option 1: Direct template provided (for scaffold alignment)
        if (alignTemplate) {
          templatePattern = alignTemplate
        }
        // Option 2: Compute MCS with previous molecule (for chained alignment)
        else if (alignToMolecule) {
          templatePattern = await computeMCS(alignToMolecule, smiles)
        }
        
        // Apply alignment if we have a template pattern
        if (templatePattern && mountedRef.current) {
          // For scaffold alignment (alignTemplate), use get_mol first since scaffolds are SMILES
          // For MCS alignment (alignToMolecule), try get_qmol first since MCS returns SMARTS
          if (alignTemplate) {
            // Scaffold is a SMILES - create molecule from it
            templateMol = rdkit.get_mol(templatePattern)
            if (!templateMol) {
              // Fallback to SMARTS if SMILES parsing fails
              templateMol = rdkit.get_qmol(templatePattern)
            }
          } else {
            // MCS returns SMARTS - try that first
            templateMol = rdkit.get_qmol(templatePattern)
            if (!templateMol) {
              templateMol = rdkit.get_mol(templatePattern)
            }
          }
          
          if (templateMol) {
            try {
              // IMPORTANT: The template molecule needs 2D coordinates before we can align to it.
              // Calling get_svg() computes 2D coordinates as a side effect in RDKit.js.
              // This is equivalent to AllChem.Compute2DCoords(template) in Python.
              templateMol.get_svg(100, 100)
              
              // Now generate aligned coordinates using template
              // This is equivalent to AllChem.GenerateDepictionMatching2DStructure(mol, template)
              mol.generate_aligned_coords(templateMol, true)
            } catch (alignErr) {
              // If alignment fails, just use default coordinates
              console.warn('Could not align molecule to template:', alignErr)
            }
          }
        }
        
        if (!mountedRef.current) return
        
        // Generate SVG with specified dimensions using highlight details for size
        const svgDetails = JSON.stringify({
          width: width,
          height: height,
          bondLineWidth: 1.5,
          addAtomIndices: false,
          addStereoAnnotation: true
        })
        
        let svgString: string
        try {
          svgString = mol.get_svg_with_highlights(svgDetails)
        } catch {
          // Fallback to basic SVG if highlights method fails
          svgString = mol.get_svg(width, height)
        }
        
        if (mountedRef.current) {
          setSvg(svgString)
          setLoading(false)
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(`Error: ${err}`)
          setLoading(false)
        }
      } finally {
        // Clean up the molecule objects
        if (mol) {
          try {
            mol.delete()
          } catch {
            // Ignore deletion errors
          }
        }
        if (templateMol) {
          try {
            templateMol.delete()
          } catch {
            // Ignore deletion errors
          }
        }
      }
    }
    
    renderMolecule()
  }, [smiles, width, height, alignToMolecule, alignTemplate])

  if (loading) {
    return (
      <div 
        className="molecule-loading" 
        style={{ 
          width, 
          height, 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          backgroundColor: '#f5f5f5',
          borderRadius: '4px'
        }}
      >
        <span style={{ fontSize: '0.8rem', color: '#666' }}>Loading...</span>
      </div>
    )
  }

  if (error) {
    return (
      <div 
        className="molecule-error" 
        style={{ 
          width, 
          height, 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          backgroundColor: '#fff5f5',
          borderRadius: '4px',
          padding: '0.5rem'
        }}
      >
        <span style={{ fontSize: '0.75rem', color: '#dc3545', textAlign: 'center' }}>
          {error}
        </span>
      </div>
    )
  }

  if (svg) {
    return (
      <div 
        className="molecule-svg"
        style={{ 
          width, 
          height, 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          backgroundColor: '#fff',
          borderRadius: '4px'
        }}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    )
  }

  return null
}

// Export the loadRDKit function for preloading
export { loadRDKit }

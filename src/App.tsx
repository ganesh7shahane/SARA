import { useState, useEffect } from 'react'
import './App.css'
import DataframeWiz from './components/DataframeWiz'
import ScaffoldHunter from './components/ScaffoldHunter'
import RGroupDecomposition from './components/RGroupDecomposition'
import MMPAnalysis from './components/MMPAnalysis'

// Main menu sections for the sidebar
type MainSection = 'sar-analyser' | 'smiles-analysis' | 'automl' | 'bioisostere'

interface MainMenuItem {
  id: MainSection
  label: string
  icon: string
  description: string
}

const mainMenuItems: MainMenuItem[] = [
  { 
    id: 'sar-analyser', 
    label: 'SAR Analyser', 
    icon: '📊',
    description: 'Structure-Activity Relationship Analysis'
  },
  { 
    id: 'smiles-analysis', 
    label: 'SMILES Analysis', 
    icon: '🔬',
    description: 'SMILES String Analysis & Validation'
  },
  { 
    id: 'automl', 
    label: 'AutoML', 
    icon: '🤖',
    description: 'Automated Machine Learning'
  },
  { 
    id: 'bioisostere', 
    label: 'Bioisostere & R-group', 
    icon: '🔄',
    description: 'Bioisostere & R-group Replacement'
  },
]

// Sub-pages for SAR Analyser section
const sarAnalyserPages = [
  '🪄 Dataframe Wizard',
  'Scaffold Hunter',
  'R-group Decomposition',
  'MMP Analysis',
  'Wilson-Free Analysis'
]

function App() {
  const [activeSection, setActiveSection] = useState<MainSection>('sar-analyser')
  const [activeSarPage, setActiveSarPage] = useState(sarAnalyserPages[0])
  const [darkMode, setDarkMode] = useState(true)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  useEffect(() => {
    document.body.classList.toggle('dark-mode', darkMode)
  }, [darkMode])

  const renderSarAnalyserContent = () => {
    // Keep all components mounted but show/hide with CSS to preserve state
    return (
      <>
        <div style={{ display: activeSarPage === '🪄 Dataframe Wizard' ? 'block' : 'none' }}>
          <DataframeWiz />
        </div>
        <div style={{ display: activeSarPage === 'Scaffold Hunter' ? 'block' : 'none' }}>
          <ScaffoldHunter />
        </div>
        <div style={{ display: activeSarPage === 'R-group Decomposition' ? 'block' : 'none' }}>
          <RGroupDecomposition />
        </div>
        <div style={{ display: activeSarPage === 'MMP Analysis' ? 'block' : 'none' }}>
          <MMPAnalysis />
        </div>
        {activeSarPage === 'Wilson-Free Analysis' && (
          <div className="page-placeholder">
            <h2>Wilson-Free Analysis</h2>
            <p>Wilson-Free analysis functionality coming soon.</p>
          </div>
        )}
      </>
    )
  }

  const renderMainContent = () => {
    switch (activeSection) {
      case 'sar-analyser':
        return (
          <>
            <nav className="sub-nav-menu">
              {sarAnalyserPages.map((page) => (
                <button
                  key={page}
                  className={`sub-nav-item ${activeSarPage === page ? 'active' : ''}`}
                  onClick={() => setActiveSarPage(page)}
                >
                  {page}
                </button>
              ))}
            </nav>
            <div className="sub-page-content">
              <h1>{activeSarPage}</h1>
              {renderSarAnalyserContent()}
            </div>
          </>
        )
      case 'smiles-analysis':
        return (
          <div className="section-content">
            <h1>🔬 SMILES Analysis</h1>
            <div className="page-placeholder">
              <p>SMILES string analysis, validation, and standardization tools coming soon.</p>
            </div>
          </div>
        )
      case 'automl':
        return (
          <div className="section-content">
            <h1>🤖 AutoML</h1>
            <div className="page-placeholder">
              <p>Automated machine learning for QSAR/QSPR modeling coming soon.</p>
            </div>
          </div>
        )
      case 'bioisostere':
        return (
          <div className="section-content">
            <h1>🔄 Bioisostere & R-group Replacement</h1>
            <div className="page-placeholder">
              <p>Bioisostere identification and R-group replacement tools coming soon.</p>
            </div>
          </div>
        )
      default:
        return null
    }
  }

  return (
    <div className="app-container">
      {/* Sidebar */}
      <aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="sidebar-header">
          <div className="app-logo">
            {!sidebarCollapsed && <span className="app-title">SARA</span>}
            {!sidebarCollapsed && <span className="app-subtitle">SAR Analysis</span>}
          </div>
          <button 
            className="sidebar-toggle"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? '→' : '←'}
          </button>
        </div>

        <nav className="sidebar-nav">
          {mainMenuItems.map((item) => (
            <button
              key={item.id}
              className={`sidebar-nav-item ${activeSection === item.id ? 'active' : ''}`}
              onClick={() => setActiveSection(item.id)}
              title={sidebarCollapsed ? item.label : item.description}
            >
              <span className="nav-icon">{item.icon}</span>
              {!sidebarCollapsed && (
                <span className="nav-label">{item.label}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button 
            className="theme-toggle-sidebar" 
            onClick={() => setDarkMode(!darkMode)}
            aria-label="Toggle dark mode"
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            <span className="nav-icon">{darkMode ? '☀️' : '🌙'}</span>
            {!sidebarCollapsed && (
              <span className="nav-label">{darkMode ? 'Light Mode' : 'Dark Mode'}</span>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className={`main-content ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
        {renderMainContent()}
      </main>
    </div>
  )
}

export default App

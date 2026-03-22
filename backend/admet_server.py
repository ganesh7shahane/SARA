"""
ADMET Properties Server using Admetica
Calculates ADMET properties: Absorption, Metabolism, Toxicity
"""

from flask import Flask, request, jsonify
from flask_cors import CORS
import pandas as pd
import traceback
import logging

# Suppress verbose logging from chemprop/lightning
logging.getLogger('lightning').setLevel(logging.WARNING)
logging.getLogger('chemprop').setLevel(logging.WARNING)
logging.getLogger('fsspec').setLevel(logging.WARNING)

app = Flask(__name__)
CORS(app)  # Enable CORS for React frontend

# Lazy load admetica to speed up server startup
_predict_fn = None

def get_predict_fn():
    global _predict_fn
    if _predict_fn is None:
        print("Loading Admetica predict function...")
        from admetica.admetica import predict
        _predict_fn = predict
        print("Admetica ready!")
    return _predict_fn


def run_predictions(smiles_list, model_mappings):
    """
    Generic function to run predictions for a list of SMILES using specified models.
    
    Args:
        smiles_list: List of SMILES strings
        model_mappings: List of tuples (result_key, model_file)
    
    Returns:
        Tuple of (results, errors)
    """
    predict_fn = get_predict_fn()
    
    # Create DataFrame with SMILES
    df = pd.DataFrame({'SMILES': smiles_list})
    csv_data = df.to_csv(index=False)
    
    # Initialize results with all properties set to None
    results = [{'smiles': smi, 'index': idx} for idx, smi in enumerate(smiles_list)]
    for result in results:
        for prop_name, _ in model_mappings:
            result[prop_name] = None
    
    errors = []
    
    # Run predictions for each model
    for prop_name, model_file in model_mappings:
        try:
            print(f"Predicting {prop_name}...")
            output = predict_fn(csv_data, model_file, 'SMILES', False)
            
            # Output format is: "model_name\nvalue1\nvalue2\n..."
            if output:
                lines = output.strip().split('\n')
                if len(lines) > 1:
                    values = lines[1:]  # Skip model name
                    for idx, val_str in enumerate(values):
                        if idx < len(results):
                            try:
                                results[idx][prop_name] = float(val_str)
                            except (ValueError, TypeError):
                                results[idx][prop_name] = None
                                
        except Exception as e:
            errors.append(f"Error calculating {prop_name}: {str(e)}")
            print(f"Error with {prop_name}: {e}")
    
    return results, errors


@app.route('/health', methods=['GET'])
def health():
    """Health check endpoint"""
    return jsonify({'status': 'ok', 'message': 'ADMET server is running'})

@app.route('/predict/absorption', methods=['POST'])
def predict_absorption():
    """Predict absorption properties for a list of SMILES"""
    try:
        data = request.get_json()
        if not data or 'smiles' not in data:
            return jsonify({'error': 'Missing smiles in request body'}), 400
        
        smiles_list = data['smiles']
        if not isinstance(smiles_list, list):
            smiles_list = [smiles_list]
        
        # Absorption model mappings: (result_key, model_file)
        absorption_models = [
            ('Caco2', 'caco2.ckpt'),
            ('Solubility', 'solubility.ckpt'),
            ('Lipophilicity', 'lipophilicity.ckpt'),
            ('Pgp_inhibitor', 'pgp-inhibitor.ckpt'),
            ('Pgp_substrate', 'pgp-substrate.ckpt')
        ]
        
        results, errors = run_predictions(smiles_list, absorption_models)
        
        return jsonify({
            'results': results,
            'errors': errors if errors else None,
            'count': len(results)
        })
        
    except Exception as e:
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500


@app.route('/predict/metabolism', methods=['POST'])
def predict_metabolism():
    """Predict metabolism properties (CYP enzyme interactions) for a list of SMILES"""
    try:
        data = request.get_json()
        if not data or 'smiles' not in data:
            return jsonify({'error': 'Missing smiles in request body'}), 400
        
        smiles_list = data['smiles']
        if not isinstance(smiles_list, list):
            smiles_list = [smiles_list]
        
        # Metabolism model mappings: CYP enzyme substrate/inhibitor predictions
        metabolism_models = [
            ('CYP1A2_inhibitor', 'cyp1a2-inhibitor.ckpt'),
            ('CYP1A2_substrate', 'cyp1a2-substrate.ckpt'),
            ('CYP2C9_inhibitor', 'cyp2c9-inhibitor.ckpt'),
            ('CYP2C9_substrate', 'cyp2c9-substrate.ckpt'),
            ('CYP2C19_inhibitor', 'cyp2c19-inhibitor.ckpt'),
            ('CYP2C19_substrate', 'cyp2c19-substrate.ckpt'),
            ('CYP2D6_inhibitor', 'cyp2d6-inhibitor.ckpt'),
            ('CYP2D6_substrate', 'cyp2d6-substrate.ckpt'),
            ('CYP3A4_inhibitor', 'cyp3a4-inhibitor.ckpt'),
            ('CYP3A4_substrate', 'cyp3a4-substrate.ckpt')
        ]
        
        results, errors = run_predictions(smiles_list, metabolism_models)
        
        return jsonify({
            'results': results,
            'errors': errors if errors else None,
            'count': len(results)
        })
        
    except Exception as e:
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500


@app.route('/predict/toxicity', methods=['POST'])
def predict_toxicity():
    """Predict toxicity properties (hERG, LD50) for a list of SMILES"""
    try:
        data = request.get_json()
        if not data or 'smiles' not in data:
            return jsonify({'error': 'Missing smiles in request body'}), 400
        
        smiles_list = data['smiles']
        if not isinstance(smiles_list, list):
            smiles_list = [smiles_list]
        
        # Toxicity model mappings
        toxicity_models = [
            ('hERG', 'herg.ckpt'),
            ('LD50', 'ld50.ckpt')
        ]
        
        results, errors = run_predictions(smiles_list, toxicity_models)
        
        return jsonify({
            'results': results,
            'errors': errors if errors else None,
            'count': len(results)
        })
        
    except Exception as e:
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500


@app.route('/scaffolds/murcko', methods=['POST'])
def extract_murcko_scaffolds():
    """
    Extract Murcko scaffolds from a list of SMILES using rdkit.Chem.Scaffolds.MurckoScaffold
    
    Request body:
    {
        "smiles": ["CCO", "c1ccccc1", ...],
        "generic": false  // optional, if true return generic scaffolds
    }
    
    Response:
    {
        "scaffolds": [
            {"index": 0, "smiles": "CCO", "scaffold": "c1ccccc1", "error": null},
            ...
        ],
        "count": 100
    }
    """
    try:
        from rdkit import Chem
        from rdkit.Chem.Scaffolds import MurckoScaffold
        
        data = request.get_json()
        if not data or 'smiles' not in data:
            return jsonify({'error': 'Missing smiles in request body'}), 400
        
        smiles_list = data['smiles']
        if not isinstance(smiles_list, list):
            smiles_list = [smiles_list]
        
        generic = data.get('generic', False)
        
        results = []
        for idx, smi in enumerate(smiles_list):
            result = {
                'index': idx,
                'smiles': smi,
                'scaffold': None,
                'error': None
            }
            
            try:
                mol = Chem.MolFromSmiles(smi)
                if mol is None:
                    result['error'] = 'Invalid SMILES'
                else:
                    # Get Murcko scaffold
                    try:
                        core = MurckoScaffold.GetScaffoldForMol(mol)
                        if core is not None:
                            if generic:
                                # Make scaffold generic (all atoms -> C, all bonds -> single)
                                core = MurckoScaffold.MakeScaffoldGeneric(core)
                            scaffold_smiles = Chem.MolToSmiles(core)
                            result['scaffold'] = scaffold_smiles if scaffold_smiles else None
                        else:
                            result['scaffold'] = None  # Acyclic molecule
                    except Exception as e:
                        result['error'] = f'Scaffold extraction failed: {str(e)}'
            except Exception as e:
                result['error'] = str(e)
            
            results.append(result)
        
        return jsonify({
            'scaffolds': results,
            'count': len(results)
        })
        
    except ImportError as e:
        return jsonify({'error': f'RDKit not installed: {str(e)}'}), 500
    except Exception as e:
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500


@app.route('/mcs', methods=['POST'])
def find_mcs():
    """Find Maximum Common Substructure (MCS) for a list of SMILES"""
    try:
        from rdkit import Chem
        from rdkit.Chem import rdFMCS
        
        data = request.get_json()
        if not data or 'smiles' not in data:
            return jsonify({'error': 'Missing smiles in request body'}), 400
        
        smiles_list = data['smiles']
        if not isinstance(smiles_list, list):
            smiles_list = [smiles_list]
        
        # Need at least 2 molecules for MCS
        if len(smiles_list) < 2:
            return jsonify({
                'mcs': None,
                'mcs_smarts': None,
                'message': 'Need at least 2 molecules for MCS'
            })
        
        # Convert SMILES to molecules, filter out invalid ones
        mols = []
        for smi in smiles_list:
            mol = Chem.MolFromSmiles(smi)
            if mol is not None:
                mols.append(mol)
        
        if len(mols) < 2:
            return jsonify({
                'mcs': None,
                'mcs_smarts': None,
                'message': 'Need at least 2 valid molecules for MCS'
            })
        
        # Find MCS with reasonable parameters for drug-like molecules
        # RingMatchesRingOnly ensures ring atoms match only ring atoms
        # CompleteRingsOnly ensures we get complete ring systems
        mcs_result = rdFMCS.FindMCS(
            mols,
            timeout=10,  # 10 second timeout
            matchValences=False,
            ringMatchesRingOnly=True,
            completeRingsOnly=True,
            bondCompare=rdFMCS.BondCompare.CompareOrderExact,
            atomCompare=rdFMCS.AtomCompare.CompareElements
        )
        
        if mcs_result is None or mcs_result.numAtoms < 3:
            # Try with more relaxed parameters
            mcs_result = rdFMCS.FindMCS(
                mols,
                timeout=10,
                matchValences=False,
                ringMatchesRingOnly=False,
                completeRingsOnly=False,
                bondCompare=rdFMCS.BondCompare.CompareAny,
                atomCompare=rdFMCS.AtomCompare.CompareElements
            )
        
        if mcs_result is None or mcs_result.numAtoms < 3:
            return jsonify({
                'mcs': None,
                'mcs_smarts': None,
                'message': 'No significant common substructure found'
            })
        
        mcs_smarts = mcs_result.smartsString
        
        # Try to convert SMARTS to SMILES for better visualization
        mcs_mol = Chem.MolFromSmarts(mcs_smarts)
        mcs_smiles = None
        if mcs_mol is not None:
            try:
                # Convert to a molecule and back to get canonical SMILES
                mcs_smiles = Chem.MolToSmiles(mcs_mol)
            except:
                pass
        
        return jsonify({
            'mcs': mcs_smiles,
            'mcs_smarts': mcs_smarts,
            'num_atoms': mcs_result.numAtoms,
            'num_bonds': mcs_result.numBonds,
            'num_molecules': len(mols)
        })
        
    except ImportError as e:
        return jsonify({'error': f'RDKit not installed: {str(e)}'}), 500
    except Exception as e:
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500


@app.route('/rgroup/decompose', methods=['POST'])
def rgroup_decomposition():
    """
    Perform R-group decomposition on a list of molecules using a scaffold.
    
    Expected JSON payload:
    {
        "scaffold": "scaffold SMILES with [*] attachment points",
        "smiles_list": ["SMILES1", "SMILES2", ...],
        "use_labels": true/false (optional, default: true)
    }
    
    Returns:
    {
        "success": true,
        "total_molecules": int,
        "decomposed_count": int,
        "failed_count": int,
        "failed_indices": [int, ...],
        "rgroups": ["R1", "R2", ...],
        "rgroup_data": {
            "R1": ["smiles1", "smiles2", ...],
            "R2": ["smiles1", "smiles2", ...],
            ...
        },
        "rgroup_frequencies": {
            "R1": {"smiles1": count, "smiles2": count, ...},
            "R2": {"smiles1": count, "smiles2": count, ...},
            ...
        }
    }
    """
    try:
        from rdkit import Chem
        from rdkit.Chem import rdRGroupDecomposition
        
        data = request.get_json()
        scaffold_smiles = data.get('scaffold')
        smiles_list = data.get('smiles_list', [])
        use_labels = data.get('use_labels', True)
        
        if not scaffold_smiles:
            return jsonify({'error': 'scaffold is required'}), 400
        
        if not smiles_list:
            return jsonify({'error': 'smiles_list is required'}), 400
        
        # Parse scaffold
        scaffold_mol = Chem.MolFromSmiles(scaffold_smiles)
        if scaffold_mol is None:
            return jsonify({'error': 'Invalid scaffold SMILES'}), 400
        
        # Parse molecules
        mols = []
        valid_indices = []
        for idx, smiles in enumerate(smiles_list):
            mol = Chem.MolFromSmiles(smiles)
            if mol is not None:
                mols.append(mol)
                valid_indices.append(idx)
        
        if len(mols) == 0:
            return jsonify({'error': 'No valid molecules provided'}), 400
        
        # Perform R-group decomposition
        rgroups = rdRGroupDecomposition.RGroupDecompose(
            [scaffold_mol],
            mols,
            asRows=False,
            options=rdRGroupDecomposition.RGroupDecompositionParameters()
        )
        
        decomposed_data = rgroups[0]  # Results for first scaffold
        failed_indices_set = set(rgroups[1])  # Failed molecule indices (relative to mols list)
        
        # Get R-group names (excluding 'Core')
        rgroup_names = sorted([k for k in decomposed_data.keys() if k != 'Core'])
        
        # Extract R-group SMILES and map back to original smiles_list indices
        # RGroupDecompose returns data only for molecules in the mols list
        # We need to map this back to the original smiles_list indices
        rgroup_data = {}
        for rgroup in rgroup_names:
            rgroup_mols = decomposed_data[rgroup]
            # Initialize with None for all molecules in original list
            rgroup_smiles_array = [None] * len(smiles_list)
            
            # Map successful decompositions back to original indices
            success_idx = 0
            for mol_idx, original_idx in enumerate(valid_indices):
                if mol_idx not in failed_indices_set:
                    # This molecule was successfully decomposed
                    if success_idx < len(rgroup_mols):
                        mol = rgroup_mols[success_idx]
                        if mol is not None:
                            rgroup_smiles_array[original_idx] = Chem.MolToSmiles(mol)
                    success_idx += 1
            
            rgroup_data[rgroup] = rgroup_smiles_array
        
        # Convert failed indices to original list indices
        failed_original_indices = [valid_indices[i] for i in failed_indices_set if i < len(valid_indices)]
        failed_original_set = set(failed_original_indices)
        
        # Calculate frequencies for each R-group (excluding failed molecules)
        rgroup_frequencies = {}
        successful_count = len(valid_indices) - len(failed_indices_set)
        
        for rgroup in rgroup_names:
            freq_dict = {}
            # Only count non-None R-group SMILES (which excludes failed and invalid molecules)
            for smiles in rgroup_data[rgroup]:
                if smiles is not None:
                    freq_dict[smiles] = freq_dict.get(smiles, 0) + 1
            rgroup_frequencies[rgroup] = freq_dict
        
        # Get core with R-groups
        core_smiles = None
        if 'Core' in decomposed_data and len(decomposed_data['Core']) > 0:
            core_mol = decomposed_data['Core'][0]
            if core_mol is not None:
                core_smiles = Chem.MolToSmiles(core_mol)
        
        return jsonify({
            'success': True,
            'total_molecules': len(smiles_list),
            'decomposed_count': successful_count,
            'failed_count': len(failed_original_indices),
            'failed_indices': failed_original_indices,
            'rgroups': rgroup_names,
            'rgroup_data': rgroup_data,
            'rgroup_frequencies': rgroup_frequencies,
            'core_smiles': core_smiles
        })
        
    except ImportError as e:
        return jsonify({'error': f'RDKit not installed: {str(e)}'}), 500
    except Exception as e:
        traceback.print_exc()
        return jsonify({'error': str(e), 'traceback': traceback.format_exc()}), 500


@app.route('/mmp/analyze', methods=['POST'])
def analyze_mmps():
    """
    Matched Molecular Pairs Analysis.
    Uses RDKit FragmentMol to find MMPs and compute activity deltas.

    POST JSON:
    {
        "csv_data": "SMILES,ID,pIC50\\n...",
        "smiles_col": "SMILES",
        "id_col": "ID",
        "activity_col": "pIC50",
        "min_transform_occurrence": 3,
        "max_cuts": 1,
        "rows_to_show": 20,
        "ascending": true,
        "remove_salts": true
    }

    Returns JSON:
    {
        "transforms": [{idx, transform, count, mean_delta, deltas}, ...],
        "pairs": [{smiles_1, core_1, rgroup_1, name_1, activity_1, ...}, ...]
    }
    """
    try:
        from rdkit import Chem
        from rdkit.Chem.rdMMPA import FragmentMol
        from itertools import combinations
        from operator import itemgetter
        from io import StringIO

        data = request.get_json()
        csv_data = data.get('csv_data', '')
        smiles_col = data.get('smiles_col', 'SMILES')
        id_col = data.get('id_col', 'ID')
        activity_col = data.get('activity_col', 'pIC50')
        min_transform_occurrence = int(data.get('min_transform_occurrence', 3))
        max_cuts = int(data.get('max_cuts', 1))
        rows_to_show = int(data.get('rows_to_show', 20))
        ascending = bool(data.get('ascending', True))
        remove_salts = bool(data.get('remove_salts', True))

        if not csv_data:
            return jsonify({'error': 'csv_data is required'}), 400

        # Parse CSV
        df = pd.read_csv(StringIO(csv_data))

        required_cols = [smiles_col, id_col, activity_col]
        missing = [c for c in required_cols if c not in df.columns]
        if missing:
            return jsonify({'error': f'Missing columns: {missing}'}), 400

        # Convert SMILES to molecules
        df['mol'] = df[smiles_col].apply(lambda s: Chem.MolFromSmiles(str(s)) if pd.notna(s) else None)
        df = df.dropna(subset=['mol'])

        if len(df) == 0:
            return jsonify({'error': 'No valid molecules found'}), 400

        # Remove salts (keep largest fragment)
        if remove_salts:
            def get_largest_fragment(mol):
                if mol is None:
                    return None
                frags = Chem.GetMolFrags(mol, asMols=True)
                if len(frags) == 1:
                    return mol
                return max(frags, key=lambda m: m.GetNumAtoms())
            df['mol'] = df['mol'].apply(get_largest_fragment)

        # Helper: remove atom map numbers
        def remove_map_nums(mol):
            for atm in mol.GetAtoms():
                atm.SetAtomMapNum(0)

        # Helper: sort fragments by size descending
        def sort_fragments(mol):
            frag_list = list(Chem.GetMolFrags(mol, asMols=True))
            for x in frag_list:
                remove_map_nums(x)
            frag_num_atoms = [(x.GetNumAtoms(), x) for x in frag_list]
            frag_num_atoms.sort(key=itemgetter(0), reverse=True)
            return [x[1] for x in frag_num_atoms]

        # Fragment all molecules
        row_list = []
        for _, row in df.iterrows():
            smiles = row[smiles_col]
            name = row[id_col]
            activity = row[activity_col]
            mol = row['mol']

            try:
                activity_val = float(activity)
            except (ValueError, TypeError):
                continue

            try:
                frag_list = FragmentMol(mol, maxCuts=max_cuts)
            except Exception:
                continue

            for _, frag_mol in frag_list:
                if frag_mol is None:
                    continue
                pair_list = sort_fragments(frag_mol)
                if len(pair_list) < 2:
                    continue
                # The largest fragment is the core; all remaining are R-groups
                core = Chem.MolToSmiles(pair_list[0])
                # Combine all R-groups into a single canonical string (sorted for consistency)
                rgroup_smiles = sorted([Chem.MolToSmiles(f) for f in pair_list[1:]])
                rgroup = '.'.join(rgroup_smiles)
                row_list.append([
                    str(smiles),
                    core,
                    rgroup,
                    str(name),
                    activity_val
                ])

        if not row_list:
            return jsonify({
                'transforms': [],
                'pairs': [],
                'message': 'No fragments generated. Check SMILES validity.'
            })

        row_df = pd.DataFrame(row_list, columns=["SMILES", "Core", "R_group", "Name", activity_col])

        # Deduplicate: same molecule can produce duplicate fragmentations
        row_df = row_df.drop_duplicates(subset=["SMILES", "Core", "R_group"])

        # Find matched pairs (same core, different molecules)
        delta_list = []
        for _, v in row_df.groupby("Core"):
            if len(v) < 2:
                continue
            # Limit group size to avoid combinatorial explosion
            if len(v) > 200:
                v = v.sample(200, random_state=42)
            for a, b in combinations(range(len(v)), 2):
                reagent_a = v.iloc[a]
                reagent_b = v.iloc[b]
                if reagent_a.SMILES == reagent_b.SMILES:
                    continue
                # Sort by SMILES for consistency
                if reagent_a.SMILES > reagent_b.SMILES:
                    reagent_a, reagent_b = reagent_b, reagent_a
                delta = reagent_b[activity_col] - reagent_a[activity_col]
                transform = f"{reagent_a.R_group.replace('*', '*-')}>>{reagent_b.R_group.replace('*', '*-')}"
                delta_list.append({
                    'smiles_1': reagent_a.SMILES,
                    'core_1': reagent_a.Core,
                    'rgroup_1': reagent_a.R_group,
                    'name_1': reagent_a.Name,
                    'activity_1': reagent_a[activity_col],
                    'smiles_2': reagent_b.SMILES,
                    'core_2': reagent_b.Core,
                    'rgroup_2': reagent_b.R_group,
                    'name_2': reagent_b.Name,
                    'activity_2': reagent_b[activity_col],
                    'transform': transform,
                    'delta': delta,
                })

        if not delta_list:
            return jsonify({
                'transforms': [],
                'pairs': [],
                'message': 'No matched pairs found.'
            })

        delta_df = pd.DataFrame(delta_list)

        # Group by transform, filter by min occurrence
        mmp_list = []
        for k, v in delta_df.groupby("transform"):
            if len(v) >= min_transform_occurrence:
                mmp_list.append({
                    'transform': k,
                    'count': int(len(v)),
                    'deltas': v['delta'].values.tolist(),
                    'mean_delta': float(v['delta'].mean()),
                })

        if not mmp_list:
            return jsonify({
                'transforms': [],
                'pairs': delta_list,
                'message': 'No transforms meet the minimum occurrence threshold. Try reducing it.'
            })

        # Sort transforms
        mmp_list.sort(key=lambda x: x['mean_delta'], reverse=not ascending)

        # Assign idx
        for i, item in enumerate(mmp_list):
            item['idx'] = i

        # Build a transform -> idx map
        transform_to_idx = {item['transform']: item['idx'] for item in mmp_list}

        # Add idx to pairs (only for pairs with frequent transforms)
        pairs_output = []
        for p in delta_list:
            idx = transform_to_idx.get(p['transform'])
            if idx is not None:
                p['idx'] = idx
                pairs_output.append(p)

        return jsonify({
            'transforms': mmp_list,
            'pairs': pairs_output
        })

    except ImportError as e:
        return jsonify({'error': f'RDKit not installed: {str(e)}'}), 500
    except Exception as e:
        traceback.print_exc()
        return jsonify({'error': str(e), 'traceback': traceback.format_exc()}), 500


if __name__ == '__main__':
    print("=" * 60)
    print("ADMET Server starting...")
    print("Endpoints:")
    print("  GET  /health              - Health check")
    print("  POST /predict/absorption  - Caco2, Solubility, Lipophilicity, Pgp")
    print("  POST /predict/metabolism  - CYP1A2, CYP2C9, CYP2C19, CYP2D6, CYP3A4")
    print("  POST /predict/toxicity    - hERG, LD50")
    print("  POST /scaffolds/murcko    - Murcko scaffold extraction")
    print("  POST /mcs                 - Maximum Common Substructure")
    print("  POST /rgroup/decompose    - R-group decomposition")
    print("  POST /mmp/analyze         - Matched Molecular Pairs analysis")
    print("=" * 60)
    app.run(host='0.0.0.0', port=5050, debug=False)

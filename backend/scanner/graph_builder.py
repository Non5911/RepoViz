import networkx as nx
from pathlib import Path
from .walker import walk_repo
from .parsers import parse_file
from models import Node, Edge, GraphResponse, RepoStats

def compute_health_score(loc: int, dep_count: int, complexity: int, is_entry: bool) -> int:
    loc_penalty = min(int(loc / 15), 40)
    dep_penalty = min(dep_count * 3, 30)
    cc_penalty = min(complexity * 2, 30)
    health = max(0, 100 - loc_penalty - dep_penalty - cc_penalty)
    if is_entry:
        health = max(health, 60)
    return health

# --- NEW: Architecture Layer Heuristic ---
def detect_layer(file_path: str) -> str:
    fp_lower = file_path.lower()
    if any(x in fp_lower for x in ['api', 'route', 'controller', 'view', 'ui', 'component', 'frontend', 'app.py', 'main.py', 'index']):
        return "Presentation / API"
    if any(x in fp_lower for x in ['db', 'model', 'schema', 'repository', 'storage', 'cache', 'database']):
        return "Data / Storage"
    if any(x in fp_lower for x in ['config', 'setting', 'docker', 'setup', 'env', 'util', 'helper', 'constant']):
        return "Infrastructure / Config"
    return "Business / Core"

def build_graph(repo_root: str) -> GraphResponse:
    tree = walk_repo(repo_root)
    folders, files = tree['folders'], tree['files']
    path_to_id = {data['file_path']: data['id'] for data in files.values()}
    id_to_label = {data['id']: data['label'] for data in files.values()} # Fast lookup for cycles
    parsed = {fp: parse_file(fp, repo_root) for fp in files.keys()}

    G = nx.DiGraph()
    for fid in path_to_id.values():
        G.add_node(fid)

    edges = []
    nodes = [] 
    edge_counter = 0
    in_degree = {fid: 0 for fid in path_to_id.values()}
    fan_out = {}
    has_external = False 

    for file_path, parse_data in parsed.items():
        source_id = path_to_id[file_path]
        source_ext = Path(file_path).suffix.lower()
        fan_out[source_id] = len(parse_data['imports'])
        seen_targets = set()

        for imp in parse_data['imports']:
            module_name = imp['module']
            target_id = None
            edge_type = "internal"

            for p, p_id in path_to_id.items():
                p_path = Path(p)
                
                if source_ext == '.py':
                    module_path = module_name.replace('.', '/')
                    p_stem = str(p_path.with_suffix(''))
                    if p_stem.endswith(f"/{module_path}") or p_stem == module_path:
                        target_id = p_id
                        break
                elif source_ext in ('.c', '.cpp', '.h', '.hpp'):
                    if p_path.name == module_name:
                        target_id = p_id
                        break
                elif source_ext in ('.js', '.ts', '.jsx', '.tsx'):
                    clean_mod = module_name.replace('./', '').replace('../', '')
                    p_stem = str(p_path.with_suffix(''))
                    if p_stem.endswith(f"/{clean_mod}") or p_stem == clean_mod or p_path.name == clean_mod:
                        target_id = p_id
                        break

            if not target_id:
                if not has_external:
                    nodes.append(Node(
                        id="ext_libs", label="External Libraries", file_path="external", extension="",
                        loc=0, complexity=0, health_score=100, language="external",
                        node_type="external", fan_in=0, fan_out=0,
                        function_count=0, class_count=0, architecture_layer="External"
                    ))
                    G.add_node("ext_libs")
                    in_degree["ext_libs"] = 0
                    id_to_label["ext_libs"] = "External Libraries"
                    has_external = True
                
                target_id = "ext_libs"
                edge_type = "external"

            if target_id and source_id != target_id and target_id not in seen_targets:
                edge_counter += 1
                edges.append(Edge(id=f"e{edge_counter}", source=source_id, target=target_id, edge_type=edge_type))
                G.add_edge(source_id, target_id)
                in_degree[target_id] = in_degree.get(target_id, 0) + 1
                seen_targets.add(target_id)

    # --- UPGRADED: Extract Exact Cycle Paths ---
    raw_cycles = list(nx.simple_cycles(G))
    cyclic_nodes = {node for cycle in raw_cycles for node in cycle}
    detailed_cycles = [[id_to_label.get(nid, nid) for nid in c] for c in raw_cycles[:15]] # Limit to 15 to avoid massive payloads
    
    total_loc = 0
    lang_counts = {}
    layer_counts = {"Presentation / API": 0, "Data / Storage": 0, "Infrastructure / Config": 0, "Business / Core": 0}
    dead_files = []
    total_funcs = 0 

    for data in folders.values():
        fid = data['id']
        parent_id = data.get('parent_id')
        nodes.append(Node(
            id=fid, label=data['label'], file_path=data['file_path'], extension='',
            loc=0, complexity=0, health_score=100, language='folder', node_type='folder',
            parent_id=parent_id, child_count=data['child_count'],
            function_count=0, class_count=0, architecture_layer="Directory"
        ))
        if parent_id:
            edge_counter += 1
            edges.append(Edge(id=f"e{edge_counter}", source=parent_id, target=fid, edge_type="structure"))

    for fp, data in files.items():
        p_data = parsed[fp]
        fid = data['id']
        parent_id = data.get('parent_id')
        health = compute_health_score(data['loc'], len(p_data['imports']), p_data['complexity'], p_data['is_entry'])
        layer = detect_layer(fp)
        
        is_dead = in_degree.get(fid, 0) == 0 and not p_data['is_entry']
        if is_dead: dead_files.append(data['label'])
        
        lang_counts[data['language']] = lang_counts.get(data['language'], 0) + 1
        layer_counts[layer] = layer_counts.get(layer, 0) + 1
        total_loc += data['loc']
        funcs = p_data.get('functions', 0)
        total_funcs += funcs

        nodes.append(Node(
            id=fid, label=data['label'], file_path=fp, extension=data['extension'],
            loc=data['loc'], complexity=p_data['complexity'], health_score=health,
            language=data['language'], is_entry=p_data['is_entry'], is_dead=is_dead,
            in_cycle=fid in cyclic_nodes, node_type='file', parent_id=parent_id,
            fan_in=in_degree.get(fid, 0), fan_out=fan_out.get(fid, 0),
            function_count=funcs, class_count=p_data.get('classes', 0),
            architecture_layer=layer
        ))
        
        if parent_id:
            edge_counter += 1
            edges.append(Edge(id=f"e{edge_counter}", source=parent_id, target=fid, edge_type="structure"))

    most_imported = None
    if in_degree and max(in_degree.values()) > 0:
        most_imported_id = max(in_degree, key=in_degree.get)
        most_imported = next((n.label for n in nodes if n.id == most_imported_id), None)
        
    largest_file = None
    if files:
        largest_file_data = max(files.values(), key=lambda d: d['loc'])
        largest_file = largest_file_data['label']

    file_nodes = [n for n in nodes if n.node_type == 'file']
    
    avg_health = sum(n.health_score for n in file_nodes) / len(file_nodes) if file_nodes else 100
    if avg_health >= 90: grade = "A+"
    elif avg_health >= 80: grade = "A"
    elif avg_health >= 70: grade = "B"
    elif avg_health >= 60: grade = "C"
    else: grade = "F"

    # --- UPGRADED: Formal Betweenness Centrality ---
    try:
        betweenness = nx.betweenness_centrality(G)
    except Exception:
        betweenness = {}
        
    max_fan = max(in_degree.values()) if in_degree else 1
    for n in file_nodes:
        n.centrality = betweenness.get(n.id, 0.0)
        n_fan_norm = in_degree.get(n.id, 0) / max_fan
        n._criticality = (0.7 * n_fan_norm) + (0.3 * n.centrality) 

    file_nodes.sort(key=lambda x: getattr(x, '_criticality', 0), reverse=True)
    critical_modules = [n.label for n in file_nodes[:5] if in_degree.get(n.id, 0) > 0]

    file_nodes.sort(key=lambda x: x.health_score)
    hotspots = [n.label for n in file_nodes[:5] if n.health_score < 100]

    avg_loc_per_func = int(total_loc / total_funcs) if total_funcs > 0 else 0

    stats = RepoStats(
        total_files=len(files), total_loc=total_loc, total_folders=len(folders),
        dead_files=dead_files, cyclic_nodes=list(cyclic_nodes), language_breakdown=lang_counts,
        most_imported=most_imported, largest_file=largest_file, fan_in=in_degree, fan_out=fan_out,
        grade=grade, critical_modules=critical_modules, hotspots=hotspots, avg_loc_per_func=avg_loc_per_func,
        architecture_layers=layer_counts, detailed_cycles=detailed_cycles
    )

    return GraphResponse(nodes=nodes, edges=edges, stats=stats)
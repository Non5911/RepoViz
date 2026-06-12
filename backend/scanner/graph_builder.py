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

def build_graph(repo_root: str) -> GraphResponse:
    tree = walk_repo(repo_root)
    folders, files = tree['folders'], tree['files']
    path_to_id = {data['file_path']: data['id'] for data in files.values()}
    parsed = {fp: parse_file(fp, repo_root) for fp in files.keys()}

    G = nx.DiGraph()
    for fid in path_to_id.values():
        G.add_node(fid)

    edges = []
    edge_counter = 0
    in_degree = {fid: 0 for fid in path_to_id.values()}
    fan_out = {}

    for file_path, parse_data in parsed.items():
        source_id = path_to_id[file_path]
        source_ext = Path(file_path).suffix.lower()
        fan_out[source_id] = len(parse_data['imports'])
        
        # Track seen targets to prevent cosmetic duplicate edges
        seen_targets = set()

        for imp in parse_data['imports']:
            module_name = imp['module']
            target_id = None

            for p, p_id in path_to_id.items():
                p_path = Path(p)
                
                # Branch 1: Python uses dot notation
                if source_ext == '.py':
                    module_path = module_name.replace('.', '/')
                    p_stem = str(p_path.with_suffix(''))
                    if p_stem.endswith(f"/{module_path}") or p_stem == module_path:
                        target_id = p_id
                        break
                
                # Branch 2: C/C++ uses exact filenames with extensions
                elif source_ext in ('.c', '.cpp', '.h', '.hpp'):
                    if p_path.name == module_name:
                        target_id = p_id
                        break
                
                # Branch 3: JS/TS uses relative paths
                elif source_ext in ('.js', '.ts', '.jsx', '.tsx'):
                    clean_mod = module_name.replace('./', '').replace('../', '')
                    p_stem = str(p_path.with_suffix(''))
                    if p_stem.endswith(f"/{clean_mod}") or p_stem == clean_mod or p_path.name == clean_mod:
                        target_id = p_id
                        break

            if target_id and source_id != target_id and target_id not in seen_targets:
                edge_counter += 1
                edges.append(Edge(id=f"e{edge_counter}", source=source_id, target=target_id))
                G.add_edge(source_id, target_id)
                in_degree[target_id] += 1
                seen_targets.add(target_id)

    cyclic_nodes = {node for cycle in nx.simple_cycles(G) for node in cycle}
    
    nodes = []
    total_loc = 0
    lang_counts = {}
    dead_files = []

    for data in folders.values():
        nodes.append(Node(
            id=data['id'], label=data['label'], file_path=data['file_path'], extension='',
            loc=0, complexity=0, health_score=100, language='folder', node_type='folder',
            parent_id=data['parent_id'], child_count=data['child_count']
        ))

    for fp, data in files.items():
        p_data = parsed[fp]
        fid = data['id']
        health = compute_health_score(data['loc'], len(p_data['imports']), p_data['complexity'], p_data['is_entry'])
        
        is_dead = in_degree.get(fid, 0) == 0 and not p_data['is_entry']
        if is_dead: dead_files.append(data['label'])
        
        lang_counts[data['language']] = lang_counts.get(data['language'], 0) + 1
        total_loc += data['loc']

        nodes.append(Node(
            id=fid, label=data['label'], file_path=fp, extension=data['extension'],
            loc=data['loc'], complexity=p_data['complexity'], health_score=health,
            language=data['language'], is_entry=p_data['is_entry'], is_dead=is_dead,
            in_cycle=fid in cyclic_nodes, node_type='file', parent_id=data['parent_id'],
            # Attach metrics to the node 
            fan_in=in_degree.get(fid, 0),
            fan_out=fan_out.get(fid, 0)
        ))

    # --- Compute Missing Stats ---
    most_imported = None
    if in_degree and max(in_degree.values()) > 0:
        most_imported_id = max(in_degree, key=in_degree.get)
        most_imported = next((n.label for n in nodes if n.id == most_imported_id), None)
        
    largest_file = None
    if files:
        largest_file_data = max(files.values(), key=lambda d: d['loc'])
        largest_file = largest_file_data['label']

    stats = RepoStats(
        total_files=len(files), total_loc=total_loc, total_folders=len(folders),
        dead_files=dead_files, cyclic_nodes=list(cyclic_nodes), language_breakdown=lang_counts,
        most_imported=most_imported, largest_file=largest_file, fan_in=in_degree, fan_out=fan_out
    )

    return GraphResponse(nodes=nodes, edges=edges, stats=stats)
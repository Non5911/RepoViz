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

    for file_path, parse_data in parsed.items():
        source_id = path_to_id[file_path]
        for imp in parse_data['imports']:
            module_name = imp['module']
            target_id = None
            
            # FIX: Convert Python import syntax (a.b.c) to file path syntax (a/b/c)
            module_path = module_name.replace('.', '/')
            
            for p, p_id in path_to_id.items():
                # Strip extension for accurate matching (e.g., 'cache/db.py' -> 'cache/db')
                p_stem = str(Path(p).with_suffix(''))
                
                # FIX: Exact suffix match prevents greedy substring collisions
                if p_stem.endswith(f"/{module_path}") or p_stem == module_path:
                    target_id = p_id
                    break
            
            if target_id and source_id != target_id:
                edge_counter += 1
                edges.append(Edge(id=f"e{edge_counter}", source=source_id, target=target_id))
                G.add_edge(source_id, target_id)
                in_degree[target_id] += 1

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
            in_cycle=fid in cyclic_nodes, node_type='file', parent_id=data['parent_id']
        ))

    stats = RepoStats(
        total_files=len(files), total_loc=total_loc, total_folders=len(folders),
        dead_files=dead_files, cyclic_nodes=list(cyclic_nodes), language_breakdown=lang_counts
    )

    return GraphResponse(nodes=nodes, edges=edges, stats=stats)
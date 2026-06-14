from pydantic import BaseModel
from typing import Optional, List, Dict

class Node(BaseModel):
    id: str
    label: str
    file_path: str
    extension: str
    loc: int
    complexity: int
    health_score: int
    language: str
    is_entry: bool = False
    is_dead: bool = False
    in_cycle: bool = False
    node_type: str = "file"
    parent_id: Optional[str] = None
    child_count: Optional[int] = None
    fan_in: int = 0
    fan_out: int = 0
    # AST Counters 
    function_count: int = 0
    class_count: int = 0
    # --- UPGRADES ---
    architecture_layer: str = "Unknown"
    centrality: float = 0.0

class Edge(BaseModel):
    id: str
    source: str
    target: str
    edge_type: str = "internal"

class RepoStats(BaseModel):
    total_files: int
    total_loc: int
    total_folders: int
    dead_files: List[str]
    cyclic_nodes: List[str]
    language_breakdown: Dict[str, int]
    most_imported: Optional[str] = None
    largest_file: Optional[str] = None
    fan_in: Dict[str, int] = {}
    fan_out: Dict[str, int] = {}
    # Repo Grade & Advanced Analytics
    grade: str = "A"
    critical_modules: List[str] = []
    hotspots: List[str] = []
    avg_loc_per_func: int = 0 
    # --- UPGRADES ---
    architecture_layers: Dict[str, int] = {}
    detailed_cycles: List[List[str]] = []

# --- MISSING ---
class GraphResponse(BaseModel):
    nodes: List[Node]
    edges: List[Edge]
    stats: RepoStats
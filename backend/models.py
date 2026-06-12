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
    # Node-level metrics 
    fan_in: int = 0
    fan_out: int = 0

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

class GraphResponse(BaseModel):
    nodes: List[Node]
    edges: List[Edge]
    stats: RepoStats

# Add repo_root to the request 
class ExplainReq(BaseModel):
    repo_root: str 
    file_path: str
    level: str = "brief"
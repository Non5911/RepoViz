import os
import re
import difflib
import networkx as nx
from collections import defaultdict
from dotenv import load_dotenv  
load_dotenv()
import hashlib
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
import google.generativeai as genai

from scanner.graph_builder import build_graph
from cache.db import init_db, get_cached, set_cached, log_scan
from models import GraphResponse

app = FastAPI(title="RepoViz API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
init_db()

genai.configure(api_key=os.environ.get("GEMINI_API_KEY", ""))
ai_model = genai.GenerativeModel('gemini-2.5-flash')

GRAPH_CACHE = {} 

class AnalyzeReq(BaseModel):
    repo_path: str
class ExplainReq(BaseModel):
    repo_root: str
    file_path: str
    level: str = "file" 
class AskReq(BaseModel):
    repo_path: str
    query: str
class ImpactReq(BaseModel):
    repo_path: str
    file_path: str
class PathReq(BaseModel):
    repo_path: str
    source_path: str
    target_path: str

def is_safe_path(repo_root: str, target_path: str) -> bool:
    try:
        base = os.path.abspath(repo_root)
        target = os.path.abspath(target_path)
        return os.path.commonpath([base, target]) == base
    except ValueError:
        return False

@app.get("/health")
def health_check():
    return {"status": "ok"}

@app.post("/api/graph", response_model=GraphResponse)
async def get_graph(req: AnalyzeReq):
    target = Path(req.repo_path).resolve()
    if not target.is_dir():
        raise HTTPException(status_code=400, detail="Directory not found.")
    result = await run_in_threadpool(build_graph, str(target))
    log_scan(str(target), result.stats) 
    GRAPH_CACHE[str(target)] = result 
    return result

@app.post("/api/explain")
async def explain(req: ExplainReq):
    if not is_safe_path(req.repo_root, req.file_path):
        raise HTTPException(status_code=403, detail="Path traversal blocked. File outside repository.")

    target_path = Path(req.file_path)
    content = ""

    if target_path.is_file():
        try:
            content = target_path.read_text(encoding='utf-8', errors='ignore')[:6000]
        except Exception:
            raise HTTPException(status_code=404, detail="File unreadable.")
    elif target_path.is_dir() and req.level == "folder":
        files = [f.name for f in target_path.iterdir() if f.is_file()][:20]
        content = f"Directory contents: {', '.join(files)}"
    else:
        raise HTTPException(status_code=400, detail="Invalid path or mismatched level.")

    cache_key = f"{req.level}:{hashlib.sha256(content.encode()).hexdigest()}"
    cached_summary, _ = get_cached(cache_key)
    if cached_summary:
        return {"summary": cached_summary, "cached": True}

    if req.level == "refactor":
        prompt = f"This file has poor architecture. Suggest 3 specific, actionable refactors naming the functions to extract:\n\n\n{content}\n"
    elif req.level == "folder":
        prompt = f"Based on these file names and snippets, summarize the purpose of this directory in 2 sentences:\n\n{content}"
    else:
        prompt = f"Explain what this code does in 3 simple sentences:\n\n\n{content}\n"

    try:
        response = await ai_model.generate_content_async(prompt)
        summary = response.text
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI API Error: {str(e)}")
    
    set_cached(cache_key, summary)
    return {"summary": summary, "cached": False}

@app.post("/api/explain-architecture")
async def explain_architecture(req: AnalyzeReq):
    target = str(Path(req.repo_path).resolve())
    if target not in GRAPH_CACHE:
        raise HTTPException(status_code=400, detail="Repository not scanned yet.")
    
    graph = GRAPH_CACHE[target]
    cache_key = f"arch:{hashlib.sha256(target.encode()).hexdigest()}"
    cached_arch, _ = get_cached(cache_key)
    if cached_arch: return {"explanation": cached_arch, "cached": True}

    prompt = f"""
    Explain the architecture of this repository in 4 concise sections:
    1. Frontend (if any)
    2. Backend (if any)
    3. Core Modules: {', '.join(graph.stats.critical_modules)}
    4. Potential Concerns: (Use cycle count {len(graph.stats.cyclic_nodes)} and hotspots: {', '.join(graph.stats.hotspots)})
    """
    try:
        response = await ai_model.generate_content_async(prompt)
        set_cached(cache_key, response.text)
        return {"explanation": response.text, "cached": False}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/path")
async def find_path(req: PathReq):
    target = str(Path(req.repo_path).resolve())
    if target not in GRAPH_CACHE:
        raise HTTPException(status_code=400, detail="Repository not scanned yet.")
        
    graph = GRAPH_CACHE[target]
    
    source_node = next((n for n in graph.nodes if n.file_path == req.source_path), None)
    target_node = next((n for n in graph.nodes if n.file_path == req.target_path), None)
    
    if not source_node or not target_node:
        raise HTTPException(status_code=404, detail="Source or Target file not found in graph.")

    G = nx.DiGraph()
    for e in graph.edges: G.add_edge(e.source, e.target)

    try:
        path = nx.shortest_path(G, source=source_node.id, target=target_node.id)
        path_labels = [next(n.label for n in graph.nodes if n.id == node_id) for node_id in path]
        return {"path": path_labels}
    except nx.NetworkXNoPath:
        return {"path": [], "message": "No direct dependency path found."}

@app.post("/api/ask")
async def ask_repository(req: AskReq):
    target = str(Path(req.repo_path).resolve())
    if target not in GRAPH_CACHE:
        raise HTTPException(status_code=400, detail="Repository not scanned yet.")

    graph = GRAPH_CACHE[target]
    query = req.query.lower()
    
    clean_query = re.sub(r'[^\w\s\.]', '', query)
    words = clean_query.split()
    results = []

    for node in graph.nodes:
        if node.node_type != "file": continue
        score = 0
        label_lower, path_lower = node.label.lower(), node.file_path.lower()

        if clean_query in label_lower or clean_query in path_lower: score += 100
        matches = difflib.get_close_matches(clean_query, [label_lower], n=1, cutoff=0.6)
        if matches: score += 50
        for word in words:
            if len(word) > 3 and (word in label_lower or word in path_lower): score += 10

        if score > 0: results.append({"node": node, "score": score})

    results.sort(key=lambda x: x["score"], reverse=True)
    top_matches = [r["node"] for r in results[:5]]
    max_score = results[0]["score"] if results else 0

    # --- UPGRADED STEP 3: Contextual Edge Extraction & Strict Output Structuring ---
    if not top_matches:
        compact_tree = "\n".join([f"{n.file_path} (Layer: {getattr(n, 'architecture_layer', 'Unknown')})" for n in graph.nodes if n.node_type == "file"][:50])
        prompt = f"""
        User asks: '{req.query}'
        No specific file matched. Answer using this global repository context:
        Critical Files: {', '.join(graph.stats.critical_modules)}
        File Tree:
        {compact_tree}
        
        RULES:
        1. Give a direct answer based strictly on the architecture above.
        2. Format your response strictly using markdown bullet points with headings like **Overview:** and **Relevant Modules:**.
        3. If completely irrelevant to software engineering, say 'Not Found'.
        """
    else:
        # Map node IDs to labels for human-readable dependencies
        id_to_label = {n.id: n.label for n in graph.nodes}
        context_parts = []
        
        for n in top_matches:
            # Gather exactly what it imports and what imports it
            deps = [id_to_label.get(e.target, "Unknown") for e in graph.edges if e.source == n.id and getattr(e, 'edge_type', 'internal') != "structure"]
            used_by = [id_to_label.get(e.source, "Unknown") for e in graph.edges if e.target == n.id and getattr(e, 'edge_type', 'internal') != "structure"]
            
            context_parts.append(
                f"File: {n.label} (Layer: {getattr(n, 'architecture_layer', 'Unknown')})\n"
                f"Dependencies: {', '.join(deps) if deps else 'None'}\n"
                f"Used By: {', '.join(used_by) if used_by else 'None'}"
            )
        
        context = "\n\n".join(context_parts)
        
        prompt = f"""
        User asks: '{req.query}'
        
        Relevant Files Context: 
        {context}
        
        RULES:
        1. Answer ONLY using the provided Relevant Files Context. Do NOT invent generic paragraphs.
        2. Format your response strictly using markdown with these exact bulleted headings:
           
           **Core Purpose:**
           - (1 sentence explanation)
           
           **Dependencies:**
           - (List from context)
           
           **Used By:**
           - (List from context)
        """

    try:
        response = await ai_model.generate_content_async(prompt)
        answer = response.text
    except Exception:
        answer = "Relevant files found, but AI summary failed. Please try a different query."

    return {"answer": answer, "matches": top_matches, "confidence": min(100, max_score)}

@app.post("/api/report")
async def architecture_report(req: AnalyzeReq):
    target = str(Path(req.repo_path).resolve())
    if target not in GRAPH_CACHE:
        raise HTTPException(status_code=400, detail="Repository not scanned yet.")
    
    cache_key = f"report:{hashlib.sha256(target.encode()).hexdigest()}"
    cached_report, _ = get_cached(cache_key)
    if cached_report: return {"report": cached_report, "cached": True}

    graph = GRAPH_CACHE[target]
    
    dead_files_count = len([n for n in graph.nodes if getattr(n, 'is_dead', False)])
    god_files = [n.file_path for n in graph.nodes if n.node_type == "file" and getattr(n, 'fan_out', 0) > 15]
    
    file_nodes = [n for n in graph.nodes if n.node_type == "file"]
    most_complex_file = max(file_nodes, key=lambda n: getattr(n, 'complexity', 0), default=None)
    complex_file_str = f"{most_complex_file.file_path} (Complexity: {getattr(most_complex_file, 'complexity', 0)})" if most_complex_file else "None identified"

    layers_dict = getattr(graph.stats, 'architecture_layers', {})
    layers_str = ", ".join([f"{k}: {v} files" for k, v in layers_dict.items()]) if layers_dict else "Unknown"
    
    cycles_list = getattr(graph.stats, 'detailed_cycles', [])
    cycles_str = "\n".join([" -> ".join(c) for c in cycles_list[:5]]) if cycles_list else "None detected"

    tree_lines = [f"{n.file_path} (LOC: {n.loc}, Layer: {getattr(n, 'architecture_layer', 'Unknown')})" for n in file_nodes]
    compact_tree = "\n".join(tree_lines[:150]) 
    
    prompt = f"""
    You are an elite Senior Systems Architect. Analyze this repository structure and provide a highly specific, data-driven Executive Architecture Report. 
    Do NOT use generic filler text. You MUST reference the exact mathematical metrics, architectural layers, and anomalies provided below.

    Format your response in Markdown with EXACTLY these 8 sections:
    
    1. Repository Grade & Overall Health (Grade: {graph.stats.grade}, Total Files: {graph.stats.total_files})
    2. Architecture Summary (Analyze this layer distribution: {layers_str})
    3. Critical & Central Modules (Analyze these High-Centrality files: {', '.join(graph.stats.critical_modules) if graph.stats.critical_modules else 'None detected'})
    4. Most Complex Component (Explain why {complex_file_str} is the heaviest component)
    5. God Files (Files doing too much: {', '.join(god_files) if god_files else 'None detected'})
    6. Dead Code (Isolated files: {dead_files_count} total)
    7. Dependency Cycles (Address these exact routing cycles: {cycles_str})
    8. Refactoring Suggestions (Provide 3 specific actions based strictly on the metrics above)
    
    File Tree (with Layer Context):
    {compact_tree}
    """
    
    try:
        response = await ai_model.generate_content_async(prompt)
        set_cached(cache_key, response.text)
        return {"report": response.text, "cached": False}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/impact")
async def impact_explorer(req: ImpactReq):
    target = str(Path(req.repo_path).resolve())
    if target not in GRAPH_CACHE:
        raise HTTPException(status_code=400, detail="Repository not scanned yet.")
        
    graph = GRAPH_CACHE[target]
    
    node_map = {n.id: n for n in graph.nodes}
    
    target_node = next((n for n in graph.nodes if n.file_path == req.file_path), None)
    if not target_node:
        raise HTTPException(status_code=404, detail="File not found in graph.")
        
    reverse_adj = defaultdict(list)
    for edge in graph.edges:
        reverse_adj[edge.target].append(edge.source)

    affected_nodes = []
    visited = {target_node.id}
    queue = [(target_node.id, 0)]
    
    while queue:
        current_id, dist = queue.pop(0)
        for source_id in reverse_adj.get(current_id, []):
            if source_id not in visited:
                visited.add(source_id)
                queue.append((source_id, dist + 1))
                
                src_node = node_map.get(source_id)
                if src_node:
                    affected_nodes.append({
                        "label": src_node.label,
                        "distance": dist + 1,
                        "health_score": getattr(src_node, 'health_score', 100)
                    })
                
    return {"target": req.file_path, "impacted_files": affected_nodes}

@app.post("/api/smells")
async def architecture_smells(req: AnalyzeReq):
    target = str(Path(req.repo_path).resolve())
    if target not in GRAPH_CACHE:
        raise HTTPException(status_code=400, detail="Repository not scanned yet.")
        
    graph = GRAPH_CACHE[target]
    
    god_files = [n for n in graph.nodes if n.node_type == "file" and getattr(n, 'fan_out', 0) > 15]
    large_files = [n for n in graph.nodes if n.node_type == "file" and n.loc > 500]
    isolated_files = [n for n in graph.nodes if n.node_type == "file" and getattr(n, 'is_dead', False)]
    complex_files = [n for n in graph.nodes if n.node_type == "file" and getattr(n, 'complexity', 0) > 20]
    
    return {
        "god_files": god_files,
        "large_files": large_files,
        "isolated_files": isolated_files,
        "complex_files": complex_files,
        "cyclic_nodes": graph.stats.cyclic_nodes
    }
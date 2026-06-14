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
        return {"path": [], "message": "No dependency path found."}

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

    # --- UPGRADED: Strict RAG Grounding ---
    if not top_matches:
        # Prevent hallucination entirely by bypassing the LLM if no files match
        return {
            "answer": "Not Found in current context. The exact keywords or concepts requested could not be confidently mapped to specific files in this repository. Please try a more specific search.", 
            "matches": [], 
            "confidence": 0
        }

    context = ", ".join([f"{n.file_path} (Funcs: {n.function_count}, Classes: {n.class_count})" for n in top_matches])
    
    prompt = f"""
    User asks: '{req.query}'
    
    Relevant Files Context: {context}
    
    RULES:
    1. Answer ONLY using the provided Relevant Files Context.
    2. Give a clear, direct answer explaining how these specific files relate to the query.
    3. If the answer cannot be determined from these specific files, you MUST reply exactly with 'Not Found in current context.' Do NOT invent general software engineering answers.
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
    
    # --- UPGRADED: Extracting Hyper-Specific Metrics for the Prompt ---
    dead_files_count = len([n for n in graph.nodes if getattr(n, 'is_dead', False)])
    god_files = [n.file_path for n in graph.nodes if n.node_type == "file" and getattr(n, 'fan_out', 0) > 15]
    
    # Find the most complex file safely
    file_nodes = [n for n in graph.nodes if n.node_type == "file"]
    most_complex_file = max(file_nodes, key=lambda n: getattr(n, 'complexity', 0), default=None)
    complex_file_str = f"{most_complex_file.file_path} (Complexity Score: {getattr(most_complex_file, 'complexity', 0)})" if most_complex_file else "None identified"

    tree_lines = [f"{n.file_path} (LOC: {n.loc}, Complexity: {getattr(n, 'complexity', 0)})" for n in graph.nodes if n.node_type == "file"]
    compact_tree = "\n".join(tree_lines[:150]) 
    
    prompt = f"""
    You are a strict Senior Software Architect. Analyze this repository structure and provide a highly specific, data-driven Architecture Report. 
    Do NOT use generic filler text. You MUST reference the exact files, metrics, and anomalies provided below.

    Format your response in Markdown with EXACTLY these 5 sections:
    
    1. Repository Grade & Health (Analyze the overall grade: {graph.stats.grade})
    2. Most Complex Component (Explain why {complex_file_str} is the heaviest component)
    3. Core Modules (Analyze these specific core files: {', '.join(graph.stats.critical_modules) if graph.stats.critical_modules else 'None detected'})
    4. Technical Debt & Risks (Address {len(graph.stats.cyclic_nodes)} cycles, {dead_files_count} dead files, and these God Files: {', '.join(god_files) if god_files else 'None detected'})
    5. Refactoring Suggestions (Provide 2-3 specific actions based strictly on the anomalies above)
    
    File Tree (with Code Metrics):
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
import os
import difflib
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
# Intentional for local demo purposes; restrict in production environments
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

init_db()

# Configure the Gemini client
genai.configure(api_key=os.environ.get("GEMINI_API_KEY", ""))
ai_model = genai.GenerativeModel('gemini-2.5-flash')

# --- Global Memory Cache ---
GRAPH_CACHE = {} 

# --- Request Models ---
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

# --- Path Validation Security ---
def is_safe_path(repo_root: str, target_path: str) -> bool:
    try:
        base = os.path.abspath(repo_root)
        target = os.path.abspath(target_path)
        return os.path.commonpath([base, target]) == base
    except ValueError:
        return False

# --- Core Endpoints ---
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
    
    # Store in cache for instant lookups
    GRAPH_CACHE[str(target)] = result 
    
    return result

@app.post("/api/explain")
async def explain(req: ExplainReq):
    if not is_safe_path(req.repo_root, req.file_path):
        raise HTTPException(status_code=403, detail="Path traversal blocked. File outside repository.")

    try:
        content = Path(req.file_path).read_text(encoding='utf-8', errors='ignore')[:6000]
    except Exception:
        raise HTTPException(status_code=404, detail="File unreadable.")

    cache_key = f"{req.level}:{hashlib.sha256(content.encode()).hexdigest()}"
    
    cached_summary, was_cached = get_cached(cache_key)
    if cached_summary:
        return {"summary": cached_summary, "cached": True}

    if req.level == "refactor":
        prompt = f"This file has poor architecture. Suggest 3 specific, actionable refactors naming the functions to extract:\n\n```\n{content}\n```"
    elif req.level == "folder":
        prompt = f"Based on these file names and snippets, summarize the purpose of this directory in 2 sentences:\n\n{content}"
    else:
        prompt = f"Explain what this code does in 3 simple sentences:\n\n```\n{content}\n```"

    try:
        response = await ai_model.generate_content_async(prompt)
        summary = response.text
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI API Error: {str(e)}")
    
    set_cached(cache_key, summary)
    return {"summary": summary, "cached": False}

# Wow-Factor Endpoints
@app.post("/api/ask")
async def ask_repository(req: AskReq):
    target = str(Path(req.repo_path).resolve())
    if target not in GRAPH_CACHE:
        raise HTTPException(status_code=400, detail="Repository not scanned yet. Please run a scan first.")

    graph = GRAPH_CACHE[target]
    query = req.query.lower()
    words = query.split()
    results = []

    for node in graph.nodes:
        if node.node_type != "file":
            continue

        score = 0
        label_lower = node.label.lower()
        path_lower = node.file_path.lower()

        if query in label_lower or query in path_lower:
            score += 100
        matches = difflib.get_close_matches(query, [label_lower], n=1, cutoff=0.6)
        if matches:
            score += 50
        for word in words:
            if len(word) > 3 and (word in label_lower or word in path_lower):
                score += 10

        if score > 0:
            results.append({"node": node, "score": score})

    results.sort(key=lambda x: x["score"], reverse=True)
    return {
        "query": req.query,
        "matches": [r["node"] for r in results[:5]]
    }

@app.post("/api/report")
async def architecture_report(req: AnalyzeReq):
    target = str(Path(req.repo_path).resolve())
    if target not in GRAPH_CACHE:
        raise HTTPException(status_code=400, detail="Repository not scanned yet.")
    
    graph = GRAPH_CACHE[target]
    tree_lines = [f"{node.file_path} (LOC: {node.loc}, Complexity: {node.complexity})" for node in graph.nodes if node.node_type == "file"]
    compact_tree = "\n".join(tree_lines[:150]) 
    
    prompt = f"""
    Analyze this repository structure and provide an AI Architecture Report.
    Format your response in Markdown with exactly these 3 sections:
    ### 1. Project Overview
    ### 2. Architecture Layers
    ### 3. Potential Issues
    
    Repository Stats: Total Files: {graph.stats.total_files}, Total LOC: {graph.stats.total_loc}
    
    File Tree & Metrics:
    {compact_tree}
    """
    
    try:
        response = await ai_model.generate_content_async(prompt)
        return {"report": response.text}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI API Error: {str(e)}")

@app.post("/api/impact")
async def impact_explorer(req: ImpactReq):
    target = str(Path(req.repo_path).resolve())
    if target not in GRAPH_CACHE:
        raise HTTPException(status_code=400, detail="Repository not scanned yet.")
        
    graph = GRAPH_CACHE[target]
    target_node = next((n for n in graph.nodes if n.file_path == req.file_path), None)
    if not target_node:
        raise HTTPException(status_code=404, detail="File not found in graph.")
        
    affected_ids = set()
    queue = [target_node.id]
    
    while queue:
        current_id = queue.pop(0)
        for edge in graph.edges:
            if edge.target == current_id and edge.source not in affected_ids:
                affected_ids.add(edge.source)
                queue.append(edge.source)
                
    affected_files = [n.file_path for n in graph.nodes if n.id in affected_ids]
    return {"target": req.file_path, "impacted_files": affected_files}

@app.post("/api/smells")
async def architecture_smells(req: AnalyzeReq):
    target = str(Path(req.repo_path).resolve())
    if target not in GRAPH_CACHE:
        raise HTTPException(status_code=400, detail="Repository not scanned yet.")
        
    graph = GRAPH_CACHE[target]
    
    god_files = [n for n in graph.nodes if n.node_type == "file" and n.fan_out > 10]
    large_files = [n for n in graph.nodes if n.node_type == "file" and n.loc > 500]
    isolated_files = [n for n in graph.nodes if n.node_type == "file" and n.is_dead]
    
    return {
        "god_files": god_files,
        "large_files": large_files,
        "isolated_files": isolated_files,
        "cyclic_nodes": graph.stats.cyclic_nodes
    }
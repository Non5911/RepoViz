import os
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

class AnalyzeReq(BaseModel):
    repo_path: str

class ExplainReq(BaseModel):
    repo_root: str  # Added for path validation
    file_path: str
    level: str = "file" 

# --- Path Validation Security ---
def is_safe_path(repo_root: str, target_path: str) -> bool:
    """Ensures the target path does not escape the repository root."""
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
    
    # Generate the graph data
    result = await run_in_threadpool(build_graph, str(target))
    
    # Store the analytics in your SQLite database
    log_scan(str(target), result.stats) 
    
    return result

@app.post("/api/explain")
async def explain(req: ExplainReq):
    # Block path traversal attacks immediately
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
        # Use Gemini's async generation
        response = await ai_model.generate_content_async(prompt)
        summary = response.text
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI API Error: {str(e)}")
    
    set_cached(cache_key, summary)
    return {"summary": summary, "cached": False}
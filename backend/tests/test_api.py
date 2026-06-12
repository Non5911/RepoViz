import pytest
from fastapi.testclient import TestClient
import sys
import os

# Ensure the test file can find your main backend module
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from main import app, is_safe_path

client = TestClient(app)

def test_health_check():
    """Ensure the API is alive and responding."""
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}

def test_path_traversal_logic():
    """Test the Security fix to ensure malicious paths are caught mathematically."""
    repo_root = "/users/dev/repoviz"
    
    # Valid child paths should pass
    assert is_safe_path(repo_root, "/users/dev/repoviz/backend/main.py") == True
    assert is_safe_path(repo_root, "/users/dev/repoviz/frontend/index.js") == True
    
    # Malicious escape attempts must fail
    assert is_safe_path(repo_root, "/etc/passwd") == False
    assert is_safe_path(repo_root, "/users/dev/repoviz/../../../etc/shadow") == False

def test_explain_endpoint_blocks_traversal():
    """Test that the /api/explain endpoint actively returns a 403 on traversal attempts."""
    response = client.post("/api/explain", json={
        "repo_root": "/safe/repo",
        "file_path": "../../../etc/passwd",
        "level": "file"
    })
    assert response.status_code == 403
    assert "Path traversal blocked" in response.json()["detail"]

def test_graph_endpoint_invalid_directory():
    """Test that the scanner gracefully rejects paths that do not exist."""
    response = client.post("/api/graph", json={
        "repo_path": "/this/path/does/not/exist/anywhere"
    })
    assert response.status_code == 400
    assert "Directory not found" in response.json()["detail"]
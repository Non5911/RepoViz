import os
from pathlib import Path

SKIP_DIRS = {'.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build'}
SUPPORTED_EXTS = {'.py', '.js', '.ts', '.jsx', '.tsx', '.c', '.cpp', '.h', '.hpp'}

def get_language(ext: str) -> str:
    mapping = {'.py': 'python', '.js': 'javascript', '.ts': 'typescript', 
               '.c': 'c', '.cpp': 'cpp', '.h': 'c', '.hpp': 'cpp'}
    return mapping.get(ext, 'unknown')

def count_loc(file_path: Path) -> int:
    try:
        with open(file_path, 'r', encoding='utf-8', errors='ignore') as f:
            return sum(1 for line in f if line.strip())
    except Exception:
        return 0

def walk_repo(repo_root: str) -> dict:
    root = Path(repo_root).resolve()
    folders = {}
    files = {}

    folder_id_counter = [0]
    file_id_counter = [0]

    def gen_fid(is_folder=False):
        if is_folder:
            folder_id_counter[0] += 1
            return f"folder_{folder_id_counter[0]}"
        file_id_counter[0] += 1
        return f"file_{file_id_counter[0]}"

    folders[str(root)] = {'id': gen_fid(True), 'label': root.name, 'file_path': str(root), 'parent_id': None, 'child_count': 0}

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        current = Path(dirpath).resolve()
        current_str = str(current)
        
        if current_str not in folders: continue
        current_folder_id = folders[current_str]['id']

        for d in dirnames:
            child_path = str((current / d).resolve())
            folders[child_path] = {'id': gen_fid(True), 'label': d, 'file_path': child_path, 'parent_id': current_folder_id, 'child_count': 0}

        for fname in filenames:
            fp = current / fname
            ext = fp.suffix.lower()
            if ext not in SUPPORTED_EXTS: continue
            
            files[str(fp)] = {
                'id': gen_fid(), 'label': fname, 'file_path': str(fp), 
                'extension': ext, 'loc': count_loc(fp), 'language': get_language(ext),
                'parent_id': current_folder_id
            }
            folders[current_str]['child_count'] += 1

    return {'folders': folders, 'files': files}
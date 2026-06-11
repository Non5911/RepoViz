import ast
import re
from pathlib import Path

ENTRY_FILES = {'main.py', 'app.py', 'index.js', 'index.ts', 'main.c', 'main.cpp'}

def _js_ts_complexity(content: str) -> int:
    keywords = r'\b(if|else\s+if|for|while|switch|case|catch|&&|\|\||\?)\b'
    return 1 + len(re.findall(keywords, content))

def _c_cpp_complexity(content: str) -> int:
    keywords = r'\b(if|else\s+if|for|while|switch|case|catch|do)\b'
    logical = r'(&&|\|\|)'
    return 1 + len(re.findall(keywords, content)) + len(re.findall(logical, content))

def parse_file(file_path: str, repo_root: str) -> dict:
    fp = Path(file_path)
    ext = fp.suffix.lower()
    try:
        content = fp.read_text(encoding='utf-8', errors='ignore')
    except Exception:
        return {'imports': [], 'complexity': 1, 'is_entry': False}

    imports, complexity = [], 1

    if ext == '.py':
        try:
            tree = ast.parse(content)
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    imports.extend([{'module': n.name} for n in node.names])
                elif isinstance(node, ast.ImportFrom) and node.module:
                    imports.append({'module': node.module})
                elif isinstance(node, (ast.If, ast.For, ast.While, ast.Try)):
                    complexity += 1
        except SyntaxError:
            pass
            
    elif ext in ('.js', '.ts', '.jsx', '.tsx'):
        patterns = [r'''(?:import|export).*?['"]([^'"]+)['"]''', r'''require\s*\(\s*['"]([^'"]+)['"]\s*\)''']
        for p in patterns:
            imports.extend([{'module': m.group(1)} for m in re.finditer(p, content)])
        complexity = _js_ts_complexity(content)
        
    elif ext in ('.c', '.cpp', '.h', '.hpp'):
        imports = [{'module': m.group(1)} for m in re.finditer(r'#include\s+"([^"]+)"', content)]
        complexity = _c_cpp_complexity(content)

    return {
        'imports': imports,
        'complexity': complexity,
        'is_entry': fp.name in ENTRY_FILES
    }
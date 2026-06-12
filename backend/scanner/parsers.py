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
        # Return 0 for functions and classes if unreadable
        return {'imports': [], 'complexity': 1, 'is_entry': False, 'functions': 0, 'classes': 0}

    # Initialize the new counters alongside imports and complexity
    imports, complexity, funcs, classes = [], 1, 0, 0

    if ext == '.py':
        try:
            tree = ast.parse(content)
            for node in ast.walk(tree):
                # Count Python functions and classes using AST
                if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    funcs += 1
                elif isinstance(node, ast.ClassDef):
                    classes += 1
                
                elif isinstance(node, ast.Import):
                    imports.extend([{'module': n.name} for n in node.names])
                
                elif isinstance(node, ast.ImportFrom):
                    module = node.module
                    if node.level > 0:
                        try:
                            rel_dir = fp.parent.resolve().relative_to(Path(repo_root).resolve())
                            parts = list(rel_dir.parts)
                            for _ in range(node.level - 1):
                                if parts: parts.pop()
                            
                            base = ".".join(parts)
                            if module:
                                resolved = f"{base}.{module}" if base else module
                                imports.append({'module': resolved})
                                for n in node.names:
                                    imports.append({'module': f"{resolved}.{n.name}"})
                            else:
                                for n in node.names:
                                    resolved = f"{base}.{n.name}" if base else n.name
                                    imports.append({'module': resolved})
                        except ValueError:
                            if module: imports.append({'module': module})
                    
                    elif module:
                        imports.append({'module': module})
                        for n in node.names:
                            imports.append({'module': f"{module}.{n.name}"})
                            
                elif isinstance(node, (ast.If, ast.For, ast.While, ast.Try)):
                    complexity += 1
        except SyntaxError:
            pass
            
    elif ext in ('.js', '.ts', '.jsx', '.tsx'):
        patterns = [r'''(?:import|export).*?['"]([^'"]+)['"]''', r'''require\s*\(\s*['"]([^'"]+)['"]\s*\)''']
        for p in patterns:
            imports.extend([{'module': m.group(1)} for m in re.finditer(p, content)])
        complexity = _js_ts_complexity(content)
        # Count JS/TS functions and classes using Regex 
        funcs = len(re.findall(r'\bfunction\s+\w+|=>', content))
        classes = len(re.findall(r'\bclass\s+\w+', content))
        
    elif ext in ('.c', '.cpp', '.h', '.hpp'):
        imports = [{'module': m.group(1)} for m in re.finditer(r'#include\s+"([^"]+)"', content)]
        complexity = _c_cpp_complexity(content)
        # Count C/C++ functions and classes using Regex 
        funcs = len(re.findall(r'\b\w+\s+\w+\s*\([^)]*\)\s*\{', content))
        classes = len(re.findall(r'\bclass\s+\w+', content))

    return {
        'imports': imports,
        'complexity': complexity,
        'is_entry': fp.name in ENTRY_FILES,
        # Return the newly calculated metrics 
        'functions': funcs,
        'classes': classes
    }
import axios from 'axios';

const API_URL = 'http://localhost:8000/api';

export const analyzeRepo = async (repoPath: string) => {
  const response = await axios.post(`${API_URL}/graph`, { repo_path: repoPath });
  return response.data;
};

// Call the Gemini explain endpoint
export const explainFile = async (repoRoot: string, filePath: string, level: string = 'file') => {
  const response = await axios.post(`${API_URL}/explain`, { 
    repo_root: repoRoot, 
    file_path: filePath,
    level: level 
  });
  return response.data;
};
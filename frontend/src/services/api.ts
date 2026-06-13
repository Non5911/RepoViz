import axios from 'axios';

const API_URL = 'http://localhost:8000/api';

export const analyzeRepo = async (repoPath: string) => {
  const response = await axios.post(`${API_URL}/graph`, { repo_path: repoPath });
  return response.data;
};

export const explainFile = async (repoRoot: string, filePath: string, level: string = 'file') => {
  const response = await axios.post(`${API_URL}/explain`, { 
    repo_root: repoRoot, 
    file_path: filePath,
    level: level 
  });
  return response.data;
};

export const askRepo = async (repoPath: string, query: string) => {
  const response = await axios.post(`${API_URL}/ask`, {
    repo_path: repoPath,
    query: query
  });
  return response.data;
};

export const getArchitectureReport = async (repoPath: string) => {
  const response = await axios.post(`${API_URL}/report`, { repo_path: repoPath });
  return response.data;
};

export const getSmells = async (repoPath: string) => {
  const response = await axios.post(`${API_URL}/smells`, { repo_path: repoPath });
  return response.data;
};

export const getImpact = async (repoPath: string, filePath: string) => {
  const response = await axios.post(`${API_URL}/impact`, { 
    repo_path: repoPath,
    file_path: filePath 
  });
  return response.data;
};
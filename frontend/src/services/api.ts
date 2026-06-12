import axios from 'axios';

const API_URL = 'http://localhost:8000/api';

export const analyzeRepo = async (repoPath: string) => {
  const response = await axios.post(`${API_URL}/graph`, { repo_path: repoPath });
  return response.data;
};
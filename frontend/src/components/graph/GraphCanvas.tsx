import { useState, useCallback, useMemo } from 'react';
import { 
  ReactFlow, 
  addEdge, 
  Background, 
  Controls, 
  MiniMap, 
  useNodesState, 
  useEdgesState,
  MarkerType
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import * as dagre from 'dagre';
import ReactMarkdown from 'react-markdown';
import { toPng } from 'html-to-image';
import { analyzeRepo, explainFile, askRepo, getArchitectureReport, getSmells, getImpact } from '../../services/api';
import FileNode from './FileNode';

const getLayoutedElements = (nodes: any[], edges: any[], direction = 'TB') => {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({ rankdir: direction, ranksep: 180, nodesep: 120 });

  nodes.forEach((node) => {
    dagreGraph.setNode(node.id, { width: 180, height: 60 });
  });

  edges.forEach((edge) => {
    dagreGraph.setEdge(edge.source, edge.target);
  });

  dagre.layout(dagreGraph);

  const layoutedNodes = nodes.map((node) => {
    const nodeWithPosition = dagreGraph.node(node.id);
    return {
      ...node,
      targetPosition: 'top',
      sourcePosition: 'bottom',
      position: {
        x: nodeWithPosition.x - 90,
        y: nodeWithPosition.y - 30,
      },
    };
  });

  return { nodes: layoutedNodes, edges };
};

export default function GraphCanvas() {
  const [repoPath, setRepoPath] = useState('');
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [loading, setLoading] = useState(false);
  
  const [repoStats, setRepoStats] = useState<any>(null);
  
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const [explanation, setExplanation] = useState<string | null>(null);
  const [isExplaining, setIsExplaining] = useState(false);
  const [isRefactoring, setIsRefactoring] = useState(false);

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatQuery, setChatQuery] = useState('');
  const [chatHistory, setChatHistory] = useState<{role: 'user'|'ai', text: string}[]>([]);
  const [isAsking, setIsAsking] = useState(false);

  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [reportText, setReportText] = useState<string | null>(null);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);

  const [isSmellsModalOpen, setIsSmellsModalOpen] = useState(false);
  const [smellsData, setSmellsData] = useState<any>(null);
  const [isLoadingSmells, setIsLoadingSmells] = useState(false);

  const [isStatsModalOpen, setIsStatsModalOpen] = useState(false);

  const [impactResults, setImpactResults] = useState<any[] | null>(null);
  const [isCalculatingImpact, setIsCalculatingImpact] = useState(false);

  const [isPathExplorerOpen, setIsPathExplorerOpen] = useState(false);
  const [pathSource, setPathSource] = useState('');
  const [pathTarget, setPathTarget] = useState('');
  const [pathResult, setPathResult] = useState<any>(null);
  const [isFindingPath, setIsFindingPath] = useState(false);

  const [heatmapMode, setHeatmapMode] = useState<'default'|'health'|'layer'>('default');

  const nodeTypes = useMemo(() => ({ fileNode: FileNode }), []);

  const filteredNodes = useMemo(() => {
    const pathLabels = pathResult?.path || [];

    return nodes.map((node: any) => {
      const isImpacted = impactResults 
        ? impactResults.some((r: any) => r.label === node.data.label) || node.id === selectedNode?.id
        : false;
      
      const inPath = pathLabels.includes(node.data.label);
      const isDimmed = searchTerm ? !node.data.label.toLowerCase().includes(searchTerm.toLowerCase()) : false;
        
      return {
        ...node,
        data: { ...node.data, isImpacted, inPath, isDimmed, heatmapMode } 
      };
    });
  }, [nodes, searchTerm, impactResults, selectedNode, pathResult, heatmapMode]);

  const matchCount = useMemo(() => {
    if (!searchTerm) return 0;
    return filteredNodes.filter((n: any) => !n.data.isDimmed).length;
  }, [filteredNodes, searchTerm]);

  const renderedEdges = useMemo(() => {
    const pathLabels = pathResult?.path || [];
    const hasPath = pathLabels.length >= 2;
    
    const labelToId: Record<string, string> = {};
    nodes.forEach((n: any) => { labelToId[n.data.label] = n.id; });
    
    const pathEdgeSet = new Set();
    if (hasPath) {
      for (let i = 0; i < pathLabels.length - 1; i++) {
        pathEdgeSet.add(`${labelToId[pathLabels[i]]}->${labelToId[pathLabels[i+1]]}`);
      }
    }

    return edges.map((e: any) => {
      const isPath = pathEdgeSet.has(`${e.source}->${e.target}`);
      const isStructure = e.edge_type === "structure";

      if (hasPath && !isPath) {
        return { ...e, style: { stroke: '#1e293b', strokeWidth: 1, opacity: 0.1 }, animated: false };
      }

      if (isPath) {
        return { ...e, animated: true, style: { stroke: '#38bdf8', strokeWidth: 4, filter: 'drop-shadow(0 0 8px #38bdf8)', zIndex: 100 } };
      }

      return {
        ...e,
        animated: !isStructure,
        style: isStructure 
          ? { stroke: '#475569', strokeWidth: 2, strokeDasharray: '5,5' } 
          : { stroke: '#06b6d4', strokeWidth: 1.5, opacity: 0.6 }, 
        markerEnd: isStructure ? undefined : { type: MarkerType.ArrowClosed, color: '#06b6d4' }
      };
    });
  }, [edges, pathResult, nodes]);

  const handleAnalyze = async () => {
    if (!repoPath) return;
    setLoading(true);
    setSelectedNode(null); 
    setSearchTerm(''); 
    setExplanation(null); 
    setReportText(null); 
    setSmellsData(null); 
    setImpactResults(null);
    setPathResult(null);
    setRepoStats(null);
    try {
      const data = await analyzeRepo(repoPath);
      setRepoStats(data.stats);
      
      const rfNodes = data.nodes.map((n: any) => {
        let healthColor = '#64748b'; 
        let healthScore = 100;

        if (n.node_type !== 'folder') {
          const locPen = Math.min(Math.floor((n.loc || 0) / 15), 40);
          const depPen = Math.min((n.fan_out || 0) * 3, 30);
          const ccPen = Math.min((n.complexity || 0) * 2, 30);
          healthScore = Math.max(0, 100 - locPen - depPen - ccPen);
          if (healthScore >= 80) healthColor = '#10b981'; 
          else if (healthScore >= 60) healthColor = '#eab308'; 
          else healthColor = '#ef4444'; 
        }

        const isDead = n.is_dead || false;
        const isCore = (n.fan_out || 0) > 10 || (n.fan_in || 0) > 10;
        const isEntry = n.label === 'main.py' || n.label === 'index.js' || n.label === 'app.py' || n.label === 'index.ts';

        return {
          id: n.id,
          type: 'fileNode',
          data: { ...n, healthColor, healthScore, isDead, isCore, isEntry, isImpacted: false, inPath: false }, 
          position: { x: 0, y: 0 },
        };
      });
      
      const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(rfNodes, data.edges);
      
      setNodes(layoutedNodes as any);
      setEdges(layoutedEdges as any);
    } catch (error) {
      console.error("Analysis failed:", error);
      alert("Failed to analyze repository. Check path and backend.");
    } finally {
      setLoading(false);
    }
  };

  const handleExplain = async () => {
    if (!selectedNode || !repoPath) return;
    setIsExplaining(true);
    setExplanation(null);
    try {
      const isFolder = selectedNode.data.node_type === 'folder' || selectedNode.data.language?.toUpperCase() === 'FOLDER';
      const level = isFolder ? 'folder' : 'file';
      const data = await explainFile(repoPath, selectedNode.data.file_path, level);
      setExplanation(`**Explanation:**\n\n${data.summary}`);
    } catch (error) {
      setExplanation("Failed to fetch explanation.");
    } finally {
      setIsExplaining(false);
    }
  };

  const handleRefactor = async () => {
    if (!selectedNode || !repoPath) return;
    setIsRefactoring(true);
    setExplanation(null);
    try {
      const data = await explainFile(repoPath, selectedNode.data.file_path, 'refactor');
      setExplanation(`**Refactoring Suggestions:**\n\n${data.summary}`);
    } catch (error) {
      setExplanation("Failed to fetch refactoring suggestions.");
    } finally {
      setIsRefactoring(false);
    }
  };

  const handleAskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatQuery.trim() || !repoPath) return;

    const userMessage = chatQuery;
    setChatHistory(prev => [...prev, { role: 'user', text: userMessage }]);
    setChatQuery('');
    setIsAsking(true);

    try {
      const response = await askRepo(repoPath, userMessage);
      setChatHistory(prev => [...prev, { role: 'ai', text: response.answer }]);
    } catch (error) {
      setChatHistory(prev => [...prev, { role: 'ai', text: 'Error connecting to AI. Please try a different query.' }]);
    } finally {
      setIsAsking(false);
    }
  };

  const handleFindPath = async () => {
    if (!repoPath || !pathSource || !pathTarget) return;
    setIsFindingPath(true);
    setPathResult(null);
    try {
      const response = await fetch('http://localhost:8000/api/path', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo_path: repoPath, source_path: pathSource, target_path: pathTarget })
      });
      const data = await response.json();
      setPathResult(data);
    } catch (error) {
      setPathResult({ path: [], message: "Failed to connect to backend." });
    } finally {
      setIsFindingPath(false);
    }
  };

  const handleGenerateReport = async () => {
    if (!repoPath || nodes.length === 0) return alert("Please analyze a repo first!");
    setIsReportModalOpen(true);
    if (reportText) return; 
    setIsGeneratingReport(true);
    try {
      const data = await getArchitectureReport(repoPath);
      setReportText(data.report);
    } catch (error) {
      setReportText("Failed to generate report.");
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const downloadReport = () => {
    if (!reportText) return;
    const blob = new Blob([reportText], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Architecture_Report.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadImage = () => {
    const flowElement = document.querySelector('.react-flow') as HTMLElement;
    if (!flowElement) return;
    toPng(flowElement, { backgroundColor: '#0f172a' }).then((dataUrl) => {
      const a = document.createElement('a');
      a.setAttribute('download', 'architecture-diagram.png');
      a.setAttribute('href', dataUrl);
      a.click();
    });
  };

  const handleCheckSmells = async () => {
    if (!repoPath || nodes.length === 0) return alert("Please analyze a repo first!");
    setIsSmellsModalOpen(true);
    if (smellsData) return;
    setIsLoadingSmells(true);
    try {
      const data = await getSmells(repoPath);
      setSmellsData(data);
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoadingSmells(false);
    }
  };

  const handleImpactAnalysis = async () => {
    if (!selectedNode || !repoPath) return;
    setIsCalculatingImpact(true);
    setImpactResults(null);
    try {
      const data = await getImpact(repoPath, selectedNode.data.file_path);
      setImpactResults(data.impacted_files);
    } catch (error) {
      console.error("Impact analysis failed:", error);
      alert("Failed to analyze impact.");
    } finally {
      setIsCalculatingImpact(false);
    }
  };

  const onConnect = useCallback((params: any) => setEdges((eds) => addEdge(params, eds) as any), [setEdges]);
  const onNodeClick = useCallback((_event: any, node: any) => { 
    setSelectedNode(node); 
    setExplanation(null); 
    setImpactResults(null); 
  }, []);

  const isFolder = selectedNode?.data?.node_type === 'folder' || selectedNode?.data?.language?.toUpperCase() === 'FOLDER';
  const fileNodesList = nodes.filter((n:any) => n.data.node_type !== 'folder');

  const locPenalty = selectedNode ? Math.min(Math.floor((selectedNode.data.loc || 0) / 15), 40) : 0;
  const depPenalty = selectedNode ? Math.min((selectedNode.data.fan_out || 0) * 3, 30) : 0;
  const ccPenalty = selectedNode ? Math.min((selectedNode.data.complexity || 0) * 2, 30) : 0;

  const riskLevel = impactResults ? (impactResults.length > 10 ? 'CRITICAL 🚨' : impactResults.length > 5 ? 'HIGH ⚠️' : 'LOW ✅') : '';
  const riskColor = impactResults ? (impactResults.length > 10 ? '#ef4444' : impactResults.length > 5 ? '#f97316' : '#10b981') : '';

  const graphDensity = fileNodesList.length > 1 ? (edges.length / (fileNodesList.length * (fileNodesList.length - 1))).toFixed(4) : "0";

  return (
    <div style={{ margin: 0, padding: 0, width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ height: '80px', background: '#1e293b', display: 'flex', alignItems: 'center', padding: '0 20px', gap: '15px', zIndex: 1000, borderBottom: '1px solid #334155' }}>
        <input type="text" value={repoPath} onChange={(e) => setRepoPath(e.target.value)} placeholder="Enter absolute path" style={{ width: '350px', padding: '10px', borderRadius: '4px', border: '1px solid #475569', background: '#0f172a', color: 'white' }} />
        <button onClick={handleAnalyze} style={{ padding: '10px 20px', cursor: 'pointer', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '4px', fontWeight: 'bold' }}>{loading ? 'Analyzing...' : 'Analyze Repo'}</button>
        <div style={{ width: '1px', height: '40px', background: '#475569', margin: '0 10px' }}></div>
        
        <div style={{ display: 'flex', flexDirection: 'column', position: 'relative' }}>
          <input type="text" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Search files..." style={{ width: '200px', padding: '10px', borderRadius: '4px', border: '1px solid #475569', background: '#0f172a', color: 'white' }} />
          {searchTerm && <span style={{ position: 'absolute', top: '40px', left: '0', fontSize: '10px', color: '#94a3b8', background: '#1e293b', padding: '2px 4px', borderRadius: '0 0 4px 4px' }}>{matchCount} matches found</span>}
        </div>
        
        <select value={heatmapMode} onChange={(e) => setHeatmapMode(e.target.value as any)} style={{ padding: '10px', borderRadius: '4px', background: '#0f172a', color: 'white', border: '1px solid #475569' }}>
          <option value="default">View: Default</option>
          <option value="layer">View: Architecture</option>
          <option value="health">View: Health Heatmap</option>
        </select>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: '10px' }}>
          <button onClick={downloadImage} style={{ padding: '10px 15px', cursor: 'pointer', background: '#0f172a', color: '#e2e8f0', border: '1px solid #475569', borderRadius: '4px', fontWeight: 'bold', transition: 'all 0.2s' }}>📸 Export</button>
          <button onClick={() => setIsStatsModalOpen(true)} style={{ padding: '10px 15px', cursor: 'pointer', background: '#0f172a', color: '#c084fc', border: '1px solid #c084fc', borderRadius: '4px', fontWeight: 'bold', transition: 'all 0.2s' }}>📊 Stats</button>
          <button onClick={handleCheckSmells} style={{ padding: '10px 15px', cursor: 'pointer', background: '#0f172a', color: '#fbbf24', border: '1px solid #fbbf24', borderRadius: '4px', fontWeight: 'bold', transition: 'all 0.2s' }}>🩺 Health</button>
          <button onClick={() => { setIsPathExplorerOpen(!isPathExplorerOpen); if (isPathExplorerOpen) setPathResult(null); }} style={{ padding: '10px 15px', cursor: 'pointer', background: isPathExplorerOpen ? '#0284c7' : '#0f172a', color: '#38bdf8', border: '1px solid #38bdf8', borderRadius: '4px', fontWeight: 'bold', transition: 'all 0.2s' }}>🛣️ Path Explorer</button>
          <button onClick={handleGenerateReport} style={{ padding: '10px 15px', cursor: 'pointer', background: '#0f172a', color: '#10b981', border: '1px solid #10b981', borderRadius: '4px', fontWeight: 'bold', transition: 'all 0.2s' }}>📄 Report</button>
          <button onClick={() => setIsChatOpen(!isChatOpen)} style={{ padding: '10px 15px', cursor: 'pointer', background: isChatOpen ? '#4c1d95' : 'transparent', color: '#a78bfa', border: '1px solid #a78bfa', borderRadius: '4px', fontWeight: 'bold', transition: 'all 0.2s' }}>💬 AI</button>
        </div>
      </div>

      {/* Added overflow: 'hidden' to the main content wrapper */}
      <div style={{ flexGrow: 1, position: 'relative', display: 'flex', background: '#0f172a', overflow: 'hidden' }}>
        
        <div style={{ flexGrow: 1, position: 'relative' }}>
          <ReactFlow nodes={filteredNodes as any} edges={renderedEdges as any} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onNodeClick={onNodeClick} fitView fitViewOptions={{ padding: 0.15 }} minZoom={0.05} colorMode="dark">
            <Background color="#1e293b" /> <Controls style={{ background: '#1e293b', fill: 'white' }} /> <MiniMap style={{ background: '#1e293b' }} nodeColor="#3b82f6" maskColor="rgba(15, 23, 42, 0.8)" />
          </ReactFlow>

          <div style={{ position: 'absolute', top: '20px', left: '20px', display: 'flex', flexDirection: 'column', gap: '20px', zIndex: 10, pointerEvents: 'none' }}>
            
            {repoStats && (
              <div style={{ pointerEvents: 'auto', background: 'rgba(15, 23, 42, 0.95)', padding: '20px', borderRadius: '12px', border: `1px solid #334155`, backdropFilter: 'blur(8px)', color: '#f8fafc', boxShadow: `0 10px 25px -5px rgba(0,0,0,0.5)`, minWidth: '320px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #334155', paddingBottom: '15px', marginBottom: '15px' }}>
                  <div>
                    <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px' }}>Codebase Grade</div>
                    <div style={{ fontSize: '38px', fontWeight: '900', color: repoStats.grade.includes('A') ? '#10b981' : (repoStats.grade.includes('B') ? '#3b82f6' : '#ef4444') }}>{repoStats.grade}</div>
                  </div>
                  <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <div style={{ fontSize: '13px' }}><span style={{ color: '#94a3b8'}}>Files:</span> <b>{repoStats.total_files}</b></div>
                      <div style={{ fontSize: '13px' }}><span style={{ color: '#94a3b8'}}>Cycles:</span> <b style={{ color: repoStats.detailed_cycles.length > 0 ? '#ef4444' : '#10b981' }}>{repoStats.detailed_cycles.length}</b></div>
                      <div style={{ fontSize: '13px' }}><span style={{ color: '#94a3b8'}}>Dead:</span> <b style={{ color: repoStats.dead_files.length > 0 ? '#eab308' : '#10b981' }}>{repoStats.dead_files.length}</b></div>
                  </div>
                </div>

                <div style={{ marginBottom: '15px' }}>
                  <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '5px' }}>⭐ Top Modules (Centrality)</div>
                  {repoStats.critical_modules.length > 0 ? repoStats.critical_modules.slice(0,3).map((c: string, i: number) => <div key={i} style={{ fontSize: '13px', color: '#a78bfa' }}>• {c}</div>) : <div style={{ fontSize: '13px', color: '#64748b' }}>None detected</div>}
                </div>

                <div>
                  <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '5px' }}>🚨 Refactoring Hotspots</div>
                  {repoStats.hotspots.length > 0 ? repoStats.hotspots.slice(0,3).map((h: string, i: number) => <div key={i} style={{ fontSize: '13px', color: '#ef4444' }}>• {h}</div>) : <div style={{ fontSize: '13px', color: '#10b981' }}>None detected</div>}
                </div>
              </div>
            )}

            {nodes.length > 0 && (
              <div style={{ pointerEvents: 'auto', background: 'rgba(15, 23, 42, 0.95)', padding: '15px', borderRadius: '8px', border: `1px solid #334155`, backdropFilter: 'blur(8px)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '10px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '2px' }}>Architecture Legend</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px', color: '#e2e8f0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}><div style={{ width: '8px', height: '8px', background: '#3b82f6', borderRadius: '2px' }}></div>API / Presentation</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}><div style={{ width: '8px', height: '8px', background: '#a855f7', borderRadius: '2px' }}></div>Data / Storage</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}><div style={{ width: '8px', height: '8px', background: '#10b981', borderRadius: '2px' }}></div>Business Core</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}><div style={{ width: '8px', height: '8px', background: '#f97316', borderRadius: '2px' }}></div>Infrastructure</div>
                </div>
                <div style={{ width: '100%', height: '1px', background: '#334155', margin: '4px 0' }}></div>
                <div style={{ fontSize: '10px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '2px' }}>Edge Types</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: '#e2e8f0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}><div style={{ width: '20px', height: '2px', background: '#06b6d4' }}></div>Direct Dependency</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}><div style={{ width: '20px', height: '2px', borderTop: '2px dashed #475569' }}></div>Folder Structure</div>
                </div>
              </div>
            )}
          </div>
        </div>

        {isStatsModalOpen && (
          <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(15, 23, 42, 0.85)', zIndex: 3000, display: 'flex', justifyContent: 'center', alignItems: 'center', backdropFilter: 'blur(4px)' }}>
            <div style={{ width: '400px', background: '#1e293b', borderRadius: '12px', border: '1px solid #334155', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)' }}>
              <div style={{ padding: '20px', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, color: '#c084fc', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '18px' }}>📊 Graph Theory Metrics</h2>
                <button onClick={() => setIsStatsModalOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '20px', cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '15px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', background: '#0f172a', padding: '15px', borderRadius: '8px' }}>
                  <span style={{ color: '#94a3b8' }}>Nodes (|V|)</span>
                  <span style={{ fontWeight: 'bold', color: '#e2e8f0' }}>{nodes.length}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', background: '#0f172a', padding: '15px', borderRadius: '8px' }}>
                  <span style={{ color: '#94a3b8' }}>Dependency Edges (|E|)</span>
                  <span style={{ fontWeight: 'bold', color: '#e2e8f0' }}>{edges.filter((e: any) => e.edge_type !== 'structure').length}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', background: '#0f172a', padding: '15px', borderRadius: '8px' }}>
                  <span style={{ color: '#94a3b8' }}>Structural Edges</span>
                  <span style={{ fontWeight: 'bold', color: '#e2e8f0' }}>{edges.filter((e: any) => e.edge_type === 'structure').length}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', background: '#0f172a', padding: '15px', borderRadius: '8px' }}>
                  <span style={{ color: '#94a3b8' }}>Graph Density</span>
                  <span style={{ fontWeight: 'bold', color: '#38bdf8' }}>{graphDensity}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {isPathExplorerOpen && (
          <div style={{ position: 'absolute', top: '20px', right: '400px', width: '350px', background: '#1e293b', borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', zIndex: 60, border: '1px solid #334155', overflow: 'hidden' }}>
            <div style={{ padding: '15px', background: '#0f172a', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, color: '#38bdf8', fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>🛣️ Path Explorer</h3>
              <button onClick={() => { setIsPathExplorerOpen(false); setPathResult(null); setPathSource(''); setPathTarget(''); }} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '16px' }}>✕</button>
            </div>
            
            <div style={{ padding: '15px', display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <div>
                <label style={{ display: 'block', color: '#94a3b8', fontSize: '12px', marginBottom: '5px' }}>SOURCE FILE</label>
                <select value={pathSource} onChange={(e) => setPathSource(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '4px', background: '#0f172a', color: 'white', border: '1px solid #475569' }}>
                  <option value="">Select a source file...</option>
                  {fileNodesList.map((n: any) => <option key={`src-${n.id}`} value={n.data.file_path}>{n.data.label}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', color: '#94a3b8', fontSize: '12px', marginBottom: '5px' }}>TARGET FILE</label>
                <select value={pathTarget} onChange={(e) => setPathTarget(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '4px', background: '#0f172a', color: 'white', border: '1px solid #475569' }}>
                  <option value="">Select a target file...</option>
                  {fileNodesList.map((n: any) => <option key={`tgt-${n.id}`} value={n.data.file_path}>{n.data.label}</option>)}
                </select>
              </div>

              <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={handleFindPath} disabled={isFindingPath || !pathSource || !pathTarget} style={{ flex: 1, padding: '10px', background: isFindingPath ? '#475569' : '#0284c7', color: 'white', border: 'none', borderRadius: '4px', fontWeight: 'bold', cursor: (isFindingPath || !pathSource || !pathTarget) ? 'not-allowed' : 'pointer' }}>
                  {isFindingPath ? 'Calculating Route...' : 'Find Dependency Path'}
                </button>
                <button onClick={() => setPathResult(null)} style={{ padding: '10px', background: '#0f172a', color: '#94a3b8', border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer' }}>
                  Clear
                </button>
              </div>

              {pathResult && (
                <div style={{ background: '#0f172a', padding: '15px', borderRadius: '6px', border: '1px solid #334155', marginTop: '5px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <h4 style={{ margin: 0, color: '#e2e8f0', fontSize: '14px' }}>Routing Result</h4>
                      {pathResult.path && pathResult.path.length > 0 && <span style={{ fontSize: '11px', background: '#1e293b', color: '#38bdf8', padding: '2px 6px', borderRadius: '4px' }}>Length: {pathResult.path.length - 1}</span>}
                  </div>
                  {pathResult.path && pathResult.path.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', color: '#38bdf8', fontSize: '14px', fontFamily: 'monospace' }}>
                      {pathResult.path.map((nodeLabel: string, idx: number) => (
                        <div key={idx}>
                          {nodeLabel}
                          {idx < pathResult.path.length - 1 && <div style={{ color: '#64748b', marginLeft: '5px' }}>↓</div>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ color: '#ef4444', fontSize: '13px' }}>{pathResult.message || 'No direct dependency path found.'}</div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {isReportModalOpen && (
          <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(15, 23, 42, 0.85)', zIndex: 3000, display: 'flex', justifyContent: 'center', alignItems: 'center', backdropFilter: 'blur(4px)' }}>
            <div style={{ width: '800px', height: '80%', background: '#1e293b', borderRadius: '12px', border: '1px solid #334155', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)' }}>
              <div style={{ padding: '20px', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, color: '#10b981', display: 'flex', alignItems: 'center', gap: '10px' }}>📄 AI Architecture Report</h2>
                <button onClick={() => setIsReportModalOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '20px', cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ flexGrow: 1, padding: '20px', overflowY: 'auto', color: '#e2e8f0', fontSize: '15px', lineHeight: '1.6', fontFamily: 'system-ui, sans-serif' }}>
                {isGeneratingReport ? (
                  <div style={{ textAlign: 'center', marginTop: '50px', color: '#10b981' }}>✨ AI is analyzing millions of tokens and writing your report...</div>
                ) : (
                  <ReactMarkdown>{reportText || ''}</ReactMarkdown>
                )}
              </div>
              <div style={{ padding: '15px 20px', borderTop: '1px solid #334155', display: 'flex', justifyContent: 'flex-end' }}>
                <button onClick={downloadReport} disabled={isGeneratingReport || !reportText} style={{ padding: '10px 20px', background: '#10b981', color: 'white', border: 'none', borderRadius: '6px', cursor: isGeneratingReport ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}>Download .md</button>
              </div>
            </div>
          </div>
        )}

        {isSmellsModalOpen && (
          <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(15, 23, 42, 0.85)', zIndex: 3000, display: 'flex', justifyContent: 'center', alignItems: 'center', backdropFilter: 'blur(4px)' }}>
            <div style={{ width: '800px', height: '80%', background: '#1e293b', borderRadius: '12px', border: '1px solid #334155', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)' }}>
              <div style={{ padding: '20px', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '10px' }}>🩺 Repository Health Check</h2>
                {smellsData && (
                    <div style={{ display: 'flex', gap: '10px', marginLeft: '20px' }}>
                        <span style={{ background: '#450a0a', color: '#ef4444', border: '1px solid #7f1d1d', padding: '4px 8px', borderRadius: '4px', fontSize: '12px', fontWeight: 'bold' }}>Critical: {smellsData.god_files.length}</span>
                        <span style={{ background: '#422006', color: '#f97316', border: '1px solid #7c2d12', padding: '4px 8px', borderRadius: '4px', fontSize: '12px', fontWeight: 'bold' }}>Warnings: {smellsData.complex_files.length}</span>
                    </div>
                )}
                <div style={{ flexGrow: 1 }}></div>
                <button onClick={() => setIsSmellsModalOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '20px', cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ flexGrow: 1, padding: '20px', overflowY: 'auto' }}>
                {isLoadingSmells ? (
                  <div style={{ textAlign: 'center', marginTop: '50px', color: '#fbbf24' }}>Scanning graph for technical debt...</div>
                ) : smellsData ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    <div style={{ background: '#0f172a', padding: '15px', borderRadius: '8px', borderLeft: '4px solid #ef4444' }}>
                      <h3 style={{ margin: '0 0 10px 0', color: '#ef4444' }}>🔴 God Files (&gt;15 Fan-out)</h3>
                      {smellsData.god_files.length === 0 ? <span style={{ color: '#64748b' }}>None found!</span> : <ul style={{ margin: 0, color: '#e2e8f0', paddingLeft: '20px' }}>{smellsData.god_files.map((f:any, i:number) => <li key={i}>{f.file_path} (Fan-out: {f.fan_out})</li>)}</ul>}
                    </div>
                    <div style={{ background: '#0f172a', padding: '15px', borderRadius: '8px', borderLeft: '4px solid #f97316' }}>
                      <h3 style={{ margin: '0 0 10px 0', color: '#f97316' }}>🟠 High Complexity Files (&gt;20)</h3>
                      {smellsData.complex_files.length === 0 ? <span style={{ color: '#64748b' }}>None found!</span> : <ul style={{ margin: 0, color: '#e2e8f0', paddingLeft: '20px' }}>{smellsData.complex_files.map((f:any, i:number) => <li key={i}>{f.file_path} (Complexity: {f.complexity})</li>)}</ul>}
                    </div>
                    <div style={{ background: '#0f172a', padding: '15px', borderRadius: '8px', borderLeft: '4px solid #eab308' }}>
                      <h3 style={{ margin: '0 0 10px 0', color: '#eab308' }}>🟡 Large Files (&gt;500 LOC)</h3>
                      {smellsData.large_files.length === 0 ? <span style={{ color: '#64748b' }}>None found!</span> : <ul style={{ margin: 0, color: '#e2e8f0', paddingLeft: '20px' }}>{smellsData.large_files.map((f:any, i:number) => <li key={i}>{f.file_path} (Lines: {f.loc})</li>)}</ul>}
                    </div>
                    <div style={{ background: '#0f172a', padding: '15px', borderRadius: '8px', borderLeft: '4px solid #8b5cf6' }}>
                      <h3 style={{ margin: '0 0 10px 0', color: '#8b5cf6' }}>🟣 Isolated/Dead Code</h3>
                      {smellsData.isolated_files.length === 0 ? <span style={{ color: '#64748b' }}>None found!</span> : <ul style={{ margin: 0, color: '#e2e8f0', paddingLeft: '20px' }}>{smellsData.isolated_files.map((f:any, i:number) => <li key={i}>{f.file_path}</li>)}</ul>}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}

        {isChatOpen && (
          <div style={{ position: 'absolute', bottom: '20px', right: selectedNode ? '370px' : '20px', width: '400px', height: '500px', background: '#1e293b', borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', zIndex: 50, border: '1px solid #334155', overflow: 'hidden', transition: 'right 0.3s ease' }}>
            <div style={{ padding: '15px', background: '#0f172a', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, color: '#e2e8f0', fontSize: '16px' }}>💬 Chat with Repo</h3>
              <button onClick={() => setIsChatOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '16px' }}>✕</button>
            </div>
            <div style={{ flexGrow: 1, padding: '15px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {chatHistory.length === 0 ? (
                <div style={{ color: '#64748b', textAlign: 'center', marginTop: '20px', fontSize: '14px', lineHeight: '1.5' }}>Ask a question about your architecture!<br/><br/><span style={{ color: '#94a3b8', fontStyle: 'italic' }}>"Where is the database connection handled?"</span></div>
              ) : (
                chatHistory.map((msg, i) => (
                  <div key={i} style={{ alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start', background: msg.role === 'user' ? '#3b82f6' : '#334155', color: '#fff', padding: '10px 14px', borderRadius: '8px', maxWidth: '85%', fontSize: '14px', lineHeight: '1.5', wordBreak: 'break-word', overflowX: 'auto', flexShrink: 0 }}>
                    {msg.role === 'ai' ? (
                      <ReactMarkdown>{msg.text}</ReactMarkdown>
                    ) : (
                      msg.text
                    )}
                  </div>
                ))
              )}
              {isAsking && <div style={{ alignSelf: 'flex-start', background: '#334155', color: '#a78bfa', padding: '10px 14px', borderRadius: '8px', fontSize: '14px', flexShrink: 0 }}>AI is thinking...</div>}
            </div>
            <form onSubmit={handleAskSubmit} style={{ padding: '15px', borderTop: '1px solid #334155', background: '#0f172a', display: 'flex', gap: '10px', flexShrink: 0 }}>
              <input type="text" value={chatQuery} onChange={(e) => setChatQuery(e.target.value)} placeholder="Ask anything..." disabled={isAsking || !repoPath} style={{ flexGrow: 1, padding: '10px', borderRadius: '4px', border: '1px solid #475569', background: '#1e293b', color: 'white' }} />
              <button type="submit" disabled={isAsking || !repoPath} style={{ padding: '10px 15px', background: '#8b5cf6', color: 'white', border: 'none', borderRadius: '4px', cursor: isAsking ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}>Send</button>
            </form>
          </div>
        )}

        {selectedNode && (
          <div style={{ width: '350px', minWidth: '350px', height: '100%', boxSizing: 'border-box', background: '#1e293b', borderLeft: '1px solid #334155', display: 'flex', flexDirection: 'column', boxShadow: '-4px 0 15px rgba(0,0,0,0.3)', zIndex: 10 }}>
            
            <div style={{ padding: '20px 20px 10px 20px', flexShrink: 0, borderBottom: '1px solid #334155' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                <h2 style={{ margin: 0, fontSize: '18px', color: '#e2e8f0' }}>Details</h2>
                <button onClick={() => { setSelectedNode(null); setImpactResults(null); setExplanation(null); }} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '16px' }}>✕</button>
              </div>
              <div>
                <label style={{ color: '#94a3b8', fontSize: '12px', textTransform: 'uppercase' }}>{isFolder ? 'Folder Name' : 'File Name'}</label>
                <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#f8fafc', wordBreak: 'break-all' }}>{selectedNode.data.label}</div>
              </div>
              <div style={{ marginTop: '10px' }}>
                <label style={{ color: '#94a3b8', fontSize: '12px', textTransform: 'uppercase' }}>Architecture Layer</label>
                <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#38bdf8', marginTop: '2px' }}>{selectedNode.data.architecture_layer || 'Unknown'}</div>
              </div>
            </div>

            {/* Added minHeight: 0 to force flexbox scrolling to work */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '20px', display: 'flex', flexDirection: 'column', gap: '15px', minHeight: 0 }}>
              
              {isFolder ? (
                <div style={{ background: '#0f172a', padding: '15px', borderRadius: '6px', border: '1px solid #334155' }}>
                  <h3 style={{ margin: '0 0 15px 0', fontSize: '14px', color: '#cbd5e1', textTransform: 'uppercase' }}>Directory Info</h3>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}><span style={{ color: '#94a3b8' }}>Type:</span><span style={{ fontWeight: 'bold', color: '#3b82f6' }}>Folder</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}><span style={{ color: '#94a3b8' }}>Contains:</span><span style={{ fontWeight: 'bold', color: '#f8fafc' }}>{selectedNode.data.child_count || 0} Items</span></div>
                </div>
              ) : (
                <>
                  <div style={{ background: '#0f172a', padding: '15px', borderRadius: '6px', border: '1px solid #334155' }}>
                    <h3 style={{ margin: '0 0 10px 0', fontSize: '13px', color: '#cbd5e1', textTransform: 'uppercase' }}>Transparent Health Score</h3>
                    <div style={{ fontSize: '13px', color: '#f8fafc' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '5px' }}><span>Base:</span> <span style={{ color: '#10b981' }}>100</span></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '5px' }}><span>Size Penalty ({selectedNode.data.loc} lines):</span> <span style={{ color: '#ef4444' }}>-{locPenalty}</span></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '5px' }}><span>Coupling ({selectedNode.data.fan_out} imports):</span> <span style={{ color: '#ef4444' }}>-{depPenalty}</span></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}><span>Complexity (CC {selectedNode.data.complexity}):</span> <span style={{ color: '#ef4444' }}>-{ccPenalty}</span></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', borderTop: '1px solid #334155', paddingTop: '5px' }}><span>Final Score:</span> <span style={{ color: selectedNode.data.healthColor }}>{selectedNode.data.healthScore}/100</span></div>
                    </div>
                  </div>

                  <div>
                    <button onClick={handleImpactAnalysis} disabled={isCalculatingImpact} style={{ width: '100%', padding: '10px', background: isCalculatingImpact ? '#475569' : '#ef4444', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: isCalculatingImpact ? 'not-allowed' : 'pointer' }}>
                      {isCalculatingImpact ? '💥 Calculating...' : '💥 Analyze Blast Radius'}
                    </button>
                  </div>

                  {impactResults && (
                    <div style={{ background: '#450a0a', padding: '15px', borderRadius: '6px', border: '1px solid #7f1d1d' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                          <h3 style={{ margin: 0, fontSize: '13px', color: '#fca5a5', textTransform: 'uppercase' }}>⚠️ Impacted ({impactResults.length})</h3>
                          <span style={{ fontSize: '11px', fontWeight: 'bold', color: riskColor, background: 'rgba(0,0,0,0.3)', padding: '2px 6px', borderRadius: '4px' }}>Risk: {riskLevel}</span>
                      </div>
                      {impactResults.length === 0 ? (
                        <span style={{ fontSize: '13px', color: '#f87171' }}>No dependents found. Safe to modify!</span>
                      ) : (
                        <ul style={{ margin: 0, paddingLeft: '20px', color: '#fecaca', fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          {impactResults.map((file: any, i: number) => <li key={i}>{file.label} <span style={{color: '#ef4444'}}>(Dist: {file.distance})</span></li>)}
                        </ul>
                      )}
                    </div>
                  )}
                </>
              )}

              {explanation && (
                <div style={{ background: '#1e1b4b', padding: '15px', borderRadius: '6px', border: '1px solid #4c1d95', color: '#e2e8f0', fontSize: '14px', lineHeight: '1.5' }}>
                  <h3 style={{ margin: '0 0 10px 0', fontSize: '13px', color: '#a78bfa', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '5px' }}>✨ AI Analysis</h3>
                  <ReactMarkdown>{explanation}</ReactMarkdown>
                </div>
              )}
            </div>

            <div style={{ padding: '15px 20px', borderTop: '1px solid #334155', background: '#0f172a', display: 'flex', gap: '10px', flexShrink: 0 }}>
                <button onClick={handleExplain} disabled={isExplaining || isRefactoring} style={{ flex: 1, padding: '12px', background: isExplaining ? '#475569' : 'linear-gradient(135deg, #8b5cf6 0%, #6366f1 100%)', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: (isExplaining || isRefactoring) ? 'not-allowed' : 'pointer', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)', fontSize: '13px' }}>
                  {isExplaining ? '✨...' : '✨ Explain AI'}
                </button>
                {!isFolder && (
                    <button onClick={handleRefactor} disabled={isExplaining || isRefactoring} style={{ flex: 1, padding: '12px', background: isRefactoring ? '#475569' : '#1e293b', color: '#10b981', border: '1px solid #10b981', borderRadius: '6px', fontWeight: 'bold', cursor: (isExplaining || isRefactoring) ? 'not-allowed' : 'pointer', fontSize: '13px' }}>
                    {isRefactoring ? '🛠️...' : '🛠️ Refactor'}
                    </button>
                )}
            </div>
            
          </div>
        )}
      </div>
    </div>
  );
}
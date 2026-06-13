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
import { analyzeRepo, explainFile, askRepo, getArchitectureReport, getSmells, getImpact } from '../../services/api';
import FileNode from './FileNode';

const getLayoutedElements = (nodes: any[], edges: any[], direction = 'TB') => {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({ rankdir: direction });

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
  
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const [explanation, setExplanation] = useState<string | null>(null);
  const [isExplaining, setIsExplaining] = useState(false);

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

  const [impactResults, setImpactResults] = useState<any[] | null>(null);
  const [isCalculatingImpact, setIsCalculatingImpact] = useState(false);

  const nodeTypes = useMemo(() => ({ fileNode: FileNode }), []);

  const filteredNodes = useMemo(() => {
    if (!searchTerm) return nodes;
    return nodes.filter((node: any) => 
      node.data.label.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [nodes, searchTerm]);

  const handleAnalyze = async () => {
    if (!repoPath) return;
    setLoading(true);
    setSelectedNode(null); 
    setSearchTerm(''); 
    setExplanation(null); 
    setReportText(null); 
    setSmellsData(null); 
    setImpactResults(null);
    try {
      const data = await analyzeRepo(repoPath);
      
      const rfNodes = data.nodes.map((n: any) => {
        let healthColor = '#3b82f6'; // Default Blue
        if (n.node_type !== 'folder') {
          if (n.complexity > 20) healthColor = '#ef4444'; // Red (Danger)
          else if (n.complexity > 10) healthColor = '#eab308'; // Yellow (Warning)
          else healthColor = '#10b981'; // Green (Healthy)
        }

        return {
          id: n.id,
          type: 'fileNode',
          data: { ...n, healthColor }, 
          position: { x: 0, y: 0 },
        };
      });
      
      const rfEdges = data.edges.map((e: any) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        animated: true,
        style: { stroke: '#64748b', strokeWidth: 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#64748b' },
      }));

      const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(rfNodes, rfEdges);
      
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
      setExplanation(data.summary);
    } catch (error) {
      setExplanation("Failed to fetch explanation.");
    } finally {
      setIsExplaining(false);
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

  return (
    <div style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ height: '80px', background: '#1e293b', display: 'flex', alignItems: 'center', padding: '0 20px', gap: '15px', zIndex: 1000, borderBottom: '1px solid #334155' }}>
        <input type="text" value={repoPath} onChange={(e) => setRepoPath(e.target.value)} placeholder="Enter absolute path" style={{ width: '350px', padding: '10px', borderRadius: '4px', border: '1px solid #475569', background: '#0f172a', color: 'white' }} />
        <button onClick={handleAnalyze} style={{ padding: '10px 20px', cursor: 'pointer', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '4px', fontWeight: 'bold' }}>{loading ? 'Analyzing...' : 'Analyze Repo'}</button>
        <div style={{ width: '1px', height: '40px', background: '#475569', margin: '0 10px' }}></div>
        <input type="text" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Search files..." style={{ width: '250px', padding: '10px', borderRadius: '4px', border: '1px solid #475569', background: '#0f172a', color: 'white' }} />
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '10px' }}>
          <button onClick={handleCheckSmells} style={{ padding: '10px 15px', cursor: 'pointer', background: '#0f172a', color: '#fbbf24', border: '1px solid #fbbf24', borderRadius: '4px', fontWeight: 'bold', transition: 'all 0.2s' }}>🩺 Health Check</button>
          <button onClick={handleGenerateReport} style={{ padding: '10px 15px', cursor: 'pointer', background: '#0f172a', color: '#10b981', border: '1px solid #10b981', borderRadius: '4px', fontWeight: 'bold', transition: 'all 0.2s' }}>📄 Report</button>
          <button onClick={() => setIsChatOpen(!isChatOpen)} style={{ padding: '10px 15px', cursor: 'pointer', background: isChatOpen ? '#4c1d95' : 'transparent', color: '#a78bfa', border: '1px solid #a78bfa', borderRadius: '4px', fontWeight: 'bold', transition: 'all 0.2s' }}>💬 Ask AI</button>
        </div>
      </div>

      <div style={{ flexGrow: 1, position: 'relative', display: 'flex', background: '#0f172a' }}>
        
        <div style={{ flexGrow: 1, position: 'relative' }}>
          <ReactFlow nodes={filteredNodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onNodeClick={onNodeClick} fitView colorMode="dark">
            <Background color="#334155" /> <Controls style={{ background: '#1e293b', fill: 'white' }} /> <MiniMap style={{ background: '#1e293b' }} nodeColor="#3b82f6" maskColor="rgba(15, 23, 42, 0.8)" />
          </ReactFlow>

          {/* --- UPGRADED: Floating HUD Dashboard with Grade & Health --- */}
          {nodes.length > 0 && (() => {
            const fileNodes = nodes.filter((n:any) => n.data.node_type !== 'folder');
            const avgComplexity = Math.round(fileNodes.reduce((acc: number, n:any) => acc + (n.data.complexity || 0), 0) / Math.max(1, fileNodes.length));
            
            // Dynamic Grading Logic
            let grade = 'A+';
            let gradeColor = '#10b981'; // Green
            let healthScore = 100;

            if (avgComplexity > 25) { grade = 'C'; gradeColor = '#ef4444'; healthScore = 65; }
            else if (avgComplexity > 15) { grade = 'B-'; gradeColor = '#f59e0b'; healthScore = 78; }
            else if (avgComplexity > 8) { grade = 'A-'; gradeColor = '#3b82f6'; healthScore = 92; }

            return (
              <div style={{ position: 'absolute', top: '20px', left: '20px', background: 'rgba(15, 23, 42, 0.95)', padding: '20px', borderRadius: '12px', border: `2px solid ${gradeColor}40`, zIndex: 10, backdropFilter: 'blur(8px)', color: '#f8fafc', boxShadow: `0 10px 25px -5px ${gradeColor}30`, minWidth: '280px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '15px', borderBottom: '1px solid #334155', paddingBottom: '15px' }}>
                  <div>
                    <h3 style={{ margin: '0 0 5px 0', fontSize: '12px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px' }}>Repository Grade</h3>
                    <div style={{ fontSize: '42px', fontWeight: '900', color: gradeColor, lineHeight: '1', textShadow: `0 0 20px ${gradeColor}80` }}>{grade}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <h3 style={{ margin: '0 0 5px 0', fontSize: '12px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px' }}>Health</h3>
                    <div style={{ fontSize: '24px', fontWeight: 'bold', color: gradeColor }}>{healthScore}/100</div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', fontSize: '13px' }}>
                  <div>
                    <div style={{ color: '#94a3b8', marginBottom: '4px' }}>Total Files</div>
                    <div style={{ fontSize: '16px', fontWeight: 'bold' }}>{fileNodes.length}</div>
                  </div>
                  <div>
                    <div style={{ color: '#94a3b8', marginBottom: '4px' }}>Avg Complexity</div>
                    <div style={{ fontSize: '16px', fontWeight: 'bold', color: avgComplexity > 15 ? '#ef4444' : '#eab308' }}>{avgComplexity}</div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Architecture Report Modal */}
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

        {/* Code Smells Dashboard */}
        {isSmellsModalOpen && (
          <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(15, 23, 42, 0.85)', zIndex: 3000, display: 'flex', justifyContent: 'center', alignItems: 'center', backdropFilter: 'blur(4px)' }}>
            <div style={{ width: '800px', height: '80%', background: '#1e293b', borderRadius: '12px', border: '1px solid #334155', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)' }}>
              <div style={{ padding: '20px', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '10px' }}>🩺 Repository Health Check</h2>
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

        {/* Floating Chat Window */}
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
                  <div key={i} style={{ alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start', background: msg.role === 'user' ? '#3b82f6' : '#334155', color: '#fff', padding: '10px 14px', borderRadius: '8px', maxWidth: '85%', fontSize: '14px', lineHeight: '1.5', wordBreak: 'break-word', overflowX: 'auto' }}>
                    {msg.role === 'ai' ? (
                      <ReactMarkdown>{msg.text}</ReactMarkdown>
                    ) : (
                      msg.text
                    )}
                  </div>
                ))
              )}
              {isAsking && <div style={{ alignSelf: 'flex-start', background: '#334155', color: '#a78bfa', padding: '10px 14px', borderRadius: '8px', fontSize: '14px' }}>AI is thinking...</div>}
            </div>
            <form onSubmit={handleAskSubmit} style={{ padding: '15px', borderTop: '1px solid #334155', background: '#0f172a', display: 'flex', gap: '10px' }}>
              <input type="text" value={chatQuery} onChange={(e) => setChatQuery(e.target.value)} placeholder="Ask anything..." disabled={isAsking || !repoPath} style={{ flexGrow: 1, padding: '10px', borderRadius: '4px', border: '1px solid #475569', background: '#1e293b', color: 'white' }} />
              <button type="submit" disabled={isAsking || !repoPath} style={{ padding: '10px 15px', background: '#8b5cf6', color: 'white', border: 'none', borderRadius: '4px', cursor: isAsking ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}>Send</button>
            </form>
          </div>
        )}

        {/* Details Sidebar */}
        {selectedNode && (
          <div style={{ width: '350px', background: '#1e293b', borderLeft: '1px solid #334155', padding: '20px', color: '#f8fafc', display: 'flex', flexDirection: 'column', gap: '15px', boxShadow: '-4px 0 15px rgba(0,0,0,0.3)', zIndex: 10, overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: '18px', color: '#e2e8f0' }}>Details</h2>
              <button onClick={() => setSelectedNode(null)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '16px' }}>✕</button>
            </div>
            <hr style={{ borderColor: '#334155', width: '100%' }} />
            <div>
              <label style={{ color: '#94a3b8', fontSize: '12px', textTransform: 'uppercase' }}>{isFolder ? 'Folder Name' : 'File Name'}</label>
              <div style={{ fontSize: '16px', fontWeight: 'bold', wordBreak: 'break-all' }}>{selectedNode.data.label}</div>
            </div>
            <div>
              <label style={{ color: '#94a3b8', fontSize: '12px', textTransform: 'uppercase' }}>Absolute Path</label>
              <div style={{ fontSize: '14px', background: '#0f172a', padding: '10px', borderRadius: '4px', wordBreak: 'break-all', fontFamily: 'monospace', marginTop: '5px' }}>{selectedNode.data.file_path}</div>
            </div>
            
            {isFolder ? (
              <div style={{ background: '#0f172a', padding: '15px', borderRadius: '6px', border: '1px solid #334155', marginTop: '10px' }}>
                <h3 style={{ margin: '0 0 15px 0', fontSize: '14px', color: '#cbd5e1', textTransform: 'uppercase' }}>Directory Info</h3>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}><span style={{ color: '#94a3b8' }}>Type:</span><span style={{ fontWeight: 'bold', color: '#3b82f6' }}>Folder</span></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}><span style={{ color: '#94a3b8' }}>Contains:</span><span style={{ fontWeight: 'bold' }}>{selectedNode.data.child_count || 0} Items</span></div>
              </div>
            ) : (
              <>
                <div style={{ background: '#0f172a', padding: '15px', borderRadius: '6px', border: '1px solid #334155', marginTop: '10px' }}>
                  <h3 style={{ margin: '0 0 15px 0', fontSize: '14px', color: '#cbd5e1', textTransform: 'uppercase' }}>Code Metrics</h3>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}><span style={{ color: '#94a3b8' }}>Language:</span><span style={{ fontWeight: 'bold', color: '#eab308' }}>{selectedNode.data.language?.toUpperCase() || 'Unknown'}</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}><span style={{ color: '#94a3b8' }}>Lines of Code:</span><span style={{ fontWeight: 'bold' }}>{selectedNode.data.loc || 0}</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}><span style={{ color: '#94a3b8' }}>Complexity:</span><span style={{ fontWeight: 'bold', color: selectedNode.data.healthColor }}>{selectedNode.data.complexity || 0}</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}><span style={{ color: '#94a3b8' }}>Functions:</span><span style={{ fontWeight: 'bold' }}>{selectedNode.data.function_count || 0}</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}><span style={{ color: '#94a3b8' }}>Classes:</span><span style={{ fontWeight: 'bold' }}>{selectedNode.data.class_count || 0}</span></div>
                  {/* --- NEW: Individual File Health Score --- */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px', borderTop: '1px solid #334155', paddingTop: '10px', marginTop: '10px' }}>
                    <span style={{ color: '#94a3b8', fontWeight: 'bold' }}>Health Score:</span>
                    <span style={{ fontWeight: 'bold', color: selectedNode.data.healthColor, fontSize: '16px' }}>{Math.max(0, 100 - (selectedNode.data.complexity || 0) * 2)}/100</span>
                  </div>
                </div>

                <div style={{ marginTop: '10px' }}>
                  <button onClick={handleImpactAnalysis} disabled={isCalculatingImpact} style={{ width: '100%', padding: '10px', background: isCalculatingImpact ? '#475569' : '#ef4444', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: isCalculatingImpact ? 'not-allowed' : 'pointer' }}>
                    {isCalculatingImpact ? '💥 Calculating...' : '💥 Analyze Blast Radius'}
                  </button>
                </div>

                {impactResults && (
                  <div style={{ background: '#450a0a', padding: '15px', borderRadius: '6px', border: '1px solid #7f1d1d', marginTop: '10px' }}>
                    <h3 style={{ margin: '0 0 10px 0', fontSize: '13px', color: '#fca5a5', textTransform: 'uppercase' }}>⚠️ Impacted Files ({impactResults.length})</h3>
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
              <div style={{ background: '#1e1b4b', padding: '15px', borderRadius: '6px', border: '1px solid #4c1d95', marginTop: '10px', color: '#e2e8f0', fontSize: '14px', lineHeight: '1.5' }}>
                <h3 style={{ margin: '0 0 10px 0', fontSize: '13px', color: '#a78bfa', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '5px' }}>✨ AI Analysis</h3>
                {explanation}
              </div>
            )}

            <button onClick={handleExplain} disabled={isExplaining} style={{ marginTop: 'auto', padding: '12px', background: isExplaining ? '#475569' : 'linear-gradient(135deg, #8b5cf6 0%, #6366f1 100%)', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: isExplaining ? 'not-allowed' : 'pointer', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}>
              {isExplaining ? '✨ Analyzing...' : '✨ Explain with AI'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
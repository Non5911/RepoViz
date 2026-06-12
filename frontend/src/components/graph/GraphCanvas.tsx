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
import { analyzeRepo, explainFile } from '../../services/api';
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

  // AI Explanation States
  const [explanation, setExplanation] = useState<string | null>(null);
  const [isExplaining, setIsExplaining] = useState(false);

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
    try {
      const data = await analyzeRepo(repoPath);
      
      const rfNodes = data.nodes.map((n: any) => ({
        id: n.id,
        type: 'fileNode',
        data: { ...n }, 
        position: { x: 0, y: 0 },
      }));
      
      const rfEdges = data.edges.map((e: any) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        animated: true,
        style: { stroke: '#64748b', strokeWidth: 2 },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: '#64748b',
        },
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
      
      // FIX 1: Passed selectedNode.data.file_path instead of the generic ID
      const data = await explainFile(repoPath, selectedNode.data.file_path, level);
      setExplanation(data.summary);
    } catch (error) {
      console.error("Explanation failed:", error);
      setExplanation("Failed to fetch explanation. Check terminal for Python errors.");
    } finally {
      setIsExplaining(false);
    }
  };

  const onConnect = useCallback(
    (params: any) => setEdges((eds) => addEdge(params, eds) as any),
    [setEdges]
  );

  const onNodeClick = useCallback((_event: any, node: any) => {
    setSelectedNode(node);
    setExplanation(null); 
  }, []);

  const isFolder = selectedNode?.data?.node_type === 'folder' || selectedNode?.data?.language?.toUpperCase() === 'FOLDER';

  return (
    <div style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      
      <div style={{ height: '80px', background: '#1e293b', display: 'flex', alignItems: 'center', padding: '0 20px', gap: '15px', zIndex: 1000, borderBottom: '1px solid #334155' }}>
        <input 
          type="text" 
          value={repoPath} 
          onChange={(e) => setRepoPath(e.target.value)} 
          placeholder="Enter absolute path"
          style={{ width: '350px', padding: '10px', borderRadius: '4px', border: '1px solid #475569', background: '#0f172a', color: 'white' }}
        />
        <button 
          onClick={handleAnalyze} 
          style={{ padding: '10px 20px', cursor: 'pointer', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '4px', fontWeight: 'bold' }}
        >
          {loading ? 'Analyzing...' : 'Analyze Repo'}
        </button>
        
        <div style={{ width: '1px', height: '40px', background: '#475569', margin: '0 10px' }}></div>

        <input 
          type="text" 
          value={searchTerm} 
          onChange={(e) => setSearchTerm(e.target.value)} 
          placeholder="Search files..."
          style={{ width: '250px', padding: '10px', borderRadius: '4px', border: '1px solid #475569', background: '#0f172a', color: 'white' }}
        />
      </div>

      <div style={{ flexGrow: 1, position: 'relative', display: 'flex', background: '#0f172a' }}>
        
        <div style={{ flexGrow: 1, position: 'relative' }}>
          <ReactFlow
            nodes={filteredNodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={onNodeClick} 
            fitView
            colorMode="dark"
          >
            <Background color="#334155" />
            <Controls style={{ background: '#1e293b', fill: 'white' }} />
            <MiniMap style={{ background: '#1e293b' }} nodeColor="#3b82f6" maskColor="rgba(15, 23, 42, 0.8)" />
          </ReactFlow>
        </div>

        {selectedNode && (
          <div style={{
            width: '350px',
            background: '#1e293b',
            borderLeft: '1px solid #334155',
            padding: '20px',
            color: '#f8fafc',
            display: 'flex',
            flexDirection: 'column',
            gap: '15px',
            boxShadow: '-4px 0 15px rgba(0,0,0,0.3)',
            zIndex: 10,
            overflowY: 'auto' 
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: '18px', color: '#e2e8f0' }}>Details</h2>
              <button 
                onClick={() => setSelectedNode(null)}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '16px' }}
              >
                ✕
              </button>
            </div>
            
            <hr style={{ borderColor: '#334155', width: '100%' }} />

            <div>
              <label style={{ color: '#94a3b8', fontSize: '12px', textTransform: 'uppercase' }}>{isFolder ? 'Folder Name' : 'File Name'}</label>
              <div style={{ fontSize: '16px', fontWeight: 'bold', wordBreak: 'break-all' }}>
                {selectedNode.data.label}
              </div>
            </div>

            <div>
              <label style={{ color: '#94a3b8', fontSize: '12px', textTransform: 'uppercase' }}>Absolute Path</label>
              <div style={{ fontSize: '14px', background: '#0f172a', padding: '10px', borderRadius: '4px', wordBreak: 'break-all', fontFamily: 'monospace', marginTop: '5px' }}>
                {/* FIX 2: Rendering the real file_path instead of the generic ID */}
                {selectedNode.data.file_path} 
              </div>
            </div>
            
            {isFolder ? (
              <div style={{ background: '#0f172a', padding: '15px', borderRadius: '6px', border: '1px solid #334155', marginTop: '10px' }}>
                <h3 style={{ margin: '0 0 15px 0', fontSize: '14px', color: '#cbd5e1', textTransform: 'uppercase' }}>Directory Info</h3>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}>
                  <span style={{ color: '#94a3b8' }}>Type:</span>
                  <span style={{ fontWeight: 'bold', color: '#3b82f6' }}>Folder</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}>
                  <span style={{ color: '#94a3b8' }}>Contains:</span>
                  <span style={{ fontWeight: 'bold' }}>{selectedNode.data.child_count || 0} Items</span>
                </div>
              </div>
            ) : (
              <div style={{ background: '#0f172a', padding: '15px', borderRadius: '6px', border: '1px solid #334155', marginTop: '10px' }}>
                <h3 style={{ margin: '0 0 15px 0', fontSize: '14px', color: '#cbd5e1', textTransform: 'uppercase' }}>Code Metrics</h3>
                
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}>
                  <span style={{ color: '#94a3b8' }}>Language:</span>
                  <span style={{ fontWeight: 'bold', color: '#eab308' }}>{selectedNode.data.language?.toUpperCase() || 'Unknown'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}>
                  <span style={{ color: '#94a3b8' }}>Lines of Code:</span>
                  <span style={{ fontWeight: 'bold' }}>{selectedNode.data.loc || 0}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}>
                  <span style={{ color: '#94a3b8' }}>Complexity:</span>
                  <span style={{ fontWeight: 'bold', color: selectedNode.data.complexity > 10 ? '#ef4444' : '#22c55e' }}>
                    {selectedNode.data.complexity || 0}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '14px' }}>
                  <span style={{ color: '#94a3b8' }}>Functions:</span>
                  <span style={{ fontWeight: 'bold' }}>{selectedNode.data.function_count || 0}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}>
                  <span style={{ color: '#94a3b8' }}>Classes:</span>
                  <span style={{ fontWeight: 'bold' }}>{selectedNode.data.class_count || 0}</span>
                </div>
              </div>
            )}

            {explanation && (
              <div style={{ background: '#1e1b4b', padding: '15px', borderRadius: '6px', border: '1px solid #4c1d95', marginTop: '10px', color: '#e2e8f0', fontSize: '14px', lineHeight: '1.5' }}>
                <h3 style={{ margin: '0 0 10px 0', fontSize: '13px', color: '#a78bfa', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  ✨ AI Analysis
                </h3>
                {explanation}
              </div>
            )}

            <button 
              onClick={handleExplain}
              disabled={isExplaining}
              style={{ 
                marginTop: 'auto', 
                padding: '12px', 
                background: isExplaining ? '#475569' : 'linear-gradient(135deg, #8b5cf6 0%, #6366f1 100%)', 
                color: 'white', 
                border: 'none', 
                borderRadius: '6px', 
                fontWeight: 'bold', 
                cursor: isExplaining ? 'not-allowed' : 'pointer',
                boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
              }}
            >
              {isExplaining ? '✨ Analyzing...' : '✨ Explain with AI'}
            </button>

          </div>
        )}
      </div>
    </div>
  );
}
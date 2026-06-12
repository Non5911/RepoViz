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
import { analyzeRepo } from '../../services/api';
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
  
  // 1. STATE FOR THE SIDEBAR
  const [selectedNode, setSelectedNode] = useState<any>(null);

  const nodeTypes = useMemo(() => ({ fileNode: FileNode }), []);

  const handleAnalyze = async () => {
    if (!repoPath) return;
    setLoading(true);
    setSelectedNode(null); // Close sidebar on new scan
    try {
      const data = await analyzeRepo(repoPath);
      
      const rfNodes = data.nodes.map((n: any) => ({
        id: n.id,
        type: 'fileNode',
        data: { label: n.label, fullPath: n.id }, // Storing full path for the sidebar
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

  const onConnect = useCallback(
    (params: any) => setEdges((eds) => addEdge(params, eds) as any),
    [setEdges]
  );

  // 2. THE CLICK LISTENER
  const onNodeClick = useCallback((event: any, node: any) => {
    setSelectedNode(node);
  }, []);

  return (
    <div style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      
      {/* Top Navbar */}
      <div style={{ height: '80px', background: '#1e293b', display: 'flex', alignItems: 'center', padding: '0 20px', gap: '10px', zIndex: 1000, borderBottom: '1px solid #334155' }}>
        <input 
          type="text" 
          value={repoPath} 
          onChange={(e) => setRepoPath(e.target.value)} 
          placeholder="Enter absolute path"
          style={{ width: '400px', padding: '10px', borderRadius: '4px', border: 'none', background: '#0f172a', color: 'white' }}
        />
        <button 
          onClick={handleAnalyze} 
          style={{ padding: '10px 20px', cursor: 'pointer', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '4px', fontWeight: 'bold' }}
        >
          {loading ? 'Analyzing...' : 'Analyze Repo'}
        </button>
      </div>

      {/* Main Canvas Area */}
      <div style={{ flexGrow: 1, position: 'relative', display: 'flex', background: '#0f172a' }}>
        
        {/* React Flow Graph */}
        <div style={{ flexGrow: 1, position: 'relative' }}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={onNodeClick} // <-- Attached the listener here
            fitView
            colorMode="dark"
          >
            <Background color="#334155" />
            <Controls style={{ background: '#1e293b', fill: 'white' }} />
            <MiniMap style={{ background: '#1e293b' }} nodeColor="#3b82f6" maskColor="rgba(15, 23, 42, 0.8)" />
          </ReactFlow>
        </div>

        {/* 3. THE INSPECTOR SIDEBAR */}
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
            zIndex: 10
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: '18px', color: '#e2e8f0' }}>File Details</h2>
              <button 
                onClick={() => setSelectedNode(null)}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '16px' }}
              >
                ✕
              </button>
            </div>
            
            <hr style={{ borderColor: '#334155', width: '100%' }} />

            <div>
              <label style={{ color: '#94a3b8', fontSize: '12px', textTransform: 'uppercase' }}>File Name</label>
              <div style={{ fontSize: '16px', fontWeight: 'bold', wordBreak: 'break-all' }}>
                {selectedNode.data.label}
              </div>
            </div>

            <div>
              <label style={{ color: '#94a3b8', fontSize: '12px', textTransform: 'uppercase' }}>Absolute Path</label>
              <div style={{ fontSize: '14px', background: '#0f172a', padding: '10px', borderRadius: '4px', wordBreak: 'break-all', fontFamily: 'monospace', marginTop: '5px' }}>
                {selectedNode.id}
              </div>
            </div>
            
            {/* Future Placeholder for Code/Metrics */}
            <div style={{ flexGrow: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px dashed #334155', borderRadius: '4px', color: '#64748b' }}>
              Code Metrics Coming Soon
            </div>

          </div>
        )}
      </div>
    </div>
  );
}
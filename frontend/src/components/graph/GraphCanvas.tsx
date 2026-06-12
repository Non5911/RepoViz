import { useState, useCallback } from 'react';
import { 
  ReactFlow, 
  addEdge, 
  Background, 
  Controls, 
  MiniMap, 
  useNodesState, 
  useEdgesState 
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import * as dagre from 'dagre';
import { analyzeRepo } from '../../services/api';

const getLayoutedElements = (nodes: any[], edges: any[], direction = 'TB') => {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({ rankdir: direction });

  nodes.forEach((node) => {
    dagreGraph.setNode(node.id, { width: 150, height: 50 });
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
        x: nodeWithPosition.x - 75,
        y: nodeWithPosition.y - 25,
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

  const handleAnalyze = async () => {
    if (!repoPath) return;
    setLoading(true);
    try {
      const data = await analyzeRepo(repoPath);
      
      const rfNodes = data.nodes.map((n: any) => ({
        id: n.id,
        data: { label: n.label },
        position: { x: 0, y: 0 },
      }));
      
      const rfEdges = data.edges.map((e: any) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        animated: e.edge_type === 'external',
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

  return (
    <div style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Increased height and distinct color to test visibility */}
      <div style={{ height: '80px', background: '#333', display: 'flex', alignItems: 'center', padding: '0 20px', gap: '10px', zIndex: 1000 }}>
        <input 
          type="text" 
          value={repoPath} 
          onChange={(e) => setRepoPath(e.target.value)} 
          placeholder="Enter absolute path"
          style={{ width: '400px', padding: '10px' }}
        />
        <button onClick={handleAnalyze} style={{ padding: '10px 20px', cursor: 'pointer' }}>
          {loading ? 'Analyzing...' : 'Analyze Repo'}
        </button>
      </div>

      <div style={{ flexGrow: 1, position: 'relative' }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          fitView
        >
          <Background />
          <Controls />
          <MiniMap />
        </ReactFlow>
      </div>
    </div>
  );
}
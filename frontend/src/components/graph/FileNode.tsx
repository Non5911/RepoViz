import { Handle, Position } from '@xyflow/react';

export default function FileNode({ data }: any) {
  const isFolder = data.node_type === 'folder' || data.language?.toUpperCase() === 'FOLDER';
  
  // --- NEW: Extracting heatmapMode from the new canvas state ---
  const { isImpacted, inPath, isDimmed, architecture_layer, heatmapMode } = data;
  
  // Architecture Layer Colors
  let layerColor = '#64748b'; // default grey
  if (architecture_layer === 'Presentation / API') layerColor = '#3b82f6'; // Blue
  if (architecture_layer === 'Data / Storage') layerColor = '#a855f7'; // Purple
  if (architecture_layer === 'Infrastructure / Config') layerColor = '#f97316'; // Orange
  if (architecture_layer === 'Business / Core') layerColor = '#10b981'; // Green

  // Determine dynamic border color based on Heatmap Mode
  let borderColor = data.healthColor || layerColor;
  if (heatmapMode === 'layer') borderColor = layerColor;
  if (heatmapMode === 'health') borderColor = data.healthColor || '#64748b';
  
  // Action states override everything
  if (isFolder) borderColor = '#64748b';
  if (isImpacted) borderColor = '#ef4444';
  if (inPath) borderColor = '#38bdf8'; 
  
  // Determine dynamic glow effects
  let boxShadow = `0 4px 10px -2px ${borderColor}60`;
  if (isImpacted) boxShadow = `0 0 20px -2px rgba(239, 68, 68, 0.8)`;
  if (inPath) boxShadow = `0 0 20px 2px rgba(56, 189, 248, 0.8)`; 

  // --- UPGRADED: Dynamic Background Heatmaps ---
  let background = '#1e293b'; // Default dark mode background
  if (heatmapMode === 'layer') background = layerColor + '30'; // Tinted layer color
  if (heatmapMode === 'health') background = (data.healthColor || '#64748b') + '30'; // Tinted health color
  
  // Action states override heatmap
  if (isImpacted) background = '#450a0a';
  if (inPath) background = '#082f49'; 

  // Distinct Folder Styling
  if (isFolder) {
    return (
      <div style={{
        position: 'relative',
        padding: '8px 20px',
        borderRadius: '20px', // Round pill shape for folders
        background: '#0f172a',
        color: '#cbd5e1',
        border: `1px solid #475569`,
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        minWidth: '120px',
        opacity: isDimmed ? 0.15 : 1,
        transition: 'opacity 0.3s ease'
      }}>
        <Handle type="target" position={Position.Top} style={{ opacity: 0 }} />
        <div style={{ fontSize: '18px' }}>📁</div>
        <div style={{ fontWeight: 'bold', fontSize: '13px' }}>{data.label}</div>
        <Handle type="source" position={Position.Bottom} style={{ opacity: 0 }} />
      </div>
    );
  }

  // Standard File Node
  return (
    <div style={{
      position: 'relative',
      padding: '10px 15px',
      borderRadius: '8px',
      background: background,
      color: '#f8fafc',
      border: `2px solid ${borderColor}`,
      borderTop: `4px solid ${layerColor}`, // Always keep the architecture banner visible
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      minWidth: '160px',
      boxShadow: boxShadow,
      fontFamily: 'monospace',
      fontSize: '14px',
      transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)', 
      zIndex: (isImpacted || inPath) ? 100 : 1,
      opacity: isDimmed ? 0.15 : 1
    }}>
      <Handle type="target" position={Position.Top} style={{ background: layerColor, width: '8px', height: '8px', border: 'none' }} />
      
      {(!isFolder && (data.isEntry || data.isCore || data.isDead)) && (
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', justifyContent: 'flex-start', marginBottom: '-4px' }}>
          {data.isEntry && <span style={{ background: '#3b82f6', color: 'white', fontSize: '9px', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>ENTRY</span>}
          {data.isCore && <span style={{ background: '#8b5cf6', color: 'white', fontSize: '9px', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>CORE</span>}
          {data.isDead && <span style={{ background: '#64748b', color: 'white', fontSize: '9px', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>DEAD</span>}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <div style={{ fontSize: '16px' }}>📄</div>
        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: (isImpacted || inPath) ? 'bold' : 'normal' }}>
          {data.label}
        </div>
      </div>

      {!isFolder && data.healthScore !== undefined && (
        <div style={{ fontSize: '10px', textAlign: 'right', color: inPath ? '#38bdf8' : borderColor, marginTop: '-4px', fontWeight: 'bold' }}>
          Health: {data.healthScore}
        </div>
      )}

      <Handle type="source" position={Position.Bottom} style={{ background: layerColor, width: '8px', height: '8px', border: 'none' }} />
    </div>
  );
}
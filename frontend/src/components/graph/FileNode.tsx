import { Handle, Position } from '@xyflow/react';

export default function FileNode({ data }: any) {
  const isFolder = data.node_type === 'folder' || data.language?.toUpperCase() === 'FOLDER';
  
  const isImpacted = data.isImpacted;
  const inPath = data.inPath; // --- NEW: Path Explorer state ---
  
  // Determine dynamic border color
  let borderColor = data.healthColor || '#3b82f6';
  if (isFolder) borderColor = '#64748b';
  if (isImpacted) borderColor = '#ef4444';
  if (inPath) borderColor = '#38bdf8'; // Neon Blue for active path
  
  // Determine dynamic glow effects
  let boxShadow = `0 4px 10px -2px ${borderColor}60`;
  if (isImpacted) boxShadow = `0 0 20px -2px rgba(239, 68, 68, 0.8)`;
  if (inPath) boxShadow = `0 0 20px 2px rgba(56, 189, 248, 0.8)`; // Bright blue halo

  // Determine dynamic background
  let background = '#1e293b';
  if (isImpacted) background = '#450a0a';
  if (inPath) background = '#082f49'; // Deep sky blue background

  return (
    <div style={{
      position: 'relative',
      padding: '10px 15px',
      borderRadius: '8px',
      background: background,
      color: '#f8fafc',
      border: `2px solid ${borderColor}`,
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      minWidth: '160px',
      boxShadow: boxShadow,
      fontFamily: 'monospace',
      fontSize: '14px',
      transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)', // Smooth animation for glow
      zIndex: (isImpacted || inPath) ? 100 : 1 // Bring highlighted nodes to the front
    }}>
      <Handle type="target" position={Position.Top} style={{ background: borderColor, width: '8px', height: '8px', border: 'none' }} />
      
      {/* Professional Badge System */}
      {(!isFolder && (data.isEntry || data.isCore || data.isDead)) && (
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', justifyContent: 'flex-start', marginBottom: '-4px' }}>
          {data.isEntry && <span style={{ background: '#3b82f6', color: 'white', fontSize: '9px', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold', letterSpacing: '0.5px' }}>ENTRY</span>}
          {data.isCore && <span style={{ background: '#8b5cf6', color: 'white', fontSize: '9px', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold', letterSpacing: '0.5px' }}>CORE</span>}
          {data.isDead && <span style={{ background: '#64748b', color: 'white', fontSize: '9px', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold', letterSpacing: '0.5px' }}>DEAD</span>}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <div style={{ fontSize: '16px' }}>
          {isFolder ? '📁' : '📄'}
        </div>
        
        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: (isImpacted || inPath) ? 'bold' : 'normal' }}>
          {data.label}
        </div>
      </div>

      {/* On-Node Health Visibility */}
      {!isFolder && data.healthScore !== undefined && (
        <div style={{ fontSize: '10px', textAlign: 'right', color: inPath ? '#38bdf8' : borderColor, marginTop: '-4px', fontWeight: 'bold' }}>
          Health: {data.healthScore}
        </div>
      )}

      <Handle type="source" position={Position.Bottom} style={{ background: borderColor, width: '8px', height: '8px', border: 'none' }} />
    </div>
  );
}
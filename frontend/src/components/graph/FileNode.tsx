import { Handle, Position } from '@xyflow/react';

export default function FileNode({ data }: any) {
  const isFolder = data.node_type === 'folder' || data.language?.toUpperCase() === 'FOLDER';
  
  // UPGRADED: Blast Radius Impact overrides default colors
  const isImpacted = data.isImpacted;
  const borderColor = isImpacted ? '#ef4444' : (isFolder ? '#64748b' : (data.healthColor || '#3b82f6'));
  
  // Intense red glow if impacted, otherwise subtle health glow
  const boxShadow = isImpacted 
    ? `0 0 20px -2px rgba(239, 68, 68, 0.8)` 
    : `0 4px 10px -2px ${borderColor}60`;

  return (
    <div style={{
      position: 'relative',
      padding: '10px 15px',
      borderRadius: '8px',
      background: isImpacted ? '#450a0a' : '#1e293b', // Deep red bg if caught in blast radius
      color: '#f8fafc',
      border: `2px solid ${borderColor}`,
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      minWidth: '160px',
      boxShadow: boxShadow,
      fontFamily: 'monospace',
      fontSize: '14px',
      transition: 'all 0.2s ease-in-out',
      zIndex: isImpacted ? 100 : 1 // Bring impacted nodes to the front
    }}>
      <Handle type="target" position={Position.Top} style={{ background: borderColor, width: '8px', height: '8px' }} />
      
      {/* --- UPGRADED: Professional Badge System --- */}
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
        
        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: isImpacted ? 'bold' : 'normal' }}>
          {data.label}
        </div>
      </div>

      {/* --- UPGRADED: On-Node Health Visibility --- */}
      {!isFolder && data.healthScore !== undefined && (
        <div style={{ fontSize: '10px', textAlign: 'right', color: borderColor, marginTop: '-4px', fontWeight: 'bold' }}>
          Health: {data.healthScore}
        </div>
      )}

      <Handle type="source" position={Position.Bottom} style={{ background: borderColor, width: '8px', height: '8px' }} />
    </div>
  );
}
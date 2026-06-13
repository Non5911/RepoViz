import { Handle, Position } from '@xyflow/react';

export default function FileNode({ data }: any) {
  const isFolder = data.node_type === 'folder' || data.language?.toUpperCase() === 'FOLDER';
  
  // Folders get a neutral grey border, files get the health-based complexity border
  const borderColor = isFolder ? '#64748b' : (data.healthColor || '#3b82f6');
  
  return (
    <div style={{
      padding: '10px 15px',
      borderRadius: '8px',
      background: '#1e293b',
      color: '#f8fafc',
      border: `2px solid ${borderColor}`,
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
      minWidth: '150px',
      boxShadow: `0 4px 10px -2px ${borderColor}60`,
      fontFamily: 'monospace',
      fontSize: '14px',
      transition: 'all 0.2s ease-in-out'
    }}>
      <Handle type="target" position={Position.Top} style={{ background: borderColor, width: '8px', height: '8px' }} />
      
      {/* Icon: Show folder icon if it's a folder, otherwise a dot */}
      <div style={{ fontSize: '16px' }}>
        {isFolder ? '📁' : '📄'}
      </div>
      
      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {data.label}
      </div>

      <Handle type="source" position={Position.Bottom} style={{ background: borderColor, width: '8px', height: '8px' }} />
    </div>
  );
}
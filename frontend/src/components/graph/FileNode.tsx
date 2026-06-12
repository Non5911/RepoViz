import { Handle, Position } from '@xyflow/react';

export default function FileNode({ data }: any) {
  // Extract the file extension to pick a color
  const getExtension = (label: string) => {
    if (!label.includes('.')) return 'folder';
    return label.split('.').pop()?.toLowerCase();
  };

  const ext = getExtension(data.label);
  
  // Color palette based on file type
  let color = '#64748b'; // Default Grey (Folders/Unknown)
  if (ext === 'py') color = '#3b82f6'; // Python Blue
  if (ext === 'ts' || ext === 'tsx') color = '#0ea5e9'; // TypeScript Cyan
  if (ext === 'js' || ext === 'jsx') color = '#eab308'; // JavaScript Yellow
  if (ext === 'json') color = '#22c55e'; // JSON Green
  if (ext === 'md') color = '#a855f7'; // Markdown Purple

  return (
    <div style={{
      padding: '10px 15px',
      borderRadius: '8px',
      background: '#1e293b',
      color: '#f8fafc',
      border: `2px solid ${color}`,
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
      minWidth: '150px',
      boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.3)',
      fontFamily: 'monospace',
      fontSize: '14px'
    }}>
      {/* Top Handle for incoming arrows */}
      <Handle type="target" position={Position.Top} style={{ background: color, width: '8px', height: '8px' }} />
      
      {/* Small color dot icon */}
      <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: color }} />
      
      {/* File Name */}
      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {data.label}
      </div>

      {/* Bottom Handle for outgoing arrows */}
      <Handle type="source" position={Position.Bottom} style={{ background: color, width: '8px', height: '8px' }} />
    </div>
  );
}
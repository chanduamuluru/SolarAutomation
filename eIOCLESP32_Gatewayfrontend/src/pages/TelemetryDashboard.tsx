// src/pages/TelemetryDashboard.tsx

import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { 
  Box, Typography, Paper, Snackbar, Alert, Grid, Card, CardContent, 
  CircularProgress, TextField, InputAdornment, IconButton, Dialog, 
  DialogTitle, DialogContent, DialogActions, Button 
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import EditIcon from '@mui/icons-material/Edit';
import axios from 'axios';
import { useColorMode } from '../ThemeContext';
import socket from '../socket';
import Layout from '../components/Layout';

interface Tag {
  tag_id: string;
  tag_name: string;
  unit?: string;
  permission?: 'RO' | 'WO' | 'RW';
  datatype?: string;
}

interface TelemetryPoint {
  timestamp: string; // ISO string
  value: number;
  tag: string;
  unit?: string;
  slaveId?: number;
}

export default function TelemetryDashboard() {
  const { gatewayId } = useParams<{ gatewayId: string }>();
  const { mode } = useColorMode();
  const [tags, setTags] = useState<Tag[]>([]);
  const [dataMap, setDataMap] = useState<Record<string, TelemetryPoint[]>>({});
  const [tagMap, setTagMap] = useState<Record<string, string>>({});
  const [activeFlashes, setActiveFlashes] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [snack, setSnack] = useState<{ open: boolean; message: string; severity: 'success' | 'warning' | 'info' | 'error' }>({ 
    open: false, 
    message: '', 
    severity: 'success' 
  });
  
  const [editTag, setEditTag] = useState<Tag | null>(null);
  const [writeValue, setWriteValue] = useState('');
  const [writing, setWriting] = useState(false);

  const handleWriteTag = async () => {
    if (!editTag || writeValue === '') return;
    setWriting(true);
    try {
      await axios.post(`/api/gateways/${gatewayId}/tags/${editTag.tag_id}/write`, {
        value: Number(writeValue)
      });
      setSnack({
        open: true,
        message: `📡 Write command dispatched successfully: ${writeValue} to ${editTag.tag_name}`,
        severity: 'success'
      });
      setEditTag(null);
      setWriteValue('');
    } catch (e: any) {
      setSnack({
        open: true,
        message: `❌ Write command failed: ${e.response?.data?.error || e.message}`,
        severity: 'error'
      });
    } finally {
      setWriting(false);
    }
  };

  useEffect(() => {
    const initializeTelemetry = async () => {
      setLoading(true);
      try {
        // 1. Fetch tags mapping
        const tagsRes = await axios.get<Tag[]>(`/api/gateways/${gatewayId}/tags`);
        setTags(tagsRes.data);
        const mapping: Record<string, string> = {};
        const unitMapping: Record<string, string> = {};
        tagsRes.data.forEach(t => {
          mapping[t.tag_id] = t.tag_name;
          unitMapping[t.tag_id] = t.unit || '';
        });
        setTagMap(mapping);

        // Pre-populate dataMap with empty arrays for all configured tags
        const initialDataMap: Record<string, TelemetryPoint[]> = {};
        tagsRes.data.forEach(t => {
          initialDataMap[t.tag_id] = [];
        });

        // 2. Fetch recent telemetry from database to show last values
        try {
          const telRes = await axios.get<any[]>('/api/telemetry', {
            params: { gatewayId }
          });
          
          const tempGroups: Record<string, TelemetryPoint[]> = {};
          // Reverse so we process chronologically (oldest to newest)
          const sortedRecords = [...telRes.data].reverse();
          sortedRecords.forEach(record => {
            const tagId = record.tag_id;
            if (initialDataMap[tagId] !== undefined) {
              const pt: TelemetryPoint = {
                timestamp: record.timestamp,
                value: Number(record.value),
                tag: tagId,
                unit: unitMapping[tagId],
              };
              if (!tempGroups[tagId]) {
                tempGroups[tagId] = [];
              }
              tempGroups[tagId].push(pt);
              if (tempGroups[tagId].length > 30) {
                tempGroups[tagId].shift();
              }
            }
          });

          // Merge back into initialDataMap
          Object.keys(tempGroups).forEach(tagId => {
            initialDataMap[tagId] = tempGroups[tagId];
          });
        } catch (err) {
          console.error('Failed to fetch initial telemetry data', err);
        }

        setDataMap(initialDataMap);
      } catch (err) {
        console.error('Failed to fetch gateway tags', err);
      } finally {
        setLoading(false);
      }
    };

    if (gatewayId) {
      initializeTelemetry();
    }
  }, [gatewayId]);

  useEffect(() => {
    // Listen directly for telemetry messages on the socket
    const handleMessage = (payload: TelemetryPoint) => {
      if ((payload as any).gatewayId !== gatewayId) return;
      
      setDataMap(prev => {
        const arr = prev[payload.tag] ? [...prev[payload.tag]] : [];
        arr.push(payload);
        if (arr.length > 30) arr.shift(); // Keep last 30 points for performance and clarity
        return { ...prev, [payload.tag]: arr };
      });

      // Trigger active flash on tag card
      setActiveFlashes(prev => ({ ...prev, [payload.tag]: true }));
      setTimeout(() => {
        setActiveFlashes(prev => ({ ...prev, [payload.tag]: false }));
      }, 400);
    };

    socket.on('telemetry', handleMessage);
    return () => {
      socket.off('telemetry', handleMessage);
    };
  }, [gatewayId]);

  return (
    <Layout title="Real-Time Telemetry">
      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
          <CircularProgress color="primary" thickness={3} size={50} />
        </Box>
      ) : Object.keys(tagMap).length === 0 ? (
        <Paper className="glass-panel hud-scanline" sx={{ p: 6, textAlign: 'center', borderRadius: 3, py: 10 }}>
          <Typography variant="h5" color="primary" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 800, letterSpacing: '1px', mb: 1.5 }}>
            ⚠️ NO CONFIGURED TAGS FOUND
          </Typography>
          <Typography variant="body2" sx={{ color: '#94a3b8', maxW: '500px', mx: 'auto' }}>
            There are no Modbus RTU tags configured for gateway <span style={{ color: '#0284c7', fontFamily: 'var(--font-mono)' }}>{gatewayId}</span>. Please register tags in the Tag Mappings page first.
          </Typography>
        </Paper>
      ) : (() => {
        const filteredEntries = Object.entries(dataMap).filter(([tag]) => {
          const tagName = tagMap[tag] || '';
          return tag.toLowerCase().includes(searchQuery.toLowerCase()) ||
                 tagName.toLowerCase().includes(searchQuery.toLowerCase());
        });
        
        return (
          <Box>
            {/* Search Bar */}
            <Box sx={{ mb: 4, display: 'flex', justifyContent: 'flex-end' }}>
              <TextField
                size="small"
                placeholder="Search Tag Name or ID..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                sx={{
                  width: { xs: '100%', sm: 320 },
                  '& .MuiOutlinedInput-root': {
                    borderRadius: '24px',
                    bgcolor: mode === 'light' ? '#f1f5f9' : '#1e293b',
                    '& fieldset': {
                      borderColor: mode === 'light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)',
                    },
                    '&:hover fieldset': {
                      borderColor: '#2563eb',
                    },
                    '&.Mui-focused fieldset': {
                      borderColor: '#2563eb',
                    },
                  },
                  '& input': {
                    color: 'text.primary',
                    fontFamily: 'var(--font-sans)',
                    fontSize: '0.88rem',
                  }
                }}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon sx={{ color: '#64748b', fontSize: '1.2rem' }} />
                      </InputAdornment>
                    )
                  }
                }}
              />
            </Box>

            {filteredEntries.length === 0 ? (
              <Paper className="glass-panel" sx={{ p: 5, textAlign: 'center', borderRadius: 2, border: '1px solid rgba(2,132,199,0.1)' }}>
                <Typography variant="body1" sx={{ color: 'text.secondary', fontWeight: 500 }}>
                  No active tags match your search query "{searchQuery}"
                </Typography>
              </Paper>
            ) : (
              <Grid container spacing={3}>
                {filteredEntries.map(([tag, points]) => {
                  const lastPoint = points[points.length - 1];
                  const value = lastPoint?.value;
                  const unit = lastPoint?.unit || '';
                  const timestamp = lastPoint ? new Date(lastPoint.timestamp) : null;
                  const timeString = timestamp ? timestamp.toLocaleTimeString() : '';
                  
                  // Detect if stale (no updates in past 10 seconds)
                  const hasData = points.length > 0;
                  const isStale = !hasData || (timestamp ? (Date.now() - timestamp.getTime() > 10000) : true);
                  const isFlashing = activeFlashes[tag];
                  const tagObj = tags.find(t => t.tag_id === tag);
                  const isWriteable = tagObj && (tagObj.permission === 'RW' || tagObj.permission === 'WO');

                  return (
                    <Grid size={{ xs: 12, sm: 6, md: 4 }} key={`card-${tag}`}>
                      <Card 
                        className="glass-panel glass-panel-hover" 
                        sx={{ 
                          borderRadius: 3, 
                          borderLeft: isFlashing ? '4px solid #0284c7' : (isStale ? '4px solid #db2777' : '4px solid #16a34a'),
                          transition: 'all 0.15s ease',
                          transform: isFlashing ? 'scale(1.02)' : 'none',
                          boxShadow: isFlashing ? '0 0 15px rgba(2, 132, 199, 0.3)' : 'none'
                        }}
                      >
                        <CardContent sx={{ p: 3 }}>
                          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1, gap: 1.5 }}>
                            <Box>
                              <Typography variant="h6" color="primary" sx={{ fontFamily: 'var(--font-sans)', fontWeight: 800, fontSize: '0.95rem', lineHeight: 1.2 }}>
                                {tagMap[tag] || tag}
                              </Typography>
                              {tagMap[tag] && (
                                <Typography variant="caption" sx={{ color: '#64748b', fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
                                  ID: {tag}
                                </Typography>
                              )}
                            </Box>
                            <div className={`cyber-badge ${!hasData ? 'cyber-badge-pink' : (isStale ? 'cyber-badge-pink' : 'cyber-badge-green')} ${hasData && !isStale && !isFlashing ? 'glow-active' : ''}`} style={{ fontSize: '0.65rem', padding: '2px 8px', flexShrink: 0 }}>
                              {!hasData ? 'NO DATA' : (isStale ? 'STALE' : 'LIVE')}
                            </div>
                          </Box>
                          
                          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 1 }}>
                            <Box sx={{ display: 'flex', alignItems: 'baseline' }}>
                              <Typography variant="h2" sx={{ fontFamily: 'var(--font-mono)', fontWeight: 900, color: '#5c6e82', fontSize: '2.8rem' }}>
                                {value !== undefined ? (typeof value === 'number' ? value.toFixed(2) : value) : '--'}
                              </Typography>
                              {unit && (
                                <Typography variant="h6" sx={{ ml: 1, color: '#64748b', fontFamily: 'var(--font-tech)', fontWeight: 700, fontSize: '1.2rem' }}>
                                  {unit}
                                </Typography>
                              )}
                            </Box>
                            {isWriteable && (
                              <IconButton 
                                size="small" 
                                color="primary" 
                                onClick={() => { setEditTag(tagObj); setWriteValue(value !== undefined ? String(value) : ''); }}
                                sx={{ 
                                  border: '1px solid rgba(37,99,235,0.2)',
                                  '&:hover': { bgcolor: 'rgba(37,99,235,0.08)' }
                                }}
                              >
                                <EditIcon fontSize="small" />
                              </IconButton>
                            )}
                          </Box>

                          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 2.5, borderTop: '1px solid rgba(0, 0, 0, 0.06)', pt: 1.5 }}>
                            <Typography variant="caption" sx={{ color: '#64748b', fontFamily: 'var(--font-tech)', fontWeight: 600 }}>
                              REFRESH TIME
                            </Typography>
                            <Typography variant="caption" sx={{ color: '#475569', fontFamily: 'var(--font-mono)' }}>
                              {timeString || 'N/A'}
                            </Typography>
                          </Box>
                        </CardContent>
                      </Card>
                    </Grid>
                  );
                })}
              </Grid>
            )}
          </Box>
        );
      })()}

      {/* Write Tag Dialog */}
      <Dialog open={!!editTag} onClose={() => setEditTag(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700 }}>
          Write Tag Value — {editTag?.tag_id}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2, color: 'text.secondary' }}>
            Set new value for <strong>{editTag?.tag_name}</strong> ({editTag?.tag_id}).
          </Typography>
          <TextField
            label="New Value"
            type="number"
            fullWidth
            value={writeValue}
            onChange={e => setWriteValue(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !writing && writeValue !== '') {
                handleWriteTag();
              }
            }}
            disabled={writing}
            slotProps={{
              input: {
                endAdornment: editTag?.unit && <InputAdornment position="end">{editTag.unit}</InputAdornment>
              }
            }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditTag(null)} disabled={writing}>Cancel</Button>
          <Button 
            onClick={handleWriteTag} 
            color="primary" 
            variant="contained" 
            disabled={writing || writeValue === ''}
          >
            {writing ? 'Writing...' : 'Write Value'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={snack.open} autoHideDuration={4000} onClose={() => setSnack({ ...snack, open: false })}>
        <Alert severity={snack.severity} sx={{ width: '100%' }}>
          {snack.message}
        </Alert>
      </Snackbar>
    </Layout>
  );
}

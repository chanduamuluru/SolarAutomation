// src/pages/EventLogs.tsx
import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import Layout from '../components/Layout';
import { useColorMode } from '../ThemeContext';
import {
  Box,
  Typography,
  Card,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  CircularProgress,
  Chip,
  Tooltip,
  TextField,
  Divider,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import FilterListIcon from '@mui/icons-material/FilterList';
import DownloadIcon from '@mui/icons-material/Download';
import EventNoteIcon from '@mui/icons-material/EventNote';

interface SystemEvent {
  id: number;
  timestamp: string;
  gateway_id: string;
  event_type: string;
  severity: string;
  source: string | null;
  message: string;
  details: Record<string, any> | null;
  acknowledged?: boolean;
}

// ─── Label maps ───────────────────────────────────────────────────────────────
const EVENT_TYPE_LABELS: Record<string, string> = {
  alarm:         'Alarm ACT/CLR',
  mqtt_status:   'MQTT Status',
  rtu_status:    'RTU Device',
  config_change: 'Config Change',
  user_action:   'User Action',
  firmware:      'Firmware',
  system:        'System',
};

const EVENT_TYPE_COLORS: Record<string, 'error' | 'warning' | 'info' | 'success' | 'default' | 'primary' | 'secondary'> = {
  alarm:         'error',
  mqtt_status:   'info',
  rtu_status:    'secondary',
  config_change: 'warning',
  user_action:   'primary',
  firmware:      'success',
  system:        'default',
};

const SEVERITY_COLORS: Record<string, 'error' | 'warning' | 'info' | 'success' | 'default'> = {
  critical: 'error',
  error:    'error',
  warning:  'warning',
  info:     'info',
  success:  'success',
  debug:    'default',
};

const SEVERITY_BG: Record<string, string> = {
  critical: 'rgba(239,68,68,0.08)',
  error:    'rgba(239,68,68,0.08)',
  warning:  'rgba(245,158,11,0.08)',
  info:     'rgba(2,132,199,0.05)',
  debug:    'rgba(148,163,184,0.05)',
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmt = (date: Date) => {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const getDefaultRange = () => {
  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  return { from: fmt(yesterday), to: fmt(now) };
};

const renderDetails = (evt: SystemEvent) => {
  if (!evt.details) return <Typography variant="caption" sx={{ color: 'text.secondary' }}>—</Typography>;

  let data = evt.details;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return <Typography variant="caption" sx={{ color: 'text.primary' }}>{String(data)}</Typography>;
    }
  }

  const tagId = data.tagId || data.tag_id || data.tag;
  const isAlarm = evt.event_type === 'alarm' || data.type === 'ALARM' || data.type === 'ALARM_CLEAR';
  const isCleared = isAlarm && (data.cleared === true || data.cleared === 'true' || data.type === 'ALARM_CLEAR');

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      {tagId && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Typography variant="caption" sx={{ fontWeight: 600, color: 'text.secondary', fontSize: '0.75rem' }}>
            Tag:
          </Typography>
          <Chip
            label={tagId}
            size="small"
            variant="outlined"
            sx={{
              height: 18,
              fontSize: '0.7rem',
              fontWeight: 700,
              fontFamily: 'var(--font-mono)',
              borderColor: 'rgba(37, 99, 235, 0.3)',
              color: '#2563eb',
              bgcolor: 'rgba(37, 99, 235, 0.02)'
            }}
          />
        </Box>
      )}
      {isAlarm && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Typography variant="caption" sx={{ fontWeight: 600, color: 'text.secondary', fontSize: '0.75rem' }}>
            Status:
          </Typography>
          <Chip
            label={isCleared ? 'CLEARED' : 'ACTIVE'}
            size="small"
            color={isCleared ? 'success' : 'error'}
            sx={{ height: 18, fontSize: '0.7rem', fontWeight: 700 }}
          />
        </Box>
      )}
      {!isAlarm && data.status && (
        <Typography variant="caption" sx={{ color: 'text.primary', fontSize: '0.75rem' }}>
          <strong>Status:</strong> {String(data.status)}
        </Typography>
      )}
      {evt.event_type === 'config_change' && (
        <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: '0.75rem', fontFamily: 'var(--font-mono)' }}>
          {data.slave_id !== undefined && `Slave: ${data.slave_id} `}
          {data.address !== undefined && `Addr: ${data.address}`}
        </Typography>
      )}
      {!tagId && !isAlarm && !data.status && evt.event_type !== 'config_change' && (
        <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: '0.75rem', wordBreak: 'break-all' }}>
          {JSON.stringify(data)}
        </Typography>
      )}
    </Box>
  );
};

// ─── Component ────────────────────────────────────────────────────────────────
export default function EventLogs() {
  const { gatewayId } = useParams<{ gatewayId: string }>();
  const { mode } = useColorMode();
  const [events, setEvents]       = useState<SystemEvent[]>([]);
  const [loading, setLoading]     = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(false);

  // Filter state
  const [typeFilter, setTypeFilter]         = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [sourceFilter, setSourceFilter]     = useState('');
  const defaults = getDefaultRange();
  const [fromDate, setFromDate] = useState(defaults.from);
  const [toDate, setToDate]     = useState(defaults.to);

  // Pagination
  const [page, setPage]       = useState(0);
  const PAGE_SIZE             = 50;

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, any> = {
        limit: 500,
        from: new Date(fromDate).toISOString(),
        to:   new Date(toDate).toISOString(),
      };
      if (typeFilter)     params.type     = typeFilter;
      if (severityFilter) params.severity = severityFilter;

      const res = await axios.get<SystemEvent[]>(
        `/api/gateways/${gatewayId}/events`,
        { params }
      );
      // Apply source filter client-side (it's a free-text match)
      const filtered = sourceFilter
        ? res.data.filter(e => (e.source || '').toLowerCase().includes(sourceFilter.toLowerCase()))
        : res.data;
      setEvents(filtered);
      setPage(0);
    } catch (err) {
      console.error('Failed to fetch event logs', err);
    } finally {
      setLoading(false);
    }
  }, [gatewayId, typeFilter, severityFilter, sourceFilter, fromDate, toDate]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  // Auto-refresh every 15 seconds
  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(fetchEvents, 15000);
    return () => clearInterval(id);
  }, [autoRefresh, fetchEvents]);

  // Export
  const exportCSV = () => {
    if (!events.length) return;
    const rows = [
      ['Timestamp', 'Event Type', 'Severity', 'Source', 'Message', 'Details'],
      ...events.map(e => [
        new Date(e.timestamp).toLocaleString(),
        e.event_type,
        e.severity,
        e.source || '',
        `"${e.message.replace(/"/g, '""')}"`,
        e.details ? JSON.stringify(e.details).replace(/"/g, '""') : '',
      ])
    ];
    const blob = new Blob([rows.map(r => r.join(',')).join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `event_logs_${gatewayId}_${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleAckEvent = async (eventId: number) => {
    try {
      await axios.post(`/api/gateways/${gatewayId}/events/${eventId}/ack`);
      fetchEvents();
    } catch (err) {
      console.error('Failed to acknowledge event', err);
    }
  };

  const handleAckAllEvents = async () => {
    if (!window.confirm('Are you sure you want to acknowledge all active events for this gateway?')) return;
    try {
      await axios.post(`/api/gateways/${gatewayId}/events/ack-all`);
      fetchEvents();
    } catch (err) {
      console.error('Failed to acknowledge all events', err);
    }
  };

  const paginated = events.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.ceil(events.length / PAGE_SIZE);

  // Severity counts for badges
  const criticalCount = events.filter(e => e.severity === 'critical' || e.severity === 'error').length;
  const warnCount     = events.filter(e => e.severity === 'warning').length;

  return (
    <Layout title={`Event Logging Console — ${gatewayId}`}>

      {/* ── Header ── */}
      <Box sx={{ mb: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
        <Box>
          <Typography variant="h5" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, color: '#0284c7', letterSpacing: 1 }}>
            <EventNoteIcon sx={{ mr: 1, verticalAlign: 'middle' }} />
            PTS Event Logging Console
          </Typography>
          <Typography variant="body2" sx={{ color: '#64748b', mt: 0.5 }}>
            Gateway: <span style={{ color: '#94a3b8', fontFamily: 'monospace' }}>{gatewayId}</span>
            {' · '}{events.length} events loaded
            {criticalCount > 0 && (
              <Chip label={`${criticalCount} Critical`} size="small" color="error" sx={{ ml: 1, height: 18, fontSize: '0.7rem' }} />
            )}
            {warnCount > 0 && (
              <Chip label={`${warnCount} Warning`} size="small" color="warning" sx={{ ml: 1, height: 18, fontSize: '0.7rem' }} />
            )}
          </Typography>
        </Box>

        <Box sx={{ display: 'flex', gap: 1 }}>
          <Tooltip title={autoRefresh ? 'Auto-refresh ON (every 15s)' : 'Auto-refresh OFF'}>
            <Button
              variant={autoRefresh ? 'contained' : 'outlined'}
              color="primary"
              size="small"
              onClick={() => setAutoRefresh(v => !v)}
              sx={{ minWidth: 120 }}
            >
              {autoRefresh ? '⟳ Live' : '⟳ Auto'}
            </Button>
          </Tooltip>
          <Button
            variant="outlined"
            color="primary"
            size="small"
            startIcon={<RefreshIcon />}
            onClick={fetchEvents}
            disabled={loading}
          >
            Refresh
          </Button>
          <Button
            variant="outlined"
            color="primary"
            size="small"
            onClick={handleAckAllEvents}
            disabled={events.length === 0}
            id="btn-ack-all-events"
            sx={{
              borderColor: 'rgba(37, 99, 235, 0.4)',
              color: '#2563eb',
              '&:hover': {
                borderColor: '#2563eb',
                backgroundColor: 'rgba(37, 99, 235, 0.05)',
                boxShadow: '0 0 8px rgba(37, 99, 235, 0.2)',
              }
            }}
          >
            ACK All
          </Button>
          <Button
            variant="outlined"
            color="primary"
            size="small"
            startIcon={<DownloadIcon />}
            onClick={exportCSV}
            disabled={events.length === 0}
          >
            Export CSV
          </Button>
        </Box>
      </Box>

      {/* ── Filter Panel ── */}
      <Paper className="glass-panel" sx={{ p: 2.5, mb: 3, borderRadius: 2, border: '1px solid rgba(2,132,199,0.1)' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
          <FilterListIcon sx={{ color: '#2563eb', fontSize: 18 }} />
          <Typography variant="body2" sx={{ color: '#2563eb', fontFamily: 'var(--font-tech)', fontWeight: 700, letterSpacing: 1 }}>
            FILTERS
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>

          {/* Event Type */}
          <FormControl size="small" sx={{ minWidth: 180 }}>
            <InputLabel sx={{ color: '#475569' }}>Event Type</InputLabel>
            <Select value={typeFilter} label="Event Type" onChange={e => setTypeFilter(e.target.value)}
              sx={{ color: 'text.primary', '& .MuiOutlinedInput-notchedOutline': { borderColor: mode === 'light' ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.15)' } }}>
              <MenuItem value="">All Types</MenuItem>
              <MenuItem value="alarm">Alarm ACT / CLR</MenuItem>
              <MenuItem value="mqtt_status">MQTT Status</MenuItem>
              <MenuItem value="rtu_status">RTU Device</MenuItem>
              <MenuItem value="config_change">Config Change</MenuItem>
              <MenuItem value="user_action">User Action</MenuItem>
              <MenuItem value="firmware">Firmware</MenuItem>
              <MenuItem value="system">System</MenuItem>
            </Select>
          </FormControl>

          {/* Severity */}
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel sx={{ color: '#475569' }}>Severity</InputLabel>
            <Select value={severityFilter} label="Severity" onChange={e => setSeverityFilter(e.target.value)}
              sx={{ color: 'text.primary', '& .MuiOutlinedInput-notchedOutline': { borderColor: mode === 'light' ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.15)' } }}>
              <MenuItem value="">All Severities</MenuItem>
              <MenuItem value="critical"><span style={{ color: '#ef4444' }}>● Critical</span></MenuItem>
              <MenuItem value="error"><span style={{ color: '#ef4444' }}>● Error</span></MenuItem>
              <MenuItem value="warning"><span style={{ color: '#f59e0b' }}>● Warning</span></MenuItem>
              <MenuItem value="info"><span style={{ color: '#0284c7' }}>● Info</span></MenuItem>
              <MenuItem value="debug">● Debug</MenuItem>
            </Select>
          </FormControl>

          {/* Source filter */}
          <TextField
            size="small"
            label="Source"
            value={sourceFilter}
            onChange={e => setSourceFilter(e.target.value)}
            placeholder="e.g. gateway, api, system"
            sx={{
              minWidth: 180,
              '& .MuiInputLabel-root': { color: '#475569' },
              '& .MuiOutlinedInput-notchedOutline': { borderColor: mode === 'light' ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.15)' },
              '& input': { color: 'text.primary' },
            }}
          />

          <Divider orientation="vertical" flexItem sx={{ borderColor: 'rgba(255,255,255,0.08)' }} />

          {/* Date range */}
          <TextField
            size="small"
            type="datetime-local"
            label="From"
            value={fromDate}
            onChange={e => setFromDate(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{
              minWidth: 210,
              '& .MuiInputLabel-root': { color: '#475569' },
              '& .MuiOutlinedInput-notchedOutline': { borderColor: mode === 'light' ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.15)' },
              '& input': { color: 'text.primary', colorScheme: mode },
            }}
          />
          <TextField
            size="small"
            type="datetime-local"
            label="To"
            value={toDate}
            onChange={e => setToDate(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{
              minWidth: 210,
              '& .MuiInputLabel-root': { color: '#475569' },
              '& .MuiOutlinedInput-notchedOutline': { borderColor: mode === 'light' ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.15)' },
              '& input': { color: 'text.primary', colorScheme: mode },
            }}
          />
        </Box>
      </Paper>

      {/* ── Table ── */}
      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress color="primary" />
        </Box>
      ) : events.length === 0 ? (
        <Card className="glass-panel" sx={{ p: 5, borderRadius: 2, textAlign: 'center' }}>
          <EventNoteIcon sx={{ fontSize: 52, color: '#334155', mb: 2 }} />
          <Typography variant="h6" sx={{ color: '#475569', mb: 1 }}>No events found</Typography>
          <Typography variant="body2" sx={{ color: '#334155' }}>
            No logs match the selected filters for the time range <br />
            <span style={{ color: '#64748b', fontFamily: 'monospace', fontSize: '0.8rem' }}>
              {new Date(fromDate).toLocaleString()} → {new Date(toDate).toLocaleString()}
            </span>
          </Typography>
          <Typography variant="body2" sx={{ color: '#334155', mt: 1.5 }}>
            Events are logged when: alarms trigger, MQTT connects/disconnects,<br />
            tags/devices are created/updated/deleted, or configs change.
          </Typography>
        </Card>
      ) : (
        <>
          <TableContainer component={Paper} className="glass-panel" sx={{ borderRadius: 2, border: '1px solid rgba(255,255,255,0.05)' }}>
            <Table size="small">
              <TableHead>
                <TableRow sx={{ '& .MuiTableCell-root': { borderColor: 'rgba(255,255,255,0.07)', color: 'text.primary', fontFamily: 'var(--font-tech)', fontSize: '0.75rem', letterSpacing: 1, fontWeight: 700, py: 1.5 } }}>
                  <TableCell>TIMESTAMP</TableCell>
                  <TableCell>EVENT TYPE</TableCell>
                  <TableCell>SEVERITY</TableCell>
                  <TableCell>SOURCE</TableCell>
                  <TableCell>MESSAGE</TableCell>
                  <TableCell>DETAILS</TableCell>
                  <TableCell align="right">ACTIONS</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {paginated.map((evt) => (
                  <TableRow
                    key={evt.id}
                    hover
                    sx={{
                      backgroundColor: SEVERITY_BG[evt.severity] || 'transparent',
                      '&:hover': { backgroundColor: 'rgba(255,255,255,0.03)' },
                      '& .MuiTableCell-root': { borderColor: 'rgba(255,255,255,0.04)', py: 1 },
                    }}
                  >
                    {/* Timestamp */}
                    <TableCell sx={{ whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'text.primary' }}>
                      {new Date(evt.timestamp).toLocaleString()}
                    </TableCell>

                    {/* Event Type */}
                    <TableCell>
                      <Chip
                        label={EVENT_TYPE_LABELS[evt.event_type] || evt.event_type.replace(/_/g, ' ').toUpperCase()}
                        size="small"
                        color={EVENT_TYPE_COLORS[evt.event_type] || 'default'}
                        variant="outlined"
                        sx={{ fontSize: '0.72rem', fontWeight: 700, height: 22 }}
                      />
                    </TableCell>

                    {/* Severity */}
                    <TableCell>
                      <Chip
                        label={evt.severity.toUpperCase()}
                        size="small"
                        color={SEVERITY_COLORS[evt.severity] || 'default'}
                        sx={{ fontSize: '0.72rem', fontWeight: 700, height: 22 }}
                      />
                    </TableCell>

                    {/* Source */}
                    <TableCell sx={{ fontFamily: 'var(--font-mono)', fontSize: '0.82rem', color: 'text.primary' }}>
                      {evt.source || 'system'}
                    </TableCell>

                    {/* Message */}
                    <TableCell sx={{ color: 'text.primary', fontWeight: 400, fontSize: '0.88rem', maxWidth: 360 }}>
                      {evt.message}
                    </TableCell>

                    {/* Details */}
                    <TableCell sx={{ color: 'text.primary', fontSize: '0.82rem', maxWidth: 260 }}>
                      {renderDetails(evt)}
                    </TableCell>

                    {/* Actions */}
                    <TableCell align="right">
                      <Button
                        size="small"
                        variant="outlined"
                        color="primary"
                        onClick={() => handleAckEvent(evt.id)}
                        id={`btn-ack-event-${evt.id}`}
                        sx={{
                          fontSize: '0.72rem',
                          py: 0.2,
                          px: 1,
                          borderColor: 'rgba(37, 99, 235, 0.4)',
                          color: '#2563eb',
                          '&:hover': {
                            borderColor: '#2563eb',
                            backgroundColor: 'rgba(37, 99, 235, 0.05)',
                            boxShadow: '0 0 8px rgba(37, 99, 235, 0.2)',
                          }
                        }}
                      >
                        ACK
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>

          {/* Pagination */}
          {totalPages > 1 && (
            <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 2, mt: 2 }}>
              <Button size="small" variant="outlined" disabled={page === 0} onClick={() => setPage(p => p - 1)}>
                ← Prev
              </Button>
              <Typography variant="body2" sx={{ color: '#64748b', fontFamily: 'var(--font-mono)' }}>
                Page {page + 1} / {totalPages} &nbsp;·&nbsp; {events.length} total events
              </Typography>
              <Button size="small" variant="outlined" disabled={page >= totalPages - 1} onClick={() => setPage(p => p + 1)}>
                Next →
              </Button>
            </Box>
          )}
        </>
      )}
    </Layout>
  );
}

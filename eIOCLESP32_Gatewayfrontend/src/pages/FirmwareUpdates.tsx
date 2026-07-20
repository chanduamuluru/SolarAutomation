// src/pages/FirmwareUpdates.tsx
import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams } from 'react-router-dom';
import {
  Box, Typography, Button, Paper, Alert, CircularProgress, LinearProgress,
  Chip, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  Tooltip, Dialog, DialogTitle, DialogContent, DialogActions, IconButton,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAlt';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import SyncIcon from '@mui/icons-material/Sync';
import CancelIcon from '@mui/icons-material/Cancel';
import DoNotDisturbIcon from '@mui/icons-material/DoNotDisturb';
import Layout from '../components/Layout';
import { io } from 'socket.io-client';
import { useColorMode } from '../ThemeContext';

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

interface FirmwareRecord {
  id: number;
  gateway_id: string;
  filename: string;
  version: string;
  status: 'pending' | 'sent' | 'in_progress' | 'applied' | 'success' | 'failed' | 'cancelled';
  created_at: string;
  applied_at?: string;
  notes?: string;
}

const STATUS_META = {
  pending:     { label: 'Pending',   color: '#94a3b8',  icon: <HourglassEmptyIcon fontSize="small" /> },
  sent:        { label: 'Sent',      color: '#ff9e00',  icon: <HourglassEmptyIcon fontSize="small" /> },
  in_progress: { label: 'Flashing',  color: '#ff9e00',  icon: <SyncIcon fontSize="small" /> },
  applied:     { label: 'Applied',   color: '#16a34a',  icon: <CheckCircleIcon fontSize="small" /> },
  success:     { label: 'Applied',   color: '#16a34a',  icon: <CheckCircleIcon fontSize="small" /> },
  failed:      { label: 'Failed',    color: '#db2777',  icon: <ErrorIcon fontSize="small" /> },
  cancelled:   { label: 'Cancelled', color: '#64748b',  icon: <DoNotDisturbIcon fontSize="small" /> },
} as const;

const normalizeVersion = (v?: string) => {
  if (!v) return '';
  return v.trim().toLowerCase().replace(/^v/, '');
};

export default function FirmwareUpdates() {
  const { mode } = useColorMode();
  const { gatewayId } = useParams<{ gatewayId: string }>();
  const [records, setRecords] = useState<FirmwareRecord[]>([]);
  const [gatewayInfo, setGatewayInfo] = useState<{ firmware_version?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [pushing, setPushing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [version, setVersion] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [confirmPush, setConfirmPush] = useState<FirmwareRecord | null>(null);
  const [cancelling, setCancelling] = useState(false);
  // OTA in-progress tracking
  const [otaActiveId, setOtaActiveId] = useState<number | null>(null);    // DB record ID for the active OTA
  const [otaInProgress, setOtaInProgress] = useState<{ version: string; startTime: number } | null>(null);
  const [otaElapsed, setOtaElapsed] = useState(0);
  const otaTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const prevFwVersionRef = useRef<string | undefined>(undefined);
  const [otaProgressPct, setOtaProgressPct] = useState<number | null>(null);
  const versionInputRef = useRef<HTMLInputElement>(null);

  const otaInProgressRef = useRef(otaInProgress);
  useEffect(() => {
    otaInProgressRef.current = otaInProgress;
  }, [otaInProgress]);

  // Auto-dismiss success alert after 5 seconds
  useEffect(() => {
    if (success) {
      const timer = setTimeout(() => {
        setSuccess(null);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [success]);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [fwRes, gwRes] = await Promise.all([
        fetch(`${API}/api/firmware/${gatewayId}`),
        fetch(`${API}/api/gateways/${gatewayId}`),
      ]);
      if (fwRes.ok) {
        setRecords(await fwRes.json());
      } else {
        setRecords([]);
        const d = await fwRes.json();
        throw new Error(d.error || 'Failed to fetch firmware records');
      }
      if (gwRes.ok) {
        const gw = await gwRes.json();
        setGatewayInfo(gw);
        prevFwVersionRef.current = gw?.firmware_version;
      } else {
        const d = await gwRes.json();
        throw new Error(d.error || 'Failed to fetch gateway details');
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [gatewayId]);

  useEffect(() => { fetchRecords(); }, [fetchRecords]);

  // ── Socket.io: listen for heartbeats to auto-detect OTA completion ───────────
  useEffect(() => {
    const socket = io(API, { transports: ['websocket', 'polling'] });
    socket.on('heartbeat', (data: { gatewayId: string; firmwareVersion?: string; status?: string; uptime?: number }) => {
      if (data.gatewayId !== gatewayId) return;
      const newFw = data.firmwareVersion;
      const currentOta = otaInProgressRef.current;
      
      let otaCompleted = false;
      if (currentOta && newFw === currentOta.version) {
        otaCompleted = true;
      } else if (newFw && newFw !== prevFwVersionRef.current) {
        otaCompleted = true;
      }

      if (otaCompleted && newFw) {
        prevFwVersionRef.current = newFw;
        setGatewayInfo(prev => ({ ...prev, firmware_version: newFw }));
        setOtaInProgress(null);
        setOtaProgressPct(null);
        setOtaActiveId(null);
        if (otaTimerRef.current) clearInterval(otaTimerRef.current);
        fetchRecords();
        setSuccess(`✅ Gateway rebooted successfully — now running v${newFw}`);
      } else if (currentOta && data.status === 'online' && data.uptime !== undefined && data.uptime < 60) {
        // Same version came back — OTA might have completed or gateway simply reconnected
        prevFwVersionRef.current = newFw || prevFwVersionRef.current;
        setGatewayInfo(prev => ({ ...prev, firmware_version: newFw || prev?.firmware_version }));
        setOtaInProgress(null);
        setOtaProgressPct(null);
        setOtaActiveId(null);
        if (otaTimerRef.current) clearInterval(otaTimerRef.current);
        fetchRecords();
        setSuccess(`📡 Gateway reconnected successfully.`);
      }
    });

    socket.on('otaprogress', (data: { gatewayId: string; progress: number; version: string; status?: string; error?: string }) => {
      if (data.gatewayId !== gatewayId) return;
      const currentOta = otaInProgressRef.current;
      if (currentOta && data.version === currentOta.version) {
        if (data.status === 'failed' || data.progress < 0) {
          setError(`❌ OTA update to v${data.version} failed: ${data.error || 'Connection refused or timeout'}`);
          setOtaInProgress(null);
          setOtaProgressPct(null);
          setOtaActiveId(null);
          if (otaTimerRef.current) clearInterval(otaTimerRef.current);
          fetchRecords();
        } else {
          setOtaProgressPct(data.progress);
        }
      }
    });

    return () => { socket.disconnect(); };
  }, [gatewayId, fetchRecords]);

  // ── OTA elapsed timer ────────────────────────────────────────────────────────
  useEffect(() => {
    if (otaInProgress) {
      setOtaElapsed(0);
      otaTimerRef.current = setInterval(() => {
        setOtaElapsed(s => s + 1);
      }, 1000);
    } else {
      if (otaTimerRef.current) clearInterval(otaTimerRef.current);
    }
    return () => { if (otaTimerRef.current) clearInterval(otaTimerRef.current); };
  }, [otaInProgress]);

  const handleUpload = async () => {
    if (!selectedFile) { setError('Please select a .bin firmware file'); return; }
    if (!version) { setError('Please enter a version string (e.g. 1.2.3)'); return; }
    setUploading(true);
    setError(null);
    setUploadProgress(0);
    try {
      const fd = new FormData();
      fd.append('firmware', selectedFile);
      fd.append('version', version);
      fd.append('gateway_id', gatewayId!);

      // Simulate progress
      const interval = setInterval(() => setUploadProgress(p => Math.min(p + 10, 90)), 200);
      const res = await fetch(`${API}/api/firmware/upload`, { method: 'POST', body: fd });
      clearInterval(interval);
      setUploadProgress(100);
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Upload failed'); }
      setSuccess('Firmware uploaded. Ready to push to gateway.');
      setSelectedFile(null);
      setVersion('');
      fetchRecords();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUploading(false);
      setTimeout(() => setUploadProgress(0), 1500);
    }
  };

  const handlePush = async (rec: FirmwareRecord) => {
    setConfirmPush(null);
    setPushing(rec.id);
    setError(null);
    try {
      const res = await fetch(`${API}/api/firmware/${rec.id}/push`, { method: 'POST' });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Push failed'); }
      // Start OTA in-progress tracking
      setOtaProgressPct(0);
      setOtaActiveId(rec.id);
      setOtaInProgress({ version: rec.version, startTime: Date.now() });
      setSuccess(`📡 OTA command sent — gateway is downloading v${rec.version} and will reboot automatically.`);
      fetchRecords();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setPushing(null);
    }
  };

  const handleCancelOta = async () => {
    const activeId = otaActiveId;
    if (!activeId) return;
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/firmware/${activeId}/cancel`, { method: 'POST' });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Cancel failed');
      }
      // Clear OTA tracking state
      setOtaInProgress(null);
      setOtaProgressPct(null);
      setOtaActiveId(null);
      if (otaTimerRef.current) clearInterval(otaTimerRef.current);
      setSuccess('🛑 OTA update cancelled. The gateway was not modified.');
      fetchRecords();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setCancelling(false);
    }
  };

  const handleDeleteFirmware = async (id: number) => {
    if (!window.confirm('Are you sure you want to delete this firmware record and its binary file?')) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`${API}/api/firmware/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Delete failed');
      }
      setSuccess('Firmware record and binary file deleted successfully');
      fetchRecords();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const formatDate = (d?: string) => d ? new Date(d).toLocaleString() : '—';
  const formatAppliedDate = (r: FirmwareRecord) => {
    const isActive = normalizeVersion(r.version) === normalizeVersion(gatewayInfo?.firmware_version);
    if (isActive) {
      return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: '#16a34a', fontWeight: 'bold' }}>
          <CheckCircleIcon sx={{ fontSize: '1.1rem' }} />
          Uploaded & Running
        </Box>
      );
    }
    if (r.status === 'applied' || r.status === 'success') {
      return r.applied_at ? new Date(r.applied_at).toLocaleString() : 'Applied';
    }
    if (r.status === 'sent' || r.status === 'in_progress') {
      return 'Awaiting download...';
    }
    return '—';
  };

  return (
    <Layout title="Firmware Updates (OTA)">
      <Box sx={{ width: '100%' }}>
        {error && <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>{error}</Alert>}
        {success && <Alert severity="success" onClose={() => setSuccess(null)} sx={{ mb: 2 }}>{success}</Alert>}

        {/* OTA In-Progress Banner */}
        {otaInProgress && (
          <Paper sx={{
            p: 2.5, mb: 3,
            border: '1px solid rgba(255,170,0,0.4)',
            background: 'linear-gradient(135deg, rgba(255,170,0,0.06) 0%, rgba(255,100,0,0.04) 100%)',
          }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
              <SyncIcon sx={{ color: '#ffaa00', animation: 'spin 1.5s linear infinite', '@keyframes spin': { from: { transform: 'rotate(0deg)' }, to: { transform: 'rotate(360deg)' } } }} />
              <Typography sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, color: '#ffaa00', fontSize: '0.95rem' }}>
                OTA UPDATE IN PROGRESS — v{otaInProgress.version} {otaProgressPct !== null && `(${otaProgressPct}%)`}
              </Typography>
              <Chip label={`${otaElapsed}s`} size="small" sx={{ ml: 'auto', fontFamily: 'var(--font-mono)', color: '#94a3b8', backgroundColor: 'rgba(255,255,255,0.05)' }} />
            </Box>
            <LinearProgress variant={otaProgressPct !== null ? "determinate" : "indeterminate"} value={otaProgressPct !== null ? otaProgressPct : undefined}
              sx={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,170,0,0.1)', '& .MuiLinearProgress-bar': { background: 'linear-gradient(90deg, #ffaa00, #ff6600)' } }} />
            <Typography variant="caption" sx={{ color: '#64748b', fontFamily: 'var(--font-mono)', mt: 1, display: 'block' }}>
              Gateway is downloading and flashing the new firmware. It will reboot automatically (~30–90s). This page will update when it comes back online.
            </Typography>
            
            <Box sx={{ mt: 2.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Typography variant="subtitle2" sx={{ color: 'text.primary', fontWeight: 600, fontSize: '0.85rem', mb: 0.5, letterSpacing: 0.5 }}>
                OTA Deployment Pipeline:
              </Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Box sx={{
                  width: 18, height: 18, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  backgroundColor: 'rgba(22, 163, 74, 0.1)', border: '1px solid #16a34a', color: '#16a34a', fontSize: '0.75rem', fontWeight: 'bold'
                }}>
                  ✓
                </Box>
                <Typography sx={{ color: 'text.secondary', fontSize: '0.825rem' }}>
                  OTA update command published successfully to MQTT broker
                </Typography>
              </Box>
              
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Box sx={{
                  width: 18, height: 18, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  backgroundColor: otaProgressPct !== null ? 'rgba(22, 163, 74, 0.1)' : 'transparent',
                  border: otaProgressPct !== null ? '1px solid #16a34a' : '1px solid #64748b',
                  color: otaProgressPct !== null ? '#16a34a' : '#64748b',
                  fontSize: '0.75rem', fontWeight: 'bold'
                }}>
                  {otaProgressPct !== null ? '✓' : '2'}
                </Box>
                <Typography sx={{ color: otaProgressPct !== null ? 'text.primary' : 'text.disabled', fontSize: '0.825rem' }}>
                  Gateway downloading binary from server {otaProgressPct !== null && `(${otaProgressPct}%)`}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Box sx={{
                  width: 18, height: 18, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  backgroundColor: (otaProgressPct !== null && otaProgressPct >= 95) ? 'rgba(22, 163, 74, 0.1)' : 'transparent',
                  border: (otaProgressPct !== null && otaProgressPct >= 95) ? '1px solid #16a34a' : '1px solid #64748b',
                  color: (otaProgressPct !== null && otaProgressPct >= 95) ? '#16a34a' : '#64748b',
                  fontSize: '0.75rem', fontWeight: 'bold'
                }}>
                  {(otaProgressPct !== null && otaProgressPct >= 95) ? '✓' : '3'}
                </Box>
                <Typography sx={{ color: (otaProgressPct !== null && otaProgressPct >= 95) ? 'text.primary' : 'text.disabled', fontSize: '0.825rem' }}>
                  Flashing firmware to app partition
                </Typography>
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Box sx={{
                  width: 18, height: 18, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  backgroundColor: otaProgressPct === 100 ? 'rgba(255, 170, 0, 0.1)' : 'transparent',
                  border: otaProgressPct === 100 ? '1px solid #ffaa00' : '1px solid #64748b',
                  color: otaProgressPct === 100 ? '#ffaa00' : '#64748b',
                  fontSize: '0.75rem', fontWeight: 'bold'
                }}>
                  {otaProgressPct === 100 ? '⌛' : '4'}
                </Box>
                <Typography sx={{ color: otaProgressPct === 100 ? 'text.primary' : 'text.disabled', fontSize: '0.825rem' }}>
                  Rebooting gateway & verifying running version (Awaiting heartbeat...)
                </Typography>
              </Box>
            </Box>

            {/* ── Cancel OTA Button ─────────────────────────────────────────── */}
            <Box sx={{ mt: 2.5, pt: 2, borderTop: '1px solid rgba(255,100,0,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Typography variant="caption" sx={{ color: '#94a3b8', fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
                {otaProgressPct !== null && otaProgressPct > 30
                  ? '⚠️  Download in progress — cancel will abort the transfer. Gateway will NOT be modified.'
                  : 'Cancel will abort the OTA before it starts. The gateway firmware will remain unchanged.'}
              </Typography>
              <Button
                variant="outlined"
                size="small"
                id="btn-cancel-ota"
                startIcon={cancelling ? <CircularProgress size={14} color="inherit" /> : <CancelIcon />}
                onClick={handleCancelOta}
                disabled={cancelling || otaProgressPct === 100}
                sx={{
                  ml: 2,
                  flexShrink: 0,
                  color: '#ef4444',
                  borderColor: 'rgba(239, 68, 68, 0.5)',
                  fontFamily: 'var(--font-tech)',
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  letterSpacing: 0.5,
                  '&:hover': {
                    borderColor: '#ef4444',
                    backgroundColor: 'rgba(239, 68, 68, 0.08)',
                    boxShadow: '0 0 12px rgba(239, 68, 68, 0.2)',
                  },
                  '&.Mui-disabled': { opacity: 0.4 },
                }}
              >
                {cancelling ? 'Cancelling...' : otaProgressPct === 100 ? 'Flashing...' : 'Cancel OTA'}
              </Button>
            </Box>
          </Paper>
        )}

        {/* Upload Panel */}
        <Paper sx={{ p: 3, mb: 3, border: '1px solid rgba(2,132,199,0.12)' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2.5 }}>
            <CloudUploadIcon sx={{ color: '#2563eb' }} />
            <Typography sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, fontSize: '1.1rem', color: 'text.primary' }}>
              Upload New Firmware
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <Box sx={{ flex: 1, minWidth: 240 }}>
              <Typography sx={{ color: 'text.primary', fontSize: '0.8rem', fontFamily: 'var(--font-tech)', mb: 1, letterSpacing: 1, fontWeight: 600 }}>
                FIRMWARE FILE (.bin)
              </Typography>
              <Button component="label" variant="outlined" startIcon={<CloudUploadIcon sx={{ color: 'text.primary' }} />} fullWidth
                sx={{
                  height: 48,
                  borderStyle: 'dashed',
                  color: 'text.primary',
                  borderColor: (theme) => theme.palette.mode === 'light' ? 'rgba(0, 0, 0, 0.23) !important' : 'rgba(255, 255, 255, 0.23) !important',
                  '&:hover': {
                    borderColor: 'text.primary',
                    backgroundColor: (theme) => theme.palette.mode === 'light' ? 'rgba(0, 0, 0, 0.04) !important' : 'rgba(255, 255, 255, 0.04) !important',
                  }
                }} id="btn-select-firmware">
                {selectedFile ? selectedFile.name : 'Choose .bin File'}
                <input
                  type="file"
                  accept=".bin"
                  hidden
                  onChange={e => {
                    const file = e.target.files?.[0] || null;
                    setSelectedFile(file);
                    if (file) {
                      setTimeout(() => {
                        versionInputRef.current?.focus();
                      }, 50);
                    }
                  }}
                />
              </Button>
            </Box>
            <Box sx={{ width: 200 }}>
              <Typography sx={{ color: 'text.primary', fontSize: '0.8rem', fontFamily: 'var(--font-tech)', mb: 1, letterSpacing: 1, fontWeight: 600 }}>
                VERSION TAG
              </Typography>
              <input
                ref={versionInputRef}
                placeholder="e.g. 1.2.3"
                value={version}
                onChange={e => setVersion(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && selectedFile && version && !uploading) {
                    handleUpload();
                  }
                }}
                id="input-firmware-version"
                style={{
                  width: '100%', height: 48, padding: '0 14px', boxSizing: 'border-box',
                  background: mode === 'light' ? '#ffffff' : '#1e293b',
                  border: mode === 'light' ? '1px solid #000000' : '1px solid rgba(255, 255, 255, 0.23)',
                  borderRadius: 6, color: mode === 'light' ? '#000000' : '#ffffff', fontFamily: 'var(--font-mono)', fontSize: '1rem',
                  outline: 'none',
                }}
              />
            </Box>
            <Button 
              variant="outlined" 
              color="primary" 
              startIcon={uploading ? <CircularProgress size={16} color="inherit" /> : <SystemUpdateAltIcon />}
              onClick={handleUpload} 
              disabled={uploading || !selectedFile || !version} 
              id="btn-upload-firmware"
              sx={{ 
                height: 48, 
                px: 4, 
                borderColor: 'rgba(37, 99, 235, 0.4)', 
                color: '#2563eb', 
                '&:hover': { 
                  borderColor: '#2563eb', 
                  backgroundColor: 'rgba(37, 99, 235, 0.05)',
                  boxShadow: '0 0 10px rgba(37, 99, 235, 0.15)',
                } 
              }}
            >
              {uploading ? 'Uploading...' : 'Upload'}
            </Button>
          </Box>
          {uploadProgress > 0 && (
            <Box sx={{ mt: 2 }}>
              <LinearProgress variant="determinate" value={uploadProgress}
                sx={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(37, 99, 235, 0.1)', '& .MuiLinearProgress-bar': { background: 'linear-gradient(90deg, #2563eb, #1d4ed8)' } }} />
              <Typography variant="caption" sx={{ color: '#2563eb', fontFamily: 'var(--font-mono)', mt: 0.5, display: 'block' }}>
                {uploadProgress}% complete
              </Typography>
            </Box>
          )}
        </Paper>

        {/* Firmware History */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
          <SystemUpdateAltIcon sx={{ color: '#2563eb' }} />
          <Typography sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, color: 'text.primary', fontSize: '1.05rem' }}>
            Firmware History
          </Typography>
          <Chip label={`${records.length} records`} size="small" sx={{ ml: 1, fontFamily: 'var(--font-tech)', backgroundColor: 'rgba(37, 99, 235, 0.08)', color: '#2563eb' }} />
        </Box>

        <TableContainer component={Paper}>
          {loading ? (
            <Box sx={{ p: 6, display: 'flex', justifyContent: 'center' }}><CircularProgress color="primary" /></Box>
          ) : (
            <Table>
              <TableHead>
                <TableRow sx={{ '& .MuiTableCell-head': { color: 'text.primary', fontWeight: 700 } }}>
                  <TableCell>Version</TableCell>
                  <TableCell>Filename</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Uploaded</TableCell>
                  <TableCell>Applied</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {records.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} align="center" sx={{ color: '#475569', py: 6, fontFamily: 'var(--font-tech)', letterSpacing: 1 }}>
                      NO FIRMWARE RECORDS — UPLOAD A .BIN FILE ABOVE
                    </TableCell>
                  </TableRow>
                )}
                {records.map((r) => {
                  const sm = STATUS_META[r.status] || STATUS_META.pending;
                  const isActive = normalizeVersion(r.version) === normalizeVersion(gatewayInfo?.firmware_version);
                  return (
                    <TableRow key={r.id} hover sx={{ '&:hover': { backgroundColor: 'rgba(2,132,199,0.02)' } }}>
                      <TableCell>
                        <Typography sx={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#0284c7' }}>v{r.version}</Typography>
                      </TableCell>
                      <TableCell sx={{ color: 'text.primary', fontFamily: 'var(--font-mono)', fontSize: '0.85rem' }}>{r.filename}</TableCell>
                      <TableCell>
                        <Chip icon={sm.icon as any} label={sm.label} size="small" variant="outlined"
                          sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, color: sm.color, borderColor: sm.color }} />
                      </TableCell>
                      <TableCell sx={{ color: 'text.primary', fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>{formatDate(r.created_at)}</TableCell>
                      <TableCell sx={{ color: 'text.primary', fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>{formatAppliedDate(r)}</TableCell>
                      <TableCell align="right">
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 1 }}>
                          {isActive ? (
                            <Chip label="✓ Active" size="small" sx={{ color: '#16a34a', borderColor: '#16a34a', fontFamily: 'var(--font-tech)' }} variant="outlined" />
                          ) : (
                            <>
                              {/* Cancel button for active/pending OTA rows */}
                              {(r.status === 'sent' || r.status === 'in_progress') && r.id === otaActiveId && (
                                <Tooltip title="Cancel this OTA update">
                                  <IconButton
                                    size="small"
                                    id={`btn-cancel-firmware-${r.id}`}
                                    onClick={handleCancelOta}
                                    disabled={cancelling}
                                    sx={{ color: '#ef4444', '&:hover': { bgcolor: 'rgba(239, 68, 68, 0.08)' } }}
                                  >
                                    {cancelling ? <CircularProgress size={14} color="inherit" /> : <CancelIcon fontSize="small" />}
                                  </IconButton>
                                </Tooltip>
                              )}
                              <Tooltip title="Push OTA to Gateway">
                                <Button size="small" variant="contained" color="secondary"
                                  startIcon={pushing === r.id ? <CircularProgress size={14} color="inherit" /> : <SystemUpdateAltIcon />}
                                  onClick={() => setConfirmPush(r)} disabled={pushing === r.id || !!otaInProgress}
                                  id={`btn-push-firmware-${r.id}`}
                                  sx={{ fontSize: '0.78rem' }}>
                                  Push OTA
                                </Button>
                              </Tooltip>
                              <Tooltip title="Delete Firmware Record">
                                <IconButton size="small" onClick={() => handleDeleteFirmware(r.id)} sx={{ color: '#ef4444', '&:hover': { bgcolor: 'rgba(239, 68, 68, 0.08)' } }} id={`btn-delete-firmware-${r.id}`}>
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </>
                          )}

                        </Box>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </TableContainer>

        {/* OTA Confirm Dialog */}
        <Dialog open={!!confirmPush} onClose={() => setConfirmPush(null)} maxWidth="sm" fullWidth>
          <DialogTitle>Confirm OTA Push</DialogTitle>
          <DialogContent>
            <Alert severity="warning" sx={{ mt: 1 }}>
              You are about to push firmware <strong>v{confirmPush?.version}</strong> to gateway <strong>{gatewayId}</strong>.
              <br /><br />
              The gateway will <strong>reboot</strong> after applying the update. Active polling will be interrupted for ~30 seconds.
              Ensure the gateway is accessible and the binary is valid before proceeding.
            </Alert>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setConfirmPush(null)}>Cancel</Button>
            <Button onClick={() => confirmPush && handlePush(confirmPush)} color="secondary" variant="contained" id="btn-confirm-ota">
              Push Firmware
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Layout>
  );
}

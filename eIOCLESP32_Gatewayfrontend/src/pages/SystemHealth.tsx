// src/pages/SystemHealth.tsx
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams } from 'react-router-dom';
import {
  Box, Typography, Paper, Grid, CircularProgress, Alert, Chip,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  LinearProgress, Button,
} from '@mui/material';
import MonitorHeartIcon from '@mui/icons-material/MonitorHeart';
import MemoryIcon from '@mui/icons-material/Memory';
import WifiIcon from '@mui/icons-material/Wifi';
import ThermostatIcon from '@mui/icons-material/Thermostat';
import SpeedIcon from '@mui/icons-material/Speed';
import StorageIcon from '@mui/icons-material/Storage';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import Layout from '../components/Layout';
import socket from '../socket';

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

interface HealthSnapshot {
  id: number;
  gateway_id: string;
  timestamp: string;
  cpu_usage?: number;
  free_heap?: number;
  wifi_rssi?: number;
  uptime_s?: number;
  msg_rate?: number;
  temperature?: number;
  status?: string;
}

interface GatewayInfo {
  gateway_id: string;
  status: string;
  last_seen?: string;
  firmware_version?: string;
  ip_address?: string;
}

function GaugeMeter({ value, max, label, unit, color, icon }: {
  value: number | null; max: number; label: string; unit: string; color: string; icon: React.ReactNode;
}) {
  const pct = value !== null ? Math.min(100, (value / max) * 100) : 0;
  return (
    <Paper sx={{ p: 2.5, border: '1px solid rgba(255,255,255,0.04)', position: 'relative', overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1.5 }}>
        <Box>
          <Typography sx={{ fontFamily: 'var(--font-tech)', fontSize: '0.75rem', color: 'text.secondary', letterSpacing: 1, textTransform: 'uppercase' }}>
            {label}
          </Typography>
          <Typography sx={{ fontFamily: 'var(--font-mono)', fontSize: '1.8rem', fontWeight: 700, color, lineHeight: 1.1, mt: 0.5 }}>
            {value !== null ? `${value}` : '--'}
            <Typography component="span" sx={{ fontSize: '0.9rem', color: '#64748b', ml: 0.5 }}>{unit}</Typography>
          </Typography>
        </Box>
        <Box sx={{ color, opacity: 0.7 }}>{icon}</Box>
      </Box>
      <LinearProgress variant="determinate" value={pct}
        sx={{
          height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.04)',
          '& .MuiLinearProgress-bar': { background: `linear-gradient(90deg, ${color}88, ${color})`, borderRadius: 2 }
        }}
      />
    </Paper>
  );
}

function formatUptime(seconds?: number) {
  if (seconds === undefined || seconds === null) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

export default function SystemHealth() {
  const { gatewayId } = useParams<{ gatewayId: string }>();
  const [live, setLive] = useState<Partial<HealthSnapshot>>({});
  const [history, setHistory] = useState<HealthSnapshot[]>([]);
  const [gatewayInfo, setGatewayInfo] = useState<GatewayInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(socket.connected);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const refreshRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchHistory = useCallback(async () => {
    try {
      const [histRes, gwRes] = await Promise.all([
        fetch(`${API}/api/health/${gatewayId}?limit=20`),
        fetch(`${API}/api/gateways/${gatewayId}`),
      ]);
      if (histRes.ok) setHistory(await histRes.json());
      if (gwRes.ok) setGatewayInfo(await gwRes.json());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [gatewayId]);

  const handleResetGateway = async () => {
    if (!window.confirm(`Are you sure you want to reboot gateway "${gatewayId}"?`)) return;
    try {
      const res = await fetch(`${API}/api/gateways/${gatewayId}/reset`, { method: 'POST' });
      if (res.ok) {
        alert('Reset command sent. The gateway will reboot shortly.');
      } else {
        const d = await res.json();
        alert(`Failed to reset: ${d.error || 'Unknown error'}`);
      }
    } catch (e: any) {
      alert(`Error sending reset command: ${e.message}`);
    }
  };

  useEffect(() => {
    fetchHistory();
    refreshRef.current = setInterval(fetchHistory, 30000);
    return () => { if (refreshRef.current) clearInterval(refreshRef.current); };
  }, [fetchHistory]);

  useEffect(() => {
    const onConnect = () => setWsConnected(true);
    const onDisconnect = () => setWsConnected(false);

    const onHeartbeat = (payload: any) => {
      if (payload.gatewayId !== gatewayId) return;
      setLive({
        cpu_usage: payload.cpu,
        free_heap: payload.freeHeap,
        wifi_rssi: payload.rssi,
        uptime_s: payload.uptime,
        msg_rate: payload.msgRate,
        temperature: payload.temp,
        status: payload.status,
      });
      if (payload.ipAddress || payload.firmwareVersion) {
        setGatewayInfo((prev) => prev ? {
          ...prev,
          ip_address: payload.ipAddress || prev.ip_address,
          firmware_version: payload.firmwareVersion || prev.firmware_version,
        } : {
          gateway_id: gatewayId || "",
          status: payload.status,
          ip_address: payload.ipAddress,
          firmware_version: payload.firmwareVersion
        });
      }
      setLastUpdate(new Date());
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('heartbeat', onHeartbeat);
    setWsConnected(socket.connected);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('heartbeat', onHeartbeat);
    };
  }, [gatewayId]);

  const isOnline = wsConnected && (live.status ? live.status === 'online' : gatewayInfo?.status === 'online');
  const statusColor = isOnline ? '#16a34a' : '#ef4444';

  const gauges = [
    { label: 'CPU Usage',      value: live.cpu_usage ?? null,          max: 100,   unit: '%',   color: '#0284c7', icon: <SpeedIcon /> },
    { label: 'Free Heap',      value: live.free_heap != null ? Math.round((live.free_heap! / 1024)) : null, max: 320, unit: 'KB', color: '#a855f7', icon: <MemoryIcon /> },
    { label: 'Temperature',    value: live.temperature ?? null,         max: 85,    unit: '°C',  color: '#ea580c', icon: <ThermostatIcon /> },
    { label: 'WiFi Signal',    value: live.wifi_rssi != null ? Math.abs(live.wifi_rssi!) : null, max: 100, unit: 'dBm', color: '#16a34a', icon: <WifiIcon /> },
    { label: 'Msg Throughput', value: live.msg_rate ?? null,            max: 50,    unit: '/s',  color: '#db2777', icon: <MonitorHeartIcon /> },
    { label: 'Uptime',         value: live.uptime_s != null ? Math.round(live.uptime_s! / 3600) : null, max: 720, unit: 'h', color: '#0284c7', icon: <AccessTimeIcon /> },
  ];

  return (
    <Layout title="System Health">
      <Box sx={{ width: '100%' }}>
        {error && <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>{error}</Alert>}

        {/* Status Header */}
        <Paper sx={{ p: 2.5, mb: 3, border: '1px solid rgba(2,132,199,0.08)' }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Box sx={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <MonitorHeartIcon sx={{ fontSize: 40, color: statusColor }} />
                <Box sx={{
                  position: 'absolute', width: 12, height: 12, borderRadius: '50%',
                  bgcolor: statusColor, bottom: 0, right: 0,
                  boxShadow: isOnline ? `0 0 8px ${statusColor}` : 'none',
                  animation: isOnline ? 'pulse 2s infinite' : 'none',
                }} />
              </Box>
              <Box>
                <Typography sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, color: 'text.primary', fontSize: '1.1rem' }}>
                  Gateway: {gatewayId}
                </Typography>
                <Typography sx={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: '#64748b' }}>
                  <Box component="span" sx={{ color: 'text.primary', fontWeight: 600 }}>IP:</Box> {gatewayInfo?.ip_address ? gatewayInfo.ip_address : '—'} &nbsp;·&nbsp;
                  <Box component="span" sx={{ color: 'text.primary', fontWeight: 600 }}>FW:</Box> {gatewayInfo?.firmware_version ? gatewayInfo.firmware_version : '—'}
                </Typography>
              </Box>
            </Box>
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
              <Button
                variant="outlined"
                color="secondary"
                size="small"
                onClick={handleResetGateway}
                disabled={!isOnline}
                sx={{
                  fontFamily: 'var(--font-tech)',
                  fontWeight: 700,
                  height: 24,
                  fontSize: '0.72rem',
                  borderColor: 'rgba(239, 68, 68, 0.4)',
                  color: '#ef4444',
                  '&:hover': {
                    borderColor: '#ef4444',
                    backgroundColor: 'rgba(239, 68, 68, 0.05)',
                    boxShadow: '0 0 8px rgba(239, 68, 68, 0.2)',
                  }
                }}
                id="btn-reset-gateway"
              >
                Reset Gateway
              </Button>
              <Chip label={isOnline ? 'ONLINE' : 'OFFLINE'} size="small"
                sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, color: statusColor, borderColor: statusColor,
                  backgroundColor: `${statusColor}11` }} variant="outlined" />
              <Chip label={wsConnected ? 'WS LIVE' : 'WS OFFLINE'} size="small"
                sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, color: wsConnected ? '#16a34a' : '#ef4444',
                  borderColor: wsConnected ? '#16a34a' : '#ef4444', backgroundColor: 'transparent' }} variant="outlined" />
              {lastUpdate && (
                <Typography variant="caption" sx={{ color: '#475569', fontFamily: 'var(--font-mono)', alignSelf: 'center' }}>
                  <Box component="span" sx={{ color: 'text.primary', fontWeight: 600 }}>Live •</Box> {lastUpdate.toLocaleTimeString()}
                </Typography>
              )}
            </Box>
          </Box>
        </Paper>

        {/* Live Gauges */}
        <Typography sx={{ fontFamily: 'var(--font-tech)', color: 'text.secondary', fontSize: '0.8rem', letterSpacing: 1.5, mb: 1.5, textTransform: 'uppercase' }}>
          Live Metrics {!isOnline && '— Connect gateway to see live data'}
        </Typography>
        <Grid container spacing={2} sx={{ mb: 4 }}>
          {gauges.map(g => (
            <Grid size={{ xs: 12, sm: 6, md: 4 }} key={g.label}>
              <GaugeMeter {...g} />
            </Grid>
          ))}
        </Grid>

        {/* Uptime String */}
        <Paper sx={{ p: 2, mb: 3, border: '1px solid rgba(2,132,199,0.06)', display: 'flex', alignItems: 'center', gap: 2 }}>
          <AccessTimeIcon sx={{ color: '#0284c7' }} />
          <Box>
            <Typography sx={{ fontFamily: 'var(--font-tech)', color: 'text.secondary', fontSize: '0.75rem', letterSpacing: 1 }}>UPTIME</Typography>
            <Typography sx={{ fontFamily: 'var(--font-mono)', color: '#0284c7', fontWeight: 700, fontSize: '1.1rem' }}>
              {formatUptime(live.uptime_s)}
            </Typography>
          </Box>
          {gatewayInfo?.last_seen && (
            <>
              <Box sx={{ width: '1px', height: 40, bgcolor: 'rgba(255,255,255,0.06)', mx: 1 }} />
              <Box>
                <Typography sx={{ fontFamily: 'var(--font-tech)', color: 'text.secondary', fontSize: '0.75rem', letterSpacing: 1 }}>LAST SEEN</Typography>
                <Typography sx={{ fontFamily: 'var(--font-mono)', color: '#94a3b8', fontWeight: 700, fontSize: '1rem' }}>
                  {new Date(gatewayInfo.last_seen).toLocaleString()}
                </Typography>
              </Box>
            </>
          )}
        </Paper>

        {/* Health History Table */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
          <StorageIcon sx={{ color: '#0284c7' }} />
          <Typography sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, color: 'text.primary', fontSize: '1.05rem' }}>
            Health Snapshot History
          </Typography>
          <Chip label="Auto-refreshes every 30s" size="small" sx={{ fontFamily: 'var(--font-tech)', backgroundColor: 'rgba(2,132,199,0.06)', color: '#64748b' }} />
        </Box>
        <TableContainer component={Paper}>
          {loading ? (
            <Box sx={{ p: 6, display: 'flex', justifyContent: 'center' }}><CircularProgress color="primary" /></Box>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Timestamp</TableCell>
                  <TableCell>CPU %</TableCell>
                  <TableCell>Free Heap</TableCell>
                  <TableCell>Temp °C</TableCell>
                  <TableCell>RSSI dBm</TableCell>
                  <TableCell>Msg/s</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {history.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} align="center" sx={{ color: '#475569', py: 6, fontFamily: 'var(--font-tech)', letterSpacing: 1 }}>
                      NO HEALTH SNAPSHOTS — GATEWAY MUST SEND HEARTBEATS
                    </TableCell>
                  </TableRow>
                )}
                {history.map((h) => (
                  <TableRow key={h.id} hover sx={{ '&:hover': { backgroundColor: 'rgba(2,132,199,0.02)' } }}>
                    <TableCell sx={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'text.primary' }}>
                      {new Date(h.timestamp).toLocaleString()}
                    </TableCell>
                    <TableCell sx={{ fontFamily: 'var(--font-mono)', color: '#0284c7' }}>{h.cpu_usage ?? '—'}</TableCell>
                    <TableCell sx={{ fontFamily: 'var(--font-mono)', color: '#a855f7' }}>
                      {h.free_heap != null ? `${Math.round(h.free_heap / 1024)} KB` : '—'}
                    </TableCell>
                    <TableCell sx={{ fontFamily: 'var(--font-mono)', color: '#ea580c' }}>{h.temperature ?? '—'}</TableCell>
                    <TableCell sx={{ fontFamily: 'var(--font-mono)', color: '#16a34a' }}>{h.wifi_rssi ?? '—'}</TableCell>
                    <TableCell sx={{ fontFamily: 'var(--font-mono)', color: '#db2777' }}>{h.msg_rate ?? '—'}</TableCell>
                    <TableCell>
                      <Chip label={h.status || 'online'} size="small" variant="outlined"
                        sx={{ fontFamily: 'var(--font-tech)', fontSize: '0.7rem',
                          color: h.status === 'online' ? '#16a34a' : '#ff9e00',
                          borderColor: h.status === 'online' ? '#16a34a' : '#ff9e00' }} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TableContainer>
      </Box>
    </Layout>
  );
}

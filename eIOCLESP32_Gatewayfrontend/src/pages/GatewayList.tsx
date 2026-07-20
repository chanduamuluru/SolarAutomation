// src/pages/GatewayList.tsx

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import Layout from '../components/Layout';
import socket from '../socket';
import {
  Box,
  Typography,
  Grid,
  Card,
  CardContent,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  CircularProgress,
  IconButton,
  Tooltip,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import AddIcon from '@mui/icons-material/Add';
import LocationOnIcon from '@mui/icons-material/LocationOn';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import RouterIcon from '@mui/icons-material/Router';
import TerminalIcon from '@mui/icons-material/Terminal';
import DeleteIcon from '@mui/icons-material/Delete';
import SettingsIcon from '@mui/icons-material/Settings';

interface Gateway {
  id: number;
  gateway_id: string;
  name: string;
  location?: string;
  status: string;
  last_seen?: string;
  wifi_ssid?: string;
  wifi_password?: string;
  mqtt_broker?: string;
  mqtt_port?: number;
  mqtt_username?: string;
  mqtt_password?: string;
  ip_address?: string;
  firmware_version?: string;
}

const API_BASE = (import.meta.env && import.meta.env.VITE_API_BASE) || 'http://localhost:3000/api';

export default function GatewayList() {
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [open, setOpen] = useState<boolean>(false);
  const [newGateway, setNewGateway] = useState({ gateway_id: '', name: '', location: '' });
  
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [selectedGateway, setSelectedGateway] = useState<Gateway | null>(null);
  const [friendlyName, setFriendlyName] = useState<string>('');
  const [location, setLocation] = useState<string>('');
  const [gatewayId, setGatewayId] = useState<string>('');
  const [wifiSsid, setWifiSsid] = useState<string>('');
  const [wifiPassword, setWifiPassword] = useState<string>('');
  const [mqttBroker, setMqttBroker] = useState<string>('');
  const [mqttPort, setMqttPort] = useState<number>(1883);
  const [mqttUsername, setMqttUsername] = useState<string>('');
  const [mqttPassword, setMqttPassword] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  const navigate = useNavigate();

  const handleOpenSettings = (gw: Gateway) => {
    setSelectedGateway(gw);
    setGatewayId(gw.gateway_id || '');
    setFriendlyName(gw.name || '');
    setLocation(gw.location || '');
    setWifiSsid(gw.wifi_ssid || '');
    setWifiPassword(gw.wifi_password || '');
    setMqttBroker(gw.mqtt_broker || '');
    setMqttPort(gw.mqtt_port || 1883);
    setMqttUsername(gw.mqtt_username || '');
    setMqttPassword(gw.mqtt_password || '');
    setSettingsOpen(true);
  };

  const handleSaveSettings = async () => {
    if (!selectedGateway) return;
    setSaving(true);
    try {
      // First, update name and location in the database
      await axios.put(`${API_BASE}/gateways/${selectedGateway.gateway_id}`, {
        name: friendlyName,
        location: location
      });

      // Second, save Wi-Fi / MQTT settings and dispatch configuration reboot
      await axios.put(`${API_BASE}/gateways/${selectedGateway.gateway_id}/settings`, {
        gateway_id: gatewayId,
        wifi_ssid: wifiSsid,
        wifi_password: wifiPassword,
        mqtt_broker: mqttBroker,
        mqtt_port: mqttPort,
        mqtt_username: mqttUsername,
        mqtt_password: mqttPassword,
      });
      setSettingsOpen(false);
      fetchGateways();
    } catch (err) {
      console.error('Failed to save settings', err);
      alert('Failed to save gateway settings');
    } finally {
      setSaving(false);
    }
  };

  const fetchGateways = async () => {
    setLoading(true);
    try {
      const res = await axios.get<Gateway[]>(`${API_BASE}/gateways`);
      setGateways(res.data);
    } catch (err) {
      console.error('Failed to fetch gateways', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGateways();

    const handleHeartbeat = (payload: any) => {
      setGateways((prev) =>
        prev.map((gw) =>
          gw.gateway_id === payload.gatewayId
            ? {
                ...gw,
                status: payload.status,
                last_seen: payload.status === 'online' ? new Date().toISOString() : gw.last_seen,
                ip_address: payload.ipAddress || gw.ip_address,
                firmware_version: payload.firmwareVersion || gw.firmware_version,
              }
            : gw
        )
      );
    };

    socket.on('heartbeat', handleHeartbeat);
    return () => {
      socket.off('heartbeat', handleHeartbeat);
    };
  }, []);

  const handleAddGateway = async () => {
    try {
      await axios.post(`${API_BASE}/gateways`, newGateway);
      setOpen(false);
      setNewGateway({ gateway_id: '', name: '', location: '' });
      fetchGateways();
    } catch (err) {
      console.error('Add gateway error', err);
    }
  };

  const handleDeleteGateway = async (gatewayId: string) => {
    if (!window.confirm(`⚠️ WARNING: Are you sure you want to delete gateway "${gatewayId}"?\nThis will permanently delete the gateway configuration (devices and tags) but historical telemetry and alarms will be preserved in the database.`)) {
      return;
    }
    try {
      await axios.delete(`${API_BASE}/gateways/${gatewayId}`);
      fetchGateways();
    } catch (err) {
      console.error('Failed to delete gateway', err);
      alert('Failed to delete gateway');
    }
  };

  return (
    <Layout title="Industrial Gateway Dashboard">
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 4, flexWrap: 'wrap', gap: 2 }}>
        <Typography variant="body1" sx={{ color: 'text.primary', fontSize: '1.05rem', fontFamily: 'var(--font-tech)', fontWeight: 700 }}>
          Active Monitoring System And Remote Device Configuration Portal
        </Typography>
        <Box sx={{ display: 'flex', gap: 2 }}>
          <Button
            startIcon={<RefreshIcon />}
            variant="outlined"
            onClick={fetchGateways}
            disabled={loading}
          >
            Refresh
          </Button>
          <Button
            startIcon={<AddIcon />}
            variant="contained"
            color="primary"
            onClick={() => setOpen(true)}
          >
            Register Gateway
          </Button>
        </Box>
      </Box>

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 12 }}>
          <CircularProgress color="primary" thickness={5} size={50} />
        </Box>
      ) : gateways.length === 0 ? (
        <Card className="glass-panel" sx={{ p: 6, textAlign: 'center', borderRadius: 3 }}>
          <RouterIcon sx={{ fontSize: 60, color: 'rgba(0, 0, 0, 0.12)', mb: 2 }} />
          <Typography variant="h5" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, mb: 1, color: 'text.primary' }}>
            NO REGISTERED GATEWAYS FOUND
          </Typography>
          <Typography variant="body2" sx={{ color: '#64748b', maxW: '400px', mx: 'auto', mb: 3 }}>
            Register your first hardware gateway device using the button above to begin collecting Modbus RTU sensor data.
          </Typography>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setOpen(true)}>
            Add Gateway Unit
          </Button>
        </Card>
      ) : (
        <Grid container spacing={4}>
          {gateways.map((gw) => {
            const isOnline = gw.status === 'online';
            return (
              <Grid size={{ xs: 12, sm: 6, md: 4 }} key={gw.id}>
                <Card 
                  className="glass-panel glass-panel-hover" 
                  sx={{ 
                    borderRadius: 3, 
                    borderTop: isOnline ? '3px solid #16a34a' : '3px solid #db2777',
                    display: 'flex',
                    flexDirection: 'column',
                    height: '100%',
                    position: 'relative',
                  }}
                >
                  <CardContent sx={{ p: 3, flexGrow: 1 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 2 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <RouterIcon sx={{ color: '#2563eb', fontSize: '1.8rem' }} />
                        <Typography variant="h5" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 800, color: 'text.primary' }}>
                          {gw.name}
                        </Typography>
                      </Box>
                      <div className={`cyber-badge ${isOnline ? 'cyber-badge-green' : 'cyber-badge-pink'}`}>
                        {isOnline ? 'ONLINE' : 'OFFLINE'}
                      </div>
                    </Box>

                    <Typography 
                      variant="body2" 
                      sx={{ 
                        fontFamily: 'var(--font-mono)', 
                        color: isOnline ? '#0284c7' : '#64748b', 
                        fontWeight: 700, 
                        fontSize: '0.85rem',
                        bgcolor: 'action.hover',
                        px: 1.5,
                        py: 0.5,
                        borderRadius: 1,
                        display: 'inline-block',
                        mb: 3,
                        border: '1px solid rgba(0, 0, 0, 0.08)',
                      }}
                    >
                      ID: {gw.gateway_id}
                    </Typography>

                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: '#dc2626' }}>
                        <LocationOnIcon sx={{ fontSize: '1.1rem', color: '#dc2626' }} />
                        <Typography variant="body2" sx={{ fontSize: '0.9rem', color: '#dc2626', fontWeight: 500 }}>
                          {gw.location || 'Not Configured'}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <AccessTimeIcon sx={{ fontSize: '1.1rem', color: '#2563eb' }} />
                        <Typography variant="body2" sx={{ fontSize: '0.85rem', color: 'text.primary', fontWeight: 500 }}>
                          Last seen: {gw.last_seen ? new Date(gw.last_seen).toLocaleString() : '--'}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <TerminalIcon sx={{ fontSize: '1.1rem', color: '#2563eb' }} />
                        <Typography variant="body2" sx={{ fontSize: '0.85rem', color: 'text.primary', fontWeight: 500 }}>
                          IP: {gw.ip_address ? gw.ip_address : '—'} &nbsp;·&nbsp; FW: {gw.firmware_version ? gw.firmware_version : '—'}
                        </Typography>
                      </Box>
                    </Box>
                  </CardContent>

                  <Box sx={{ p: 2.5, pt: 0, mt: 'auto', display: 'flex', gap: 1.5 }}>
                    <Button
                      variant="outlined"
                      color="primary"
                      startIcon={<TerminalIcon />}
                      onClick={() => navigate(`/gateways/${gw.gateway_id}/rtus`)}
                      sx={{
                        flexGrow: 1,
                        borderColor: isOnline ? '#2563eb' : '#64748b',
                        color: isOnline ? '#2563eb' : '#64748b',
                        '&:hover': {
                          background: isOnline ? 'rgba(37, 99, 235, 0.04)' : 'rgba(100, 116, 139, 0.04)',
                          borderColor: isOnline ? '#1d4ed8' : '#475569',
                        }
                      }}
                    >
                      Enter Console
                    </Button>
                    <Tooltip title="Configure WiFi / MQTT Settings">
                      <IconButton
                        onClick={() => handleOpenSettings(gw)}
                        sx={{
                          border: (theme) => `1px solid ${theme.palette.mode === 'light' ? 'rgba(0, 0, 0, 0.15)' : 'rgba(255, 255, 255, 0.15)'}`,
                          color: 'text.primary',
                          borderRadius: 2,
                          mr: 0.5,
                          '&:hover': {
                            background: (theme) => theme.palette.mode === 'light' ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.05)',
                            borderColor: 'text.primary',
                            boxShadow: (theme) => theme.palette.mode === 'light' ? '0 0 10px rgba(0, 0, 0, 0.1)' : '0 0 10px rgba(255, 255, 255, 0.1)',
                          }
                        }}
                      >
                        <SettingsIcon />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Delete Gateway & All Data">
                      <IconButton
                        onClick={() => handleDeleteGateway(gw.gateway_id)}
                        sx={{
                          border: '1px solid rgba(239, 68, 68, 0.25)',
                          color: '#ef4444',
                          borderRadius: 2,
                          '&:hover': {
                            background: 'rgba(239, 68, 68, 0.05)',
                            borderColor: '#ef4444',
                            boxShadow: '0 0 10px rgba(239, 68, 68, 0.2)',
                          }
                        }}
                      >
                        <DeleteIcon />
                      </IconButton>
                    </Tooltip>
                  </Box>
                </Card>
              </Grid>
            );
          })}
        </Grid>
      )}

      {/* Add Gateway Dialog */}
      <Dialog open={open} onClose={() => setOpen(false)}>
        <form onSubmit={e => { e.preventDefault(); handleAddGateway(); }} style={{ width: '100%' }}>
          <DialogTitle>Register New Gateway</DialogTitle>
          <DialogContent>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, mt: 1 }}>
              <TextField
                label="Gateway ID"
                placeholder="e.g. gw-01"
                fullWidth
                value={newGateway.gateway_id}
                onChange={(e) => setNewGateway({ ...newGateway, gateway_id: e.target.value })}
              />
              <TextField
                label="Friendly Name"
                placeholder="e.g. Substation Alpha"
                fullWidth
                value={newGateway.name}
                onChange={(e) => setNewGateway({ ...newGateway, name: e.target.value })}
              />
              <TextField
                label="Physical Location"
                placeholder="e.g. Building B, Room 4"
                fullWidth
                value={newGateway.location}
                onChange={(e) => setNewGateway({ ...newGateway, location: e.target.value })}
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpen(false)} color="inherit">
              Cancel
            </Button>
            <Button type="submit" variant="contained" color="primary">
              Register Unit
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Configure Gateway Settings Dialog */}
      <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} maxWidth="sm" fullWidth>
        <form onSubmit={e => { e.preventDefault(); handleSaveSettings(); }} style={{ width: '100%' }}>
          <DialogTitle>
            Configure Gateway: {selectedGateway?.name || selectedGateway?.gateway_id}
          </DialogTitle>
          <DialogContent>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3, mt: 1 }}>
              <Box>
                <Typography variant="subtitle1" sx={{ color: '#0284c7', fontFamily: 'var(--font-tech)', fontWeight: 700, mb: 1.5, textTransform: 'uppercase', borderBottom: '1px solid rgba(2, 132, 199, 0.15)', pb: 0.5 }}>
                  Gateway Identity Settings
                </Typography>
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      label="Friendly Name"
                      placeholder="e.g. Substation Alpha"
                      fullWidth
                      value={friendlyName}
                      onChange={(e) => setFriendlyName(e.target.value)}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      label="Physical Location"
                      placeholder="e.g. Building B, Room 4"
                      fullWidth
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                    />
                  </Grid>
                  <Grid size={{ xs: 12 }}>
                    <TextField
                      label="Gateway ID"
                      placeholder="e.g. GW-01"
                      fullWidth
                      value={gatewayId}
                      slotProps={{
                        input: {
                          readOnly: true,
                        },
                      }}
                      helperText="Unique hardware identifier (Read-Only)."
                    />
                  </Grid>
                </Grid>
              </Box>

              <Box>
                <Typography variant="subtitle1" sx={{ color: '#db2777', fontFamily: 'var(--font-tech)', fontWeight: 700, mb: 1.5, textTransform: 'uppercase', borderBottom: '1px solid rgba(219, 39, 119, 0.15)', pb: 0.5 }}>
                  Wi-Fi Network Settings
                </Typography>
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      label="Wi-Fi SSID"
                      placeholder="e.g. MyWiFiNetwork"
                      fullWidth
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      label="Wi-Fi Password"
                      type="password"
                      placeholder="Enter WiFi Password"
                      fullWidth
                      value={wifiPassword}
                      onChange={(e) => setWifiPassword(e.target.value)}
                    />
                  </Grid>
                </Grid>
              </Box>

              <Box>
                <Typography variant="subtitle1" sx={{ color: '#db2777', fontFamily: 'var(--font-tech)', fontWeight: 700, mb: 1.5, textTransform: 'uppercase', borderBottom: '1px solid rgba(219, 39, 119, 0.15)', pb: 0.5 }}>
                  MQTT Broker Settings
                </Typography>
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 8 }}>
                    <TextField
                      label="MQTT Broker IP / Host"
                      placeholder="e.g. 192.168.1.100"
                      fullWidth
                      value={mqttBroker}
                      onChange={(e) => setMqttBroker(e.target.value)}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <TextField
                      label="Port"
                      type="number"
                      placeholder="1883"
                      fullWidth
                      value={mqttPort}
                      onChange={(e) => setMqttPort(Number(e.target.value))}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      label="MQTT Username"
                      placeholder="Optional username"
                      fullWidth
                      value={mqttUsername}
                      onChange={(e) => setMqttUsername(e.target.value)}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      label="MQTT Password"
                      type="password"
                      placeholder="Optional password"
                      fullWidth
                      value={mqttPassword}
                      onChange={(e) => setMqttPassword(e.target.value)}
                    />
                  </Grid>
                </Grid>
              </Box>
              
              <Typography variant="caption" sx={{ color: '#94a3b8', fontStyle: 'italic' }}>
                Note: Saving settings will publish a configuration command to the gateway over MQTT. The gateway will apply these settings, write them to its internal LittleFS storage, and automatically reboot to connect to the new network.
              </Typography>
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSettingsOpen(false)} color="inherit">
              Cancel
            </Button>
            <Button 
              type="submit" 
              variant="contained" 
              color="primary"
              disabled={saving}
            >
              {saving ? 'Applying...' : 'Save & Reboot'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </Layout>
  );
}

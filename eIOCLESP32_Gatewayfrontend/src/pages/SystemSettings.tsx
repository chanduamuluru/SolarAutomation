// src/pages/SystemSettings.tsx
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import Layout from '../components/Layout';
import {
  Box,
  Card,
  CardContent,
  Tabs,
  Tab,
  TextField,
  Button,
  Grid,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  FormControlLabel,
  Switch,
  CircularProgress
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';

interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}

function CustomTabPanel(props: TabPanelProps) {
  const { children, value, index, ...other } = props;
  return (
    <div
      role="tabpanel"
      hidden={value !== index}
      id={`simple-tabpanel-${index}`}
      aria-labelledby={`simple-tab-${index}`}
      {...other}
    >
      {value === index && <Box sx={{ py: 3 }}>{children}</Box>}
    </div>
  );
}

const API_BASE = (import.meta.env && import.meta.env.VITE_API_BASE) || 'http://localhost:3000/api';

export default function SystemSettings() {
  const { gatewayId } = useParams<{ gatewayId: string }>();
  const [tabValue, setTabValue] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // MQTT state
  const [broker, setBroker] = useState('');
  const [port, setPort] = useState(1883);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [clientId, setClientId] = useState('');
  const [qos, setQos] = useState(1);
  const [retain, setRetain] = useState(false);

  // Network state
  const [ipMode, setIpMode] = useState('DHCP');
  const [staticIp, setStaticIp] = useState('');
  const [subnet, setSubnet] = useState('');
  const [gatewayIp, setGatewayIp] = useState('');
  const [dnsServer, setDnsServer] = useState('');
  const [hostname, setHostname] = useState('');
  const [ntpServer, setNtpServer] = useState('');

  // System (Heartbeat) state
  const [heartbeatInterval, setHeartbeatInterval] = useState(5000);
  const [offlineTimeout, setOfflineTimeout] = useState(15000);
  const [retryCount, setRetryCount] = useState(3);
  const [commTimeout, setCommTimeout] = useState(2000);

  // Historical state
  const [samplingInterval, setSamplingInterval] = useState(5000);
  const [retentionDays, setRetentionDays] = useState(30);

  const fetchAllSettings = async () => {
    setLoading(true);
    try {
      const [mqttRes, netRes, sysRes, histRes] = await Promise.all([
        axios.get(`${API_BASE}/gateways/${gatewayId}/mqtt`),
        axios.get(`${API_BASE}/gateways/${gatewayId}/network`),
        axios.get(`${API_BASE}/gateways/${gatewayId}/system`),
        axios.get(`${API_BASE}/gateways/${gatewayId}/historical`)
      ]);

      // Populate MQTT
      setBroker(mqttRes.data.broker_address || '');
      setPort(mqttRes.data.port || 1883);
      setUsername(mqttRes.data.username || '');
      setPassword(mqttRes.data.password || '');
      setClientId(mqttRes.data.client_id || '');
      setQos(mqttRes.data.qos || 1);
      setRetain(mqttRes.data.retain_flag || false);

      // Populate Network
      setIpMode(netRes.data.ip_mode || 'DHCP');
      setStaticIp(netRes.data.static_ip || '');
      setSubnet(netRes.data.subnet_mask || '');
      setGatewayIp(netRes.data.gateway_ip || '');
      setDnsServer(netRes.data.dns_server || '');
      setHostname(netRes.data.hostname || '');
      setNtpServer(netRes.data.ntp_server || 'pool.ntp.org');

      // Populate System Config
      setHeartbeatInterval(sysRes.data.heartbeat_interval || 5000);
      setOfflineTimeout(sysRes.data.offline_timeout || 15000);
      setRetryCount(sysRes.data.retry_count || 3);
      setCommTimeout(sysRes.data.communication_timeout || 2000);

      // Populate Historical
      setSamplingInterval(histRes.data.sampling_interval || 5000);
      setRetentionDays(histRes.data.retention_period_days || 30);

    } catch (err) {
      console.error('Failed to load settings', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllSettings();
  }, [gatewayId]);

  const handleSaveMqtt = async () => {
    setSaving(true);
    try {
      await axios.put(`${API_BASE}/gateways/${gatewayId}/mqtt`, {
        broker_address: broker,
        port,
        username,
        password,
        client_id: clientId,
        qos,
        retain_flag: retain
      });
      alert('MQTT Configurations saved and published to gateway.');
    } catch (err) {
      console.error(err);
      alert('Failed to save MQTT settings');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNetwork = async () => {
    setSaving(true);
    try {
      await axios.put(`${API_BASE}/gateways/${gatewayId}/network`, {
        ip_mode: ipMode,
        static_ip: ipMode === 'STATIC' ? staticIp : undefined,
        subnet_mask: ipMode === 'STATIC' ? subnet : undefined,
        gateway_ip: ipMode === 'STATIC' ? gatewayIp : undefined,
        dns_server: ipMode === 'STATIC' ? dnsServer : undefined,
        hostname,
        ntp_server: ntpServer
      });
      alert('Network settings saved. The physical device will reboot shortly to apply settings.');
    } catch (err) {
      console.error(err);
      alert('Failed to save network config');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSystem = async () => {
    setSaving(true);
    try {
      await axios.put(`${API_BASE}/gateways/${gatewayId}/system`, {
        heartbeat_interval: heartbeatInterval,
        offline_timeout: offlineTimeout,
        retry_count: retryCount,
        communication_timeout: commTimeout
      });
      alert('System health timers updated successfully.');
    } catch (err) {
      console.error(err);
      alert('Failed to save system configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveHistorical = async () => {
    setSaving(true);
    try {
      await axios.put(`${API_BASE}/gateways/${gatewayId}/historical`, {
        sampling_interval: samplingInterval,
        retention_period_days: retentionDays
      });
      alert('Historical database settings updated successfully.');
    } catch (err) {
      console.error(err);
      alert('Failed to save historical storage configuration');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout title={`PTS Configuration Console - Gateway: ${gatewayId}`}>
      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress color="primary" />
        </Box>
      ) : (
        <Box sx={{ width: '100%' }}>
          <Box sx={{ borderBottom: 1, borderColor: 'rgba(255,255,255,0.05)' }}>
            <Tabs
              value={tabValue}
              onChange={(_, val) => setTabValue(val)}
              textColor="primary"
              indicatorColor="primary"
            >
              <Tab label="MQTT CONFIG" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700 }} />
              <Tab label="NETWORK SETTINGS" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700 }} />
              <Tab label="HEALTH & HEARTBEAT" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700 }} />
              <Tab label="HISTORICAL DATA" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700 }} />
            </Tabs>
          </Box>

          {/* MQTT Panel */}
          <CustomTabPanel value={tabValue} index={0}>
            <Card className="glass-panel">
              <CardContent sx={{ p: 4 }}>
                <form onSubmit={e => { e.preventDefault(); handleSaveMqtt(); }}>
                  <Grid container spacing={3}>
                    <Grid size={{ xs: 12, sm: 8 }}>
                      <TextField
                        label="Broker Host/IP"
                        fullWidth
                        value={broker}
                        onChange={(e) => setBroker(e.target.value)}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <TextField
                        label="Broker Port"
                        type="number"
                        fullWidth
                        value={port}
                        onChange={(e) => setPort(Number(e.target.value))}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="MQTT Username"
                        fullWidth
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="MQTT Password"
                        type="password"
                        fullWidth
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 8 }}>
                      <TextField
                        label="Client Identifier"
                        fullWidth
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <FormControl fullWidth>
                        <InputLabel>QoS Level</InputLabel>
                        <Select value={qos} label="QoS Level" onChange={(e) => setQos(Number(e.target.value))}>
                          <MenuItem value={0}>0 - At most once</MenuItem>
                          <MenuItem value={1}>1 - At least once</MenuItem>
                          <MenuItem value={2}>2 - Exactly once</MenuItem>
                        </Select>
                      </FormControl>
                    </Grid>
                    <Grid size={{ xs: 12 }}>
                      <FormControlLabel
                        control={
                          <Switch
                            checked={retain}
                            onChange={(e) => setRetain(e.target.checked)}
                            color="primary"
                          />
                        }
                        label="Retain Published Configuration Packets"
                      />
                    </Grid>
                    <Grid size={{ xs: 12 }} sx={{ mt: 2 }}>
                      <Button
                        type="submit"
                        variant="contained"
                        color="primary"
                        startIcon={<SaveIcon />}
                        disabled={saving}
                      >
                        {saving ? 'Syncing...' : 'Save & Publish Broker settings'}
                      </Button>
                    </Grid>
                  </Grid>
                </form>
              </CardContent>
            </Card>
          </CustomTabPanel>

          {/* Network Panel */}
          <CustomTabPanel value={tabValue} index={1}>
            <Card className="glass-panel">
              <CardContent sx={{ p: 4 }}>
                <form onSubmit={e => { e.preventDefault(); handleSaveNetwork(); }}>
                  <Grid container spacing={3}>
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <FormControl fullWidth>
                        <InputLabel>IP Configuration Mode</InputLabel>
                        <Select value={ipMode} label="IP Configuration Mode" onChange={(e) => setIpMode(e.target.value)}>
                          <MenuItem value="DHCP">DHCP (Automatic)</MenuItem>
                          <MenuItem value="STATIC">Static IP Address</MenuItem>
                        </Select>
                      </FormControl>
                    </Grid>
                    <Grid size={{ xs: 12, sm: 8 }}>
                      <TextField
                        label="Device Hostname"
                        fullWidth
                        value={hostname}
                        onChange={(e) => setHostname(e.target.value)}
                      />
                    </Grid>

                    {ipMode === 'STATIC' && (
                      <>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            label="Static IP Address"
                            placeholder="e.g. 192.168.1.100"
                            fullWidth
                            value={staticIp}
                            onChange={(e) => setStaticIp(e.target.value)}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            label="Subnet Mask"
                            placeholder="e.g. 255.255.255.0"
                            fullWidth
                            value={subnet}
                            onChange={(e) => setSubnet(e.target.value)}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            label="Gateway Address"
                            placeholder="e.g. 192.168.1.1"
                            fullWidth
                            value={gatewayIp}
                            onChange={(e) => setGatewayIp(e.target.value)}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            label="DNS Server Address"
                            placeholder="e.g. 8.8.8.8"
                            fullWidth
                            value={dnsServer}
                            onChange={(e) => setDnsServer(e.target.value)}
                          />
                        </Grid>
                      </>
                    )}

                    <Grid size={{ xs: 12 }}>
                      <TextField
                        label="NTP Server Hostname"
                        fullWidth
                        value={ntpServer}
                        onChange={(e) => setNtpServer(e.target.value)}
                      />
                    </Grid>
                    <Grid size={{ xs: 12 }} sx={{ mt: 2 }}>
                      <Button
                        type="submit"
                        variant="contained"
                        color="primary"
                        startIcon={<SaveIcon />}
                        disabled={saving}
                      >
                        {saving ? 'Syncing...' : 'Save Network Configuration'}
                      </Button>
                    </Grid>
                  </Grid>
                </form>
              </CardContent>
            </Card>
          </CustomTabPanel>

          {/* Health & Heartbeat Panel */}
          <CustomTabPanel value={tabValue} index={2}>
            <Card className="glass-panel">
              <CardContent sx={{ p: 4 }}>
                <form onSubmit={e => { e.preventDefault(); handleSaveSystem(); }}>
                  <Grid container spacing={3}>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="Heartbeat Broadcast Interval (ms)"
                        type="number"
                        fullWidth
                        value={heartbeatInterval}
                        onChange={(e) => setHeartbeatInterval(Number(e.target.value))}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="Gateway Offline Timeout Threshold (ms)"
                        type="number"
                        fullWidth
                        value={offlineTimeout}
                        onChange={(e) => setOfflineTimeout(Number(e.target.value))}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="Modbus Response Retry Count"
                        type="number"
                        fullWidth
                        value={retryCount}
                        onChange={(e) => setRetryCount(Number(e.target.value))}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="Modbus Communication Timeout Limit (ms)"
                        type="number"
                        fullWidth
                        value={commTimeout}
                        onChange={(e) => setCommTimeout(Number(e.target.value))}
                      />
                    </Grid>
                    <Grid size={{ xs: 12 }} sx={{ mt: 2 }}>
                      <Button
                        type="submit"
                        variant="contained"
                        color="primary"
                        startIcon={<SaveIcon />}
                        disabled={saving}
                      >
                        Save Timers & Tolerances
                      </Button>
                    </Grid>
                  </Grid>
                </form>
              </CardContent>
            </Card>
          </CustomTabPanel>

          {/* Historical Data Panel */}
          <CustomTabPanel value={tabValue} index={3}>
            <Card className="glass-panel">
              <CardContent sx={{ p: 4 }}>
                <form onSubmit={e => { e.preventDefault(); handleSaveHistorical(); }}>
                  <Grid container spacing={3}>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="Data Log Sampling Interval (ms)"
                        type="number"
                        fullWidth
                        value={samplingInterval}
                        onChange={(e) => setSamplingInterval(Number(e.target.value))}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="Telemetry Retention Period (days)"
                        type="number"
                        fullWidth
                        value={retentionDays}
                        onChange={(e) => setRetentionDays(Number(e.target.value))}
                      />
                    </Grid>
                    <Grid size={{ xs: 12 }} sx={{ mt: 2 }}>
                      <Button
                        type="submit"
                        variant="contained"
                        color="primary"
                        startIcon={<SaveIcon />}
                        disabled={saving}
                      >
                        Save Storage Parameters
                      </Button>
                    </Grid>
                  </Grid>
                </form>
              </CardContent>
            </Card>
          </CustomTabPanel>
        </Box>
      )}
    </Layout>
  );
}

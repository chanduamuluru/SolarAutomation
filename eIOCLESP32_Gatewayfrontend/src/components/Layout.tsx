// src/components/Layout.tsx

import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation, useParams, Link } from 'react-router-dom';
import {
  Box,
  Drawer,
  AppBar,
  Toolbar,
  List,
  Typography,
  Divider,
  IconButton,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,

} from '@mui/material';
import DashboardIcon from '@mui/icons-material/Dashboard';
import SettingsInputHdmiIcon from '@mui/icons-material/SettingsInputHdmi';
import LabelIcon from '@mui/icons-material/Label';
import AssessmentIcon from '@mui/icons-material/Assessment';
import HistoryIcon from '@mui/icons-material/History';
import SettingsIcon from '@mui/icons-material/Settings';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import socket from '../socket';

import NotificationsActiveIcon from '@mui/icons-material/NotificationsActive';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import PeopleIcon from '@mui/icons-material/People';
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAlt';
import MonitorHeartIcon from '@mui/icons-material/MonitorHeart';
import LightModeIcon from '@mui/icons-material/LightMode';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import { useColorMode } from '../ThemeContext';

const drawerWidth = 320;

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

interface HealthCache {
  cpu: number | string;
  msgRate: number | string;
  temp: number | string;
  rssi: number | string;
  ipAddress: string;
}

// Module-level cache to persist telemetry/health metrics across React Router page transitions
const healthCache: Record<string, HealthCache> = {};

// Helper to map current title or path to its corresponding icon for the main header
const getTitleIcon = (title?: string) => {
  if (!title) return null;
  const t = title.toLowerCase();
  if (t.includes('dashboard') && t.includes('gateway')) return <DashboardIcon />;
  if (t.includes('devices')) return <SettingsInputHdmiIcon />;
  if (t.includes('tag') || t.includes('tags')) return <LabelIcon />;
  if (t.includes('alarm')) return <NotificationsActiveIcon />;
  if (t.includes('telemetry')) return <AssessmentIcon />;
  if (t.includes('historical') || t.includes('history')) return <HistoryIcon />;
  if (t.includes('event')) return <ReceiptLongIcon />;
  if (t.includes('configuration console') || t.includes('settings')) return <SettingsIcon />;
  if (t.includes('user')) return <PeopleIcon />;
  if (t.includes('firmware')) return <SystemUpdateAltIcon />;
  if (t.includes('health')) return <MonitorHeartIcon />;
  return null;
};

interface LayoutProps {
  children: React.ReactNode;
  title?: string;
}

export default function Layout({ children, title }: LayoutProps) {
  const { mode, toggleColorMode } = useColorMode();
  const navigate = useNavigate();
  const location = useLocation();
  const { gatewayId } = useParams<{ gatewayId: string }>();
  const [wsConnected, setWsConnected] = useState<boolean>(socket.connected);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);

  // Initialize state from cache if available, otherwise default to '--'
  const cached = gatewayId ? healthCache[gatewayId] : null;
  const [cpu, setCpu] = useState<number | string>(cached?.cpu ?? '--');
  const [msgRate, setMsgRate] = useState<number | string>(cached?.msgRate ?? '--');
  const [temp, setTemp] = useState<number | string>(cached?.temp ?? '--');
  const [rssi, setRssi] = useState<number | string>(cached?.rssi ?? '--');
  const [ipAddress, setIpAddress] = useState<string>(cached?.ipAddress ?? '--');

  // Fetch last known system health from DB if cache is empty on mount
  useEffect(() => {
    if (!gatewayId) return;

    // If we already have values cached, don't trigger initial loading flash
    const cachedData = healthCache[gatewayId];
    if (cachedData && cachedData.cpu !== '--' && cachedData.temp !== '--' && cachedData.ipAddress !== '--') {
      return;
    }

    const fetchLastHealth = async () => {
      try {
        const res = await fetch(`${API_URL}/api/health/${gatewayId}?limit=1`);
        let initialCpu = '--';
        let initialMsgRate = '--';
        let initialTemp = '--';
        let initialRssi = '--';

        if (res.ok) {
          const data = await res.json();
          if (data && data.length > 0) {
            const last = data[0];
            initialCpu = last.cpu_usage != null ? last.cpu_usage.toFixed(1) : '--';
            initialMsgRate = last.msg_rate != null ? last.msg_rate.toFixed(1) : '--';
            initialTemp = last.temperature != null ? last.temperature.toFixed(1) : '--';
            initialRssi = last.wifi_rssi != null ? last.wifi_rssi : '--';

            setCpu(initialCpu);
            setMsgRate(initialMsgRate);
            setTemp(initialTemp);
            setRssi(initialRssi);
          }
        }

        // Also fetch gateway details to get the last known IP address
        let initialIp = '--';
        const gwRes = await fetch(`${API_URL}/api/gateways/${gatewayId}`);
        if (gwRes.ok) {
          const gwData = await gwRes.json();
          if (gwData && gwData.ip_address) {
            initialIp = gwData.ip_address;
            setIpAddress(initialIp);
          }
        }

        healthCache[gatewayId] = {
          cpu: initialCpu,
          msgRate: initialMsgRate,
          temp: initialTemp,
          rssi: initialRssi,
          ipAddress: initialIp
        };
      } catch (err) {
        console.error('Failed to fetch initial gateway health', err);
      }
    };

    fetchLastHealth();
  }, [gatewayId]);

  useEffect(() => {
    const onConnect = () => setWsConnected(true);
    const onDisconnect = () => {
      setWsConnected(false);
      setCpu('--');
      setMsgRate('--');
      setTemp('--');
      setRssi('--');
      setIpAddress('--');
      if (gatewayId) {
        healthCache[gatewayId] = { cpu: '--', msgRate: '--', temp: '--', rssi: '--', ipAddress: '--' };
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);

    // Listen for real gateway metrics from heartbeat
    const handleHeartbeat = (payload: { gatewayId: string; status: string; temp?: number; msgRate?: number; cpu?: number; rssi?: number; ipAddress?: string }) => {
      if (payload.gatewayId !== gatewayId) return;

      const newTemp = payload.temp !== undefined ? payload.temp.toFixed(1) : '--';
      const newMsgRate = payload.msgRate !== undefined ? payload.msgRate.toFixed(1) : '--';
      const newCpu = payload.cpu !== undefined ? payload.cpu.toFixed(1) : '--';
      const newRssi = payload.rssi !== undefined ? payload.rssi : '--';
      const newIp = payload.ipAddress || '--';

      if (payload.temp !== undefined) setTemp(newTemp);
      if (payload.msgRate !== undefined) setMsgRate(newMsgRate);
      if (payload.cpu !== undefined) setCpu(newCpu);
      if (payload.rssi !== undefined) setRssi(newRssi);
      if (payload.ipAddress !== undefined) setIpAddress(newIp);

      healthCache[gatewayId] = {
        cpu: payload.cpu !== undefined ? newCpu : (healthCache[gatewayId]?.cpu ?? '--'),
        msgRate: payload.msgRate !== undefined ? newMsgRate : (healthCache[gatewayId]?.msgRate ?? '--'),
        temp: payload.temp !== undefined ? newTemp : (healthCache[gatewayId]?.temp ?? '--'),
        rssi: payload.rssi !== undefined ? newRssi : (healthCache[gatewayId]?.rssi ?? '--'),
        ipAddress: payload.ipAddress !== undefined ? newIp : (healthCache[gatewayId]?.ipAddress ?? '--'),
      };
    };

    socket.on('heartbeat', handleHeartbeat);

    // Initialize state
    setWsConnected(socket.connected);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('heartbeat', handleHeartbeat);
    };
  }, [gatewayId]);

  const globalNavItems: { text: string; icon: React.ReactNode; path: string; enabled: boolean }[] = [];

  const gatewayNavItems = [
    {
      text: 'RTU Devices',
      icon: <SettingsInputHdmiIcon />,
      path: `/gateways/${gatewayId}/rtus`,
      enabled: !!gatewayId,
    },
    {
      text: 'Tag Mappings',
      icon: <LabelIcon />,
      path: `/gateways/${gatewayId}/tags`,
      enabled: !!gatewayId,
    },
    {
      text: 'Alarm Configuration',
      icon: <NotificationsActiveIcon />,
      path: `/gateways/${gatewayId}/alarms`,
      enabled: !!gatewayId,
    },
    {
      text: 'Live Telemetry',
      icon: <AssessmentIcon />,
      path: `/gateways/${gatewayId}/telemetry`,
      enabled: !!gatewayId,
    },
    {
      text: 'Historical Records',
      icon: <HistoryIcon />,
      path: `/gateways/${gatewayId}/history`,
      enabled: !!gatewayId,
    },
    {
      text: 'Event Logs',
      icon: <ReceiptLongIcon />,
      path: `/gateways/${gatewayId}/events`,
      enabled: !!gatewayId,
    },
    {
      text: 'System Settings',
      icon: <SettingsIcon />,
      path: `/gateways/${gatewayId}/settings`,
      enabled: !!gatewayId,
    },
    {
      text: 'User Management',
      icon: <PeopleIcon />,
      path: `/gateways/${gatewayId}/users`,
      enabled: !!gatewayId,
    },
    {
      text: 'Firmware Updates',
      icon: <SystemUpdateAltIcon />,
      path: `/gateways/${gatewayId}/firmware`,
      enabled: !!gatewayId,
    },
    {
      text: 'System Health',
      icon: <MonitorHeartIcon />,
      path: `/gateways/${gatewayId}/health`,
      enabled: !!gatewayId,
    },
  ];

  const navItems = [...globalNavItems, ...gatewayNavItems];

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'transparent' }}>
      {/* Top Bar */}
      <AppBar
        position="fixed"
        sx={{
          zIndex: (theme) => theme.zIndex.drawer + 1,
          background: (theme) => theme.palette.background.paper,
          borderBottom: (theme) => theme.palette.mode === 'light' ? '1px solid rgba(0, 0, 0, 0.08)' : '1px solid rgba(255, 255, 255, 0.08)',
          boxShadow: '0 1px 4px rgba(0,0,0,0.03)',
        }}
      >
        <Toolbar sx={{ justifyContent: 'space-between', px: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            {gatewayId && (
              <IconButton
                edge="start"
                color="inherit"
                onClick={() => navigate('/gateways')}
                sx={{
                  mr: 1,
                  border: '1px solid rgba(0, 0, 0, 0.08)',
                  transition: 'all 0.2s ease',
                  '&:hover': {
                    borderColor: '#2563eb',
                    backgroundColor: 'rgba(37, 99, 235, 0.04)',
                    transform: 'scale(1.05)',
                  }
                }}
              >
                <ArrowBackIcon sx={{ color: '#2563eb' }} />
              </IconButton>
            )}
            {/* Sidebar toggle button */}
            <IconButton
              color="inherit"
              onClick={() => setDrawerOpen(!drawerOpen)}
              sx={{
                mr: 0.5,
                color: '#64748b',
                transition: 'all 0.2s ease',
                '&:hover': {
                  color: '#2563eb',
                  transform: 'scale(1.05)',
                }
              }}
              id="btn-toggle-sidebar"
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2.5" />
                <line x1="9" y1="3" x2="9" y2="21" />
              </svg>
            </IconButton>

            {/* Vertical Divider */}
            <Box sx={{ width: '1px', height: '18px', bgcolor: 'rgba(0, 0, 0, 0.12)', mx: 1 }} />

            <Typography
              variant="h6"
              noWrap
              component="div"
              sx={{
                fontFamily: 'Inter, sans-serif',
                fontWeight: 700,
                fontSize: '1.15rem',
                color: mode === 'light' ? '#000000' : '#ffffff',
                letterSpacing: '0.2px',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <span style={{ color: '#3b82f6' }}>ESP</span><span style={{ color: '#ff6600' }}>32</span><span style={{ color: mode === 'light' ? '#01060e' : '#ffffff' }}>&nbsp;Gateway System</span>
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            {gatewayId && (
              <div className="cyber-badge cyber-badge-cyan">
                GW: {gatewayId}
              </div>
            )}
            <div className={`cyber-badge ${wsConnected ? 'cyber-badge-green glow-active' : 'cyber-badge-pink'}`}>
              <Box
                sx={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  bgcolor: wsConnected ? '#16a34a' : '#db2777',
                  display: 'inline-block'
                }}
              />
              {wsConnected ? 'WS LIVE' : 'WS OFFLINE'}
            </div>

            {/* Theme Toggle Button */}
            <IconButton
              onClick={toggleColorMode}
              sx={{
                color: mode === 'light' ? '#64748b' : '#94a3b8',
                ml: 1,
                transition: 'all 0.25s ease',
                '&:hover': {
                  color: '#2563eb',
                  transform: 'scale(1.1) rotate(15deg)',
                }
              }}
              id="btn-toggle-theme"
            >
              {mode === 'dark' ? <LightModeIcon sx={{ color: '#ffaa00' }} /> : <DarkModeIcon />}
            </IconButton>
          </Box>
        </Toolbar>
      </AppBar>

      {/* Sidebar Drawer */}
      <Drawer
        variant="permanent"
        sx={{
          width: drawerOpen ? drawerWidth : 0,
          flexShrink: 0,
          transition: 'width 0.2s ease',
          [`& .MuiDrawer-paper`]: {
            width: drawerOpen ? drawerWidth : 0,
            boxSizing: 'border-box',
            background: (theme) => theme.palette.background.paper,
            borderRight: (theme) => drawerOpen ? (theme.palette.mode === 'light' ? '1px solid rgba(0, 0, 0, 0.08)' : '1px solid rgba(255, 255, 255, 0.08)') : 'none',
            transition: 'width 0.2s ease',
            overflowX: 'hidden',
          },
        }}
      >
        <Toolbar />

        {/* QuantyX Logo Header */}
        <Box sx={{ p: 2.5, display: 'flex', alignItems: 'center', gap: 2, borderBottom: '1px solid rgba(0, 0, 0, 0.06)', pb: 2, mb: 1 }}>
          <Box
            className="dancing-logo"
            sx={{
              width: 72,
              height: 72,
              borderRadius: '12px',
              bgcolor: '#fff',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
              p: 0.5,
              flexShrink: 0
            }}
          >
            <Box
              component="img"
              src="/quantyx_logo.jpg"
              alt="QuantyX Logo"
              sx={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                borderRadius: '8px'
              }}
            />
          </Box>

          <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, justifyContent: 'center' }}>
            <Box
              component="img"
              src="/algofusion_logo.jpg"
              alt="Algofusion Logo"
              sx={{
                height: 30,
                width: 'auto',
                objectFit: 'contain',
                alignSelf: 'flex-start',
                filter: mode === 'dark' ? 'invert(1) brightness(0.95) contrast(1.05)' : 'none',
              }}
            />
            <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary', mt: 0.5, fontFamily: 'Inter, sans-serif', fontWeight: 600, letterSpacing: '0.5px' }}>
              ESP32 GATEWAY SYSTEM
            </Typography>
          </Box>
        </Box>

        {/* Capsule Search Bar */}
        <Box sx={{ px: 2, mb: 1, mt: 1 }}>
          <Box sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1.2,
            bgcolor: mode === 'light' ? '#f1f5f9' : '#1e293b',
            border: mode === 'light' ? '1px solid rgba(0, 0, 0, 0.08)' : '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: '24px',
            px: 2,
            py: 0.8,
            transition: 'all 0.2s ease',
            '&:focus-within': {
              borderColor: 'rgba(37, 99, 235, 0.5)',
              bgcolor: mode === 'light' ? '#ffffff' : '#0f172a',
              boxShadow: '0 0 8px rgba(37, 99, 235, 0.15)',
            }
          }}>
            <span style={{ fontSize: '0.95rem', userSelect: 'none' }}>🔍</span>
            <input
              type="text"
              placeholder="Search menu..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                background: 'none',
                border: 'none',
                outline: 'none',
                color: mode === 'light' ? '#1e293b' : '#cbd5e1',
                fontSize: '0.88rem',
                fontFamily: 'Inter, sans-serif'
              }}
            />
          </Box>
        </Box>

        <Box sx={{ flexGrow: 1, overflow: 'auto', px: 2 }}>
          {("gateways dashboard").toLowerCase().includes(searchQuery.toLowerCase()) && (
            <List>
              <ListItem disablePadding sx={{ mb: 1 }}>
                <ListItemButton
                  component={Link}
                  to="/gateways"
                  selected={location.pathname === '/gateways'}
                  sx={{
                    borderRadius: '6px',
                    color: location.pathname === '/gateways' ? '#2563eb' : (mode === 'light' ? '#01060e' : '#cbd5e1'),
                    bgcolor: location.pathname === '/gateways' ? 'rgba(37, 99, 235, 0.05)' : 'transparent',
                    border: location.pathname === '/gateways' ? '1px solid rgba(37, 99, 235, 0.2)' : '1px solid transparent',
                    '&:hover': {
                      bgcolor: 'rgba(37, 99, 235, 0.03)',
                      color: mode === 'light' ? '#01060e' : '#ffffff',
                    },
                  }}
                >
                  <ListItemIcon sx={{ color: location.pathname === '/gateways' ? '#2563eb' : (mode === 'light' ? '#01060e' : '#cbd5e1'), minWidth: 40 }}>
                    <DashboardIcon />
                  </ListItemIcon>
                  <ListItemText
                    primary={
                      <Typography sx={{ fontFamily: 'var(--font-sans)', fontWeight: 600, fontSize: '0.95rem', letterSpacing: '-0.1px' }}>
                        Gateways Dashboard
                      </Typography>
                    }
                  />
                </ListItemButton>
              </ListItem>
            </List>
          )}

          {gatewayId && (
            <>
              {navItems.filter(item => item.text.toLowerCase().includes(searchQuery.toLowerCase())).length > 0 && (
                <>
                  <Divider sx={{ my: 1.5, borderColor: 'rgba(0, 0, 0, 0.06)' }} />
                  <Typography
                    variant="overline"
                    sx={{
                      px: 2,
                      fontFamily: 'var(--font-sans)',
                      color: '#64748b',
                      fontWeight: 700,
                      letterSpacing: '1px',
                      fontSize: '0.72rem'
                    }}
                  >
                    Gateway Menu
                  </Typography>
                  <List sx={{ mt: 0.5 }}>
                    {navItems.filter(item => item.text.toLowerCase().includes(searchQuery.toLowerCase())).map((item) => (
                      <ListItem key={item.text} disablePadding sx={{ mb: 1 }}>
                        <ListItemButton
                          component={Link}
                          to={item.path}
                          selected={location.pathname === item.path}
                          sx={{
                            borderRadius: '6px',
                            color: location.pathname === item.path ? '#2563eb' : (mode === 'light' ? '#01060e' : '#cbd5e1'),
                            bgcolor: location.pathname === item.path ? 'rgba(37, 99, 235, 0.05)' : 'transparent',
                            border: location.pathname === item.path ? '1px solid rgba(37, 99, 235, 0.2)' : '1px solid transparent',
                            '&:hover': {
                              bgcolor: 'rgba(37, 99, 235, 0.03)',
                              color: mode === 'light' ? '#01060e' : '#ffffff',
                            },
                          }}
                        >
                          <ListItemIcon sx={{ color: location.pathname === item.path ? '#2563eb' : (mode === 'light' ? '#01060e' : '#cbd5e1'), minWidth: 40 }}>
                            {item.icon}
                          </ListItemIcon>
                          <ListItemText
                            primary={
                              <Typography sx={{ fontFamily: 'var(--font-sans)', fontWeight: 600, fontSize: '0.95rem', letterSpacing: '-0.1px' }}>
                                {item.text}
                              </Typography>
                            }
                          />
                        </ListItemButton>
                      </ListItem>
                    ))}
                  </List>
                </>
              )}
            </>
          )}
        </Box>

        {/* Diagnostics Panel at the bottom of sidebar */}
        <Box
          sx={{
            p: 2,
            m: 1.5,
            borderRadius: '8px',
            backgroundColor: mode === 'light' ? '#f8fafc' : '#0f172a',
            border: mode === 'light' ? '1px solid rgba(0, 0, 0, 0.06)' : '1px solid rgba(255, 255, 255, 0.06)',
            display: 'flex',
            flexDirection: 'column',
            gap: 1.5,
            flexShrink: 0,
          }}
        >
          <Typography
            variant="overline"
            sx={{
              fontFamily: 'var(--font-tech)',
              fontWeight: 700,
              color: '#64748b',
              lineHeight: 1,
              letterSpacing: '1px',
              fontSize: '0.75rem',
            }}
          >
            System Health
          </Typography>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="caption" sx={{ color: '#64748b', fontFamily: 'var(--font-tech)', fontWeight: 600 }}>
              MQTT THROUGHPUT
            </Typography>
            <Typography variant="caption" sx={{ color: '#0284c7', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
              {wsConnected && msgRate !== '--' ? `${msgRate} msg/s` : '--'}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="caption" sx={{ color: '#64748b', fontFamily: 'var(--font-tech)', fontWeight: 600 }}>
              CPU OVERHEAD
            </Typography>
            <Typography variant="caption" sx={{ color: '#0284c7', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
              {wsConnected && cpu !== '--' ? `${cpu} %` : '--'}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="caption" sx={{ color: '#64748b', fontFamily: 'var(--font-tech)', fontWeight: 600 }}>
              GW TEMP
            </Typography>
            <Typography variant="caption" sx={{ color: '#ea580c', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
              {wsConnected && temp !== '--' ? `${temp} °C` : '--'}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="caption" sx={{ color: '#64748b', fontFamily: 'var(--font-tech)', fontWeight: 600 }}>
              WIFI SIGNAL
            </Typography>
            <Typography variant="caption" sx={{ color: '#16a34a', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
              {wsConnected && rssi !== '--' ? `${rssi} dBm` : '--'}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="caption" sx={{ color: '#64748b', fontFamily: 'var(--font-tech)', fontWeight: 600 }}>
              CONNECTED IP
            </Typography>
            <Typography variant="caption" sx={{ color: '#0284c7', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
              {wsConnected && ipAddress !== '--' ? ipAddress : '--'}
            </Typography>
          </Box>
        </Box>
      </Drawer>

      {/* Main Content Area */}
      <Box component="main" sx={{
        flexGrow: 1,
        p: 4,
        width: `calc(100% - ${drawerOpen ? drawerWidth : 0}px)`,
        transition: 'width 0.2s ease, margin-left 0.2s ease',
      }}>
        {/* QuantyX Watermark — fixed centred, light mode uses multiply blend mode to hide white background, dark mode uses invert filter + screen blend mode to hide black background */}
        <Box
          aria-hidden="true"
          sx={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: 'min(80vw, 680px)',
            height: 'min(80vw, 680px)',
            pointerEvents: 'none',
            zIndex: -1,
            mixBlendMode: mode === 'light' ? 'multiply' : 'screen',
            opacity: mode === 'light' ? 0.18 : 0.22,
            filter: mode === 'dark' ? 'invert(1) brightness(0.8)' : 'none',
            backgroundImage: `url("/quantyx_logo.jpg")`,
            backgroundSize: 'contain',
            backgroundRepeat: 'no-repeat',
            backgroundPosition: 'center',
          }}
        />
        <Toolbar />
        <Box sx={{ py: 2, position: 'relative', zIndex: 1 }}>
          {title && (
            <Box
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 1.5,
                mb: 4,
                borderBottom: '2px solid rgba(37, 99, 235, 0.15)',
                pb: 1.5,
              }}
            >
              {(() => {
                const icon = getTitleIcon(title);
                if (!icon) return null;
                return (
                  <Box sx={{ color: '#2563eb', display: 'flex', alignItems: 'center', '& svg': { fontSize: '2rem' } }}>
                    {icon}
                  </Box>
                );
              })()}
              <Typography
                variant="h4"
                component="h1"
                sx={{
                  fontFamily: 'var(--font-tech)',
                  fontWeight: 800,
                  color: (theme) => theme.palette.text.primary,
                  fontSize: '1.75rem',
                  letterSpacing: '0.5px',
                  lineHeight: 1.2,
                }}
              >
                {title}
              </Typography>
            </Box>
          )}
          {children}
        </Box>
      </Box>
    </Box>
  );
}

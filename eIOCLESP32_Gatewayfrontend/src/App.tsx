// src/App.tsx

import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { createTheme, ThemeProvider, CssBaseline } from '@mui/material';
import GatewayList from './pages/GatewayList';
import TelemetryDashboard from './pages/TelemetryDashboard';
import HistoryView from './pages/HistoryView';
import RtuList from './pages/RtuList';
import TagManager from './pages/TagManager';
import AlarmRules from './pages/AlarmRules';
import EventLogs from './pages/EventLogs';
import SystemSettings from './pages/SystemSettings';
import UserManagement from './pages/UserManagement';
import FirmwareUpdates from './pages/FirmwareUpdates';
import SystemHealth from './pages/SystemHealth';
import { ColorModeProvider, useColorMode } from './ThemeContext';

function AppContent() {
  const { mode } = useColorMode();

  const theme = React.useMemo(() => createTheme({
    palette: {
      mode,
      primary: {
        main: '#2563eb', // Corporate Blue
        contrastText: '#ffffff',
      },
      secondary: {
        main: '#ea580c', // Orange
        contrastText: '#ffffff',
      },
      background: {
        default: mode === 'light' ? '#ffffff' : '#0f172a',
        paper: mode === 'light' ? '#ffffff' : '#1e293b',
      },
      text: {
        primary: mode === 'light' ? '#000000' : '#ffffff',
        secondary: mode === 'light' ? '#1e293b' : '#94a3b8',
      },
    },
    typography: {
      fontFamily: `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`,
      h1: { fontWeight: 700, letterSpacing: '0.2px' },
      h2: { fontWeight: 700, letterSpacing: '0.2px' },
      h3: { fontWeight: 700, letterSpacing: '0.1px' },
      h4: { fontWeight: 700, letterSpacing: '0.1px' },
      h5: { fontWeight: 700 },
      h6: { fontWeight: 700 },
      button: { fontWeight: 600, letterSpacing: '0.2px' },
      body1: { fontSize: '0.975rem', lineHeight: 1.6 },
      body2: { fontSize: '0.875rem', lineHeight: 1.6 },
    },
    components: {
      MuiButton: {
        styleOverrides: {
          root: ({ ownerState }) => ({
            borderRadius: 6,
            textTransform: 'uppercase',
            fontWeight: 700,
            fontSize: '0.9rem',
            letterSpacing: '0.5px',
            padding: '8px 20px',
            transition: 'all 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
            border: '1px solid transparent',
            '&:hover': {
              transform: 'translateY(-1px)',
            },
            ...(ownerState.variant === 'contained' && ownerState.color === 'primary' && {
              background: 'linear-gradient(90deg, #2563eb 0%, #1d4ed8 100%)',
              boxShadow: '0 2px 8px rgba(37, 99, 235, 0.2)',
              color: '#ffffff',
              '&:hover': {
                background: 'linear-gradient(90deg, #1d4ed8 0%, #1e40af 100%)',
                boxShadow: '0 4px 12px rgba(37, 99, 235, 0.3)',
              },
            }),
            ...(ownerState.variant === 'contained' && ownerState.color === 'secondary' && {
              background: 'linear-gradient(90deg, #ea580c 0%, #c2410c 100%)',
              boxShadow: '0 2px 8px rgba(234, 88, 12, 0.2)',
              color: '#ffffff',
              '&:hover': {
                background: 'linear-gradient(90deg, #c2410c 0%, #9a3412 100%)',
                boxShadow: '0 4px 12px rgba(234, 88, 12, 0.3)',
              },
            }),
            ...(ownerState.variant === 'outlined' && ownerState.color === 'primary' && {
              borderColor: 'rgba(37, 99, 235, 0.3)',
              color: '#2563eb',
              backgroundColor: 'rgba(37, 99, 235, 0.02)',
              '&:hover': {
                borderColor: '#2563eb',
                backgroundColor: 'rgba(37, 99, 235, 0.06)',
              },
            }),
            ...(ownerState.variant === 'outlined' && ownerState.color === 'secondary' && {
              borderColor: 'rgba(234, 88, 12, 0.3)',
              color: '#ea580c',
              backgroundColor: 'rgba(234, 88, 12, 0.02)',
              '&:hover': {
                borderColor: '#ea580c',
                backgroundColor: 'rgba(234, 88, 12, 0.06)',
              },
            }),
          }),
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: ({ theme }) => ({
            backgroundImage: 'none',
            backgroundColor: theme.palette.background.paper,
            border: theme.palette.mode === 'light' ? '1px solid rgba(0, 0, 0, 0.08)' : '1px solid rgba(255, 255, 255, 0.08)',
            boxShadow: theme.palette.mode === 'light' ? '0 4px 12px rgba(0, 0, 0, 0.03)' : '0 4px 12px rgba(0, 0, 0, 0.3)',
          }),
        },
      },
      MuiTableCell: {
        styleOverrides: {
          head: ({ theme }) => ({
            fontWeight: 700,
            fontSize: '0.95rem',
            color: theme.palette.mode === 'light' ? '#000000' : '#ffffff',
            letterSpacing: '0.5px',
            textTransform: 'uppercase',
            borderBottom: theme.palette.mode === 'light' ? '2px solid rgba(0, 0, 0, 0.15)' : '2px solid rgba(255, 255, 255, 0.15)',
            backgroundColor: theme.palette.mode === 'light' ? '#f8fafc' : '#1e293b',
            padding: '16px 20px',
          }),
          body: ({ theme }) => ({
            fontSize: '0.9rem',
            borderColor: theme.palette.mode === 'light' ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.08)',
            color: theme.palette.mode === 'light' ? '#000000' : '#ffffff',
            padding: '14px 20px',
          }),
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: ({ theme }) => ({
            borderRadius: 12,
            border: theme.palette.mode === 'light' ? '1px solid rgba(0, 0, 0, 0.08)' : '1px solid rgba(255, 255, 255, 0.08)',
            boxShadow: '0 10px 40px rgba(0, 0, 0, 0.15)',
            backgroundColor: theme.palette.background.paper,
          }),
        },
      },
      MuiDialogTitle: {
        styleOverrides: {
          root: ({ theme }) => ({
            fontWeight: 700,
            fontSize: '1.4rem',
            color: theme.palette.text.primary,
            letterSpacing: '0.5px',
            borderBottom: theme.palette.mode === 'light' ? '1px solid rgba(0, 0, 0, 0.06)' : '1px solid rgba(255, 255, 255, 0.08)',
            padding: '20px 24px',
          }),
        },
      },
      MuiDialogActions: {
        styleOverrides: {
          root: ({ theme }) => ({
            padding: '16px 24px',
            borderTop: theme.palette.mode === 'light' ? '1px solid rgba(0, 0, 0, 0.06)' : '1px solid rgba(255, 255, 255, 0.08)',
          }),
        },
      },
      MuiTextField: {
        defaultProps: {
          variant: 'outlined',
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: ({ theme }) => ({
            borderRadius: 6,
            backgroundColor: theme.palette.background.paper,
            transition: 'all 0.2s ease',
            color: theme.palette.text.primary,
            '& .MuiOutlinedInput-notchedOutline': {
              borderColor: theme.palette.mode === 'light' ? 'rgba(0, 0, 0, 0.23)' : 'rgba(255, 255, 255, 0.23)',
              transition: 'border-color 0.2s ease',
            },
            '&:hover .MuiOutlinedInput-notchedOutline': {
              borderColor: theme.palette.mode === 'light' ? 'rgba(0, 0, 0, 0.48)' : 'rgba(255, 255, 255, 0.48)',
            },
            '&.Mui-focused': {
              backgroundColor: theme.palette.background.paper,
              boxShadow: '0 0 8px rgba(37, 99, 235, 0.08)',
              '& .MuiOutlinedInput-notchedOutline': {
                borderColor: '#2563eb',
                borderWidth: '1.5px',
              },
            },
            '& input::placeholder': {
              color: theme.palette.text.primary,
              opacity: 0.62,
            },
            '& textarea::placeholder': {
              color: theme.palette.text.primary,
              opacity: 0.62,
            },
          }),
          input: ({ theme }) => ({
            padding: '12px 14px',
            color: theme.palette.text.primary,
          }),
        },
      },
      MuiInputLabel: {
        styleOverrides: {
          root: ({ theme }) => ({
            color: theme.palette.text.secondary,
            fontWeight: 600,
            fontSize: '0.9rem',
            '&.Mui-focused': {
              color: '#2563eb',
            },
          }),
        },
      },
    },
  }), [mode]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Router>
        <Routes>
          <Route path="/" element={<Navigate to="/gateways" replace />} />
          <Route path="/gateways" element={<GatewayList />} />
          <Route path="/gateways/:gatewayId/rtus" element={<RtuList />} />
          <Route path="/gateways/:gatewayId/tags" element={<TagManager />} />
          <Route path="/gateways/:gatewayId/telemetry" element={<TelemetryDashboard />} />
          <Route path="/gateways/:gatewayId/history" element={<HistoryView />} />
          <Route path="/gateways/:gatewayId/alarms" element={<AlarmRules />} />
          <Route path="/gateways/:gatewayId/events" element={<EventLogs />} />
          <Route path="/gateways/:gatewayId/settings" element={<SystemSettings />} />
          <Route path="/gateways/:gatewayId/users" element={<UserManagement />} />
          <Route path="/gateways/:gatewayId/firmware" element={<FirmwareUpdates />} />
          <Route path="/gateways/:gatewayId/health" element={<SystemHealth />} />
        </Routes>
      </Router>
    </ThemeProvider>
  );
}

export default function App() {
  return (
    <ColorModeProvider>
      <AppContent />
    </ColorModeProvider>
  );
}

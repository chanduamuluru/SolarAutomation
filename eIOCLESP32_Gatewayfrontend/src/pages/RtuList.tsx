// src/pages/RtuList.tsx

import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import Layout from '../components/Layout';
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
  Tooltip,
  IconButton,
  Snackbar,
  Alert,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import SettingsInputHdmiIcon from '@mui/icons-material/SettingsInputHdmi';
import CableIcon from '@mui/icons-material/Cable';
import DescriptionIcon from '@mui/icons-material/Description';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';

interface Rtu {
  id: number;
  slave_id: number;
  protocol: 'RTU' | 'TCP' | 'GILBARCO';
  ip_address?: string;
  port?: number;
  address?: string;
  description?: string;
}

export default function RtuList() {
  const { gatewayId } = useParams<{ gatewayId: string }>();
  const navigate = useNavigate();
  const [rtus, setRtus] = useState<Rtu[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Rtu | null>(null);
  const [form, setForm] = useState({ 
    slave_id: '', 
    protocol: 'RTU',
    ip_address: '', 
    port: '502',
    address: '', 
    description: '' 
  });
  const [snack, setSnack] = useState<{ open: boolean; message: string; severity: 'success' | 'warning' | 'info' | 'error' }>({ 
    open: false, 
    message: '', 
    severity: 'success' 
  });

  const fetchRtus = async () => {
    try {
      const res = await axios.get(`/api/gateways/${gatewayId}/rtus`);
      setRtus(res.data);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchRtus();
  }, [gatewayId]);

  const handleOpen = (rtu?: Rtu) => {
    if (rtu) {
      setEditing(rtu);
      setForm({ 
        slave_id: rtu.slave_id.toString(), 
        protocol: rtu.protocol || 'RTU',
        ip_address: rtu.ip_address || '',
        port: rtu.port ? rtu.port.toString() : '502',
        address: rtu.address || '', 
        description: rtu.description || '' 
      });
    } else {
      setEditing(null);
      setForm({ 
        slave_id: '', 
        protocol: 'RTU',
        ip_address: '', 
        port: '502',
        address: '', 
        description: '' 
      });
    }
    setOpen(true);
  };

  const handleClose = () => {
    setOpen(false);
  };

  const handleChange = (e: any) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async () => {
    const payload = {
      slave_id: Number(form.slave_id),
      protocol: form.protocol,
      ip_address: form.protocol === 'TCP' ? form.ip_address : null,
      port: form.protocol === 'TCP' ? Number(form.port) : null,
      address: (form.protocol === 'RTU' || form.protocol === 'GILBARCO') ? form.address : null,
      description: form.description,
    };
    try {
      if (editing) {
        await axios.put(`/api/rtus/${editing.id}`, payload);
        setSnack({ open: true, message: 'Device updated successfully', severity: 'success' });
      } else {
        await axios.post(`/api/gateways/${gatewayId}/rtus`, payload);
        setSnack({ open: true, message: 'Device added successfully', severity: 'success' });
      }
      fetchRtus();
      handleClose();
    } catch (e) {
      setSnack({ open: true, message: 'Operation failed', severity: 'error' });
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Delete this device configurations? All mapped tags will lose their association.')) return;
    try {
      await axios.delete(`/api/rtus/${id}`);
      setSnack({ open: true, message: 'Device deleted successfully', severity: 'success' });
      fetchRtus();
    } catch (e) {
      setSnack({ open: true, message: 'Delete failed', severity: 'error' });
    }
  };

  const goToTags = (slaveId: number) => {
    navigate(`/gateways/${gatewayId}/tags?slaveId=${slaveId}`);
  };

  return (
    <Layout title={`Modbus Devices Dashboard`}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 4, flexWrap: 'wrap', gap: 2 }}>
        <Typography variant="body1" sx={{ color: '#94a3b8', fontSize: '1.05rem', fontFamily: 'var(--font-tech)', fontWeight: 600 }}>
          Manage Attached Modbus RTU And TCP Slave Devices And Local Networks
        </Typography>
        <Button startIcon={<AddIcon />} variant="contained" onClick={() => handleOpen()}>
          Add Device
        </Button>
      </Box>

      {rtus.length === 0 ? (
        <Card className="glass-panel" sx={{ p: 6, textAlign: 'center', borderRadius: 3 }}>
          <SettingsInputHdmiIcon sx={{ fontSize: 60, color: 'rgba(0, 0, 0, 0.12)', mb: 2 }} />
          <Typography variant="h5" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, mb: 1, color: 'text.primary' }}>
            NO DEVICES REGISTERED
          </Typography>
          <Typography variant="body2" sx={{ color: '#64748b', maxW: '400px', mx: 'auto', mb: 3 }}>
            Add your physical Modbus RTU/TCP slave units (e.g. flowmeters, temp sensors, PLCs) to query parameters.
          </Typography>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => handleOpen()}>
            Register Slave Device
          </Button>
        </Card>
      ) : (
        <Grid container spacing={4}>
          {rtus.map((rtu) => {
            const isTcp = rtu.protocol === 'TCP';
            const isGilbarco = rtu.protocol === 'GILBARCO';
            return (
              <Grid size={{ xs: 12, sm: 6, md: 4 }} key={rtu.id}>
                <Card 
                  className="glass-panel glass-panel-hover" 
                  sx={{ 
                    borderRadius: 3, 
                    borderLeft: isTcp ? '4px solid #db2777' : (isGilbarco ? '4px solid #16a34a' : '4px solid #0284c7'),
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    position: 'relative'
                  }}
                >
                  <CardContent sx={{ p: 3, flexGrow: 1 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 2 }}>
                      <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mb: 0.5 }}>
                          <Typography variant="caption" sx={{ color: '#94a3b8', fontFamily: 'var(--font-tech)', fontWeight: 700, fontSize: '0.8rem' }}>
                            DEVICE
                          </Typography>
                          <span className={`cyber-badge ${isTcp ? 'cyber-badge-pink' : (isGilbarco ? 'cyber-badge-green' : 'cyber-badge-cyan')}`} style={{ fontSize: '0.65rem', padding: '1px 6px' }}>
                            {rtu.protocol || 'RTU'}
                          </span>
                        </Box>
                        <Typography 
                          variant="h3" 
                          sx={{ 
                            fontFamily: 'var(--font-mono)', 
                            color: 'text.primary', 
                            fontWeight: 800, 
                            fontSize: '2.5rem',
                            lineHeight: 1,
                            mt: 0.5
                          }}
                        >
                          ID {rtu.slave_id}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', gap: 0.5 }}>
                        <Tooltip title="Edit Device">
                          <IconButton 
                            onClick={() => handleOpen(rtu)} 
                            size="small" 
                            sx={{ 
                              border: '1px solid rgba(0, 0, 0, 0.08)',
                              color: '#475569',
                              '&:hover': { color: '#2563eb', borderColor: '#2563eb', bgcolor: 'rgba(37,99,235,0.04)' }
                            }}
                          >
                            <EditIcon sx={{ fontSize: '1.1rem' }} />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Delete Device">
                          <IconButton 
                            onClick={() => handleDelete(rtu.id)} 
                            size="small" 
                            sx={{ 
                              border: '1px solid rgba(239, 68, 68, 0.25)',
                              color: '#ef4444',
                              '&:hover': { color: '#dc2626', borderColor: '#dc2626', bgcolor: 'rgba(239, 68, 68, 0.04)' }
                            }}
                          >
                            <DeleteIcon sx={{ fontSize: '1.1rem' }} />
                          </IconButton>
                        </Tooltip>
                      </Box>
                    </Box>

                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mb: 2, mt: 1.5 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <CableIcon sx={{ color: isTcp ? '#db2777' : '#2563eb', fontSize: '1.1rem' }} />
                        <Typography variant="body2" sx={{ color: 'text.primary', fontFamily: 'var(--font-mono)', fontSize: '0.85rem', fontWeight: 500 }}>
                        {isTcp ? `${rtu.ip_address}:${rtu.port || 502}` : (rtu.address || 'Serial2 (9600-8-N-1)')}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'start', gap: 1.5 }}>
                        <DescriptionIcon sx={{ color: '#16a34a', fontSize: '1.1rem', mt: 0.2 }} />
                        <Typography variant="body2" sx={{ color: '#475569', fontSize: '0.9rem' }}>
                          {rtu.description || 'No description provided.'}
                        </Typography>
                      </Box>
                    </Box>
                  </CardContent>

                  <Box sx={{ p: 2.5, pt: 0, mt: 'auto' }}>
                    <Button 
                      fullWidth
                      variant="outlined" 
                      endIcon={<ChevronRightIcon />}
                      onClick={() => goToTags(rtu.slave_id)}
                      sx={{ 
                        borderColor: isTcp ? 'rgba(219, 39, 119, 0.3)' : 'rgba(37, 99, 235, 0.3)',
                        color: isTcp ? '#db2777' : '#2563eb',
                        '&:hover': {
                          borderColor: isTcp ? '#db2777' : '#2563eb',
                          background: isTcp ? 'rgba(219, 39, 119, 0.04)' : 'rgba(37, 99, 235, 0.04)',
                        }
                      }}
                    >
                      View Configured Tags
                    </Button>
                  </Box>
                </Card>
              </Grid>
            );
          })}
        </Grid>
      )}

      {/* Dialog */}
      <Dialog 
        open={open} 
        onClose={handleClose}
        slotProps={{
          paper: {
            className: 'glass-panel',
            sx: {
              borderRadius: 3,
              border: '1px solid rgba(255, 255, 255, 0.1)',
              minWidth: { xs: '90%', sm: '480px' }
            }
          }
        }}
      >
        <form onSubmit={e => { e.preventDefault(); handleSubmit(); }} style={{ width: '100%' }}>
          <DialogTitle sx={{ color: 'text.primary', fontFamily: 'var(--font-tech)', fontWeight: 700, fontSize: '1.4rem' }}>
            {editing ? 'Edit Modbus Device' : 'Add Modbus Device'}
          </DialogTitle>
          <DialogContent>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, mt: 1 }}>
              <TextField
                label="Slave ID / Unit Identifier (1 - 247)"
                name="slave_id"
                type="number"
                fullWidth
                value={form.slave_id}
                onChange={handleChange}
              />

              <FormControl fullWidth>
                <InputLabel id="protocol-select-label" sx={{ color: '#94a3b8' }}>Protocol Selection</InputLabel>
                <Select
                  labelId="protocol-select-label"
                  id="protocol-select"
                  name="protocol"
                  value={form.protocol}
                  label="Protocol Selection"
                  onChange={(e) => setForm({ ...form, protocol: e.target.value as any })}
                  sx={{
                    color: 'text.primary',
                    '.MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255, 255, 255, 0.12)' },
                    '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#2563eb' },
                    '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#2563eb' }
                  }}
                >
                  <MenuItem value="RTU">Modbus RTU (Serial RS-485)</MenuItem>
                  <MenuItem value="TCP">Modbus TCP (Ethernet / WiFi)</MenuItem>
                  <MenuItem value="GILBARCO">Gilbarco Dispenser (Serial RS-485)</MenuItem>
                </Select>
              </FormControl>

              {(form.protocol === 'RTU' || form.protocol === 'GILBARCO') ? (
                <TextField
                  label="Serial Port / Bus Address"
                  name="address"
                  placeholder="e.g. Serial2 (TX:1, RX:2) 9600-8-N-1"
                  fullWidth
                  value={form.address}
                  onChange={handleChange}
                />
              ) : (
                <>
                  <TextField
                    label="Server IP Address"
                    name="ip_address"
                    placeholder="e.g. 192.168.1.100"
                    fullWidth
                    value={form.ip_address}
                    onChange={handleChange}
                  />
                  <TextField
                    label="TCP Port"
                    name="port"
                    type="number"
                    placeholder="502"
                    fullWidth
                    value={form.port}
                    onChange={handleChange}
                  />
                </>
              )}

              <TextField
                label="Description"
                name="description"
                placeholder="e.g. Flowmeter for Sub-pipe line 3"
                fullWidth
                value={form.description}
                onChange={handleChange}
              />
            </Box>
          </DialogContent>
          <DialogActions sx={{ p: 3, pt: 0 }}>
            <Button onClick={handleClose} color="inherit">Cancel</Button>
            <Button type="submit" variant="contained" color="primary">
              {editing ? 'Update Device' : 'Register Device'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      <Snackbar open={snack.open} autoHideDuration={4000} onClose={() => setSnack({ ...snack, open: false })}>
        <Alert severity={snack.severity} sx={{ width: '100%' }}>
          {snack.message}
        </Alert>
      </Snackbar>
    </Layout>
  );
}

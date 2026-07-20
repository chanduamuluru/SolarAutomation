// src/pages/TagManager.tsx

import React, { useEffect, useState, useRef } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import Layout from '../components/Layout';
import {
  Box,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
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
  Grid,
  Card,
  CardContent,
  Collapse,
  MenuItem,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import FileUploadIcon from '@mui/icons-material/FileUpload';
import InfoIcon from '@mui/icons-material/Info';
import LabelIcon from '@mui/icons-material/Label';
import MemoryIcon from '@mui/icons-material/Memory';
import SpeedIcon from '@mui/icons-material/Speed';

interface Tag {
  id: number;
  slave_id: number;
  tag_id: string;
  tag_name: string;
  address: number;
  datatype: string;
  scan_rate: number;
  unit: string;
  permission?: 'RO' | 'WO' | 'RW';
  reg_count?: number;
}

export default function TagManager() {
  const { gatewayId } = useParams<{ gatewayId: string }>();
  const slaveId = new URLSearchParams(window.location.search).get('slaveId');
  const [tags, setTags] = useState<Tag[]>([]);
  const [open, setOpen] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [editing, setEditing] = useState<Tag | null>(null);
  const [form, setForm] = useState({ slave_id: '', tag_id: '', tag_name: '', address: '', datatype: '', scan_rate: '', unit: '', permission: 'RW', reg_count: '1' });
  const [snack, setSnack] = useState<{ open: boolean; message: string; severity: 'success' | 'warning' | 'info' | 'error' }>({ 
    open: false, 
    message: '', 
    severity: 'success' 
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchTags = async () => {
    try {
      const api = slaveId ? `/api/gateways/${gatewayId}/tags?slaveId=${slaveId}` : `/api/gateways/${gatewayId}/tags`;
      const res = await axios.get(api);
      setTags(res.data);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchTags();
  }, [gatewayId, slaveId]);

  const handleOpen = (tag?: Tag) => {
    if (tag) {
      setEditing(tag);
      setForm({
        slave_id: tag.slave_id.toString(),
        tag_id: tag.tag_id,
        tag_name: tag.tag_name,
        address: tag.address.toString(),
        datatype: tag.datatype,
        scan_rate: tag.scan_rate.toString(),
        unit: tag.unit || '',
        permission: tag.permission || 'RW',
        reg_count: (tag.reg_count || 1).toString(),
      });
    } else {
      setEditing(null);
      setForm({ slave_id: slaveId || '', tag_id: '', tag_name: '', address: '', datatype: 'float', scan_rate: '1000', unit: '', permission: 'RW', reg_count: '1' });
    }
    setOpen(true);
  };

  const handleClose = () => setOpen(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async () => {
    const payload = {
      slave_id: Number(form.slave_id),
      tag_id: form.tag_id,
      tag_name: form.tag_name,
      address: Number(form.address),
      datatype: form.datatype,
      scan_rate: Number(form.scan_rate),
      unit: form.unit,
      permission: form.permission || 'RW',
      reg_count: Number(form.reg_count) || 1,
    };
    try {
      if (editing) {
        await axios.put(`/api/gateways/${gatewayId}/tags/${editing.tag_id}`, payload);
        setSnack({ open: true, message: 'Tag updated successfully', severity: 'success' });
      } else {
        await axios.post(`/api/gateways/${gatewayId}/tags`, payload);
        setSnack({ open: true, message: 'Tag registered successfully', severity: 'success' });
      }
      fetchTags();
      handleClose();
    } catch (e) {
      setSnack({ open: true, message: 'Operation failed. Ensure values are correct.', severity: 'error' });
    }
  };

  const handleDelete = async (tagId: string) => {
    if (!window.confirm(`Delete tag connection mapping: ${tagId}?`)) return;
    try {
      await axios.delete(`/api/gateways/${gatewayId}/tags/${tagId}`);
      setSnack({ open: true, message: 'Tag mapping deleted', severity: 'success' });
      fetchTags();
    } catch (e) {
      setSnack({ open: true, message: 'Delete failed', severity: 'error' });
    }
  };

  const parseCSV = (text: string) => {
    const lines = text.split(/\r?\n/).filter(line => line.trim() !== '');
    if (lines.length < 2) return [];
    
    const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
    
    return lines.slice(1).map(line => {
      const values = line.split(',').map(v => v.trim());
      const obj: any = {};
      headers.forEach((header, index) => {
        let val: any = values[index];
        if (header === 'slave_id' || header === 'address' || header === 'scan_rate' || header === 'reg_count' || header === 'regcount') {
          val = Number(val);
        }
        if (header === 'slave_id' || header === 'slaveid') obj['slave_id'] = val;
        else if (header === 'tag_id' || header === 'tagid') obj['tag_id'] = val;
        else if (header === 'tag_name' || header === 'tagname') obj['tag_name'] = val;
        else if (header === 'address') obj['address'] = val;
        else if (header === 'datatype') obj['datatype'] = val;
        else if (header === 'scan_rate' || header === 'scanrate') obj['scan_rate'] = val;
        else if (header === 'unit') obj['unit'] = val;
        else if (header === 'permission') obj['permission'] = val;
        else if (header === 'reg_count' || header === 'regcount') obj['reg_count'] = val;
      });
      return obj;
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      const text = evt.target?.result as string;
      try {
        let payload: any[] = [];
        if (file.name.endsWith('.json')) {
          payload = JSON.parse(text);
        } else if (file.name.endsWith('.csv')) {
          payload = parseCSV(text);
        } else {
          throw new Error('Unsupported file format. Please upload a valid .json or .csv file.');
        }

        if (!Array.isArray(payload)) {
          throw new Error('Invalid schema. Tags must be parsed as an array of objects.');
        }

        for (const tag of payload) {
          if (tag.slave_id === undefined || !tag.tag_id || !tag.tag_name || tag.address === undefined || !tag.datatype || tag.scan_rate === undefined) {
            throw new Error(`Tag parsing failed due to missing fields: ${JSON.stringify(tag)}. Required: slave_id, tag_id, tag_name, address, datatype, scan_rate`);
          }
          if (tag.permission && !['RO', 'WO', 'RW'].includes(tag.permission)) {
            throw new Error(`Invalid permission: ${tag.permission}. Must be RO, WO, or RW.`);
          }
        }

        await axios.post(`/api/gateways/${gatewayId}/tags/bulk`, payload);
        setSnack({ open: true, message: `Successfully imported ${payload.length} tag mappings`, severity: 'success' });
        fetchTags();
      } catch (err: any) {
        console.error(err);
        setSnack({ open: true, message: err.message || 'File import failed', severity: 'error' });
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  // Compute metrics
  const totalTags = tags.length;
  const uniqueSlaves = new Set(tags.map(t => t.slave_id)).size;
  const scanRates = tags.map(t => t.scan_rate);
  const minScan = scanRates.length ? Math.min(...scanRates) : 0;
  const maxScan = scanRates.length ? Math.max(...scanRates) : 0;

  return (
    <Layout title={slaveId ? `Tags for Slave Unit ${slaveId}` : `Modbus Tag Configurations`}>
      <Typography variant="body1" sx={{ color: '#94a3b8', fontSize: '1.05rem', fontFamily: 'var(--font-tech)', fontWeight: 600, mb: 4 }}>
        Map Physical Modbus Registers To Named Logical Tags With Specified Data Types And Scan Intervals
      </Typography>

      {/* Summary Stats Cards */}
      <Grid container spacing={3} sx={{ mb: 4 }}>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Card className="glass-panel" sx={{ borderLeft: '4px solid #0284c7' }}>
            <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <LabelIcon sx={{ color: '#0284c7', fontSize: 32 }} />
              <Box>
                <Typography variant="overline" sx={{ color: '#94a3b8', fontFamily: 'var(--font-tech)', fontWeight: 700 }}>
                  Total Mapped Tags
                </Typography>
                <Typography variant="h4" sx={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'text.primary' }}>
                  {totalTags}
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Card className="glass-panel" sx={{ borderLeft: '4px solid #db2777' }}>
            <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <MemoryIcon sx={{ color: '#db2777', fontSize: 32 }} />
              <Box>
                <Typography variant="overline" sx={{ color: '#94a3b8', fontFamily: 'var(--font-tech)', fontWeight: 700 }}>
                  Active Slave Registers
                </Typography>
                <Typography variant="h4" sx={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'text.primary' }}>
                  {uniqueSlaves}
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <Card className="glass-panel" sx={{ borderLeft: '4px solid #16a34a' }}>
            <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <SpeedIcon sx={{ color: '#16a34a', fontSize: 32 }} />
              <Box>
                <Typography variant="overline" sx={{ color: '#94a3b8', fontFamily: 'var(--font-tech)', fontWeight: 700 }}>
                  Scan Rate Bounds
                </Typography>
                <Typography variant="h4" sx={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'text.primary', fontSize: '1.5rem', mt: 0.5 }}>
                  {totalTags > 0 ? `${minScan}ms - ${maxScan}ms` : '--'}
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Control Box */}
      <Card className="glass-panel" sx={{ mb: 4, border: '1px solid rgba(2, 132, 199, 0.15)' }}>
        <CardContent>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Typography variant="h6" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 800, color: 'text.primary' }}>
                CONFIGURATION CONTROLS
              </Typography>
              <IconButton 
                size="small" 
                onClick={() => setShowGuide(!showGuide)} 
                sx={{ color: '#0284c7', border: '1px solid rgba(2, 132, 199, 0.2)' }}
              >
                <InfoIcon sx={{ fontSize: '1.1rem' }} />
              </IconButton>
            </Box>
            <Box sx={{ display: 'flex', gap: 2 }}>
              <Button
                variant="outlined"
                component="label"
                startIcon={<FileUploadIcon />}
                color="primary"
                sx={{ borderStyle: 'dashed', borderWidth: '1.5px' }}
              >
                Bulk Import (.json / .csv)
                <input
                  type="file"
                  hidden
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept=".json,.csv"
                />
              </Button>
              <Button 
                startIcon={<AddIcon />} 
                variant="contained" 
                color="primary" 
                onClick={() => handleOpen()}
              >
                Create Tag Mapping
              </Button>
            </Box>
          </Box>

          <Collapse in={showGuide}>
            <Box sx={{ mt: 3, pt: 3, borderTop: '1px solid rgba(255, 255, 255, 0.05)' }}>
              <Typography variant="subtitle2" color="primary" gutterBottom sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700 }}>
                CSV / JSON FORMAT FILE UPLOAD GUIDE
              </Typography>
              <Typography variant="body2" sx={{ color: '#94a3b8', mb: 2 }}>
                Ensure your csv/json upload file headers align directly with the database specifications:
              </Typography>
              <Box 
              component="pre" 
              sx={{ 
                background: '#000000', 
                p: 2, 
                borderRadius: 1, 
                fontFamily: 'var(--font-mono)', 
                fontSize: '0.8rem', 
                color: '#ffffff', 
                overflowX: 'auto',
                border: '1px solid rgba(0, 0, 0, 0.15)'
              }}
            >
              {`[
  {
    "slave_id": 1,
    "tag_id": "TEMP01",
    "tag_name": "Main Temperature",
    "address": 40001,
    "datatype": "float",
    "scan_rate": 1000,
    "unit": "°C",
    "permission": "RW",
    "reg_count": 2
  }
]`}
            </Box>
            </Box>
          </Collapse>
        </CardContent>
      </Card>

      {/* Tags Table */}
      <TableContainer className="glass-panel" sx={{ borderRadius: 3, overflow: 'hidden' }}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Slave ID</TableCell>
              <TableCell>Tag ID</TableCell>
              <TableCell>Tag Name</TableCell>
              <TableCell>Register Address</TableCell>
              <TableCell>Data Type</TableCell>
              <TableCell>Scan Interval</TableCell>
              <TableCell>Metric Unit</TableCell>
              <TableCell>Registers</TableCell>
              <TableCell>Permission</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {tags.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} align="center" sx={{ py: 6, color: '#94a3b8' }}>
                  No tag mappings configured for this gateway device yet. Click 'Create Tag Mapping' or import a file above.
                </TableCell>
              </TableRow>
            ) : (
              tags.map((tag) => (
                <TableRow 
                  key={tag.id} 
                  hover
                  sx={{
                    transition: 'background-color 0.2s ease',
                    '&:hover': {
                      backgroundColor: 'rgba(2, 132, 199, 0.04) !important',
                    },
                  }}
                >
                  <TableCell sx={{ fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'text.primary' }}>{tag.slave_id}</TableCell>
                  <TableCell sx={{ fontWeight: 700, color: '#0284c7' }}>{tag.tag_id}</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>{tag.tag_name}</TableCell>
                  <TableCell sx={{ fontFamily: 'var(--font-mono)', color: '#db2777' }}>{tag.address}</TableCell>
                  <TableCell>
                    <div className="cyber-badge cyber-badge-cyan" style={{ fontSize: '0.7rem', padding: '2px 8px' }}>
                      {tag.datatype}
                    </div>
                  </TableCell>
                  <TableCell sx={{ fontFamily: 'var(--font-mono)' }}>{tag.scan_rate} ms</TableCell>
                  <TableCell>
                    {tag.unit ? (
                       <div className="cyber-badge cyber-badge-orange" style={{ fontSize: '0.7rem', padding: '2px 8px' }}>
                        {tag.unit}
                      </div>
                    ) : (
                      <Typography variant="body2" sx={{ color: '#475569' }}>--</Typography>
                    )}
                  </TableCell>
                  <TableCell sx={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>{tag.reg_count || 1}</TableCell>
                  <TableCell>
                    <div className={`cyber-badge ${tag.permission === 'RO' ? 'cyber-badge-cyan' : tag.permission === 'WO' ? 'cyber-badge-orange' : 'cyber-badge-green'}`} style={{ fontSize: '0.7rem', padding: '2px 8px' }}>
                      {tag.permission || 'RW'}
                    </div>
                  </TableCell>
                  <TableCell align="right">
                    <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
                      <Tooltip title="Edit Tag">
                        <IconButton 
                          size="small" 
                          onClick={() => handleOpen(tag)} 
                          sx={{ 
                            border: '1px solid rgba(0, 0, 0, 0.08)',
                            color: '#475569',
                            '&:hover': { color: '#2563eb', borderColor: '#2563eb', bgcolor: 'rgba(37,99,235,0.04)' }
                          }}
                        >
                          <EditIcon sx={{ fontSize: '1rem' }} />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete Mapping">
                        <IconButton 
                          size="small" 
                          onClick={() => handleDelete(tag.tag_id)} 
                          sx={{ 
                            border: '1px solid rgba(239, 68, 68, 0.25)',
                            color: '#ef4444',
                            '&:hover': { color: '#dc2626', borderColor: '#dc2626', bgcolor: 'rgba(239, 68, 68, 0.04)' }
                          }}
                        >
                          <DeleteIcon sx={{ fontSize: '1rem' }} />
                        </IconButton>
                      </Tooltip>
                    </Box>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {/* Dialog */}
      <Dialog open={open} onClose={handleClose}>
        <form onSubmit={e => { e.preventDefault(); handleSubmit(); }} style={{ width: '100%' }}>
          <DialogTitle>{editing ? 'Edit Modbus Register Tag' : 'Create Register Tag Mapping'}</DialogTitle>
          <DialogContent>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, mt: 1 }}>
              <TextField 
                label="Slave ID" 
                name="slave_id" 
                type="number" 
                fullWidth 
                value={form.slave_id} 
                onChange={handleChange} 
              />
              <TextField 
                label="Tag ID Identifier (e.g. FLOW_01)" 
                name="tag_id" 
                fullWidth 
                value={form.tag_id} 
                onChange={handleChange} 
                disabled={!!editing} 
              />
              <TextField 
                label="Tag Friendly Name (e.g. Main Pipe Flowmeter)" 
                name="tag_name" 
                fullWidth 
                value={form.tag_name} 
                onChange={handleChange} 
              />
              <TextField 
                label="Modbus Register Address (e.g. 40001)" 
                name="address" 
                type="number" 
                fullWidth 
                value={form.address} 
                onChange={handleChange} 
              />
              <TextField 
                label="Data Type (float, int, bool)" 
                name="datatype" 
                fullWidth 
                value={form.datatype} 
                onChange={handleChange} 
              />
              <TextField 
                label="Scan Interval Rate (milliseconds)" 
                name="scan_rate" 
                type="number" 
                fullWidth 
                value={form.scan_rate} 
                onChange={handleChange} 
              />
              <TextField 
                label="Metric Unit (e.g. °C, PSI, GPM, V)" 
                name="unit" 
                fullWidth 
                value={form.unit} 
                onChange={handleChange} 
              />
              <TextField 
                label="Modbus Register Count (Quantity)" 
                name="reg_count" 
                type="number" 
                fullWidth 
                value={form.reg_count} 
                onChange={handleChange} 
                helperText="Number of registers to read (e.g. 1 for int16, 2 for 32-bit float/int, 4 for 64-bit double, or more for ASCII strings)"
              />
              <TextField
                select
                label="Permission"
                name="permission"
                fullWidth
                value={form.permission}
                onChange={handleChange}
                helperText="Define read/write accessibility for this tag register"
              >
                <MenuItem value="RO">RO (Read Only)</MenuItem>
                <MenuItem value="WO">WO (Write Only)</MenuItem>
                <MenuItem value="RW">RW (Read Write)</MenuItem>
              </TextField>
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={handleClose} color="inherit">Cancel</Button>
            <Button type="submit" variant="contained">{editing ? 'Update Tag' : 'Save Mapping'}</Button>
          </DialogActions>
        </form>
      </Dialog>

      <Snackbar open={snack.open} autoHideDuration={4000} onClose={() => setSnack({ ...snack, open: false })}>
        <Alert severity={snack.severity} sx={{ width: '100%' }}>{snack.message}</Alert>
      </Snackbar>
    </Layout>
  );
}

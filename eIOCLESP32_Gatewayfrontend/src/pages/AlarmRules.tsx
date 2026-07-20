// src/pages/AlarmRules.tsx
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import Layout from '../components/Layout';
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
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  FormControlLabel,
  Switch,
  CircularProgress,
  Chip
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';

interface AlarmRule {
  id: number;
  gateway_id: string;
  tag_id: string;
  high_limit: number | null;
  low_limit: number | null;
  deadband: number;
  severity: string;
  enabled: boolean;
  notification_topic: string | null;
}

interface Tag {
  id: number;
  tag_id: string;
  tag_name: string;
}

const API_BASE = (import.meta.env && import.meta.env.VITE_API_BASE) || 'http://localhost:3000/api';

export default function AlarmRules() {
  const { gatewayId } = useParams<{ gatewayId: string }>();
  const [rules, setRules] = useState<AlarmRule[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [open, setOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AlarmRule | null>(null);
  
  // Form state
  const [tagId, setTagId] = useState('');
  const [highLimit, setHighLimit] = useState('');
  const [lowLimit, setLowLimit] = useState('');
  const [deadband, setDeadband] = useState('0');
  const [severity, setSeverity] = useState('WARNING');
  const [enabled, setEnabled] = useState(true);
  const [topic, setTopic] = useState('');

  const fetchRulesAndTags = async () => {
    setLoading(true);
    try {
      const [rulesRes, tagsRes] = await Promise.all([
        axios.get<AlarmRule[]>(`${API_BASE}/gateways/${gatewayId}/alarms/rules`),
        axios.get<Tag[]>(`${API_BASE}/gateways/${gatewayId}/tags`)
      ]);
      setRules(rulesRes.data);
      setTags(tagsRes.data);
    } catch (err) {
      console.error('Failed to fetch alarms rules or tags', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRulesAndTags();
  }, [gatewayId]);

  const handleOpenAdd = () => {
    setEditingRule(null);
    setTagId('');
    setHighLimit('');
    setLowLimit('');
    setDeadband('0');
    setSeverity('WARNING');
    setEnabled(true);
    setTopic(`pts/alarms/${gatewayId}/`);
    setOpen(true);
  };

  const handleOpenEdit = (rule: AlarmRule) => {
    setEditingRule(rule);
    setTagId(rule.tag_id);
    setHighLimit(rule.high_limit !== null ? String(rule.high_limit) : '');
    setLowLimit(rule.low_limit !== null ? String(rule.low_limit) : '');
    setDeadband(String(rule.deadband));
    setSeverity(rule.severity);
    setEnabled(rule.enabled);
    setTopic(rule.notification_topic || '');
    setOpen(true);
  };

  const handleSave = async () => {
    if (!tagId || !severity) return;
    
    const payload = {
      tag_id: tagId,
      high_limit: highLimit === '' ? undefined : Number(highLimit),
      low_limit: lowLimit === '' ? undefined : Number(lowLimit),
      deadband: Number(deadband),
      severity,
      enabled,
      notification_topic: topic || undefined
    };

    try {
      if (editingRule) {
        await axios.put(`${API_BASE}/gateways/${gatewayId}/alarms/rules/${editingRule.id}`, payload);
      } else {
        await axios.post(`${API_BASE}/gateways/${gatewayId}/alarms/rules`, payload);
      }
      setOpen(false);
      fetchRulesAndTags();
    } catch (err) {
      console.error('Failed to save alarm rule', err);
      alert('Error saving alarm rule');
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Are you sure you want to delete this alarm rule?')) return;
    try {
      await axios.delete(`${API_BASE}/gateways/${gatewayId}/alarms/rules/${id}`);
      fetchRulesAndTags();
    } catch (err) {
      console.error('Failed to delete alarm rule', err);
    }
  };

  return (
    <Layout title={`PTS Alarm Configurations - Gateway ID: ${gatewayId}`}>
      <Box sx={{ mb: 4, display: 'flex', justifyContent: 'flex-end' }}>
        <Button
          variant="contained"
          color="primary"
          startIcon={<AddIcon />}
          onClick={handleOpenAdd}
        >
          Create Alarm Rule
        </Button>
      </Box>

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress color="primary" />
        </Box>
      ) : rules.length === 0 ? (
        <Card className="glass-panel" sx={{ p: 4, borderRadius: 2, textAlign: 'center' }}>
          <Typography variant="body1" sx={{ color: '#94a3b8' }}>
            No alarm rules defined for this gateway. Click the button above to configure alarm triggers.
          </Typography>
        </Card>
      ) : (
        <TableContainer component={Paper} className="glass-panel" sx={{ borderRadius: 2 }}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Tag ID</TableCell>
                <TableCell>Severity</TableCell>
                <TableCell>Low Limit</TableCell>
                <TableCell>High Limit</TableCell>
                <TableCell>Deadband</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Notification Topic</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rules.map((rule) => (
                <TableRow key={rule.id} hover>
                  <TableCell sx={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    {rule.tag_id}
                  </TableCell>
                  <TableCell>
                    <Chip
                      label={rule.severity}
                      color={
                        rule.severity === 'CRITICAL'
                          ? 'secondary'
                          : rule.severity === 'WARNING'
                          ? 'warning'
                          : 'default'
                      }
                      size="small"
                      sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700 }}
                    />
                  </TableCell>
                  <TableCell sx={{ fontFamily: 'var(--font-mono)' }}>
                    {rule.low_limit !== null ? rule.low_limit : '--'}
                  </TableCell>
                  <TableCell sx={{ fontFamily: 'var(--font-mono)' }}>
                    {rule.high_limit !== null ? rule.high_limit : '--'}
                  </TableCell>
                  <TableCell sx={{ fontFamily: 'var(--font-mono)' }}>
                    {rule.deadband}
                  </TableCell>
                  <TableCell>
                    <Chip
                      label={rule.enabled ? 'Active' : 'Disabled'}
                      color={rule.enabled ? 'success' : 'default'}
                      variant="outlined"
                      size="small"
                    />
                  </TableCell>
                  <TableCell sx={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: '#94a3b8' }}>
                    {rule.notification_topic || '--'}
                  </TableCell>
                  <TableCell align="right">
                    <IconButton onClick={() => handleOpenEdit(rule)} color="primary" sx={{ mr: 1 }}>
                      <EditIcon />
                    </IconButton>
                    <IconButton onClick={() => handleDelete(rule.id)} sx={{ color: '#ef4444', '&:hover': { bgcolor: 'rgba(239, 68, 68, 0.08)' } }}>
                      <DeleteIcon />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* Add/Edit Dialog */}
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
        <form onSubmit={e => { e.preventDefault(); handleSave(); }} style={{ width: '100%' }}>
          <DialogTitle>{editingRule ? 'Edit Alarm Rule' : 'New Alarm Rule'}</DialogTitle>
          <DialogContent>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, mt: 1 }}>
              <FormControl fullWidth disabled={!!editingRule}>
                <InputLabel>Tag Association</InputLabel>
                <Select
                  value={tagId}
                  label="Tag Association"
                  onChange={(e) => {
                    setTagId(e.target.value);
                    if (!editingRule) {
                      setTopic(`pts/alarms/${gatewayId}/${e.target.value}`);
                    }
                  }}
                >
                  {tags.map((t) => (
                    <MenuItem key={t.id} value={t.tag_id}>
                      {t.tag_id} ({t.tag_name})
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <FormControl fullWidth>
                <InputLabel>Severity Level</InputLabel>
                <Select
                  value={severity}
                  label="Severity Level"
                  onChange={(e) => setSeverity(e.target.value)}
                >
                  <MenuItem value="INFO">INFO</MenuItem>
                  <MenuItem value="WARNING">WARNING</MenuItem>
                  <MenuItem value="CRITICAL">CRITICAL</MenuItem>
                </Select>
              </FormControl>

              <Box sx={{ display: 'flex', gap: 2 }}>
                <TextField
                  label="Low Alarm Limit"
                  type="number"
                  fullWidth
                  value={lowLimit}
                  onChange={(e) => setLowLimit(e.target.value)}
                  placeholder="Leave blank for none"
                />
                <TextField
                  label="High Alarm Limit"
                  type="number"
                  fullWidth
                  value={highLimit}
                  onChange={(e) => setHighLimit(e.target.value)}
                  placeholder="Leave blank for none"
                />
              </Box>

              <TextField
                label="Hysteresis Deadband"
                type="number"
                fullWidth
                value={deadband}
                onChange={(e) => setDeadband(e.target.value)}
              />

              <TextField
                label="MQTT Alarm Topic"
                fullWidth
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. pts/alarms/tag_id"
              />

              <FormControlLabel
                control={
                  <Switch
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    color="primary"
                  />
                }
                label="Alarm Rule Enabled"
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpen(false)} color="inherit">
              Cancel
            </Button>
            <Button type="submit" variant="contained" color="primary">
              Save Rule
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </Layout>
  );
}

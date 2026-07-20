// src/pages/UserManagement.tsx
import React, { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import {
  Box, Typography, Button, Paper, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, IconButton, Dialog, DialogTitle,
  DialogContent, DialogActions, TextField, MenuItem, Select, InputLabel,
  FormControl, Chip, Alert, CircularProgress, Tooltip,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import PersonIcon from '@mui/icons-material/Person';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import EngineeringIcon from '@mui/icons-material/Engineering';
import VisibilityIcon from '@mui/icons-material/Visibility';
import LockResetIcon from '@mui/icons-material/LockReset';
import Layout from '../components/Layout';

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

type Role = 'admin' | 'operator' | 'viewer';

interface User {
  id: number;
  username: string;
  email: string;
  role: Role;
  is_active: boolean;
  last_login?: string;
  created_at: string;
}

const ROLE_META: Record<Role, { label: string; color: 'error' | 'warning' | 'info'; icon: React.ReactNode }> = {
  admin:    { label: 'Admin',    color: 'error',   icon: <AdminPanelSettingsIcon fontSize="small" /> },
  operator: { label: 'Operator', color: 'warning', icon: <EngineeringIcon fontSize="small" /> },
  viewer:   { label: 'Viewer',   color: 'info',    icon: <VisibilityIcon fontSize="small" /> },
};

const blankForm = { username: '', email: '', password: '', role: 'viewer' as Role, is_active: true };

export default function UserManagement() {
  const { gatewayId } = useParams<{ gatewayId: string }>();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<User | null>(null);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [form, setForm] = useState(blankForm);
  const [saving, setSaving] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/users`);
      if (!res.ok) throw new Error('Failed to load users');
      setUsers(await res.json());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const openCreate = () => {
    setEditingUser(null);
    setForm(blankForm);
    setDialogOpen(true);
  };

  const openEdit = (u: User) => {
    setEditingUser(u);
    setForm({ username: u.username, email: u.email, password: '', role: u.role, is_active: u.is_active });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!form.username || !form.email || (!editingUser && !form.password)) {
      setError('Username, email, and password are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const body: any = { username: form.username, email: form.email, role: form.role, is_active: form.is_active };
      if (form.password) body.password = form.password;

      const res = editingUser
        ? await fetch(`${API}/api/users/${editingUser.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        : await fetch(`${API}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

      if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Save failed'); }
      setSuccess(editingUser ? 'User updated successfully.' : 'User created successfully.');
      setDialogOpen(false);
      fetchUsers();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (u: User) => {
    setSaving(true);
    try {
      const res = await fetch(`${API}/api/users/${u.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setSuccess(`User "${u.username}" deleted.`);
      setDeleteConfirm(null);
      fetchUsers();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const formatDate = (d?: string) => d ? new Date(d).toLocaleString() : '—';

  return (
    <Layout title="User Management">
      <Box sx={{ width: '100%' }}>
        {error && <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>{error}</Alert>}
        {success && <Alert severity="success" onClose={() => setSuccess(null)} sx={{ mb: 2 }}>{success}</Alert>}

        {/* Header */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <PersonIcon sx={{ color: '#2563eb', fontSize: 28 }} />
            <Box>
              <Typography sx={{ fontFamily: 'var(--font-tech)', color: '#475569', fontSize: '0.8rem', letterSpacing: 1 }}>
                GATEWAY / {gatewayId} / USERS
              </Typography>
              <Typography sx={{ fontFamily: 'var(--font-tech)', color: 'text.primary', fontSize: '0.95rem', fontWeight: 600 }}>
                {users.length} user{users.length !== 1 ? 's' : ''} configured
              </Typography>
            </Box>
          </Box>
          <Button variant="contained" color="primary" startIcon={<AddIcon />} onClick={openCreate} id="btn-add-user">
            Add User
          </Button>
        </Box>

        {/* Role Legend */}
        <Box sx={{ display: 'flex', gap: 1.5, mb: 3, flexWrap: 'wrap' }}>
          {(Object.entries(ROLE_META) as [Role, typeof ROLE_META[Role]][]).map(([role, m]) => (
            <Chip key={role} icon={m.icon as any} label={m.label} color={m.color} variant="outlined" size="small"
              sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, letterSpacing: 0.5 }} />
          ))}
          <Typography variant="caption" sx={{ color: '#475569', alignSelf: 'center', ml: 1 }}>
            Admin = full access · Operator = read/write config · Viewer = read-only
          </Typography>
        </Box>

        <TableContainer component={Paper}>
          {loading ? (
            <Box sx={{ p: 6, display: 'flex', justifyContent: 'center' }}><CircularProgress color="primary" /></Box>
          ) : (
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Username</TableCell>
                  <TableCell>Email</TableCell>
                  <TableCell>Role</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Last Login</TableCell>
                  <TableCell>Created</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {users.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} align="center" sx={{ color: '#475569', py: 6, fontFamily: 'var(--font-tech)', letterSpacing: 1 }}>
                      NO USERS FOUND — CREATE ONE ABOVE
                    </TableCell>
                  </TableRow>
                )}
                {users.map((u) => {
                  const rm = ROLE_META[u.role] || ROLE_META.viewer;
                  return (
                    <TableRow key={u.id} hover sx={{ '&:hover': { backgroundColor: 'rgba(0,229,255,0.02)' } }}>
                      <TableCell>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <PersonIcon sx={{ fontSize: 18, color: '#2563eb' }} />
                          <Typography sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700, color: 'text.primary' }}>{u.username}</Typography>
                        </Box>
                      </TableCell>
                      <TableCell sx={{ color: '#94a3b8' }}>{u.email}</TableCell>
                      <TableCell>
                        <Chip icon={rm.icon as any} label={rm.label} color={rm.color} size="small" variant="outlined"
                          sx={{ fontFamily: 'var(--font-tech)', fontWeight: 700 }} />
                      </TableCell>
                      <TableCell>
                        <Chip label={u.is_active ? 'Active' : 'Disabled'} size="small"
                          sx={{
                            fontFamily: 'var(--font-tech)', fontWeight: 700,
                            backgroundColor: u.is_active ? 'rgba(22,163,74,0.08)' : 'rgba(219,39,119,0.08)',
                            color: u.is_active ? '#16a34a' : '#db2777',
                            border: `1px solid ${u.is_active ? '#16a34a' : '#db2777'}`,
                          }} />
                      </TableCell>
                      <TableCell sx={{ color: '#64748b', fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>{formatDate(u.last_login)}</TableCell>
                      <TableCell sx={{ color: '#64748b', fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>{formatDate(u.created_at)}</TableCell>
                      <TableCell align="right">
                        <Tooltip title="Edit User">
                          <IconButton size="small" onClick={() => openEdit(u)} id={`btn-edit-user-${u.id}`}
                            sx={{ color: '#2563eb', '&:hover': { color: '#1d4ed8', bgcolor: 'rgba(37,99,235,0.08)' } }}>
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Delete User">
                          <IconButton size="small" onClick={() => setDeleteConfirm(u)} id={`btn-delete-user-${u.id}`}
                            sx={{ color: '#ef4444', '&:hover': { color: '#dc2626', bgcolor: 'rgba(239,68,68,0.08)' } }}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </TableContainer>

        {/* Create / Edit Dialog */}
        <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="sm" fullWidth>
          <form onSubmit={e => { e.preventDefault(); handleSave(); }} style={{ width: '100%' }}>
            <DialogTitle>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <LockResetIcon sx={{ color: '#2563eb' }} />
                {editingUser ? 'Edit User' : 'Create New User'}
              </Box>
            </DialogTitle>
            <DialogContent>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, mt: 1 }}>
                {error && <Alert severity="error">{error}</Alert>}
                <TextField label="Username" value={form.username} onChange={e => setForm(p => ({ ...p, username: e.target.value }))}
                  fullWidth required id="input-username" />
                <TextField label="Email" type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))}
                  fullWidth required id="input-email" />
                <TextField label={editingUser ? 'New Password (leave blank to keep)' : 'Password'} type="password"
                  value={form.password} onChange={e => setForm(p => ({ ...p, password: e.target.value }))}
                  fullWidth required={!editingUser} id="input-password" />
                <FormControl fullWidth>
                  <InputLabel>Role</InputLabel>
                  <Select label="Role" value={form.role} onChange={e => setForm(p => ({ ...p, role: e.target.value as Role }))} id="select-role">
                    <MenuItem value="admin"><Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><AdminPanelSettingsIcon fontSize="small" /> Admin</Box></MenuItem>
                    <MenuItem value="operator"><Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><EngineeringIcon fontSize="small" /> Operator</Box></MenuItem>
                    <MenuItem value="viewer"><Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><VisibilityIcon fontSize="small" /> Viewer</Box></MenuItem>
                  </Select>
                </FormControl>
                <FormControl fullWidth>
                  <InputLabel>Status</InputLabel>
                  <Select label="Status" value={form.is_active ? 'active' : 'disabled'} onChange={e => setForm(p => ({ ...p, is_active: e.target.value === 'active' }))} id="select-status">
                    <MenuItem value="active">Active</MenuItem>
                    <MenuItem value="disabled">Disabled</MenuItem>
                  </Select>
                </FormControl>
              </Box>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setDialogOpen(false)} disabled={saving}>Cancel</Button>
              <Button type="submit" variant="contained" color="primary" disabled={saving} id="btn-save-user">
                {saving ? <CircularProgress size={18} /> : editingUser ? 'Update User' : 'Create User'}
              </Button>
            </DialogActions>
          </form>
        </Dialog>

        {/* Delete Confirm */}
        <Dialog open={!!deleteConfirm} onClose={() => setDeleteConfirm(null)} maxWidth="xs" fullWidth>
          <DialogTitle>Confirm Delete</DialogTitle>
          <DialogContent>
            <Alert severity="warning" sx={{ mt: 1 }}>
              Delete user <strong>{deleteConfirm?.username}</strong>? This action cannot be undone.
            </Alert>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteConfirm(null)}>Cancel</Button>
            <Button onClick={() => deleteConfirm && handleDelete(deleteConfirm)} color="error" variant="contained" disabled={saving} id="btn-confirm-delete-user">
              {saving ? <CircularProgress size={18} /> : 'Delete'}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Layout>
  );
}

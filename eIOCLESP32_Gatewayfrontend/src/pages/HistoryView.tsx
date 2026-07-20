// src/pages/HistoryView.tsx

import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Box, Typography, Paper, TextField, Button, Snackbar, Alert, Grid, FormControl, InputLabel, Select, MenuItem, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import { Line } from 'react-chartjs-2';
import { Chart, LineElement, PointElement, LinearScale, Title, Tooltip as ChartTooltip, Legend, CategoryScale } from 'chart.js';
import axios from 'axios';
import Layout from '../components/Layout';
import HistoryToggleOffIcon from '@mui/icons-material/HistoryToggleOff';
import AssessmentIcon from '@mui/icons-material/Assessment';
import DownloadIcon from '@mui/icons-material/Download';

Chart.register(LineElement, PointElement, LinearScale, Title, ChartTooltip, Legend, CategoryScale);

interface HistoryRecord {
  timestamp: string; // ISO string
  value: number | string;
  tag_id: string;
}

export default function HistoryView() {
  const { gatewayId } = useParams<{ gatewayId: string }>();

  // Set default dates: start is 24h ago, end is now
  const getDefaultDates = () => {
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Format to YYYY-MM-DDTHH:MM
    const format = (date: Date) => {
      const pad = (n: number) => n.toString().padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    };

    return { start: format(yesterday), end: format(now) };
  };

  const defaults = getDefaultDates();
  const [start, setStart] = useState(defaults.start);
  const [end, setEnd] = useState(defaults.end);
  const [selectedTag, setSelectedTag] = useState('ALL');
  const [tags, setTags] = useState<any[]>([]);
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [snack, setSnack] = useState<{ open: boolean; message: string; severity: 'success' | 'warning' | 'info' | 'error' }>({
    open: false,
    message: '',
    severity: 'success'
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchTags = async () => {
      try {
        const res = await axios.get<{ tag_id: string; tag_name: string }[]>(`/api/gateways/${gatewayId}/tags`);
        setTags(res.data);
      } catch (err) {
        console.error('Failed to fetch tags for selector', err);
      }
    };
    if (gatewayId) fetchTags();
  }, [gatewayId]);

  const fetchHistory = async () => {
    if (!start || !end) {
      setSnack({ open: true, message: 'Please select both start and end query bounds', severity: 'warning' });
      return;
    }
    setLoading(true);
    try {
      const queryParams: any = {
        gatewayId,
        from: new Date(start).toISOString(),
        to: new Date(end).toISOString()
      };
      if (selectedTag !== 'ALL') {
        queryParams.tagId = selectedTag;
      }
      const res = await axios.get<HistoryRecord[]>('/api/telemetry', {
        params: queryParams,
      });
      setRecords(res.data);
      if (res.data.length === 0) {
        setSnack({ open: true, message: 'No telemetry logs found for the selected query parameters', severity: 'info' });
      }
    } catch (e) {
      console.error(e);
      setSnack({ open: true, message: 'Historical log fetch operation failed', severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const exportToJSON = () => {
    const dataStr = JSON.stringify(records, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `telemetry_history_${gatewayId}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportToCSV = () => {
    if (records.length === 0) return;
    const headers = ['Timestamp', 'Tag ID', 'Value'];
    const csvRows = [
      headers.join(','),
      ...records.map(r => [
        `"${new Date(r.timestamp).toLocaleString().replace(/"/g, '""')}"`,
        `"${r.tag_id.replace(/"/g, '""')}"`,
        r.value
      ].join(','))
    ];
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `telemetry_history_${gatewayId}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportToExcel = () => {
    if (records.length === 0) return;
    const excelContent = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head><meta charset="utf-8"/><style>td { text-align: left; } .num { mso-number-format: General; }</style></head>
      <body>
        <table>
          <thead>
            <tr style="background-color: #0f172a; color: #ffffff; font-weight: bold;">
              <th>Timestamp</th>
              <th>Tag ID</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            ${records.map(r => `
              <tr>
                <td>${new Date(r.timestamp).toLocaleString()}</td>
                <td>${r.tag_id}</td>
                <td class="num">${r.value}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </body>
      </html>
    `;
    const blob = new Blob([excelContent], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `telemetry_history_${gatewayId}.xls`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Group records by tag_id for separate charts
  const initGrouped: Record<string, HistoryRecord[]> = {};
  const grouped = records.reduce((acc, rec) => {
    (acc[rec.tag_id] = acc[rec.tag_id] || []).push(rec);
    return acc;
  }, initGrouped);

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: 'rgba(8, 10, 20, 0.95)',
        titleFont: { fontFamily: 'var(--font-tech)', size: 13, weight: 'bold' as const },
        bodyFont: { fontFamily: 'var(--font-mono)', size: 12 },
        borderColor: 'rgba(255, 0, 127, 0.25)',
        borderWidth: 1,
        padding: 10,
        cornerRadius: 6,
        displayColors: false,
      }
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { color: '#64748b', font: { family: 'var(--font-tech)', size: 10 } }
      },
      y: {
        grid: { color: 'rgba(255, 255, 255, 0.03)' },
        ticks: { color: '#94a3b8', font: { family: 'var(--font-mono)', size: 11 } }
      },
    },
  };

  const charts = Object.entries(grouped).map(([tagId, pts]) => {
    // Sort points chronologically for correct drawing
    const sortedPts = [...pts].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    const tagObj = tags.find(t => t.tag_id === tagId);
    const tagName = tagObj ? tagObj.tag_name : tagId;
    const isStringTag = tagObj ? (tagObj.datatype === 'str' || tagObj.datatype === 'string') : false;

    // Calculate stats (only for numeric tags)
    let maxVal = 0, minVal = 0, avgVal = 0;
    if (!isStringTag) {
      const numericValues = sortedPts.map(p => Number(p.value)).filter(v => !isNaN(v) && isFinite(v));
      maxVal = numericValues.length ? Math.max(...numericValues) : 0;
      minVal = numericValues.length ? Math.min(...numericValues) : 0;
      avgVal = numericValues.length ? (numericValues.reduce((sum, v) => sum + v, 0) / numericValues.length) : 0;
    }

    const chartData = {
      labels: sortedPts.map(p => new Date(p.timestamp).toLocaleString()),
      datasets: [
        {
          label: `${tagName} Log`,
          data: sortedPts.map(p => p.value),
          borderColor: '#db2777', // High-contrast Pink accent for history
          backgroundColor: 'rgba(219, 39, 119, 0.04)',
          tension: 0.25,
          fill: true,
          borderWidth: 2,
          pointRadius: 2,
          pointHoverRadius: 5,
          pointBackgroundColor: '#db2777',
          pointBorderColor: '#020306',
          pointBorderWidth: 1.5,
        },
      ],
    };

    return (
      <Grid size={{ xs: 12 }} key={`history-chart-${tagId}`}>
        <Paper className="glass-panel" sx={{ p: 3, borderRadius: 3, border: '1px solid rgba(219, 39, 119, 0.08)' }}>
          {/* Chart Header */}
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 2, mb: 3 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <AssessmentIcon sx={{ color: '#db2777', fontSize: '1.4rem' }} />
              <Typography variant="h6" sx={{ fontFamily: 'var(--font-tech)', fontWeight: 800, color: 'text.primary' }}>
                LOG READOUTS: {tagName}
              </Typography>
            </Box>
            <div className="cyber-badge cyber-badge-pink" style={{ fontSize: '0.65rem' }}>
              Samples Count: {pts.length}
            </div>
          </Box>

          {/* Quick HUD Metrics */}
          {!isStringTag ? (
            <Grid container spacing={2} sx={{ mb: 3 }}>
              <Grid size={{ xs: 12, sm: 4 }}>
                <Box sx={{ p: 1.5, borderRadius: 1.5, background: 'rgba(219, 39, 119, 0.02)', border: '1px solid rgba(219, 39, 119, 0.06)' }}>
                  <Typography variant="caption" sx={{ color: '#94a3b8', fontFamily: 'var(--font-tech)', fontWeight: 700 }}>
                    MIN VALUE RECORDED
                  </Typography>
                   <Typography variant="h5" sx={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'text.primary' }}>
                    {minVal.toFixed(2)}
                  </Typography>
                </Box>
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <Box sx={{ p: 1.5, borderRadius: 1.5, background: 'rgba(255, 255, 255, 0.01)', border: '1px solid rgba(255, 255, 255, 0.03)' }}>
                  <Typography variant="caption" sx={{ color: '#94a3b8', fontFamily: 'var(--font-tech)', fontWeight: 700 }}>
                    AVERAGE MEAN
                  </Typography>
                  <Typography variant="h5" sx={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: '#db2777', textShadow: '0 0 5px rgba(219, 39, 119, 0.2)' }}>
                    {avgVal.toFixed(2)}
                  </Typography>
                </Box>
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <Box sx={{ p: 1.5, borderRadius: 1.5, background: 'rgba(22, 163, 74, 0.02)', border: '1px solid rgba(22, 163, 74, 0.06)' }}>
                  <Typography variant="caption" sx={{ color: '#94a3b8', fontFamily: 'var(--font-tech)', fontWeight: 700 }}>
                    MAX VALUE RECORDED
                  </Typography>
                  <Typography variant="h5" sx={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: '#16a34a' }}>
                    {maxVal.toFixed(2)}
                  </Typography>
                </Box>
              </Grid>
            </Grid>
          ) : (
            <Box sx={{ mb: 2, p: 2, borderRadius: 1.5, background: 'rgba(2, 132, 199, 0.03)', border: '1px solid rgba(2, 132, 199, 0.1)' }}>
              <Typography variant="body2" sx={{ color: '#0284c7', fontFamily: 'var(--font-tech)', fontWeight: 700 }}>
                ℹ️ TEXT READOUTS ONLY — PLOTTING AND VALUE HUD ARE INACTIVE FOR STR DATATYPE
              </Typography>
            </Box>
          )}

          {/* Chart Canvas or Data Table */}
          <Box sx={{ height: 320, mt: 1 }}>
            {!isStringTag ? (
              <Line data={chartData} options={chartOptions} />
            ) : (
              <Box sx={{ height: '100%', overflowY: 'auto', border: '1px solid rgba(255, 255, 255, 0.04)', borderRadius: 2, bgcolor: 'rgba(0,0,0,0.15)' }}>
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ bgcolor: '#0b0f19', color: '#94a3b8', fontWeight: 'bold', fontFamily: 'var(--font-tech)', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>Timestamp</TableCell>
                      <TableCell sx={{ bgcolor: '#0b0f19', color: '#94a3b8', fontWeight: 'bold', fontFamily: 'var(--font-tech)', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>String Readout Value</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {sortedPts.slice().reverse().map((p, idx) => (
                      <TableRow key={`str-row-${idx}`} hover>
                        <TableCell sx={{ color: '#cbd5e1', borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                          {new Date(p.timestamp).toLocaleString()}
                        </TableCell>
                        <TableCell sx={{ color: '#ffffff', fontFamily: 'var(--font-mono)', fontWeight: 600, borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                          {p.value}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            )}
          </Box>
        </Paper>
      </Grid>
    );
  });

  return (
    <Layout title={`Historical Log Analyzer`}>
      <Typography variant="body1" sx={{ color: '#94a3b8', fontSize: '1.05rem', fontFamily: 'var(--font-tech)', fontWeight: 600, mb: 4 }}>
        Retrieve, Aggregate, And Analyze Multi-Channel Telemetry Logs Across Specified Dates
      </Typography>

      <Paper className="glass-panel" sx={{ p: 3.5, mb: 4, borderRadius: 3, border: '1px solid rgba(255, 255, 255, 0.05)' }}>
        <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'center' }}>
          <FormControl sx={{ minWidth: 200 }}>
            <InputLabel id="tag-select-label" sx={{ color: '#475569' }}>Select Tag</InputLabel>
            <Select
              labelId="tag-select-label"
              value={selectedTag}
              label="Select Tag"
              onChange={e => setSelectedTag(e.target.value as string)}
              sx={{
                color: 'text.primary',
                '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255, 255, 255, 0.12)' }
              }}
            >
              <MenuItem value="ALL">All Tags</MenuItem>
              {tags.map(t => (
                <MenuItem key={t.tag_id} value={t.tag_id}>
                  {t.tag_name} ({t.tag_id})
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <TextField
            label="Start Date & Time"
            type="datetime-local"
            value={start}
            onChange={e => setStart(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{
              minWidth: 240,
              '& .MuiInputLabel-root': { color: '#475569' }
            }}
          />
          <TextField
            label="End Date & Time"
            type="datetime-local"
            value={end}
            onChange={e => setEnd(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{
              minWidth: 240,
              '& .MuiInputLabel-root': { color: '#475569' }
            }}
          />
          <Button
            variant="contained"
            color="primary"
            onClick={fetchHistory}
            disabled={loading}
            startIcon={<HistoryToggleOffIcon />}
            sx={{ px: 4, py: 1.6 }}
          >
            {loading ? 'Querying Database...' : 'Run Query'}
          </Button>
        </Box>
      </Paper>

      {records.length > 0 && (
        <Paper className="glass-panel" sx={{ p: 2, mb: 4, display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap', border: '1px solid rgba(2, 132, 199, 0.15)' }}>
          <Typography variant="body2" sx={{ color: '#94a3b8', fontFamily: 'var(--font-tech)', fontWeight: 700, mr: 'auto' }}>
            ⚡ EXPORT DATASET ({records.length} records):
          </Typography>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<DownloadIcon />}
            onClick={exportToJSON}
            sx={{ borderColor: 'rgba(2, 132, 199, 0.3)' }}
          >
            Export JSON
          </Button>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<DownloadIcon />}
            onClick={exportToCSV}
            sx={{ borderColor: 'rgba(2, 132, 199, 0.3)' }}
          >
            Export CSV
          </Button>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<DownloadIcon />}
            onClick={exportToExcel}
            sx={{ borderColor: 'rgba(2, 132, 199, 0.3)' }}
          >
            Export Excel (XLS)
          </Button>
        </Paper>
      )}

      {charts.length > 0 ? (
        <Grid container spacing={4}>
          {charts}
        </Grid>
      ) : (
        <Paper className="glass-panel" sx={{ p: 6, textAlign: 'center', borderRadius: 3 }}>
          <HistoryToggleOffIcon sx={{ fontSize: 50, color: 'rgba(0, 0, 0, 0.12)', mb: 2 }} />
          <Typography variant="body1" sx={{ color: '#94a3b8', fontFamily: 'var(--font-tech)', fontSize: '1.1rem', fontWeight: 600 }}>
            SELECT A QUERY DATE RANGE ABOVE AND CLICK 'RUN QUERY' TO PARSE HISTORICAL REGISTERS
          </Typography>
        </Paper>
      )}

      <Snackbar open={snack.open} autoHideDuration={4000} onClose={() => setSnack({ ...snack, open: false })}>
        <Alert severity={snack.severity} sx={{ width: '100%' }}>
          {snack.message}
        </Alert>
      </Snackbar>
    </Layout>
  );
}
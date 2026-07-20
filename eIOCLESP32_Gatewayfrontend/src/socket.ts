// src/socket.ts

import { io, Socket } from 'socket.io-client';
const SOCKET_URL = (import.meta.env && import.meta.env.VITE_SOCKET_URL) || 
                   'http://localhost:3000';

export const socket: Socket = io(SOCKET_URL, {
  transports: ['websocket'],
  reconnectionAttempts: 5,
});

export default socket;

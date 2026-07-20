# IOCL Industrial ESP32 Gateway & Monitoring Dashboard

This repository contains the complete industrial-grade IoT gateway system designed for **IOCL (Indian Oil Corporation Limited)**. The system collects data from field sensors using the Modbus protocol, reports telemetry over MQTT, stores records in a PostgreSQL database, and provides real-time monitoring and configuration via a React-based cyber-industrial dashboard.

---

## Table of Contents
1. [System Architecture](#1-system-architecture)
2. [Folder Structure](#2-folder-structure)
3. [Database Schema Detailed Reference](#3-database-schema-detailed-reference)
4. [Communication & MQTT Payload Specification](#4-communication--mqtt-payload-specification)
5. [Over-The-Air (OTA) Update Workflow & Nuances](#5-over-the-air-ota-update-workflow--nuances)
6. [API Endpoints Reference](#6-api-endpoints-reference)
7. [Socket.io Events Reference](#7-socketio-events-reference)
8. [ESP32 Firmware C++ Codebase Architecture](#8-esp32-firmware-c-codebase-architecture)
9. [Setting Up and Running the System](#9-setting-up-and-running-the-system)
10. [Troubleshooting, Gotchas & Developer Notes](#10-troubleshooting-gotchas--developer-notes)

---

## 1. System Architecture

The project consists of three primary layers working in unison:

```
┌────────────────────────────────┐
│   Field Devices / PLCs         │  ◄── Modbus RTU (Serial RS-485) / TCP (Ethernet/WiFi)
└──────────────┬─────────────────┘
               │
┌──────────────▼─────────────────┐
│   ESP32 Master Gateway         │  ◄── C++ / PlatformIO (LittleFS, ModbusMaster, PubSubClient)
└──────────────┬─────────────────┘
               │
               │ MQTT Telemetry & Inbound Commands (JSON over MQTT)
               │
┌──────────────▼─────────────────┐
│   MQTT Broker (Mosquitto/EMQX) │
└──────────────┬─────────────────┘
               │
               │ Telemetry Streams & Admin Actions
               │
┌──────────────▼─────────────────┐
│   Express.js Backend Service   │  ◄── Node.js / Socket.IO / pg-pool
└──────────┬──────────────┬──────┘
           │              │
           │ SQL Queries  │ Real-time WebSockets
           │              │
┌──────────▼─────┐  ┌─────▼──────────────┐
│  PostgreSQL    │  │  React Dashboard   │  ◄── Vite / Material UI v6 / Chart.js
│  Database      │  │  Web Application   │
└────────────────┘  └────────────────────┘
```

### A. ESP32 Firmware (`/esp32_master`)
Developed in C++ using **PlatformIO** (framework: Arduino) targeting the ESP32-S3.
* **Network Manager:** Handles network provisioning, shifting between DHCP and Static IP mode, and registering hostnames.
* **Modbus Poller:** Polling scheduler that queries configured tag registers from Modbus RTU (RS-485) and Modbus TCP devices at custom intervals.
* **Alarm Monitor:** Evaluates local alarm parameters (High/Low limits, deadbands) on the edge and fires instant alerts.
* **MQTT Manager:** Connects securely to the central broker. Publishes telemetries (`gateway/+/data`), heartbeats (`gateway/+/heartbeat`), and listens for configs and commands.
* **LittleFS File System:** Persists Wi-Fi network configurations (`/wifi.json`), broker endpoints (`/mqtt.json`), Modbus tags (`/config.json`), and alarm rules (`/alarms.json`) locally.

### B. Backend Service (`/backend`)
An Express.js Node.js application acting as the middleware and data logger.
* **MQTT Logger:** Listens to incoming MQTT topics, parses telemetry and alarm payloads, and writes logs directly to PostgreSQL.
* **REST APIs:** Exposes CRUD routes to manage gateways, devices (RTUs), tags, and alarm rules.
* **Socket.IO Integration:** Broadcasts inbound telemetry, alarms, and heartbeat metrics to active browser clients in real time.
* **Database Manager:** Provides automatic schema generation (`init.js`) and database seeding (`seed.js`).

### C. Frontend Console (`/eIOCLESP32_Gatewayfrontend`)
A responsive single-page application built on Vite, React, TypeScript, and Material UI v6.
* **Dashboard Cards:** Shows gateway connection statuses, local IPs, and firmware versions.
* **System Health Page:** Displays live gauge meters for CPU utilization, free RAM heap, board temperature, signal strength (RSSI), and throughput speed.
* **Remote Console:** Allows engineers to manage RTUs, tags, and alarm limits remotely.
* **System Settings:** Direct configuration interface for MQTT broker connections, static IP settings, and database retention policies.

---

## 2. Folder Structure

```
.
├── README.md                              # Main system overview
├── backend/                               # Express.js Backend Service
│   ├── src/
│   │   ├── db/
│   │   │   ├── db.js                      # pg-pool database client export
│   │   │   ├── init.js                    # Database tables initialization script
│   │   │   ├── schema.sql                 # Complete PostgreSQL schema
│   │   │   └── seed.js                    # Seeding initial users and gateway setups
│   │   ├── routes/
│   │   │   ├── auth.js                    # Login, JWT issuing, user routes
│   │   │   ├── events.js                  # Events audit logs & ACK / ACK All actions
│   │   │   ├── firmware.js                # Uploading and Pushing OTA binary files
│   │   │   └── gateways.js                # Gateway, RTU settings, tag management, reset triggers
│   │   └── index.js                       # Entry file (MQTT connection, Socket.io, Server initialization)
│   ├── uploads/
│   │   └── firmware/                      # Directory hosting uploaded firmware binaries
│   ├── package.json
│   └── .env.example                       # Example environment variables configurations
│
├── eIOCLESP32_Gatewayfrontend/            # React + TypeScript Frontend Client
│   ├── src/
│   │   ├── components/
│   │   │   ├── Layout.tsx                 # Core UI Wrapper (Sidebar, Appbar, styling)
│   │   │   └── ProtectedRoute.tsx         # JWT Guarded Component Routing
│   │   ├── pages/
│   │   │   ├── Dashboard.tsx              # Grid view of all gateways and summaries
│   │   │   ├── EventLogs.tsx              # Event log database audit with ACK controls
│   │   │   ├── FirmwareUpdates.tsx        # File upload panel and live OTA progress bar
│   │   │   ├── Login.tsx                  # Premium secure login portal
│   │   │   ├── SystemHealth.tsx           # Gauge meters, reboots, and real-time health graphs
│   │   │   ├── SystemSettings.tsx         # Configuration values settings page
│   │   │   └── UserManagement.tsx         # Role management dashboard
│   │   ├── socket.ts                      # Client Socket.io connection setup
│   │   ├── App.tsx                        # Router layout configuration
│   │   └── main.tsx                       # React DOM rendering
│   ├── package.json
│   └── vite.config.ts                     # Bundling & proxy settings
│
└── esp32_master/                          # PlatformIO C++ firmware project
    ├── data/                              # Initial static LittleFS JSON files
    │   ├── config.json                    # RTU Device configurations & Polling rates
    │   ├── alarms.json                    # Alarm rules configured for each Modbus Tag
    │   ├── wifi.json                      # Local WiFi details (Fallback credentials)
    │   └── mqtt.json                      # Broker connection endpoints
    ├── lib/                               # Local libraries
    ├── src/                               # C++ Application Source Code
    │   └── MasterGateway/
    │       ├── main.cpp                   # Main program setup, scheduler execution loop
    │       ├── Config.h                   # File System reading and settings loading
    │       ├── WiFiManager.h              # Network auto-connections (DHCP / Static IP)
    │       ├── NetworkManager.h           # Remote routing details & Local network status
    │       ├── TimeSync.h                 # NTP client handling for localized time synchronization
    │       ├── ModbusPoller.h             # Scheduler executing Modbus RTU / TCP polling
    │       ├── AlarmMonitor.h             # Edge alarm threshold evaluating logic
    │       ├── WebServer.h                # In-firmware recovery server (Captive Portal style)
    │       ├── MqttManager.h/.cpp         # Telemetry publishes, Heartbeats, Progress broadcasts
    │       └── MqttCommandHandler.h/.cpp  # Remote commands execution parser (OTA, config update, reset)
    └── platformio.ini                     # Project dependency profiles
```

---

## 3. Database Schema Detailed Reference

The database uses PostgreSQL. All tables are defined in [backend/src/db/schema.sql](file:///e:/IOCL/ESP32_Gateway/backend/src/db/schema.sql).

### Core Tables

#### `gateways`
Stores registered physical ESP32 gateway devices.
* `gateway_id` (TEXT, Primary Key): Unique alphanumeric string identifying the device.
* `name` (TEXT): Name of the gateway.
* `location` (TEXT): Industrial location.
* `status` (TEXT): Connection state (`online` / `offline`).
* `last_seen` (TIMESTAMP): Time of last received heartbeat packet.
* `ip_address` (TEXT): Dynamic or static IP allocated in the local network.
* `firmware_version` (TEXT): Firmware version tag reported by the gateway.

#### `rtus`
Represents remote terminal units or PLCs connected via Modbus.
* `gateway_id` (TEXT, Foreign Key -> `gateways`): Parent gateway routing commands.
* `slave_id` (INT): Modbus Unit Identifier (1-247).
* `name` (TEXT): Human readable device name.
* `protocol` (TEXT): Link mode (`RTU` or `TCP`).
* `ip_address` / `port`: Address configuration for Modbus TCP devices.
* `address`: RS-485 serial port descriptor (e.g. `/dev/ttyS1` or serial bus index) for Modbus RTU.
* `enabled` (BOOLEAN): Flag to enable/disable scanning for this device.
* `polling_interval` (INT): Default polling loop speed in ms.

#### `tags`
Specifies data registers to poll from the RTU devices.
* `gateway_id` (TEXT): Owner gateway.
* `slave_id` (INT): Target RTU device ID.
* `tag_id` (TEXT): Unique machine string (e.g. `tag_temp_1`).
* `tag_name` (TEXT): Description label (e.g. `Oil Temperature`).
* `address` (INT): 0-indexed register location.
* `datatype` (TEXT): Data translation protocol (`float`, `int16`, `uint32`, etc.).
* `scan_rate` (INT): Poll interval configuration in milliseconds.
* `unit` (TEXT): Measuring units representation (e.g. `°C`, `Bar`, `RPM`).
* `scaling_factor` (NUMERIC): Multiply factor applied to raw register values.
* `permission` (TEXT): Access control rules (`RO` - Read Only, `WO` - Write Only, `RW` - Read-Write).

#### `telemetry`
Aggregates time-series records of telemetry parameters polled from the Modbus tags.
* `timestamp` (TIMESTAMP): Log date.
* `gateway_id` (TEXT) & `tag_id` (TEXT): Identifier coordinates.
* `value` (NUMERIC): Transformed float value.

#### `alarm_rules`
Defines edge trigger threshold rules.
* `tag_id` (TEXT): Coordinates of target sensor tag.
* `high_limit` (NUMERIC): High limit violation value.
* `low_limit` (NUMERIC): Low limit violation value.
* `deadband` (NUMERIC): Trigger margin offset to prevent flutter alerts.
* `severity` (TEXT): Severity levels (`INFO`, `WARNING`, `CRITICAL`).

#### `alarms`
Stores historical alarm events triggered on limits violation.
* `gateway_id` (TEXT) & `tag_id` (TEXT): Coords of violation source.
* `severity` (TEXT): Violation level.
* `message` (TEXT): Text representation (e.g., `Oil Temperature exceeded 85.0°C`).

#### `events`
System auditing logs including user actions, config changes, and gateway connections.
* `gateway_id` (TEXT): Event coordinator.
* `event_type` (TEXT): Classification group (`alarm`, `mqtt_status`, `config_change`, `user_action`, `firmware`, `system`).
* `severity` (TEXT): Event level (`info`, `warning`, `critical`).
* `source` (TEXT): Origin initiator (`system`, `gateway`, `api`).
* `message` (TEXT): Clear text description of audit trace.
* `acknowledged` (BOOLEAN): Marked true to archive and remove the record from active screens.

#### `system_health`
Stores periodic hardware performance metrics.
* `gateway_id` (TEXT): Client gateway.
* `cpu_usage` (NUMERIC): Calculated core usage.
* `free_heap` (BIGINT): Microcontroller RAM space left free (Bytes).
* `wifi_rssi` (INT): WiFi signal strength.
* `uptime_s` (BIGINT): Uptime counters in seconds.
* `msg_rate` (NUMERIC): Output messages speed rate.
* `temperature` (NUMERIC): Core CPU chip temperature in °C.

---

## 4. Communication & MQTT Payload Specification

The ESP32 communicates with the backend via MQTT topics using serialized JSON formats.

### A. Heartbeat Topic
* **Topic:** `gateway/<gatewayId>/heartbeat`
* **Payload Format:**
```json
{
  "ip": "192.168.1.120",
  "fw": "1.0.4",
  "uptime": 134,
  "freeHeap": 184920,
  "cpu": 8.4,
  "rssi": -64,
  "temp": 42.5,
  "msgRate": 1.2
}
```

### B. Telemetry Topic
* **Topic:** `gateway/<gatewayId>/data`
* **Payload Format:**
```json
{
  "timestamp": 1718684200,
  "tags": [
    { "id": "tag_temp_1", "value": 78.4 },
    { "id": "tag_press_2", "value": 4.12 }
  ]
}
```

### C. Alarms Topic
* **Topic:** `gateway/<gatewayId>/alarm`
* **Payload Format:**
```json
{
  "timestamp": 1718684205,
  "tag_id": "tag_temp_1",
  "severity": "CRITICAL",
  "message": "Oil Temperature exceeded 85.0°C"
}
```

### D. OTA Progress Broadcast Topic
Used to update the user dashboard with live progress percentage as chunks flash to the memory partitions.
* **Topic:** `gateway/<gatewayId>/otaprogress`
* **Payload Format:**
```json
{
  "version": "1.0.4",
  "progress": 32
}
```

### E. Direct Inbound Commands (Backend -> Gateway)
* **Topic:** `gateway/<gatewayId>/command`
* **Direct command actions:**
  * **OTA Command:** Trigger OTA flash sequence.
    ```json
    {
      "command": "ota",
      "url": "http://192.168.1.50:3000/api/firmware/download/4",
      "version": "1.0.4"
    }
    ```
  * **Reset Command:** Reboot the hardware.
    ```json
    {
      "command": "reboot"
    }
    ```
  * **Config Configuration Command:** Force sync Modbus tags and Alarms parameters from backend.
    ```json
    {
      "command": "configure",
      "tags": [...],
      "alarms": [...]
    }
    ```

---

## 5. Over-The-Air (OTA) Update Workflow & Nuances

```mermaid
sequenceDiagram
    participant UI as React Dashboard
    participant Backend as Node.js Backend
    participant DB as PostgreSQL DB
    participant Broker as MQTT Broker
    participant Gateway as ESP32 Gateway

    UI->>Backend: 1. Choose .bin binary & enter version, click Upload
    Backend->>Backend: Write file to /uploads/firmware/
    Backend->>DB: Insert firmware_updates (status: 'pending')
    UI->>Backend: 2. Click "Push OTA"
    Backend->>Broker: 3. Publish MQTT command (gateway/<gatewayId>/command)
    Broker->>Gateway: Forward MQTT OTA command payload
    Gateway->>Backend: 4. Invoke HTTP GET request to download binary chunks
    Backend-->>Gateway: HTTP Response with binary stream
    loop OTA Progress
        Gateway->>Gateway: Write chunk to OTA-next flash partition
        Gateway->>Broker: Publish Progress percentage (gateway/<gatewayId>/otaprogress)
        Broker->>Backend: Forward progress metric
        Backend->>UI: Broadcast percentage via Socket.io
    end
    Gateway->>Gateway: 5. Verify image checksum, configure partition boot flag
    Gateway->>Gateway: 6. Trigger ESP.restart() (Hardware Reboot)
    Note over Gateway: Gateway reboots, boots into new code partition, resets uptime = 0
    Gateway->>Broker: 7. Heartbeat: fw="1.0.4", uptime=3s, status="online"
    Broker->>Backend: Forward heartbeat payload
    Backend->>DB: Update firmware_updates (status: 'applied', version matches data.fw)
    Backend->>DB: Log "Firmware updated to v1.0.4" event
    Backend->>UI: Broadcast new 'heartbeat' via Socket.io
    UI->>UI: Match data.uptime < 60, clear download banner, update dash details
```

### Critical Verification Nuances for Developers

1. **Premature Banner Clearing Sync Bug**: The gateway continues sending routine heartbeats during the initial download phase of the OTA update. To prevent these heartbeats from falsely clearing the frontend progress banner (thinking the gateway is still online with the old version), the frontend checks:
   * **Rule:** If the gateway comes back online but reporting the same version tag, the completion action is **only** triggered if `data.uptime` is less than `60` seconds (e.g. `data.uptime !== undefined && data.uptime < 60`).
   * **Why:** This ensures heartbeats with high uptimes from the pre-reboot state are ignored, and only reboots actually clear the interface cleanly.
2. **Captured-by-reference Lambda callback**: The Espressif `httpUpdate` library operates synchronously. The progress callback lambda captures internal trackers (`lastPct`) by reference (`&lastPct`). Capturing by value causes the tracking variables to lose their references upon internal function wrapping copies within the framework, resulting in progress logs getting stuck at `0%`.

---

## 6. API Endpoints Reference

All routes are prefixed with `/api` and require a JWT token in the `Authorization: Bearer <token>` header (except `/auth/login`).

### Auth Routes (`/api/auth`)
* `POST /login` — Authenticate and get JWT.
* `GET /me` — Retrieve active profile.

### Gateways Management (`/api/gateways`)
* `GET /` — List all gateways.
* `GET /:gatewayId` — Detailed configuration of a single gateway.
* `POST /:gatewayId/reset` — Publish MQTT restart command to the ESP32.
* `PUT /:gatewayId/settings` — Update Static IP / Network settings on a gateway.

### Firmware Updates (`/api/firmware`)
* `GET /:gatewayId` — List history of firmware uploads for the gateway.
* `POST /upload` — Upload `.bin` binary file and version string. Saves to `/uploads/firmware/` directory and writes PostgreSQL metadata record.
* `POST /:id/push` — Publish the MQTT `"ota"` command directing the target gateway to download the update.
* `DELETE /:id` — Delete the binary file from local disk and purge PostgreSQL metadata record.

### Event Logging Console (`/api/gateways/:gatewayId/events`)
* `GET /` — Retrieve unacknowledged logs (supports dynamic query filtering).
* `POST /:eventId/ack` — Mark a single event log as acknowledged (`acknowledged = true`).
* `POST /ack-all` — Mark all active events for this gateway as acknowledged.

---

## 7. Socket.io Events Reference

The backend exposes real-time updates to connected dashboard clients.

### Backend Outbound Events

#### `heartbeat`
Emitted every time a gateway sends an MQTT heartbeat message.
* **Payload structure:**
```json
{
  "gatewayId": "GW_IOCL_01",
  "status": "online",
  "ipAddress": "192.168.1.120",
  "firmwareVersion": "1.0.4",
  "uptime": 234,
  "cpu": 12.5,
  "freeHeap": 194850,
  "rssi": -62,
  "temp": 41.2,
  "msgRate": 1.4
}
```

#### `telemetry`
Real-time sensor logs streamed directly from Modbus registers.
* **Payload structure:**
```json
{
  "gatewayId": "GW_IOCL_01",
  "tagId": "tag_temp_1",
  "value": 78.4,
  "timestamp": "2026-06-18T10:52:00.000Z"
}
```

#### `alarm`
Fired when the edge evaluations detect threshold violations.
* **Payload structure:**
```json
{
  "gatewayId": "GW_IOCL_01",
  "tagId": "tag_temp_1",
  "severity": "CRITICAL",
  "message": "Oil Temperature exceeded 85.0°C"
}
```

#### `otaprogress`
Relays flashing updates from the ESP32 during binary streaming.
* **Payload structure:**
```json
{
  "gatewayId": "GW_IOCL_01",
  "version": "1.0.4",
  "progress": 45
}
```

---

## 8. ESP32 Firmware C++ Codebase Architecture

The microcontroller codebase resides in `/esp32_master/MasterGateway` and is designed using cooperative multitasking:

### Class & Module Responsibilities

1. **`main.cpp`**
   Main initialization thread. Boots the file system, reads configs, starts Modbus RTU polling immediately, and schedules connections in the background without blocking the boot process.
2. **`Config.h`**
   Initializes and mounts `LittleFS`. Performs parsing on `config.json` (Modbus tags), `alarms.json` (threshold rules), `wifi.json` (network connections), and `mqtt.json` (brokers details).
3. **`WiFiManager.h` & `NetworkManager.h`**
   Manages the ESP32 PHY connection state asynchronously (non-blocking). Supports static or DHCP configurations and handles auto-reconnections in the background without interrupting Modbus tasks.
4. **`TimeSync.h`**
   Fires NTP queries on startup to synchronize UTC and local time indices for telemetry logs timestamps.
5. **`ModbusPoller.h`**
   Schedules and queries sensor registers over physical RS-485 interfaces (via `ModbusMaster` library) or Ethernet TCP stacks. It translates raw register indices back into floating/integer parameters.
6. **`AlarmMonitor.h`**
   Takes parsed sensor values, executes edge trigger logic matching rules defined in `alarms.json`, and handles alarms publication back to the central server.
7. **`MqttManager` & `MqttCommandHandler`**
   Builds non-blocking MQTT connection wrappers. Automatically queues telemetry and alarm payloads to flash memory (`/telemetry_queue.txt` in LittleFS) when offline, and flushes the queue first upon successful connection.

---

## 9. Setting Up and Running the System

### Prerequisites
* **Node.js** (v18 or higher)
* **PostgreSQL** database instance
* **MQTT Broker** (e.g., Eclipse Mosquitto or EMQX)
* **PlatformIO CLI / VS Code IDE extension** (for compiling ESP32 code)

---

### Step 1: Database Setup
1. Create a PostgreSQL database named `esp32_gateway`.
2. Configure credentials in your environment.

---

### Step 2: Backend Setup
1. Navigate to the backend directory:
   ```bash
   cd backend
   ```
2. Install npm dependencies:
   ```bash
   npm install
   ```
3. Create a `.env` file in the backend root:
   ```env
   PORT=3000
   DATABASE_URL=postgres://postgres:password@localhost:5432/esp32_gateway
   MQTT_BROKER_URL=mqtt://localhost:1883
   BACKEND_HOST=http://localhost:3000
   ```
   > [!IMPORTANT]
   > If your database password contains special characters like `@` (e.g., `Admin@123`), you **must** URL-encode them (e.g. `@` becomes `%40`, giving `Admin%40123`) to prevent the PostgreSQL connection string parser from failing.
4. Initialize the database schema:
   ```bash
   node src/db/init.js
   ```
5. Seed initial config profiles and administrator users:
   ```bash
   node src/db/seed.js
   ```
6. Start the server daemon:
   ```bash
   node src/index.js
   ```

---

### Step 3: Frontend Setup
1. Navigate to the frontend directory:
   ```bash
   cd eIOCLESP32_Gatewayfrontend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create a `.env` file in the frontend root:
   ```env
   VITE_API_BASE=http://localhost:3000/api
   VITE_API_URL=http://localhost:3000
   ```
4. Start the Vite server:
   ```bash
   npm run dev
   ```
5. Build production bundle assets:
   ```bash
   npm run build
   ```

---

### Step 4: Compiling & Flashing the Gateway Firmware

#### Option A: Using PlatformIO (VS Code)
1. Open the `/esp32_master` folder in VS Code with the PlatformIO extension loaded.
2. Configure your Wi-Fi SSID/Password in [WiFiManager.h](file:///e:/IOCL/ESP32_Gateway/esp32_master/MasterGateway/WiFiManager.h) (Lines 27-28).
3. Set your MQTT server IP in [MqttConfig.cpp](file:///e:/IOCL/ESP32_Gateway/esp32_master/MasterGateway/MqttConfig.cpp).
4. Run `pio run` to compile.
5. Upload the firmware using `pio run -t upload`.
6. Upload the filesystem contents using `pio run -t uploadfs` (uploads configuration JSONs to the LittleFS partition).
7. Open the serial terminal using `pio device monitor --baud 115200`.

#### Option B: Using the Arduino IDE
1. Open the Arduino IDE.
2. Go to **File ➔ Open** and select [MasterGateway.ino](file:///e:/IOCL/ESP32_Gateway/esp32_master/MasterGateway/MasterGateway.ino). It will load the header and source files in separate tabs.
3. Go to **Tools ➔ Board** and select `ESP32S3 Dev Module`.
4. Go to **Tools ➔ USB CDC On Boot** and set it to **Enabled** (required for serial monitor output on ESP32-S3).
5. Select the COM port corresponding to your gateway.
6. Verify and upload the code.

---

## 10. Troubleshooting, Gotchas & Developer Notes

### 1. OTA Live Progress Stuck at 0%
* **Symtoms:** The OTA progress bar shows `0%` and doesn't update, despite the update finishing and the gateway restarting successfully.
* **Explanation:** The ESP32 `httpUpdate` library passes functional arguments by value, copying the lambda instance. If local tracking counters like `lastPct` are captured by value, their changes inside the update process are lost.
* **Solution:** Always capture tracking coordinates by reference (`&lastPct`) in the progress handler lambda signature inside [MqttCommandHandler.cpp](file:///e:/IOCL/ESP32_Gateway/esp32_master/MasterGateway/MqttCommandHandler.cpp).

### 2. Routine Heartbeats Clears OTA Progress Banner
* **Symptoms:** OTA download is triggered, progress bar goes up, but then suddenly jumps back to "Not Downloading" or disappears before the gateway actually finishes flashing and reboots.
* **Explanation:** While downloading the firmware file, the ESP32 still fires regular heartbeats. The frontend detects the gateway is online and closes the download screen.
* **Solution:** Verify `uptime < 60` on the incoming status payload in the Socket.io `heartbeat` callback in [FirmwareUpdates.tsx](file:///e:/IOCL/ESP32_Gateway/eIOCLESP32_Gatewayfrontend/src/pages/FirmwareUpdates.tsx). An uptime less than 60 seconds ensures the gateway has physically restarted and is booting into the new firmware.

### 3. Infinite Reconnection Loops in Frontend Socket.io
* **Symptoms:** React component keeps refreshing and the websocket connection drops and reconnects constantly whenever the OTA progress bar increases.
* **Explanation:** Registering socket listeners directly in `useEffect` with state variables in the dependencies array forces the socket to re-establish connections on every state update.
* **Solution:** Track variables using React Refs (e.g. `otaInProgressRef = useRef(otaInProgress)`) inside the socket callbacks to decouple state-rendering variables from connection hooks.

### 4. LittleFS Space Limits
* **Gotcha:** If uploading custom HTML configuration portals inside `data/` folder, remember that the ESP32 partition scheme allocates 1.5MB to LittleFS. Keep configs and diagnostic web files lightweight, and avoid storing large files on the edge.

### 5. Zero Data-Loss Offline Queuing System
* **Gotcha:** When credentials (database, MQTT, Wi-Fi) or network settings are modified, the gateway continues to poll Modbus registers from remote RTUs. Telemetry is queued to flash storage (`/telemetry_queue.txt` in LittleFS) during the offline connection transition.
* **Storage Limit:** To prevent filesystem storage overflow, the queue is restricted to a maximum size of 150KB (approx. 1200 messages). Exceeding this limit automatically rotates/evicts the oldest 200 messages.
* **Flush Order:** Once credentials are successfully updated and connection is re-established, the gateway prioritizes sending the buffered queue entries before transmitting live telemetries.

### 6. VajraVolt ESP32-S3 Hardware Pin Mapping & RS-485 Select
* **Hardware:** The Master board uses the **VajraVolt ESP32-S3 (VVM701)**. This board features an onboard isolated RS-485 transceiver.
* **Jumper Configuration:** You **must** select **RS485 mode** using the hardware jumper selectors on the VajraVolt board. If the jumpers are incorrect, the transceiver stays disconnected from the ESP32 pins.
* **Pin Map:**
  * **Modbus RTU (Serial1)**: RX = GPIO 2, TX = GPIO 1, DE/RE Enable = GPIO 4.
  * **Gilbarco Dispenser (Serial2)**: RX = GPIO 16, TX = GPIO 17, DE/RE Enable = GPIO 4.
  * **Slave Board**: RX = GPIO 2, TX = GPIO 1, DE/RE Enable = GPIO 4.

### 7. Clearing PlatformIO Cache After File Refactoring
* **Problem:** Switching from `main.cpp` to `MasterGateway.ino` or renaming folders can cause linker errors like `ld.exe: reopening ... No such file or directory` or `Error 1`.
* **Solution:** Run the clean target in the terminal to purge the build cache before building again:
  ```bash
  pio run -t clean
  ```

### 8. Diagnostic Raw Hex Logging
* **Feature:** A custom C++ `LoggingStream` decorator class wraps the hardware serial port.
* **Console Logs:** This intercepts the communication between the gateway and the Modbus library, printing full byte-level HEX frames directly to the Serial monitor (e.g. `📤 [Modbus TX Frame]: ...` and `📥 [Modbus RX Frame]: ...`) for easy physical wiring and bus troubleshooting.


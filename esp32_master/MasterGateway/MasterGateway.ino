// MasterGateway.ino
// ESP32 PTS Gateway — Main entry point
// Architecture: WiFi → MQTT → Modbus polling + Alarm evaluation + OTA + NetworkManager

#include <Arduino.h>
#include "NetworkManager.h"   // Static IP / DHCP manager (must come before WiFiManager)
#include "WiFiManager.h"
#include "MqttManager.h"
#include "Config.h"
#include "ModbusPoller.h"     // Includes AlarmMonitor internally
#include "WebServer.h"
#include "AlarmMonitor.h"
#include "DisplayManager.h"

// ─────────────────────────────────────────────────────────────────────────────
// Global objects
// ─────────────────────────────────────────────────────────────────────────────
GatewayConfig  gConfig;
NetworkManager netMgr;
WiFiManager    wifiMgr;
MqttManager    mqttMgr;
ModbusPoller   poller;
AlarmMonitor   alarmMon;
DisplayManager displayMgr;

// ─── Web server instances ─────────────────────────────────────────────────────
AsyncWebServer    server(80);
AsyncEventSource  events("/events");

// ─── Global flags (set by MqttCommandHandler) ────────────────────────────────
bool g_reloadAlarms  = false;  // Reload alarm rules from /alarms.json
bool g_reloadNetwork = false;  // Reboot to apply new network config

// ─── Timing ───────────────────────────────────────────────────────────────────
unsigned long lastHeartbeat = 0;
const unsigned long HEARTBEAT_INTERVAL = 5000; // ms

// ─────────────────────────────────────────────────────────────────────────────
// setup()
// ─────────────────────────────────────────────────────────────────────────────
void setup() {
    Serial.begin(115200);
    delay(200);
    Serial.println(F("\n\n════════════════════════════════════════════"));
    Serial.println(F("   IOCL ESP32 PTS Gateway  —  Booting..."));
    Serial.println(F("════════════════════════════════════════════"));

    // ── LittleFS ──────────────────────────────────────────────────────────────
    if (!LittleFS.begin(true)) {
        Serial.println(F("❌ LittleFS mount failed — using compiled-in defaults"));
    } else {
        Serial.println(F("✅ LittleFS mounted"));
        loadGatewayIdConfig();
        loadMqttConfig();
        loadVersionConfig();
        mqttMgr.setGatewayId(GATEWAY_ID);
    }

    // ── Display UI ────────────────────────────────────────────────────────────
    displayMgr.begin(&poller, &wifiMgr, &mqttMgr);

    // ── Network config (DHCP / Static IP) ────────────────────────────────────
    netMgr.begin();                // Load /network.json if present
    netMgr.applyToWiFi();         // Configure WiFi stack before connecting

    // ── WiFi ──────────────────────────────────────────────────────────────────
    wifiMgr.begin();

    // ── Tag configuration ─────────────────────────────────────────────────────
    if (!loadConfig(gConfig)) {
        Serial.println(F("⚙️  No tag config found — will request from backend after MQTT"));
    } else {
        Serial.println(F("✅ Tag config loaded from LittleFS"));
    }

    // ── Alarm rules ───────────────────────────────────────────────────────────
    if (alarmMon.loadRules()) {
        Serial.printf("✅ AlarmMonitor: %d rule(s) loaded\n", (int)alarmMon.rules().size());
    } else {
        Serial.println(F("⚠️  No alarm rules — monitoring disabled until backend pushes rules"));
    }

    // ── Start Modbus poller (with alarm monitor wired in) ─────────────────────
    if (!gConfig.tags.empty()) {
        poller.begin(gConfig, mqttMgr, &alarmMon);
        Serial.printf("🚀 Modbus poller started: %d tag(s)\n", (int)gConfig.tags.size());
    }

    // ── HTTP API + SSE server ─────────────────────────────────────────────────
    initWebServer();
    Serial.println(F("🌐 HTTP API server started on port 80"));

    // ── MQTT: register config-received callback ───────────────────────────────
    mqttMgr.onConfigReceived([](const String& json) {
        Serial.println(F("📥 New tag config received via MQTT"));
        if (parseConfig(json, gConfig)) {
            saveConfig(gConfig);
            // Re-start poller with updated tags AND keep alarm monitor wired
            poller.begin(gConfig, mqttMgr, &alarmMon);
            Serial.println(F("🚀 Poller reloaded with new tag configuration"));
        }
    });

    // ── MQTT connect ──────────────────────────────────────────────────────────
    mqttMgr.begin();

    Serial.println(F("════════════════════════════════════════════"));
    Serial.printf("   Gateway ID : %s\n", GATEWAY_ID);
    Serial.printf("   IP Address : %s\n", WiFi.localIP().toString().c_str());
    Serial.printf("   Alarm rules: %d\n", (int)alarmMon.rules().size());
    Serial.printf("   Tags       : %d\n", (int)gConfig.tags.size());
    Serial.println(F("════════════════════════════════════════════\n"));
}

// ─────────────────────────────────────────────────────────────────────────────
// loop()
// ─────────────────────────────────────────────────────────────────────────────
void loop() {
    // ── TFT display & Touch interface ────────────────────────────────────────
    displayMgr.handle();

    // ── Keep WiFi alive ───────────────────────────────────────────────────────
    wifiMgr.handle();

    // ── MQTT keep-alive + inbound message dispatch ────────────────────────────
    mqttMgr.handle();

    // ── Modbus polling (non-blocking, per-tag scan rates, alarm evaluation) ───
    poller.handle();

    // ── Hot-reload alarm rules ────────────────────────────────────────────────
    if (g_reloadAlarms) {
        g_reloadAlarms = false;
        if (alarmMon.loadRules()) {
            Serial.printf("✅ Alarm rules hot-reloaded: %d rule(s)\n",
                          (int)alarmMon.rules().size());
            // Re-inject the updated monitor into poller (pointer is the same object,
            // but setAlarmMonitor() ensures poller sees the refreshed state)
            poller.setAlarmMonitor(&alarmMon);
        }
    }

    // ── Reboot to apply network config changes ────────────────────────────────
    if (g_reloadNetwork) {
        g_reloadNetwork = false;
        Serial.println(F("🔄 Rebooting to apply new network configuration in 2s..."));
        delay(2000);
        ESP.restart();
    }

    // ── Heartbeat (CPU, temp, RSSI, msg rate, uptime) ────────────────────────
    unsigned long now = millis();
    if (now - lastHeartbeat >= HEARTBEAT_INTERVAL) {
        lastHeartbeat = now;
        mqttMgr.publishHeartbeat();
    }
}

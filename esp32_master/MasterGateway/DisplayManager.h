#ifndef DISPLAY_MANAGER_H
#define DISPLAY_MANAGER_H

#include <Arduino.h>
#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ILI9341.h>
#include <WiFi.h>

#include "ModbusPoller.h"
#include "WiFiManager.h"
#include "MqttManager.h"
#include "MqttConfig.h"
#include "Config.h"

#define TFT_CS   14
#define TFT_DC   10
#define TFT_RST   9

// Declare global display object
inline Adafruit_ILI9341 tft(TFT_CS, TFT_DC, TFT_RST);

class DisplayManager {
public:
    DisplayManager() 
        : _lastRefreshTime(0), _pulseState(false)
    {}

    void begin(ModbusPoller* poller, WiFiManager* wifiMgr, MqttManager* mqttMgr) {
        _poller  = poller;
        _wifiMgr = wifiMgr;
        _mqttMgr = mqttMgr;

        tft.begin();
        tft.setRotation(1); // 1 = Landscape (320x240)
        
        tft.fillScreen(COLOR_BG);
        drawMainScreen(true);
    }

    void handle() {
        unsigned long now = millis();
        // Periodically refresh status updates on the main screen
        if (now - _lastRefreshTime >= 1000) {
            _lastRefreshTime = now;
            drawMainScreen(false); // Update dynamic metrics only
        }
    }

private:
    unsigned long _lastRefreshTime;
    bool          _pulseState;

    ModbusPoller* _poller = nullptr;
    WiFiManager*  _wifiMgr = nullptr;
    MqttManager*  _mqttMgr = nullptr;

    // Color definitions for modern tech-like aesthetic (Cyberpunk/Dark Mode)
    const uint16_t COLOR_BG         = 0x0821; // Deep Slate/Black background
    const uint16_t COLOR_CARD_BG    = 0x18C3; // Dark Graphite cards
    const uint16_t COLOR_BORDER     = 0x2B2F; // Muted steel border
    const uint16_t COLOR_ACCENT     = 0x07FF; // Tech Cyan Accent (glowing)
    const uint16_t COLOR_TEXT       = 0xFFFF; // Bright White Text
    const uint16_t COLOR_TEXT_MUTED = 0x8410; // Steel Gray labels
    const uint16_t COLOR_GREEN      = 0x27F4; // Vibrant Emerald Green
    const uint16_t COLOR_RED        = 0xF18C; // Soft Coral Red
    const uint16_t COLOR_YELLOW     = 0xFED0; // Amber Yellow

    void drawWifiSignal(int16_t x, int16_t y, int32_t rssi) {
        // Clear background for the signal area (15px wide, 12px high)
        tft.fillRect(x, y - 12, 15, 12, COLOR_CARD_BG);
        
        int bars = 0;
        if (rssi > 0) rssi = -100; // safety clamp
        int pct = wifiRSSIQuality(rssi);
        if (pct >= 90)      bars = 4;
        else if (pct >= 65) bars = 3;
        else if (pct >= 35) bars = 2;
        else if (pct > 0)   bars = 1;
        
        uint16_t activeColor = (bars >= 3) ? COLOR_GREEN : ((bars == 2) ? COLOR_YELLOW : COLOR_RED);
        
        for (int i = 0; i < 4; i++) {
            uint16_t color = (i < bars) ? activeColor : COLOR_BORDER;
            // Draw 4 bars of increasing heights (3px, 6px, 9px, 12px), width 3px, gap 1px
            tft.fillRect(x + (i * 4), y - (i * 3) - 3, 3, (i * 3) + 3, color);
        }
    }

    int wifiRSSIQuality(int32_t rssi) {
        if (rssi <= -100) return 0;
        if (rssi >= -50) return 100;
        return 2 * (rssi + 100);
    }

    void drawProgressBar(int16_t x, int16_t y, int16_t w, int16_t h, float pct, uint16_t color) {
        if (pct < 0.0f) pct = 0.0f;
        if (pct > 1.0f) pct = 1.0f;
        
        // Background track
        tft.fillRect(x, y, w, h, COLOR_BG);
        
        // Active fill
        int fillW = (int)(pct * w);
        if (fillW > 0) {
            tft.fillRect(x, y, fillW, h, color);
        }
    }

    // Dynamic color helper functions for metrics
    uint16_t getRssiColor(int32_t rssi) {
        if (rssi > 0) rssi = -100;
        int pct = wifiRSSIQuality(rssi);
        if (pct >= 65) return COLOR_GREEN;
        if (pct >= 35) return COLOR_YELLOW;
        return COLOR_RED;
    }

    uint16_t getPollsColor(size_t reading, size_t configured) {
        if (configured == 0) return COLOR_RED;
        if (reading == configured) return COLOR_GREEN;
        if (reading > 0) return COLOR_YELLOW;
        return COLOR_RED;
    }

    uint16_t getHeapColor(uint32_t heapKb) {
        if (heapKb > 150) return COLOR_GREEN;
        if (heapKb > 80) return COLOR_YELLOW;
        return COLOR_RED;
    }

    uint16_t getTempColor(float temp) {
        if (temp < 50.0f) return COLOR_GREEN;
        if (temp < 70.0f) return COLOR_YELLOW;
        return COLOR_RED;
    }

    void drawHeader(const String& title, bool wifiOk, int32_t wifiRssi, bool mqttOk, bool fullRedraw) {
        if (fullRedraw) {
            tft.fillRect(0, 0, 320, 32, COLOR_CARD_BG);
            tft.setTextColor(COLOR_TEXT);
            tft.setTextSize(2);
            tft.setCursor(14, 8);
            tft.print(title);
            tft.drawFastHLine(0, 32, 320, COLOR_ACCENT);
        }
        
        // Heartbeat dot (glowing pulse)
        tft.fillCircle(240, 16, 4, _pulseState ? COLOR_GREEN : COLOR_BORDER);
        _pulseState = !_pulseState;
        
        // WiFi Signal icon
        drawWifiSignal(252, 22, wifiOk ? wifiRssi : -100);
        
        // MQTT status circle + "MQ" label
        tft.fillCircle(278, 16, 4, mqttOk ? COLOR_GREEN : COLOR_RED);
        tft.setCursor(287, 13);
        tft.setTextSize(1);
        tft.setTextColor(mqttOk ? COLOR_GREEN : COLOR_RED, COLOR_CARD_BG);
        tft.print("MQ");
    }

    void drawMainScreen(bool forceRedraw) {
        // Gather Dynamic Data Metrics
        bool wifiOk = (WiFi.status() == WL_CONNECTED);
        String wifiSsid = wifiOk ? WiFi.SSID() : "Disconnected";
        int32_t wifiRssi = wifiOk ? WiFi.RSSI() : 0;
        String wifiIp = wifiOk ? WiFi.localIP().toString() : "0.0.0.0";

        bool mqttOk = _mqttMgr ? _mqttMgr->isConnected() : false;
        String mqttStatusStr = mqttOk ? "Connected" : "Disconnected";

        size_t tagsConfigured = _poller ? _poller->getConfiguredTagCount() : 0;
        size_t tagsReading = _poller ? _poller->getReadingTagCount() : 0;

        uint32_t freeHeapKb = ESP.getFreeHeap() / 1024;
        uint32_t uptimeSec = millis() / 1000;
        
        float cpuTemp = temperatureRead();
        if (isnan(cpuTemp) || cpuTemp < 0.0 || cpuTemp > 120.0) {
            cpuTemp = 42.5;
        }

        if (forceRedraw) {
            tft.fillScreen(COLOR_BG);
            drawHeader("GATEWAY: " + String(GATEWAY_ID), wifiOk, wifiRssi, mqttOk, true);

            // Left Card: Network Info (expanded height) with rounded corners
            tft.fillRoundRect(8, 42, 148, 188, 6, COLOR_CARD_BG);
            tft.drawRoundRect(8, 42, 148, 188, 6, COLOR_BORDER);

            // Right Card: Modbus & System Info (expanded height) with rounded corners
            tft.fillRoundRect(164, 42, 148, 188, 6, COLOR_CARD_BG);
            tft.drawRoundRect(164, 42, 148, 188, 6, COLOR_BORDER);
        } else {
            // Update heartbeat pulse and signal indicator in header without full refresh
            drawHeader("GATEWAY: " + String(GATEWAY_ID), wifiOk, wifiRssi, mqttOk, false);
        }

        tft.setTextSize(1);

        // Network Panel (Left Card)
        if (forceRedraw) {
            // Draw vertical cyan accent line next to the header
            tft.fillRect(14, 52, 3, 10, COLOR_ACCENT);
            tft.setTextColor(COLOR_TEXT, COLOR_CARD_BG);
            tft.setCursor(22, 53); tft.print("NETWORK STATE");
            tft.drawFastHLine(14, 66, 136, COLOR_BORDER);
        }

        // Row 1 (WIFI)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(14, 75); tft.print("WIFI:");
        tft.setTextColor(wifiOk ? COLOR_GREEN : COLOR_RED, COLOR_CARD_BG);
        tft.setCursor(52, 75); tft.printf("%-15s", wifiOk ? "Connected" : "Offline");

        // Row 2 (SSID)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(14, 92); tft.print("SSID:");
        tft.setTextColor(COLOR_ACCENT, COLOR_CARD_BG); // Soft Cyan for SSID
        tft.setCursor(50, 92); tft.printf("%-13s", wifiSsid.substring(0, 10).c_str());

        // Row 3 (RSSI)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(14, 109); tft.print("RSSI:");
        tft.setTextColor(getRssiColor(wifiRssi), COLOR_CARD_BG); // Dynamic RSSI Color
        tft.setCursor(50, 109); tft.printf("%-4d dBm", wifiRssi);

        // Row 4 (IP)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(14, 126); tft.print("IP:");
        tft.setTextColor(COLOR_TEXT, COLOR_CARD_BG);
        tft.setCursor(36, 126); tft.printf("%-15s", wifiIp.c_str());

        if (forceRedraw) {
            tft.drawFastHLine(14, 142, 136, COLOR_BORDER);
        }

        // Row 5 (MQTT)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(14, 152); tft.print("MQTT:");
        tft.setTextColor(mqttOk ? COLOR_GREEN : COLOR_RED, COLOR_CARD_BG);
        tft.setCursor(52, 152); tft.printf("%-15s", mqttStatusStr.c_str());

        // Row 6 (Broker)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(14, 169); tft.print("Broker:");
        tft.setTextColor(COLOR_TEXT, COLOR_CARD_BG);
        tft.setCursor(62, 169); tft.printf("%-11s", MQTT_BROKER);

        // Row 7 (Port)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(14, 186); tft.print("Port:");
        tft.setTextColor(COLOR_TEXT, COLOR_CARD_BG);
        tft.setCursor(50, 186); tft.printf("%-5u", MQTT_PORT);

        // System Panel (Right Card)
        if (forceRedraw) {
            // Draw vertical cyan accent line
            tft.fillRect(170, 52, 3, 10, COLOR_ACCENT);
            tft.setTextColor(COLOR_TEXT, COLOR_CARD_BG);
            tft.setCursor(178, 53); tft.print("SYSTEM HEALTH");
            tft.drawFastHLine(170, 66, 136, COLOR_BORDER);
        }

        // Row 1 (REGISTERS)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(170, 73); tft.print("REGISTERS:");
        tft.setTextColor(COLOR_TEXT, COLOR_CARD_BG);
        tft.setCursor(236, 73); tft.printf("%-4u", (unsigned)tagsConfigured);

        // Row 2 (POLLS)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(170, 90); tft.print("POLLS:");
        uint16_t pollColor = getPollsColor(tagsReading, tagsConfigured);
        tft.setTextColor(pollColor, COLOR_CARD_BG); // Dynamic Polls Color
        tft.setCursor(212, 90); tft.printf("%u/%u      ", (unsigned)tagsReading, (unsigned)tagsConfigured);

        // Polls Progress Bar
        float pollPct = tagsConfigured > 0 ? (float)tagsReading / (float)tagsConfigured : 0.0f;
        drawProgressBar(170, 102, 126, 4, pollPct, pollColor);

        if (forceRedraw) {
            tft.drawFastHLine(170, 116, 136, COLOR_BORDER);
        }

        // Row 3 (Heap)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(170, 126); tft.print("Heap:");
        uint16_t heapColor = getHeapColor(freeHeapKb);
        tft.setTextColor(heapColor, COLOR_CARD_BG); // Dynamic Heap Color
        tft.setCursor(206, 126); tft.printf("%-4u KB", freeHeapKb);

        // Heap Progress Bar
        float heapPct = (float)freeHeapKb / 320.0f;
        drawProgressBar(170, 138, 126, 4, heapPct, heapColor);

        // Row 4 (Temp)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(170, 152); tft.print("Temp:");
        tft.setTextColor(getTempColor(cpuTemp), COLOR_CARD_BG); // Dynamic Temp Color
        tft.setCursor(206, 152); tft.printf("%-4.1f C", cpuTemp);

        // Row 5 (Uptime)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(170, 169); tft.print("Uptime:");
        tft.setTextColor(COLOR_TEXT, COLOR_CARD_BG);
        tft.setCursor(224, 169); tft.printf("%-5u s", uptimeSec);

        // Row 6 (Fw)
        tft.setTextColor(COLOR_TEXT_MUTED, COLOR_CARD_BG);
        tft.setCursor(170, 186); tft.print("Fw:");
        tft.setTextColor(COLOR_ACCENT, COLOR_CARD_BG); // Soft Cyan for Fw version
        tft.setCursor(194, 186); tft.printf("%-10s", FIRMWARE_VERSION);
    }
};

#endif // DISPLAY_MANAGER_H

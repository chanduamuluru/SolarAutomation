// NetworkManager.h — Static IP / DHCP network configuration manager for ESP32 PTS Gateway
//
// Loads network settings from LittleFS (/network.json) on boot.
// Supports two IP modes:
//   - DHCP  : standard automatic addressing (default)
//   - STATIC: fixed IP / subnet / gateway / DNS configured from file or MQTT command
//
// Usage:
//   NetworkManager netMgr;
//   netMgr.begin();          // call before WiFi.begin()
//   netMgr.applyToWiFi();    // call after WiFi credentials loaded, before WiFi.begin()
//   netMgr.printInfo();      // call after connected to show address info
//   netMgr.saveConfig(json); // call from MqttCommandHandler on "setnetwork" command

#pragma once
#ifndef NETWORK_MANAGER_H
#define NETWORK_MANAGER_H

#include <Arduino.h>
#include <WiFi.h>
#include <LittleFS.h>
#include <ArduinoJson.h>

// ─────────────────────────────────────────────────────────────────────────────
// Network configuration structure
// ─────────────────────────────────────────────────────────────────────────────
struct NetworkConfig {
    enum class IPMode { DHCP, STATIC } ipMode = IPMode::DHCP;

    // Static IP settings (only used when ipMode == STATIC)
    String staticIP    = "";
    String subnetMask  = "255.255.255.0";
    String gatewayIP   = "";
    String primaryDNS  = "8.8.8.8";
    String secondaryDNS= "8.8.4.4";

    // Hostname for mDNS / DHCP registration
    String hostname    = "esp32-gateway";

    // NTP server
    String ntpServer   = "pool.ntp.org";

    bool isValid() const {
        if (ipMode == IPMode::STATIC) {
            return staticIP.length() > 0 && gatewayIP.length() > 0;
        }
        return true;
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// NetworkManager class
// ─────────────────────────────────────────────────────────────────────────────
class NetworkManager {
public:
    NetworkManager() = default;

    // ── Load config from LittleFS. Call before WiFi.begin(). ─────────────────
    bool begin() {
        if (!loadConfig()) {
            Serial.println("⚠️  NetworkManager: No /network.json — defaulting to DHCP");
            _cfg = NetworkConfig{};  // Reset to DHCP defaults
            return false;
        }
        return true;
    }

    // ── Apply network config to WiFi stack. Call before WiFi.begin(). ────────
    // Returns true if static IP was configured, false for DHCP.
    bool applyToWiFi() {
        // Always set hostname first
        WiFi.setHostname(_cfg.hostname.c_str());

        if (_cfg.ipMode == NetworkConfig::IPMode::STATIC && _cfg.isValid()) {
            IPAddress ip, subnet, gw, dns1, dns2;
            if (!ip.fromString(_cfg.staticIP) || !subnet.fromString(_cfg.subnetMask) ||
                !gw.fromString(_cfg.gatewayIP)) {
                Serial.println("❌ NetworkManager: Invalid static IP config — falling back to DHCP");
                return false;
            }
            dns1.fromString(_cfg.primaryDNS);
            dns2.fromString(_cfg.secondaryDNS);

            if (!WiFi.config(ip, gw, subnet, dns1, dns2)) {
                Serial.println("❌ NetworkManager: WiFi.config() failed — falling back to DHCP");
                return false;
            }
            Serial.printf("📌 Static IP configured: %s / %s via %s\n",
                          _cfg.staticIP.c_str(), _cfg.subnetMask.c_str(), _cfg.gatewayIP.c_str());
            return true;
        }

        // DHCP mode: reset any previous static config
        WiFi.config(INADDR_NONE, INADDR_NONE, INADDR_NONE);
        Serial.println("📡 NetworkManager: DHCP mode active");
        return false;
    }

    // ── Print IP info after WiFi connects ────────────────────────────────────
    void printInfo() const {
        Serial.printf("🌐 IP Address  : %s\n", WiFi.localIP().toString().c_str());
        Serial.printf("🌐 Subnet Mask : %s\n", WiFi.subnetMask().toString().c_str());
        Serial.printf("🌐 Gateway     : %s\n", WiFi.gatewayIP().toString().c_str());
        Serial.printf("🌐 DNS Server  : %s\n", WiFi.dnsIP().toString().c_str());
        Serial.printf("🌐 Hostname    : %s\n", WiFi.getHostname());
        Serial.printf("🌐 Mode        : %s\n",
            _cfg.ipMode == NetworkConfig::IPMode::STATIC ? "STATIC" : "DHCP");
    }

    // ── Save new config received from MQTT / UI ───────────────────────────────
    // JSON format expected:
    // { "ipMode":"STATIC"|"DHCP", "staticIP":"x.x.x.x", "subnetMask":"...",
    //   "gatewayIP":"...", "primaryDNS":"...", "secondaryDNS":"...",
    //   "hostname":"...", "ntpServer":"..." }
    bool saveConfig(const String& jsonPayload) {
        JsonDocument doc;
        DeserializationError err = deserializeJson(doc, jsonPayload);
        if (err) {
            Serial.printf("❌ NetworkManager: JSON parse error: %s\n", err.c_str());
            return false;
        }

        const char* mode = doc["ipMode"] | "DHCP";
        _cfg.ipMode = (strcmp(mode, "STATIC") == 0)
            ? NetworkConfig::IPMode::STATIC
            : NetworkConfig::IPMode::DHCP;

        if (!doc["staticIP"].isNull())     _cfg.staticIP     = doc["staticIP"].as<String>();
        if (!doc["subnetMask"].isNull())   _cfg.subnetMask   = doc["subnetMask"].as<String>();
        if (!doc["gatewayIP"].isNull())    _cfg.gatewayIP    = doc["gatewayIP"].as<String>();
        if (!doc["primaryDNS"].isNull())   _cfg.primaryDNS   = doc["primaryDNS"].as<String>();
        if (!doc["secondaryDNS"].isNull()) _cfg.secondaryDNS = doc["secondaryDNS"].as<String>();
        if (!doc["hostname"].isNull())     _cfg.hostname     = doc["hostname"].as<String>();
        if (!doc["ntpServer"].isNull())    _cfg.ntpServer    = doc["ntpServer"].as<String>();

        // Persist to LittleFS
        File f = LittleFS.open("/network.json", "w");
        if (!f) { Serial.println("❌ NetworkManager: Cannot write /network.json"); return false; }
        serializeJson(doc, f);
        f.close();
        Serial.println("✅ NetworkManager: Config saved to /network.json");
        return true;
    }

    // ── Build a JSON status payload for heartbeat / diagnostic reporting ──────
    String toJson() const {
        JsonDocument doc;
        doc["ipMode"]   = (_cfg.ipMode == NetworkConfig::IPMode::STATIC) ? "STATIC" : "DHCP";
        doc["ip"]       = WiFi.localIP().toString();
        doc["subnet"]   = WiFi.subnetMask().toString();
        doc["gateway"]  = WiFi.gatewayIP().toString();
        doc["dns"]      = WiFi.dnsIP().toString();
        doc["hostname"] = WiFi.getHostname();
        doc["rssi"]     = WiFi.RSSI();
        doc["mac"]      = WiFi.macAddress();
        String out;
        serializeJson(doc, out);
        return out;
    }

    const NetworkConfig& config() const { return _cfg; }

private:
    NetworkConfig _cfg;
    static constexpr const char* CONFIG_PATH = "/network.json";

    bool loadConfig() {
        if (!LittleFS.exists(CONFIG_PATH)) return false;
        File f = LittleFS.open(CONFIG_PATH, "r");
        if (!f) return false;

        JsonDocument doc;
        DeserializationError err = deserializeJson(doc, f);
        f.close();
        if (err) {
            Serial.printf("❌ NetworkManager: JSON parse error: %s\n", err.c_str());
            return false;
        }

        const char* mode = doc["ipMode"] | "DHCP";
        _cfg.ipMode = (strcmp(mode, "STATIC") == 0)
            ? NetworkConfig::IPMode::STATIC
            : NetworkConfig::IPMode::DHCP;

        _cfg.staticIP     = doc["staticIP"]     | "";
        _cfg.subnetMask   = doc["subnetMask"]   | "255.255.255.0";
        _cfg.gatewayIP    = doc["gatewayIP"]    | "";
        _cfg.primaryDNS   = doc["primaryDNS"]   | "8.8.8.8";
        _cfg.secondaryDNS = doc["secondaryDNS"] | "8.8.4.4";
        _cfg.hostname     = doc["hostname"]     | "esp32-gateway";
        _cfg.ntpServer    = doc["ntpServer"]    | "pool.ntp.org";

        Serial.printf("✅ NetworkManager: Loaded (%s) from LittleFS\n",
                      _cfg.ipMode == NetworkConfig::IPMode::STATIC ? "STATIC" : "DHCP");
        return true;
    }
};

#endif // NETWORK_MANAGER_H

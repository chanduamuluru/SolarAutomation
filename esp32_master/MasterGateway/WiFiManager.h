// src/WiFiManager.h

#ifndef WIFI_MANAGER_H
#define WIFI_MANAGER_H

#include <Arduino.h>
#include <WiFi.h>
#include <LittleFS.h>
#include <ArduinoJson.h>

class WiFiManager {
public:
    WiFiManager() {}
    void begin();
    void handle(); // optional reconnection logic
    bool saveCredentials(const String& ssid, const String& password);
private:
    const char* configPath = "/wifi.json";
    struct Credentials { String ssid; String password; } creds;
    bool loadCredentials();
    void connect();
};

#include "NetworkManager.h"
extern NetworkManager netMgr;

void WiFiManager::begin() {
    if (!loadCredentials()) {
        Serial.println("⚠️ WiFi credentials not found. Using fallback SSID/PASS.");
        // fallback – your active local network
        creds.ssid = "algofusion";
        creds.password = "OmGanesh";
    }
    connect();
}

void WiFiManager::handle() {
    static bool wasConnected = false;
    bool isConnected = (WiFi.status() == WL_CONNECTED);
    
    if (isConnected && !wasConnected) {
        Serial.println("\n✅ WiFi connected");
        netMgr.printInfo();
        wasConnected = true;
    } else if (!isConnected) {
        wasConnected = false;
        unsigned long now = millis();
        static unsigned long lastWifiAttempt = 0;
        if (now - lastWifiAttempt >= 10000) {
            lastWifiAttempt = now;
            Serial.println("🔄 Reconnecting WiFi (non-blocking)...");
            WiFi.disconnect();
            WiFi.begin(creds.ssid.c_str(), creds.password.c_str());
        }
    }
}

bool WiFiManager::loadCredentials() {
    if (!LittleFS.exists(configPath)) {
        Serial.println("❌ WiFi config file missing");
        return false;
    }
    File file = LittleFS.open(configPath, "r");
    if (!file) {
        Serial.println("❌ Unable to open WiFi config file");
        return false;
    }
    size_t size = file.size();
    std::unique_ptr<char[]> buf(new char[size + 1]);
    file.readBytes(buf.get(), size);
    buf[size] = '\0';
    file.close();

    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, buf.get());
    if (err) {
        Serial.print("❌ JSON parse error: ");
        Serial.println(err.c_str());
        return false;
    }
    creds.ssid = doc["ssid"].as<const char*>();
    creds.password = doc["password"].as<const char*>();
    Serial.println("✅ WiFi credentials loaded from LittleFS");
    return true;
}

void WiFiManager::connect() {
    Serial.printf("🔌 Connecting to SSID: %s (non-blocking)\n", creds.ssid.c_str());
    WiFi.begin(creds.ssid.c_str(), creds.password.c_str());
}

bool WiFiManager::saveCredentials(const String& ssid, const String& password) {
    File file = LittleFS.open(configPath, "w");
    if (!file) {
        Serial.println("❌ Failed to open WiFi config file for writing");
        return false;
    }
    JsonDocument doc;
    doc["ssid"] = ssid;
    doc["password"] = password;
    if (serializeJson(doc, file) == 0) {
        Serial.println("❌ Failed to serialize WiFi credentials");
        file.close();
        return false;
    }
    file.close();
    creds.ssid = ssid;
    creds.password = password;
    Serial.println("✅ WiFi credentials saved to LittleFS");
    return true;
}

#endif // WIFI_MANAGER_H

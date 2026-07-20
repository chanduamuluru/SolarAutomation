#include "MqttConfig.h"
#include <LittleFS.h>
#include <ArduinoJson.h>
#include <esp_ota_ops.h>
#include <esp_mac.h>

// Helper to generate a unique gateway ID from the ESP32 Wi-Fi STA MAC address
static void generateMacGatewayId(char* dest, size_t maxLen) {
    uint8_t mac[6];
    if (esp_read_mac(mac, ESP_MAC_WIFI_STA) == ESP_OK) {
        snprintf(dest, maxLen, "GW_%02X%02X%02X%02X%02X%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    } else {
        strncpy(dest, "GW_UNKNOWN", maxLen);
    }
}

// Allocate mutable storage for runtime configuration
char GATEWAY_ID[32] = "GW-02";            // default gateway ID
char MQTT_BROKER[64] = "192.168.96.49";   // default broker IP
uint16_t MQTT_PORT = 1883;                 // default port
bool MQTT_USE_TLS = false;                  // TLS disabled by default
char MQTT_USERNAME[32] = "";              // empty username
char MQTT_PASSWORD[32] = "";              // empty password

// Constants (cannot be changed at runtime)
const char* MQTT_TOPIC_BASE = "gateway";
const bool MQTT_RETAIN_CONFIG = false;
const uint8_t MQTT_TELEMETRY_QOS = 1;

#define BUILD_FIRMWARE_VERSION "1.0.6"   // ← default used ONLY on very first flash
char FIRMWARE_VERSION[32] = BUILD_FIRMWARE_VERSION;

bool loadMqttConfig() {
    const char *path = "/mqtt.json";
    if (!LittleFS.exists(path)) {
        Serial.println("⚠️ MQTT config file missing, using default settings");
        return false;
    }
    File file = LittleFS.open(path, "r");
    if (!file) {
        Serial.println("❌ Failed to open MQTT config file");
        return false;
    }
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, file);
    file.close();
    if (err) {
        Serial.println("❌ Failed to parse MQTT config JSON");
        return false;
    }
    if (doc.containsKey("broker")) strncpy(MQTT_BROKER, doc["broker"].as<const char*>(), 64);
    if (doc.containsKey("port")) const_cast<uint16_t&>(MQTT_PORT) = doc["port"].as<uint16_t>();
    if (doc.containsKey("useTLS")) const_cast<bool&>(MQTT_USE_TLS) = doc["useTLS"].as<bool>();
    if (doc.containsKey("username")) strncpy(MQTT_USERNAME, doc["username"].as<const char*>(), 32);
    if (doc.containsKey("password")) strncpy(MQTT_PASSWORD, doc["password"].as<const char*>(), 32);
    Serial.println("✅ MQTT config loaded successfully from LittleFS");
    return true;
}

bool loadGatewayIdConfig() {
    const char *path = "/gateway.json";
    if (!LittleFS.exists(path)) {
        generateMacGatewayId(GATEWAY_ID, 32);
        Serial.printf("⚠️ Gateway config file missing, using generated unique MAC ID: %s\n", GATEWAY_ID);
        return false;
    }
    File file = LittleFS.open(path, "r");
    if (!file) {
        generateMacGatewayId(GATEWAY_ID, 32);
        Serial.printf("❌ Failed to open gateway config file, using generated unique MAC ID: %s\n", GATEWAY_ID);
        return false;
    }
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, file);
    file.close();
    if (err) {
        generateMacGatewayId(GATEWAY_ID, 32);
        Serial.printf("❌ Failed to parse gateway config JSON, using generated unique MAC ID: %s\n", GATEWAY_ID);
        return false;
    }
    if (doc.containsKey("gatewayId")) {
        strncpy(GATEWAY_ID, doc["gatewayId"].as<const char*>(), 32);
    } else {
        generateMacGatewayId(GATEWAY_ID, 32);
        Serial.printf("⚠️ gatewayId not found in config, using generated unique MAC ID: %s\n", GATEWAY_ID);
    }
    Serial.printf("✅ Gateway ID loaded: %s\n", GATEWAY_ID);
    return true;
}

bool saveGatewayIdConfig(const String &id) {
    const char *path = "/gateway.json";
    File file = LittleFS.open(path, "w");
    if (!file) {
        Serial.println("❌ Failed to open gateway config for writing");
        return false;
    }
    JsonDocument doc;
    doc["gatewayId"] = id;
    if (serializeJson(doc, file) == 0) {
        Serial.println("❌ Failed to write gateway ID JSON");
        file.close();
        return false;
    }
    file.close();
    strncpy(GATEWAY_ID, id.c_str(), 32);
    Serial.printf("✅ Gateway ID saved: %s\n", GATEWAY_ID);
    return true;
}


bool saveMqttConfig(const String &broker, uint16_t port, bool useTLS, const String &username, const String &password) {
    const char *path = "/mqtt.json";
    File file = LittleFS.open(path, "w");
    if (!file) {
        Serial.println("❌ Failed to open MQTT config file for writing");
        return false;
    }
    JsonDocument doc;
    doc["broker"] = broker;
    doc["port"] = port;
    doc["useTLS"] = useTLS;
    doc["username"] = username;
    doc["password"] = password;
    if (serializeJson(doc, file) == 0) {
        Serial.println("❌ Failed to serialize MQTT configuration");
        file.close();
        return false;
    }
    file.close();

    strncpy(MQTT_BROKER, broker.c_str(), 64);
    const_cast<uint16_t&>(MQTT_PORT) = port;
    const_cast<bool&>(MQTT_USE_TLS) = useTLS;
    strncpy(MQTT_USERNAME, username.c_str(), 32);
    strncpy(MQTT_PASSWORD, password.c_str(), 32);

    Serial.println("✅ MQTT config saved successfully to LittleFS");
    return true;
}

// ─── Firmware Version (LittleFS /version.json with Partition Verification) ───

bool loadVersionConfig() {
    // 1. Check if there is a pending OTA version to check
    if (LittleFS.exists("/ota_pending.json")) {
        File file = LittleFS.open("/ota_pending.json", "r");
        if (file) {
            JsonDocument doc;
            DeserializationError err = deserializeJson(doc, file);
            file.close();
            if (!err) {
                const char *pendingVersion = doc["version"].as<const char*>();
                const char *targetPartition = doc["target_partition"].as<const char*>();
                
                const esp_partition_t *running = esp_ota_get_running_partition();
                if (running && pendingVersion && targetPartition) {
                    if (strcmp(running->label, targetPartition) == 0) {
                        // SUCCESS: We booted in the target partition!
                        esp_ota_mark_app_valid_cancel_rollback();
                        // Save this version permanently to /version.json
                        saveVersionConfig(String(pendingVersion));
                        Serial.printf("🎉 OTA Success: Booted in partition '%s', version updated to %s\n", 
                                      running->label, pendingVersion);
                    } else {
                        // FAIL/ROLLBACK: We booted in a different partition!
                        Serial.printf("⚠️ OTA Rollback detected: Running on partition '%s' but expected '%s'. Retaining old version.\n", 
                                      running->label, targetPartition);
                    }
                }
            }
            // In either case, delete the pending file
            LittleFS.remove("/ota_pending.json");
        }
    }

    // 2. Load the active version from /version.json
    const char *path = "/version.json";
    if (!LittleFS.exists(path)) {
        Serial.printf("ℹ️  No /version.json — using compiled default: %s\n", FIRMWARE_VERSION);
        return false;
    }
    File file = LittleFS.open(path, "r");
    if (!file) {
        Serial.println("❌ Failed to open /version.json");
        return false;
    }
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, file);
    file.close();
    if (err) {
        Serial.println("❌ Failed to parse /version.json");
        return false;
    }
    if (doc["version"].is<const char*>()) {
        strncpy(FIRMWARE_VERSION, doc["version"].as<const char*>(), 32);
        FIRMWARE_VERSION[31] = '\0';
        Serial.printf("✅ Firmware version loaded from LittleFS: %s\n", FIRMWARE_VERSION);
        return true;
    }
    return false;
}

bool saveVersionConfig(const String &version) {
    const char *path = "/version.json";
    File file = LittleFS.open(path, "w");
    if (!file) {
        Serial.println("❌ Failed to open /version.json for writing");
        return false;
    }
    JsonDocument doc;
    doc["version"] = version;
    if (serializeJson(doc, file) == 0) {
        Serial.println("❌ Failed to write /version.json");
        file.close();
        return false;
    }
    file.close();
    strncpy(FIRMWARE_VERSION, version.c_str(), 32);
    FIRMWARE_VERSION[31] = '\0';
    Serial.printf("✅ Firmware version saved to LittleFS: %s\n", FIRMWARE_VERSION);
    return true;
}


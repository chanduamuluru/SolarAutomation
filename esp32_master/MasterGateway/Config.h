// src/Config.h

#ifndef CONFIG_H
#define CONFIG_H

#include <Arduino.h>
#include <LittleFS.h>
#include <ArduinoJson.h>
#include <vector>

struct TagConfig {
    String tagId;
    uint8_t slaveId;
    uint16_t address;
    String datatype; // "int", "float", "bool", "str"/"string"
    uint32_t scanRateMs;
    String unit;
    String protocol; // "RTU" or "TCP"
    String ipAddress;
    uint16_t port;
    uint16_t regCount;
};

struct GatewayConfig {
    String gatewayId;
    std::vector<TagConfig> tags;
};

/**
 * Load configuration from LittleFS file "/config.json".
 * Returns true on success, false if file missing or JSON malformed.
 */
inline bool loadConfig(GatewayConfig &cfg) {
    const char *path = "/config.json";
    if (!LittleFS.exists(path)) {
        Serial.println("⚠️ Config file not found");
        return false;
    }
    File file = LittleFS.open(path, "r");
    if (!file) {
        Serial.println("❌ Unable to open config file");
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

    cfg.gatewayId = doc["gatewayId"].as<String>();
    cfg.tags.clear();
    JsonArray arr = doc["tags"].as<JsonArray>();
    for (JsonObject obj : arr) {
        TagConfig tag;
        tag.tagId = obj["tagId"].as<String>();
        tag.slaveId = obj["slaveId"].as<uint8_t>();
        tag.address = obj["address"].as<uint16_t>();
        tag.datatype = obj["datatype"].as<String>();
        tag.scanRateMs = obj["scanRateMs"].as<uint32_t>();
        tag.unit = obj["unit"].as<String>();
        tag.protocol = obj["protocol"].as<String>();
        if (tag.protocol.length() == 0) tag.protocol = "RTU";
        tag.ipAddress = obj["ipAddress"].as<String>();
        tag.port = obj["port"].as<uint16_t>();
        if (tag.port == 0) tag.port = 502;
        tag.regCount = obj["regCount"].as<uint16_t>();
        if (tag.regCount == 0) tag.regCount = 1;
        cfg.tags.push_back(tag);
    }
    Serial.println("✅ Config loaded from LittleFS");
    return true;
}

/**
 * Save configuration to LittleFS file "/config.json".
 * Returns true on success.
 */
inline bool saveConfig(const GatewayConfig &cfg) {
    const char *path = "/config.json";
    File file = LittleFS.open(path, "w");
    if (!file) {
        Serial.println("❌ Unable to open config file for writing");
        return false;
    }
    JsonDocument doc;
    doc["gatewayId"] = cfg.gatewayId;
    JsonArray arr = doc["tags"].to<JsonArray>();
    for (const TagConfig &t : cfg.tags) {
        JsonObject obj = arr.add<JsonObject>();
        obj["tagId"] = t.tagId;
        obj["slaveId"] = t.slaveId;
        obj["address"] = t.address;
        obj["datatype"] = t.datatype;
        obj["scanRateMs"] = t.scanRateMs;
        obj["unit"] = t.unit;
        obj["protocol"] = t.protocol;
        obj["ipAddress"] = t.ipAddress;
        obj["port"] = t.port;
        obj["regCount"] = t.regCount;
    }
    if (serializeJson(doc, file) == 0) {
        Serial.println("❌ Failed to write JSON");
        file.close();
        return false;
    }
    file.close();
    Serial.println("✅ Config saved to LittleFS");
    return true;
}

/**
 * Helper to parse a JSON payload received via MQTT into a GatewayConfig.
 * Returns true on success.
 */
inline bool parseConfig(const String &jsonPayload, GatewayConfig &cfg) {
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, jsonPayload);
    if (err) {
        Serial.print("❌ MQTT config parse error: ");
        Serial.println(err.c_str());
        return false;
    }
    cfg.gatewayId = doc["gatewayId"].as<String>();
    cfg.tags.clear();
    JsonArray arr = doc["tags"].as<JsonArray>();
    for (JsonObject obj : arr) {
        TagConfig tag;
        tag.tagId = obj["tagId"].as<String>();
        tag.slaveId = obj["slaveId"].as<uint8_t>();
        tag.address = obj["address"].as<uint16_t>();
        tag.datatype = obj["datatype"].as<String>();
        tag.scanRateMs = obj["scanRateMs"].as<uint32_t>();
        tag.unit = obj["unit"].as<String>();
        tag.protocol = obj["protocol"].as<String>();
        if (tag.protocol.length() == 0) tag.protocol = "RTU";
        tag.ipAddress = obj["ipAddress"].as<String>();
        tag.port = obj["port"].as<uint16_t>();
        if (tag.port == 0) tag.port = 502;
        tag.regCount = obj["regCount"].as<uint16_t>();
        if (tag.regCount == 0) tag.regCount = 1;
        cfg.tags.push_back(tag);
    }
    return true;
}

#endif // CONFIG_H

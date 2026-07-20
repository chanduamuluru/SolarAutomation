#include "MqttCommandHandler.h"
#include "MqttManager.h"
#include "MqttConfig.h"
#include "NetworkManager.h"
#include "Config.h"
#include "ModbusPoller.h"
#include <ArduinoJson.h>
#include <LittleFS.h>
#include <HTTPUpdate.h>
#include <WiFi.h>
#include <esp_ota_ops.h>

// ─── External global NetworkManager (defined in main.cpp) ─────────────────────
extern NetworkManager netMgr;
extern bool g_reloadNetwork;
extern GatewayConfig gConfig;
extern ModbusPoller poller;

void MqttCommandHandler::handleCommand(const String &payload, MqttManager &mqttMgr) {
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, payload);
    if (err) {
        Serial.print("❌ Command JSON parse error: ");
        Serial.println(err.c_str());
        return;
    }
    const char *cmd = doc["cmd"].as<const char*>();
    if (!cmd) {
        Serial.println("⚠️ Command missing 'cmd' field");
        return;
    }
    String command = String(cmd);
    command.toLowerCase();
    if (command == "reset" || command == "reboot") {
        Serial.println("🔄 Reset/Reboot command received - rebooting ESP32 in 2 seconds...");
        delay(2000);
        ESP.restart();
    } else if (command == "configure") {
        Serial.println("⚙️ Configure command received");
        JsonObject wifi = doc["wifi"];
        JsonObject mqtt = doc["mqtt"];
        
        bool reboot = false;

        if (doc.containsKey("gatewayId")) {
            const char* newId = doc["gatewayId"].as<const char*>();
            if (newId && strlen(newId) > 0 && strcmp(newId, GATEWAY_ID) != 0) {
                if (saveGatewayIdConfig(newId)) {
                    Serial.printf("✅ Gateway ID updated via MQTT configure: %s\n", newId);
                    reboot = true;
                }
            }
        }
        
        if (wifi) {
            const char* ssid = wifi["ssid"].as<const char*>();
            const char* pass = wifi["password"].as<const char*>();
            if (ssid && pass && strlen(ssid) > 0) {
                JsonDocument wifiDoc;
                wifiDoc["ssid"] = ssid;
                wifiDoc["password"] = pass;
                File f = LittleFS.open("/wifi.json", "w");
                if (f) {
                    serializeJson(wifiDoc, f);
                    f.close();
                    Serial.println("✅ WiFi config updated via MQTT");
                    reboot = true;
                }
            }
        }
        
        if (mqtt) {
            const char* broker = mqtt["broker"].as<const char*>();
            uint16_t port = mqtt["port"].as<uint16_t>();
            const char* user = mqtt["username"].as<const char*>();
            const char* pass = mqtt["password"].as<const char*>();
            
            if (broker && strlen(broker) > 0) {
                strncpy(const_cast<char*>(MQTT_BROKER), broker, 64);
                if (port > 0) const_cast<uint16_t&>(MQTT_PORT) = port;
                if (user) strncpy(const_cast<char*>(MQTT_USERNAME), user, 32);
                if (pass) strncpy(const_cast<char*>(MQTT_PASSWORD), pass, 32);
                
                JsonDocument mqttDoc;
                mqttDoc["broker"] = MQTT_BROKER;
                mqttDoc["port"] = MQTT_PORT;
                mqttDoc["useTLS"] = MQTT_USE_TLS;
                mqttDoc["username"] = MQTT_USERNAME;
                mqttDoc["password"] = MQTT_PASSWORD;
                File f = LittleFS.open("/mqtt.json", "w");
                if (f) {
                    serializeJson(mqttDoc, f);
                    f.close();
                    Serial.println("✅ MQTT config saved persistently to LittleFS");
                    reboot = true;
                }
            }
        }
        
        if (reboot) {
            Serial.println("🔄 Rebooting to apply new configurations in 2 seconds...");
            delay(2000);
            ESP.restart();
        }
    } else if (command == "setscanrate") {
        const char *tagId = doc["tagId"].as<const char*>();
        uint32_t rate = doc["scanRateMs"].as<uint32_t>();
        if (tagId && rate) {
            Serial.printf("⚙️ Set scanRate for %s to %lu ms\n", tagId, rate);
            // Here you would locate the tag in the config and update its scanRateMs
        }
    } else if (command == "setalarms") {
        // Receive full alarm rules payload from backend
        // Payload: { "cmd": "setalarms", "rules": [...] }
        JsonDocument alarmDoc;
        alarmDoc["rules"] = doc["rules"];
        File f = LittleFS.open("/alarms.json", "w");
        if (f) {
            serializeJson(alarmDoc, f);
            f.close();
            Serial.println("✅ Alarm rules saved to /alarms.json — reloading");
            // Trigger reload in main loop via flag
            extern bool g_reloadAlarms;
            g_reloadAlarms = true;
        } else {
            Serial.println("❌ Failed to save /alarms.json");
        }
    } else if (command == "ota") {
        // OTA firmware update over HTTP
        // Payload: { "cmd": "ota", "url": "http://...", "version": "x.y.z" }
        const char* otaUrl     = doc["url"].as<const char*>();
        const char* otaVersion = doc["version"].as<const char*>();
        if (!otaUrl || strlen(otaUrl) == 0) {
            Serial.println("❌ OTA: missing url in payload");
            return;
        }
        Serial.printf("🔄 OTA update to v%s from: %s\n", otaVersion ? otaVersion : "?", otaUrl);
        // Manually parse host, port, and path from otaUrl
        String urlStr = String(otaUrl);
        String host = "";
        uint16_t port = 80;
        String path = "/";

        int protoIndex = urlStr.indexOf("://");
        int hostStartIndex = (protoIndex == -1) ? 0 : protoIndex + 3;
        
        int portOrPathIndex = urlStr.indexOf('/', hostStartIndex);
        String hostAndPort = "";
        if (portOrPathIndex == -1) {
            hostAndPort = urlStr.substring(hostStartIndex);
            path = "/";
        } else {
            hostAndPort = urlStr.substring(hostStartIndex, portOrPathIndex);
            path = urlStr.substring(portOrPathIndex);
        }

        int colonIndex = hostAndPort.indexOf(':');
        if (colonIndex == -1) {
            host = hostAndPort;
            port = 80;
        } else {
            host = hostAndPort.substring(0, colonIndex);
            port = hostAndPort.substring(colonIndex + 1).toInt();
        }

        Serial.printf("🔍 Parsed OTA URL: host='%s', port=%d, path='%s'\n", host.c_str(), port, path.c_str());

        // ── Save the pending OTA info BEFORE flashing ──────────────────────────
        const esp_partition_t *update_partition = esp_ota_get_next_update_partition(NULL);
        if (update_partition && otaVersion && strlen(otaVersion) > 0) {
            JsonDocument pendingDoc;
            pendingDoc["version"] = otaVersion;
            pendingDoc["target_partition"] = update_partition->label;
            File f = LittleFS.open("/ota_pending.json", "w");
            if (f) {
                serializeJson(pendingDoc, f);
                f.close();
                Serial.printf("💾 Saved pending OTA: version '%s', partition '%s'\n", otaVersion, update_partition->label);
            }
        }


        // ── Disconnect MQTT before OTA to prevent keepalive interference ──────
        // The OTA download is blocking; if client.loop() is not called during the
        // 30-60 second download, the MQTT keepalive timer expires and the broker
        // closes the connection which can reset the TCP/Wi-Fi stack mid-transfer.
        mqttMgr.disconnect();
        Serial.println("🔌 MQTT disconnected for OTA — will reconnect after reboot");
        delay(200); // Let the disconnect packet flush

        WiFiClient httpClient;
        httpClient.setTimeout(60000);  // 60 second timeout for large OTA downloads (1-2MB)

        // Pre-connect the TCP socket so we can verify reachability before starting flash
        Serial.printf("🌐 Connecting to %s:%d ...\n", host.c_str(), port);
        if (!httpClient.connect(host.c_str(), port, 15000)) {
            Serial.println("❌ OTA: TCP connect failed — host unreachable");
            mqttMgr.markDisconnected();  // so main loop reconnects MQTT
            return;
        }
        Serial.println("🌐 TCP connected — starting OTA flash");

        httpUpdate.setLedPin(LED_BUILTIN, LOW);
        httpUpdate.rebootOnUpdate(true);

        String versionStr = otaVersion ? String(otaVersion) : "?";
        int lastPct = -1;

        httpUpdate.onProgress([versionStr, &lastPct](int cur, int total) {
            int pct = total > 0 ? (cur * 100 / total) : 0;
            if (pct - lastPct >= 5 || pct == 100) {
                lastPct = pct;
                Serial.printf("OTA progress: %d/%d bytes (%.1f%%)\n", cur, total, total > 0 ? (cur * 100.0f / total) : 0);
            }
        });
        t_httpUpdate_return ret = httpUpdate.update(httpClient, host, port, path);
        switch (ret) {
            case HTTP_UPDATE_FAILED: {
                String errStr = httpUpdate.getLastErrorString();
                Serial.printf("❌ OTA failed [%d]: %s\n",
                    httpUpdate.getLastError(), errStr.c_str());
                // MQTT is disconnected during OTA; reconnect so backend learns about the failure
                mqttMgr.reconnect();
                mqttMgr.publishOtaStatus(-1, "failed", errStr, versionStr);
                break;
            }
            case HTTP_UPDATE_NO_UPDATES:
                Serial.println("ℹ️  OTA: no update available");
                mqttMgr.reconnect();
                mqttMgr.publishOtaStatus(-1, "failed", "No update available", versionStr);
                break;
            case HTTP_UPDATE_OK:
                Serial.println("✅ OTA update OK — rebooting");
                // ESP will auto-reboot after HTTP_UPDATE_OK
                break;
        }
    } else if (command == "setnetwork") {
        // Set network IP configuration (DHCP or static).
        // Payload: { "cmd":"setnetwork", "ipMode":"STATIC"|"DHCP",
        //            "staticIP":"...", "subnetMask":"...", "gatewayIP":"...",
        //            "primaryDNS":"...", "secondaryDNS":"...", "hostname":"..." }
        Serial.println("🌐 setnetwork command received");

        // Remove the cmd field and serialize the rest as-is for NetworkManager
        doc.remove("cmd");
        String netJson;
        serializeJson(doc, netJson);

        if (netMgr.saveConfig(netJson)) {
            Serial.println("✅ Network config saved — scheduling reboot");
            g_reloadNetwork = true;   // main loop will reboot
        } else {
            Serial.println("❌ Failed to save network config");
        }
    } else if (command == "write_tag") {
        const char* tagId = doc["tagId"].as<const char*>();
        float value = doc["value"].as<float>();
        if (!tagId) {
            Serial.println("❌ write_tag: missing tagId");
            return;
        }
        
        const TagConfig* targetTag = nullptr;
        for (const auto& tag : gConfig.tags) {
            if (tag.tagId == tagId) {
                targetTag = &tag;
                break;
            }
        }
        
        if (!targetTag) {
            Serial.printf("❌ write_tag: tagId '%s' not found in configuration\n", tagId);
            return;
        }
        
        Serial.printf("📝 write_tag received: tagId='%s', value=%.2f, protocol='%s'\n", tagId, value, targetTag->protocol.c_str());
        
        bool success = false;
        if (targetTag->protocol == "GILBARCO") {
            if (targetTag->address == 1 || targetTag->address == 9) { // 1 = Nozzle 1 Price, 9 = Nozzle 2 Price
                uint8_t nozzle = targetTag->slaveId;
                if (nozzle == 1 && targetTag->address == 9) {
                    nozzle = 2;
                }
                success = poller.writeGilbarcoPrice(nozzle, value);
            } else {
                Serial.printf("❌ write_tag: Gilbarco tag address %d (non-price) is not writeable\n", targetTag->address);
            }
        } else {
            success = poller.writeModbusTag(*targetTag, value);
        }
        
        if (success) {
            Serial.printf("✅ write_tag: successfully wrote value %.2f to tag '%s'\n", value, tagId);
            if (targetTag->protocol == "GILBARCO") {
                poller.publishGilbarcoTagValue(*targetTag, value);
            } else {
                JsonDocument teleDoc;
                teleDoc["gatewayId"] = GATEWAY_ID;
                teleDoc["tag"]       = targetTag->tagId;
                teleDoc["value"]     = value;
                teleDoc["timestamp"] = TimeSync::getEpochMillis();
                teleDoc["slaveId"]   = targetTag->slaveId;
                teleDoc["address"]   = targetTag->address;
                teleDoc["unit"]      = targetTag->unit;
                String telePayload;
                serializeJson(teleDoc, telePayload);
                mqttMgr.publishTelemetry(telePayload);
            }
        } else {
            Serial.printf("❌ write_tag: failed to write to tag '%s'\n", tagId);
        }
    } else if (command == "calibrate") {
        Serial.println("📏 Calibrate command received – not implemented yet");
    } else {
        Serial.printf("⚠️ Unknown command: %s\n", cmd);
    }
}

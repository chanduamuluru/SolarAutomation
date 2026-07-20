#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>

class MqttManager; // forward declaration

// Simple command dispatcher for PTS controller commands
class MqttCommandHandler {
public:
    // Expected JSON payload format, e.g.:
    // { "cmd": "reset" }
    // { "cmd": "setScanRate", "tagId": "temperature", "scanRateMs": 5000 }
    static void handleCommand(const String &payload, MqttManager &mqttMgr);

};

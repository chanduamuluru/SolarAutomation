#pragma once
#include <Arduino.h>

// ---------------------------------------------------
// MQTT and Gateway configuration (editable at runtime)
// ---------------------------------------------------

extern char GATEWAY_ID[32];    // mutable gateway ID
extern char MQTT_BROKER[64];   // mutable broker address
extern uint16_t MQTT_PORT;     // mutable port
extern bool MQTT_USE_TLS;      // mutable TLS flag
extern char MQTT_USERNAME[32]; // mutable username
extern char MQTT_PASSWORD[32]; // mutable password
extern const char* MQTT_TOPIC_BASE; // constant base
extern const bool MQTT_RETAIN_CONFIG; // constant retain flag
extern const uint8_t MQTT_TELEMETRY_QOS; // constant QoS
extern char FIRMWARE_VERSION[32];    // runtime firmware version (loaded from LittleFS /version.json)

bool loadMqttConfig();
bool saveMqttConfig(const String &broker, uint16_t port, bool useTLS, const String &username, const String &password);
bool loadGatewayIdConfig();
bool saveGatewayIdConfig(const String &id);
bool loadVersionConfig();                        // load /version.json (verifies OTA pending status first)
bool saveVersionConfig(const String &version);  // write version to /version.json


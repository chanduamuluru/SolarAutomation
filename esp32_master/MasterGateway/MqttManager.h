#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include "WebServer.h"
#include <WiFiClientSecure.h>
#include "TimeSync.h"
#include "MqttConfig.h"
class MqttCommandHandler; // forward declaration
#include <WiFi.h>
#include <WiFiClient.h>
#include <PubSubClient.h>
#include <functional>
#include "Config.h"

class MqttManager {
public:
    MqttManager()
        : _gatewayId("GW-01"), client(_wifiClient) {}
    explicit MqttManager(const String &gatewayId)
        : _gatewayId(gatewayId), client(_wifiClient) {}
    void setGatewayId(const String &gatewayId) { _gatewayId = gatewayId; }
    void begin();
    void handle();
    void publishTelemetry(const String &payload);
    void publishHeartbeat();
    void requestConfig();
    void onConfigReceived(std::function<void(const String &)> cb) { _configCb = cb; }
    void reconnect() { _connectNonBlocking(); }
    void publishProgress(int progress, const String &version);
    void publishOtaStatus(int progress, const String &status, const String &errorMsg, const String &version);
    bool isConnected() { return client.connected(); }
    void disconnect() { client.disconnect(); }                // Clean MQTT disconnect
    void markDisconnected() { /* nothing — handle() auto-reconnects */ }


    // Flash queuing functions for zero data-loss
    void queueTelemetry(const String &payload);
    void flushQueue();

private:
    String _gatewayId;
    WiFiClient _wifiClient;
    PubSubClient client;
    WiFiClientSecure _secureClient; // TLS client
    std::function<void(const String &)> _configCb;
    unsigned int _telemetryCount = 0;
    const char* _broker = MQTT_BROKER;
    const uint16_t _port = MQTT_PORT;
    const uint16_t _keepAlive = 60;

    void _connectNonBlocking();
    void _callback(char* topic, byte* payload, unsigned int length);
    String _topic(const String &suffix) const { return String(MQTT_TOPIC_BASE) + "/" + _gatewayId + "/" + suffix; }
};

// Declarations only. Implementations are in MqttManager.cpp.


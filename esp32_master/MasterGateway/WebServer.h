#pragma once
#include <ESPAsyncWebServer.h>
#include <AsyncEventSource.h>
#include <LittleFS.h>
#include <ArduinoJson.h>
#include "MqttConfig.h"


// Global server and event source objects
extern AsyncWebServer server;
extern AsyncEventSource events;

// Initialise the web server, expose MQTT config API and telemetry SSE
inline void initWebServer() {
// duplicate header removed
    // API routes first
    server.on("/api/mqtt", HTTP_OPTIONS, [](AsyncWebServerRequest *request){
        request->send(200);
    });
    server.on("/api/mqtt", HTTP_GET, [](AsyncWebServerRequest *request) {
        DynamicJsonDocument doc(256);
        doc["broker"] = MQTT_BROKER;
        doc["port"] = MQTT_PORT;
        doc["useTLS"] = MQTT_USE_TLS;
        doc["username"] = MQTT_USERNAME;
        doc["password"] = MQTT_PASSWORD;
        String resp;
        serializeJson(doc, resp);
        request->send(200, "application/json", resp);
    });
    server.on("/api/mqtt", HTTP_POST, [](AsyncWebServerRequest *request) {
        if (!request->hasArg("plain")) {
            request->send(400, "text/plain", "Missing JSON body");
            return;
        }
        String body = request->arg("plain");
        JsonDocument doc;
        DeserializationError err = deserializeJson(doc, body);
        if (err) { request->send(400, "text/plain", "Invalid JSON"); return; }
        if (doc.containsKey("broker")) strncpy(const_cast<char*>(MQTT_BROKER), doc["broker"].as<const char*>(), 64);
        if (doc.containsKey("port")) const_cast<uint16_t&>(MQTT_PORT) = doc["port"].as<uint16_t>();
        if (doc.containsKey("useTLS")) const_cast<bool&>(MQTT_USE_TLS) = doc["useTLS"].as<bool>();
        if (doc.containsKey("username")) strncpy(const_cast<char*>(MQTT_USERNAME), doc["username"].as<const char*>(), 32);
        if (doc.containsKey("password")) strncpy(const_cast<char*>(MQTT_PASSWORD), doc["password"].as<const char*>(), 32);
        
        // Save persistently to LittleFS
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
        }

        request->send(200, "application/json", "{\"status\":\"ok\"}");
    });

    server.on("/api/gateway", HTTP_OPTIONS, [](AsyncWebServerRequest *request){
        request->send(200);
    });
    server.on("/api/gateway", HTTP_GET, [](AsyncWebServerRequest *request) {
        JsonDocument doc;
        doc["gatewayId"] = GATEWAY_ID;
        String resp;
        serializeJson(doc, resp);
        request->send(200, "application/json", resp);
    });
    server.on("/api/gateway", HTTP_POST, [](AsyncWebServerRequest *request) {
        if (!request->hasArg("plain")) {
            request->send(400, "text/plain", "Missing JSON body");
            return;
        }
        String body = request->arg("plain");
        JsonDocument doc;
        DeserializationError err = deserializeJson(doc, body);
        if (err) { request->send(400, "text/plain", "Invalid JSON"); return; }
        
        const char* newId = doc["gatewayId"].as<const char*>();
        if (newId && strlen(newId) > 0) {
            if (saveGatewayIdConfig(newId)) {
                request->send(200, "application/json", "{\"status\":\"ok\",\"reboot\":true}");
                delay(100);
                ESP.restart();
            } else {
                request->send(500, "text/plain", "Unable to save to LittleFS");
            }
        } else {
            request->send(400, "text/plain", "Invalid gateway ID");
        }
    });

    server.on("/api/wifi", HTTP_OPTIONS, [](AsyncWebServerRequest *request){
        request->send(200);
    });
    
    server.on("/api/wifi", HTTP_GET, [](AsyncWebServerRequest *request) {
        JsonDocument doc;
        String ssid = "";
        if (LittleFS.exists("/wifi.json")) {
            File f = LittleFS.open("/wifi.json", "r");
            if (f) {
                JsonDocument d;
                if (!deserializeJson(d, f)) {
                    ssid = d["ssid"].as<String>();
                }
                f.close();
            }
        }
        doc["ssid"] = ssid;
        String resp;
        serializeJson(doc, resp);
        request->send(200, "application/json", resp);
    });

    server.on("/api/wifi", HTTP_POST, [](AsyncWebServerRequest *request) {
        if (!request->hasArg("plain")) {
            request->send(400, "text/plain", "Missing JSON body");
            return;
        }
        String body = request->arg("plain");
        JsonDocument doc;
        DeserializationError err = deserializeJson(doc, body);
        if (err) { request->send(400, "text/plain", "Invalid JSON"); return; }
        
        const char* ssid = doc["ssid"].as<const char*>();
        const char* pass = doc["password"].as<const char*>();
        
        if (ssid && pass && strlen(ssid) > 0) {
            JsonDocument wifiDoc;
            wifiDoc["ssid"] = ssid;
            wifiDoc["password"] = pass;
            File f = LittleFS.open("/wifi.json", "w");
            if (f) {
                serializeJson(wifiDoc, f);
                f.close();
                request->send(200, "application/json", "{\"status\":\"ok\",\"reboot\":true}");
                
                // Reboot in 100ms to allow TCP flush
                delay(100);
                ESP.restart();
            } else {
                request->send(500, "text/plain", "Unable to save to LittleFS");
            }
        } else {
            request->send(400, "text/plain", "Invalid ssid or password");
        }
    });

    // Serve static files after API routes
    server.serveStatic("/", LittleFS, "/").setDefaultFile("index.html");
    // SSE and other setup
    server.addHandler(&events);
    server.begin();
}


// Define the extern objects – these are now instantiated in main.cpp

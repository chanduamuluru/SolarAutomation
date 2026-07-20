#pragma once
#ifndef MODBUS_POLLER_H
#define MODBUS_POLLER_H

#include <Arduino.h>
#include <vector>
#include <ArduinoJson.h>
#include <ModbusMaster.h>
#include "Config.h"
#include "MqttManager.h"
#include "AlarmMonitor.h"
#include "TimeSync.h"
#include "MqttConfig.h"

class LoggingStream : public Stream {
private:
    Stream* _stream;
    unsigned long _lastReadTime;
    bool _rxActive;
public:
    LoggingStream(Stream& stream) : _stream(&stream), _lastReadTime(0), _rxActive(false) {}
    
    size_t write(uint8_t val) override {
        return _stream->write(val);
    }
    
    size_t write(const uint8_t *buffer, size_t size) override {
        Serial.print("📤 [Modbus TX Frame]: ");
        for (size_t i = 0; i < size; i++) {
            Serial.printf("%02X ", buffer[i]);
        }
        Serial.println();
        return _stream->write(buffer, size);
    }
    
    int available() override {
        return _stream->available();
    }
    
    int read() override {
        int val = _stream->read();
        if (val != -1) {
            unsigned long now = millis();
            if (!_rxActive || (now - _lastReadTime > 20)) {
                if (_rxActive) {
                    Serial.println();
                }
                Serial.print("📥 [Modbus RX Frame]: ");
                _rxActive = true;
            }
            Serial.printf("%02X ", val);
            _lastReadTime = now;
        }
        return val;
    }
    
    int peek() override {
        return _stream->peek();
    }
    
    void flush() override {
        _stream->flush();
    }

    void checkRxTimeout() {
        if (_rxActive && (millis() - _lastReadTime > 20)) {
            Serial.println();
            _rxActive = false;
        }
    }
};

class ModbusPoller {
public:
    ModbusPoller() : _configuredTagCount(0), _readingTagCount(0), _mqttMgr(nullptr), _alarmMon(nullptr), _loggingSerial(Serial1) {}

    void begin(GatewayConfig &cfg, MqttManager &mqttMgr, AlarmMonitor *alarmMon) {
        _cfg = cfg;
        _mqttMgr = &mqttMgr;
        _alarmMon = alarmMon;

        // Initialize Modbus RTU on Serial1 (RX=2, TX=1)
        Serial1.begin(9600, SERIAL_8N1, 2, 1);
        pinMode(4, OUTPUT);
        digitalWrite(4, LOW); // DE_RE pin low for receive

        _modbus.preTransmission([]() {
            Serial.println("📤 [Modbus Master TX] Enabling DE/RE...");
            digitalWrite(4, HIGH);
            delayMicroseconds(50);
        });
        _modbus.postTransmission([]() {
            Serial1.flush();
            digitalWrite(4, LOW);
            Serial.println("📥 [Modbus Master RX] Disabling DE/RE (Listening)...");
        });

        // Initialize Gilbarco on Serial2 (RX=16, TX=17)
        Serial2.begin(9600, SERIAL_8N1, 16, 17);

        _lastPollTime.clear();
        _lastPollTime.resize(_cfg.tags.size(), 0);
        _configuredTagCount = _cfg.tags.size();
        _readingTagCount = 0;
    }

    void setAlarmMonitor(AlarmMonitor *alarmMon) {
        _alarmMon = alarmMon;
    }

    void handle() {
        _loggingSerial.checkRxTimeout();
        if (_cfg.tags.empty()) return;

        unsigned long now = millis();
        size_t readSuccessCount = 0;

        for (size_t i = 0; i < _cfg.tags.size(); ++i) {
            const auto &tag = _cfg.tags[i];
            if (now - _lastPollTime[i] >= tag.scanRateMs) {
                _lastPollTime[i] = now;

                if (tag.protocol == "GILBARCO") {
                    uint8_t nozzleAddr = (tag.address >= 8) ? 0x42 : 0x41;

                    // Poll status first
                    uint8_t respBuf[64];
                    size_t respLen = 0;
                    if (sendGilbarcoCommand(nozzleAddr, 0x53, nullptr, 0, respBuf, respLen)) {
                        readSuccessCount++;
                        int state = parseGilbarcoState(respBuf, respLen);

                        // If it's status tag, publish it
                        if ((nozzleAddr == 0x41 && tag.address == 0) || (nozzleAddr == 0x42 && tag.address == 8)) {
                            publishTagValue(tag, (float)state);
                        }

                        // If state is PAYABLE (5), do transaction flow
                        if (state == 5) {
                            // 1. Data Request (0x52)
                            if (sendGilbarcoCommand(nozzleAddr, 0x52, nullptr, 0, respBuf, respLen)) {
                                int statusLen = (respBuf[2] == 0x59) ? 1 : 2;
                                int offset = 2 + statusLen;
                                char priceStr[8], volStr[10], amtStr[10];
                                for (int k = 0; k < 7; ++k) priceStr[k] = (char)respBuf[offset + k];
                                priceStr[7] = '\0';
                                for (int k = 0; k < 9; ++k) volStr[k] = (char)respBuf[offset + 7 + k];
                                volStr[9] = '\0';
                                for (int k = 0; k < 9; ++k) amtStr[k] = (char)respBuf[offset + 16 + k];
                                amtStr[9] = '\0';

                                float price = atof(priceStr);
                                float vol = atof(volStr);
                                float amt = atof(amtStr);

                                // Update appropriate tags
                                for (const auto &t : _cfg.tags) {
                                    if (t.protocol == "GILBARCO") {
                                        if (nozzleAddr == 0x41) {
                                            if (t.address == 1) publishTagValue(t, price);
                                            else if (t.address == 2) publishTagValue(t, vol);
                                            else if (t.address == 3) publishTagValue(t, amt);
                                        } else {
                                            if (t.address == 9) publishTagValue(t, price);
                                            else if (t.address == 10) publishTagValue(t, vol);
                                            else if (t.address == 11) publishTagValue(t, amt);
                                        }
                                    }
                                }
                            }

                            // 2. Vol Totals (0x54)
                            if (sendGilbarcoCommand(nozzleAddr, 0x54, nullptr, 0, respBuf, respLen)) {
                                int statusLen = (respBuf[2] == 0x59) ? 1 : 2;
                                int offset = 2 + statusLen;
                                char totalVolStr[15];
                                for (int k = 0; k < 14; ++k) totalVolStr[k] = (char)respBuf[offset + k];
                                totalVolStr[14] = '\0';
                                float totalVol = atof(totalVolStr);

                                for (const auto &t : _cfg.tags) {
                                    if (t.protocol == "GILBARCO") {
                                        if (nozzleAddr == 0x41 && t.address == 5) publishTagValue(t, totalVol);
                                        else if (nozzleAddr == 0x42 && t.address == 13) publishTagValue(t, totalVol);
                                    }
                                }
                            }

                            // 3. Amt Totals (0x4D)
                            if (sendGilbarcoCommand(nozzleAddr, 0x4D, nullptr, 0, respBuf, respLen)) {
                                int statusLen = (respBuf[2] == 0x59) ? 1 : 2;
                                int offset = 2 + statusLen;
                                char totalAmtStr[15];
                                for (int k = 0; k < 14; ++k) totalAmtStr[k] = (char)respBuf[offset + k];
                                totalAmtStr[14] = '\0';
                                float totalAmt = atof(totalAmtStr);

                                for (const auto &t : _cfg.tags) {
                                    if (t.protocol == "GILBARCO") {
                                        if (nozzleAddr == 0x41 && t.address == 7) publishTagValue(t, totalAmt);
                                        else if (nozzleAddr == 0x42 && t.address == 15) publishTagValue(t, totalAmt);
                                    }
                                }
                            }

                            // 4. Clear Transaction (0x46)
                            sendGilbarcoCommand(nozzleAddr, 0x46, nullptr, 0, respBuf, respLen);
                        }
                    }
                } else {
                    // Modbus RTU
                    _modbus.begin(tag.slaveId, _loggingSerial);
                    uint8_t result = _modbus.readHoldingRegisters(tag.address, tag.regCount);
                    if (result == _modbus.ku8MBSuccess) {
                        readSuccessCount++;
                        float value = 0.0f;
                        if (tag.regCount == 2) {
                            uint16_t low = _modbus.getResponseBuffer(0);
                            uint16_t high = _modbus.getResponseBuffer(1);
                            uint32_t combined = ((uint32_t)high << 16) | low;
                            if (tag.datatype == "float") {
                                memcpy(&value, &combined, sizeof(float));
                            } else {
                                value = (float)combined;
                            }
                        } else {
                            uint16_t rawVal = _modbus.getResponseBuffer(0);
                            value = parseRegisterValue(rawVal, tag);
                        }

                        publishTagValue(tag, value);
                    } else {
                        Serial.printf("❌ Modbus poll failed for tag %s (slave %d, addr %d): err 0x%02X\n",
                                      tag.tagId.c_str(), tag.slaveId, tag.address, result);
                    }
                }
            }
        }
        _readingTagCount = readSuccessCount;
    }

    bool writeModbusTag(const TagConfig &tag, float value) {
        _modbus.begin(tag.slaveId, _loggingSerial);
        uint16_t rawVal = (uint16_t)value;
        if (tag.unit.indexOf("×10") != -1 || tag.unit.indexOf("x10") != -1) {
            rawVal = (uint16_t)(value * 10.0f);
        }
        uint8_t result = _modbus.writeSingleRegister(tag.address, rawVal);
        return (result == _modbus.ku8MBSuccess);
    }

    bool writeGilbarcoPrice(uint8_t nozzle, float price) {
        uint8_t addr = (nozzle == 2) ? 0x42 : 0x41;
        char priceStr[8];
        snprintf(priceStr, sizeof(priceStr), "%07.2f", price);
        uint8_t respBuf[64];
        size_t respLen = 0;
        bool ok = sendGilbarcoCommand(addr, 0x50, (const uint8_t*)priceStr, 7, respBuf, respLen);
        if (ok && respLen >= 3 && respBuf[2] == 0x59) {
            return true;
        }
        return false;
    }

    void publishGilbarcoTagValue(const TagConfig &tag, float value) {
        publishTagValue(tag, value);
    }

    size_t getConfiguredTagCount() const { return _configuredTagCount; }
    size_t getReadingTagCount() const { return _readingTagCount; }

private:
    GatewayConfig _cfg;
    MqttManager* _mqttMgr;
    AlarmMonitor* _alarmMon;
    LoggingStream _loggingSerial;
    ModbusMaster _modbus;
    size_t _configuredTagCount;
    size_t _readingTagCount;
    std::vector<unsigned long> _lastPollTime;

    float parseRegisterValue(uint16_t rawVal, const TagConfig &tag) {
        float val = (float)rawVal;
        if (tag.unit.indexOf("×10") != -1 || tag.unit.indexOf("x10") != -1) {
            val /= 10.0f;
        }
        return val;
    }

    bool sendGilbarcoCommand(uint8_t addr, uint8_t cmd, const uint8_t* payload, size_t payloadLen, uint8_t* respBuf, size_t &respLen) {
        // Clear RX buffer
        while (Serial2.available() > 0) Serial2.read();

        // Enable TX Mode
        digitalWrite(4, HIGH);
        delayMicroseconds(50);

        uint8_t header = 0x01;
        uint8_t footer = 0x7F;

        uint8_t cs = header ^ addr ^ cmd ^ footer;
        for (size_t i = 0; i < payloadLen; ++i) {
            cs ^= payload[i];
        }

        Serial2.write(header);
        Serial2.write(addr);
        Serial2.write(cmd);
        if (payloadLen > 0) {
            Serial2.write(payload, payloadLen);
        }
        Serial2.write(footer);
        Serial2.write(cs);

        Serial2.flush();
        delayMicroseconds(200);
        digitalWrite(4, LOW); // Enable RX Mode

        unsigned long start = millis();
        respLen = 0;
        while (millis() - start < 300) {
            if (Serial2.available() > 0) {
                uint8_t b = Serial2.read();
                if (respLen < 64) {
                    respBuf[respLen++] = b;
                }
                if (respLen >= 4 && respBuf[respLen - 2] == 0x7F) {
                    uint8_t calcCs = 0;
                    for (size_t i = 0; i < respLen - 1; ++i) {
                        calcCs ^= respBuf[i];
                    }
                    if (calcCs == respBuf[respLen - 1]) {
                        return true;
                    }
                }
            }
            delay(1);
        }
        return false;
    }

    int parseGilbarcoState(const uint8_t* resp, size_t len) {
        if (len < 4) return 0;
        uint8_t s1 = resp[2];
        if (s1 == 0x59) return 2;
        if (len < 5) return 0;
        uint8_t s2 = resp[3];
        if (s1 == 0x85 && s2 == 0x30) return 0;
        if (s1 == 0x84 && s2 == 0x31) return 1;
        if (s1 == 0x84 && s2 == 0x3B) return 3;
        if (s1 == 0x86 && s2 == 0x33) return 4;
        if (s1 == 0x85 && s2 == 0x34) return 5;
        return 0;
    }

    void publishTagValue(const TagConfig &tag, float value) {
        // Alarm evaluation
        if (_alarmMon) {
            auto alarmEvents = _alarmMon->evaluate(tag.tagId, value);
            for (const auto &ev : alarmEvents) {
                JsonDocument alarmDoc;
                alarmDoc["gatewayId"] = GATEWAY_ID;
                alarmDoc["type"]      = ev.isCleared ? "ALARM_CLEAR" : "ALARM";
                alarmDoc["tagId"]     = ev.tagId;
                alarmDoc["severity"]  = ev.severity;
                alarmDoc["message"]   = ev.message;
                alarmDoc["ts"]        = TimeSync::getEpochMillis();
                alarmDoc["cleared"]   = ev.isCleared;

                String alarmPayload;
                serializeJson(alarmDoc, alarmPayload);
                if (_mqttMgr) {
                    _mqttMgr->publishTelemetry(alarmPayload);
                }
            }
        }

        // Telemetry publish
        JsonDocument teleDoc;
        teleDoc["gatewayId"] = GATEWAY_ID;
        teleDoc["tag"]       = tag.tagId;
        teleDoc["value"]     = value;
        teleDoc["timestamp"] = TimeSync::getEpochMillis();
        teleDoc["slaveId"]   = tag.slaveId;
        teleDoc["address"]   = tag.address;
        teleDoc["unit"]      = tag.unit;

        String telePayload;
        serializeJson(teleDoc, telePayload);
        if (_mqttMgr) {
            _mqttMgr->publishTelemetry(telePayload);
        }
    }
};

#endif // MODBUS_POLLER_H